use std::{
    fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use super::{
    asr::{Transcriber, select_transcriber},
    checkpoint::{self, PipelineCheckpoint},
    db::append_log,
    diagnostics,
    download::{download_url_with_cancel, looks_like_url},
    ffmpeg::Ffmpeg,
    llm::{
        Completer, MockCompleter, OpenAiCompleter, document_system, polish_system,
        polish_translation_system, translate_system,
    },
    model::{
        ModelThinking, Segment, SubtitleBurnMode, SubtitleFormat, SubtitleProcessingMode, TaskKind,
        TaskOutputArtifacts, TaskStatus, TranslationStatus, TranslationTask, VideoFile, new_id,
        now,
    },
    paths::{resolve_output_dir, unique_path, work_dir},
    settings::AppSettings,
    srt::{
        Track, cues_from_segments, generate_ass, generate_srt, generate_vtt, parse_subtitle,
        segments_from_cues,
    },
};

#[derive(Clone)]
pub struct PipelineEvent {
    pub task: TranslationTask,
}

pub type EventFn = Box<dyn FnMut(PipelineEvent) + Send>;

pub struct PipelineHooks {
    pub on_event: EventFn,
}

impl PipelineHooks {
    fn emit(&mut self, task: &TranslationTask) {
        (self.on_event)(PipelineEvent { task: task.clone() });
    }
}

pub struct AbortFlag(pub AtomicBool);

impl AbortFlag {
    pub fn new() -> Self {
        Self(AtomicBool::new(false))
    }
    pub fn cancel(&self) {
        self.0.store(true, Ordering::SeqCst);
    }
    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

impl Default for AbortFlag {
    fn default() -> Self {
        Self::new()
    }
}

fn log_task(task: &mut TranslationTask, level: &str, message: &str) {
    task.logs.push(append_log(level, message, None));
    task.updated_at = now();
}

fn log_details(task: &mut TranslationTask, level: &str, message: &str, details: String) {
    task.logs.push(append_log(level, message, Some(details)));
    task.updated_at = now();
}

fn set_status(task: &mut TranslationTask, status: TaskStatus, progress: f64) {
    if diagnostics::active() && task.status != status {
        diagnostics::record("task.stage", serde_json::json!({
            "from": task.status, "to": status, "progress": progress,
        }));
    }
    task.status = status;
    task.progress = progress;
    task.updated_at = now();
}

fn check_abort(flag: &AbortFlag) -> Result<(), String> {
    if flag.is_cancelled() {
        Err("操作已取消".into())
    } else {
        Ok(())
    }
}

pub fn is_subtitle_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("srt") || ext.eq_ignore_ascii_case("vtt"))
}

pub fn create_task_from_input(
    input: &str,
    kind: TaskKind,
    settings: &AppSettings,
    processing: SubtitleProcessingMode,
    burn: bool,
    burn_mode: SubtitleBurnMode,
) -> Result<TranslationTask, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("请输入文件路径、字幕或链接".into());
    }
    let now_ts = now();
    let (path, source_url, format) = if looks_like_url(input) {
        (input.to_string(), Some(input.to_string()), "url".into())
    } else {
        let path = PathBuf::from(input);
        if !path.exists() {
            return Err(format!("找不到文件: {input}"));
        }
        let format = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("bin")
            .to_ascii_lowercase();
        (path.to_string_lossy().into_owned(), None, format)
    };
    let name = Path::new(&path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("未命名")
        .to_string();
    let size = Path::new(&path).metadata().map(|m| m.len()).unwrap_or(0);
    let burn = burn && (source_url.is_some() || !is_subtitle_file(Path::new(&path)));
    let video = VideoFile {
        id: new_id(),
        name: name.clone(),
        path,
        size,
        duration: 0.0,
        format,
        created_at: now_ts,
        source_url: source_url.clone(),
    };
    Ok(TranslationTask {
        id: new_id(),
        video_file: video,
        kind,
        status: TaskStatus::Pending,
        progress: 0.0,
        source_language: settings.source_language.clone(),
        detected_language: None,
        target_language: settings.target_language.clone(),
        options: settings.to_runtime(processing, burn, burn_mode),
        source_url,
        platform_subtitle_path: None,
        platform_subtitle_language: None,
        segments: Vec::new(),
        logs: Vec::new(),
        error_message: None,
        created_at: now_ts,
        updated_at: now_ts,
        completed_at: None,
        output_artifacts: None,
    })
}

pub fn can_reuse_transcript(task: &TranslationTask) -> bool {
    !task.segments.is_empty()
        && task
            .segments
            .iter()
            .any(|segment| !segment.asr_text().is_empty())
}

/// 用已有识别结果新建字幕或文稿任务，不重新 ASR。
pub fn create_reused_task(
    source: &TranslationTask,
    kind: TaskKind,
    settings: &AppSettings,
) -> Result<TranslationTask, String> {
    if !can_reuse_transcript(source) {
        return Err("任务尚无可复用的识别结果".into());
    }
    let now_ts = now();
    let mut video = source.video_file.clone();
    video.id = new_id();
    video.created_at = now_ts;
    let processing = if kind == TaskKind::Subtitle {
        SubtitleProcessingMode::Translate
    } else {
        SubtitleProcessingMode::Extract
    };
    let id = new_id();
    let segments = source
        .segments
        .iter()
        .enumerate()
        .map(|(index, segment)| Segment {
            id: format!("{id}:seg-{}", index + 1),
            start: segment.start,
            end: segment.end,
            original_text: segment.original_text.clone(),
            polished_text: None,
            translated_text: None,
            translation_status: None,
            confidence: segment.confidence,
        })
        .collect();
    let mut task = TranslationTask {
        id: id.clone(),
        video_file: video,
        kind,
        status: TaskStatus::Pending,
        progress: 0.0,
        source_language: source.source_language.clone(),
        detected_language: source.detected_language.clone(),
        target_language: settings.target_language.clone(),
        options: settings.to_runtime(processing, false, SubtitleBurnMode::Bilingual),
        source_url: source.source_url.clone(),
        platform_subtitle_path: source.platform_subtitle_path.clone(),
        platform_subtitle_language: source.platform_subtitle_language.clone(),
        segments,
        logs: Vec::new(),
        error_message: None,
        created_at: now_ts,
        updated_at: now_ts,
        completed_at: None,
        output_artifacts: None,
    };
    log_task(
        &mut task,
        "info",
        &format!("从任务 {} 复用识别结果，跳过 ASR", source.id),
    );
    let cp = PipelineCheckpoint {
        asr_complete: true,
        asr_fingerprint: None,
        ..PipelineCheckpoint::default()
    };
    checkpoint::save(&task.id, &cp)?;
    Ok(task)
}

pub struct Runtime {
    pub transcriber: Box<dyn Transcriber>,
    pub completer: Option<Box<dyn Completer>>,
    pub ffmpeg: Option<Ffmpeg>,
}

struct LazyTranscriber {
    engine: String,
    mock: bool,
}

impl Transcriber for LazyTranscriber {
    fn transcribe(&self, audio: &Path, task_id: &str) -> Result<super::asr::Transcription, String> {
        select_transcriber(&self.engine, self.mock)?.transcribe(audio, task_id)
    }

    fn transcribe_with_cancel(
        &self,
        audio: &Path,
        task_id: &str,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<super::asr::Transcription, String> {
        select_transcriber(&self.engine, self.mock)?
            .transcribe_with_cancel(audio, task_id, cancelled)
    }
}

struct RoutedCompleter {
    translate: Result<OpenAiCompleter, String>,
    polish: Result<OpenAiCompleter, String>,
}

impl Completer for RoutedCompleter {
    fn complete(&self, system: &str, user: &str) -> Result<String, String> {
        self.translate
            .as_ref()
            .map_err(String::clone)?
            .complete(system, user)
    }

    fn complete_with_model(&self, model: &str, system: &str, user: &str) -> Result<String, String> {
        self.polish
            .as_ref()
            .map_err(String::clone)?
            .complete_with_model(model, system, user)
    }
}

impl Runtime {
    pub fn for_task(
        settings: &AppSettings,
        task: &TranslationTask,
        translate_key: &str,
        polish_key: &str,
    ) -> Self {
        Self::build(
            settings,
            &task.options,
            translate_key,
            polish_key,
            task.kind == TaskKind::Subtitle
                && task.options.subtitle_processing_mode == SubtitleProcessingMode::Extract,
        )
    }

    pub fn from_settings(settings: &AppSettings) -> Result<Self, String> {
        let key = std::env::var("VIDEO_TRANSLATE_LLM_API_KEY").unwrap_or_default();
        let options = settings.to_runtime(
            SubtitleProcessingMode::Translate,
            false,
            SubtitleBurnMode::Original,
        );
        let polish_key = if options.polish_service_id.is_some() {
            ""
        } else {
            &key
        };
        Ok(Self::build(settings, &options, &key, polish_key, false))
    }

    fn build(
        settings: &AppSettings,
        options: &super::model::TaskRuntimeOptions,
        translate_key: &str,
        polish_key: &str,
        extract_only: bool,
    ) -> Self {
        let mock_asr = settings.mock_asr
            || std::env::var("VIDEO_TRANSLATE_MOCK_ASR").ok().as_deref() == Some("1");
        let mock_llm = settings.mock_llm
            || std::env::var("VIDEO_TRANSLATE_MOCK_LLM").ok().as_deref() == Some("1");
        let transcriber = Box::new(LazyTranscriber {
            engine: options.asr_engine.clone(),
            mock: mock_asr,
        });
        let polish_endpoint = options
            .polish_base_url
            .as_deref()
            .unwrap_or(&options.llm_base_url);
        let polish_model =
            if options.polish_service_id.is_none() && options.polish_model.trim().is_empty() {
                &options.translate_model
            } else {
                &options.polish_model
            };
        let completer: Option<Box<dyn Completer>> = if mock_llm {
            Some(Box::new(MockCompleter))
        } else if extract_only
            || (options.llm_base_url.trim().is_empty() && polish_endpoint.trim().is_empty())
        {
            None
        } else {
            Some(Box::new(RoutedCompleter {
                translate: OpenAiCompleter::new(
                    &options.llm_base_url,
                    translate_key,
                    &options.translate_model,
                )
                .map(|client| {
                    client.with_thinking(options.translate_thinking, options.translate_thinking)
                })
                .map_err(|err| format!("翻译模型配置错误：{err}")),
                polish: OpenAiCompleter::new(polish_endpoint, polish_key, polish_model)
                    .map(|client| {
                        client.with_thinking(options.polish_thinking, options.polish_thinking)
                    })
                    .map_err(|err| format!("润色模型配置错误：{err}")),
            }))
        };
        Self {
            transcriber,
            completer,
            ffmpeg: Ffmpeg::discover().ok(),
        }
    }
}

/// 在本次运行的诊断上下文中检查工具并执行任务。
pub fn run_configured_task(
    task: TranslationTask,
    settings: &AppSettings,
    translate_key: &str,
    polish_key: &str,
    abort: &AbortFlag,
    hooks: &mut PipelineHooks,
) -> TranslationTask {
    let id = task.id.clone();
    diagnostics::with_task(&id, settings.developer_mode, || {
        let started = std::time::Instant::now();
        if diagnostics::active() {
            diagnostics::record("task.started", serde_json::json!({
                "app_version": env!("CARGO_PKG_VERSION"),
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "kind": task.kind,
                "online": task.source_url.is_some(),
                "processing": task.options.subtitle_processing_mode,
                "burn_subtitles": task.options.burn_subtitles,
                "existing_segments": task.segments.len(),
                "mock_asr": settings.mock_asr || std::env::var("VIDEO_TRANSLATE_MOCK_ASR").as_deref() == Ok("1"),
                "mock_llm": settings.mock_llm || std::env::var("VIDEO_TRANSLATE_MOCK_LLM").as_deref() == Ok("1"),
            }));
        }
        let runtime = Runtime::for_task(settings, &task, translate_key, polish_key);
        let mut task = run_task(task, &runtime, abort, hooks);
        if diagnostics::active() {
            diagnostics::record("task.finished", serde_json::json!({
                "status": task.status,
                "segments": task.segments.len(),
                "elapsed_ms": started.elapsed().as_millis() as u64,
            }));
        }
        if let Some(error) = diagnostics::take_error() {
            log_task(&mut task, "warn", &format!("开发者诊断记录不完整：{error}"));
            hooks.emit(&task);
        }
        task
    })
}

fn record_part(operation: &str, index: usize, total: usize) {
    if diagnostics::active() {
        diagnostics::record("task.part", serde_json::json!({
            "operation": operation, "part": index + 1, "total": total,
        }));
    }
}

pub fn run_task(
    mut task: TranslationTask,
    runtime: &Runtime,
    abort: &AbortFlag,
    hooks: &mut PipelineHooks,
) -> TranslationTask {
    let started = std::time::Instant::now();
    let options = &task.options;
    let context = format!(
        "任务 ID：{}\n来源：{}\n类型：{:?} / {:?} · {} → {}\n识别引擎：{} · 烧录：{}\nFFmpeg：{}",
        task.id,
        if task.source_url.is_some() {
            "在线链接"
        } else {
            &task.video_file.path
        },
        task.kind,
        options.subtitle_processing_mode,
        task.source_language,
        task.target_language,
        options.asr_engine,
        options.burn_subtitles,
        runtime
            .ffmpeg
            .as_ref()
            .map_or_else(|| "未找到".into(), |tool| tool.ffmpeg.display().to_string()),
    );
    log_details(&mut task, "info", "开始处理", context);
    hooks.emit(&task);
    let result = run_inner(&mut task, runtime, abort, hooks);
    match result {
        Ok(()) => {
            if task.status != TaskStatus::Cancelled && task.status != TaskStatus::Paused {
                set_status(&mut task, TaskStatus::Completed, 100.0);
                task.completed_at = Some(now());
                let details = format!(
                    "耗时 {:.2} 秒 · {} 段\n输出目录：{}",
                    started.elapsed().as_secs_f64(),
                    task.segments.len(),
                    task.output_artifacts
                        .as_ref()
                        .map_or("无", |a| a.output_directory.as_str()),
                );
                log_details(&mut task, "success", "任务完成", details);
            }
        }
        Err(err) => {
            let progress = task.progress;
            if abort.is_cancelled() {
                set_status(&mut task, TaskStatus::Cancelled, progress);
                task.error_message = Some(err.clone());
                log_task(&mut task, "warn", &err);
            } else {
                let details = format!(
                    "阶段：{:?} · 进度 {:.0}% · 耗时 {:.2} 秒\n{err}",
                    task.status,
                    progress,
                    started.elapsed().as_secs_f64(),
                );
                set_status(&mut task, TaskStatus::Failed, progress);
                task.error_message = Some(err);
                log_details(&mut task, "error", "任务失败", details);
            }
        }
    }
    hooks.emit(&task);
    task
}

fn run_inner(
    task: &mut TranslationTask,
    runtime: &Runtime,
    abort: &AbortFlag,
    hooks: &mut PipelineHooks,
) -> Result<(), String> {
    check_abort(abort)?;
    let ext = Path::new(&task.video_file.path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if (looks_like_url(task.source_url.as_deref().unwrap_or(&task.video_file.path))
        || ext == "url"
        || task.video_file.format == "url")
        && !Path::new(&task.video_file.path).is_file()
    {
        set_status(task, TaskStatus::Downloading, 5.0);
        log_task(task, "info", "正在用 yt-dlp 下载");
        hooks.emit(task);
        let downloaded = download_url_with_cancel(
            task.source_url.as_deref().unwrap_or(&task.video_file.path),
            &task.id,
            &task.options.download_proxy,
            &task.options.download_cookie_browser,
            &task.source_language,
            &|| abort.is_cancelled(),
        )?;
        task.video_file.path = downloaded.media_path.to_string_lossy().into_owned();
        task.video_file.format = downloaded
            .media_path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("mp4")
            .into();
        task.platform_subtitle_language = downloaded.subtitle_language;
        if let Some(sub) = downloaded.subtitle_path {
            task.platform_subtitle_path = Some(sub.to_string_lossy().into_owned());
        }
        let details = format!(
            "媒体：{}\n平台字幕：{} ({})",
            task.video_file.path,
            task.platform_subtitle_path.as_deref().unwrap_or("无"),
            task.platform_subtitle_language.as_deref().unwrap_or("未知"),
        );
        log_details(task, "info", "下载完成", details);
        hooks.emit(task);
    }

    let path = PathBuf::from(&task.video_file.path);
    let subtitle_only = is_subtitle_file(&path);
    if subtitle_only && task.options.burn_subtitles {
        task.options.burn_subtitles = false;
        log_task(task, "info", "独立字幕文件，跳过硬字幕烧录");
    }
    let mut cp = checkpoint::load(&task.id);
    let (size, mtime) = checkpoint::file_mtime_size(&task.video_file.path);
    let asr_fp =
        checkpoint::asr_fingerprint(&task.options.asr_engine, &task.video_file.path, size, mtime);

    if checkpoint::stage_valid(cp.asr_complete, &cp.asr_fingerprint, &asr_fp)
        && !task.segments.is_empty()
    {
        log_task(task, "info", "复用已完成的识别结果，跳过 ASR");
        hooks.emit(task);
    } else if subtitle_only {
        log_task(task, "info", "导入字幕文件");
        let content = fs::read_to_string(&path).map_err(|err| err.to_string())?;
        let ext = path
            .extension()
            .and_then(|value| value.to_str())
            .map(str::to_ascii_lowercase);
        let cues = parse_subtitle(&content, ext.as_deref());
        if cues.is_empty() {
            return Err("字幕文件没有有效条目".into());
        }
        task.segments = segments_from_cues(&task.id, &cues);
        task.video_file.duration = cues.last().map(|c| c.end).unwrap_or(0.0);
        task.detected_language = Some(task.source_language.clone());
        mark_asr(&mut cp, &task.id, &asr_fp)?;
        hooks.emit(task);
    } else if let Some(platform) = task.platform_subtitle_path.clone() {
        log_task(task, "info", "使用平台字幕，跳过 ASR");
        let content = fs::read_to_string(&platform).map_err(|err| err.to_string())?;
        let cues = parse_subtitle(&content, None);
        if cues.is_empty() {
            return Err("平台字幕没有有效条目".into());
        }
        task.detected_language = task.platform_subtitle_language.clone();
        task.segments = segments_from_cues(&task.id, &cues);
        mark_asr(&mut cp, &task.id, &asr_fp)?;
        hooks.emit(task);
    } else {
        let ffmpeg = runtime
            .ffmpeg
            .as_ref()
            .ok_or("未找到 FFmpeg，无法从视频提取音频")?;
        set_status(task, TaskStatus::ExtractingAudio, 15.0);
        log_task(task, "info", "提取音轨");
        hooks.emit(task);
        check_abort(abort)?;
        let info = ffmpeg.probe_with_cancel(&path, &|| abort.is_cancelled())?;
        if !info.has_audio {
            return Err("源文件没有音轨，无法识别。请改用导入字幕。".into());
        }
        task.video_file.duration = info.duration;
        task.video_file.format = info.format.clone();
        let audio = work_dir(&task.id).join("audio.wav");
        fs::create_dir_all(audio.parent().unwrap()).map_err(|err| err.to_string())?;
        let audio_fingerprint = audio.with_extension("source");
        let cached_audio = audio.is_file()
            && fs::read_to_string(&audio_fingerprint).ok().as_deref() == Some(&asr_fp);
        let details = format!(
            "格式：{} · 时长 {:.2} 秒 · {}×{}\n音频：{} · 缓存：{}",
            info.format,
            info.duration,
            info.width,
            info.height,
            audio.display(),
            cached_audio,
        );
        log_details(task, "info", "媒体探测完成", details);
        if !cached_audio {
            ffmpeg.extract_audio_with_cancel(&path, &audio, &|| abort.is_cancelled())?;
            fs::write(&audio_fingerprint, &asr_fp).map_err(|error| error.to_string())?;
        }
        set_status(task, TaskStatus::Transcribing, 35.0);
        log_task(task, "info", "语音识别（成功块会落盘，恢复时不重跑）");
        hooks.emit(task);
        check_abort(abort)?;
        let transcription =
            runtime
                .transcriber
                .transcribe_with_cancel(&audio, &task.id, &|| abort.is_cancelled())?;
        task.segments = transcription.segments;
        task.detected_language = transcription.language.or(task.detected_language.clone());
        mark_asr(&mut cp, &task.id, &asr_fp)?;
        hooks.emit(task);
    }

    if task.segments.is_empty() {
        return Err("没有识别到任何字幕段".into());
    }

    let details = format!(
        "{} 段 · 识别语言：{}",
        task.segments.len(),
        task.detected_language.as_deref().unwrap_or("未知"),
    );
    log_details(task, "info", "原文就绪", details);

    let extract_only = task.kind == TaskKind::Subtitle
        && task.options.subtitle_processing_mode == SubtitleProcessingMode::Extract;
    let source_content_fp = segment_content_fingerprint(task, Segment::asr_text)?;
    let polish_fp = model_fingerprint(
        task.options.polish_thinking,
        &[
            &source_content_fp,
            &asr_fp,
            &task.options.llm_base_url,
            &task.options.polish_model,
            &task.options.translate_model,
            match (task.kind, task.options.polish_transcript) {
                (TaskKind::Subtitle, true) => polish_system(),
                (TaskKind::Document, true) => "polish",
                (_, false) => "raw",
            },
        ],
    );
    let polish_fp = match (
        &task.options.polish_service_id,
        &task.options.polish_base_url,
    ) {
        (Some(id), Some(endpoint)) => checkpoint::fingerprint(&[&polish_fp, id, endpoint]),
        _ => polish_fp,
    };
    if task.kind == TaskKind::Document {
        if cp.document_complete && checkpoint::matches(&cp.document_fingerprint, &polish_fp) {
            if let Some(markdown) = &cp.document_markdown {
                write_document_artifacts(task, markdown)?;
                return Ok(());
            }
        }
        set_status(task, TaskStatus::Polishing, 70.0);
        log_task(task, "info", "整理文稿");
        hooks.emit(task);
        let mut inputs = Vec::new();
        let mut input = String::new();
        let mut input_len = 0;
        for segment in &task.segments {
            let line = format!(
                "[{}] {}\n\n",
                super::srt::format_srt_time(segment.start),
                segment.asr_text()
            );
            for character in line.chars() {
                input.push(character);
                input_len += 1;
                // Bound input and output per request even for a single long ASR segment.
                if input_len >= 1200 {
                    inputs.push(std::mem::take(&mut input));
                    input_len = 0;
                }
            }
        }
        if !input.is_empty() {
            inputs.push(input);
        }
        if !checkpoint::matches(&cp.document_parts_fingerprint, &polish_fp) {
            cp.document_parts.clear();
            cp.document_parts_fingerprint = Some(polish_fp.clone());
        }
        let details = format!(
            "模型：{} · 已缓存 {}/{} 部分",
            task.options.polish_model,
            cp.document_parts.len(),
            inputs.len()
        );
        log_details(task, "info", "文稿模型请求", details);
        hooks.emit(task);
        for (index, input) in inputs.iter().enumerate().skip(cp.document_parts.len()) {
            check_abort(abort)?;
            record_part("document", index, inputs.len());
            cp.document_parts
                .push(complete_document_part(runtime, task, input).map_err(|err| {
                    format!("整理文稿第 {}/{} 部分失败：{err}", index + 1, inputs.len())
                })?);
            checkpoint::save(&task.id, &cp)?;
        }
        let mut markdown = cp.document_parts.join("\n\n");
        markdown.push_str("\n\n## 来源索引\n\n");
        for segment in &task.segments {
            markdown.push_str(&format!(
                "- [{}](#t={:.3})\n",
                super::srt::format_srt_time(segment.start),
                segment.start
            ));
        }
        check_abort(abort)?;
        cp.document_complete = true;
        cp.document_fingerprint = Some(polish_fp);
        cp.document_markdown = Some(markdown.clone());
        checkpoint::save(&task.id, &cp)?;
        write_document_artifacts(task, &markdown)?;
        return Ok(());
    }

    if !extract_only {
        if task.options.polish_transcript {
            if cp.polish_complete
                && checkpoint::matches(&cp.polish_fingerprint, &polish_fp)
                && task.segments.iter().all(|segment| {
                    segment
                        .polished_text
                        .as_ref()
                        .is_some_and(|text| !text.trim().is_empty())
                })
            {
                log_task(task, "info", "复用已完成的润色");
            } else if let Some(completer) = runtime.completer.as_ref() {
                set_status(task, TaskStatus::Polishing, 55.0);
                let details = format!(
                    "模型：{} · {} 段",
                    task.options.polish_model,
                    task.segments.len()
                );
                log_details(task, "info", "润色原文", details);
                hooks.emit(task);
                check_abort(abort)?;
                let total = task.segments.len();
                for (index, segment) in task.segments.iter_mut().enumerate() {
                    check_abort(abort)?;
                    record_part("polish_source", index, total);
                    let polished = completer
                        .complete_with_model(
                            &task.options.polish_model,
                            polish_system(),
                            segment.asr_text(),
                        )
                        .map_err(|err| format!("润色第 {}/{total} 段失败：{err}", index + 1))?;
                    if !polished.trim().is_empty() {
                        segment.polished_text = Some(polished);
                    }
                }
                cp.polish_complete = true;
                cp.polish_fingerprint = Some(polish_fp.clone());
                checkpoint::save(&task.id, &cp)?;
            }
        }
        let translation_content_fp = segment_content_fingerprint(task, Segment::translate_input)?;
        let translation_fp = model_fingerprint(
            task.options.translate_thinking,
            &[
                &polish_fp,
                &translation_content_fp,
                &task.options.translate_model,
                &task.target_language,
                &serde_json::to_string(&task.options.glossary)
                    .map_err(|error| error.to_string())?,
            ],
        );
        if cp.translation_complete
            && checkpoint::matches(&cp.translation_fingerprint, &translation_fp)
            && task.segments.iter().all(|segment| {
                segment
                    .translated_text
                    .as_ref()
                    .is_some_and(|text| !text.trim().is_empty())
            })
        {
            log_task(task, "info", "复用已完成的翻译");
        } else {
            let completer = runtime.completer.as_ref().ok_or(
                "翻译需要模型服务。请在设置中填写 Endpoint，或改用「仅提取原文」，或开启模拟翻译。",
            )?;
            set_status(task, TaskStatus::Translating, 75.0);
            cp.translation_polish = Default::default();
            let system = translate_system(&task.target_language, &task.options.glossary);
            let skip = if checkpoint::matches(&cp.translation_fingerprint, &translation_fp) {
                cp.translation_completed_count
            } else {
                0
            };
            let total = task.segments.len();
            let details = format!(
                "模型：{} · {} 段 · 检查点：{}",
                task.options.translate_model, total, skip
            );
            log_details(task, "info", "翻译字幕", details);
            hooks.emit(task);
            for index in 0..total {
                let segment = &mut task.segments[index];
                if index < skip
                    && segment
                        .translated_text
                        .as_ref()
                        .is_some_and(|t| !t.trim().is_empty())
                {
                    continue;
                }
                check_abort(abort)?;
                let input = segment.translate_input().to_string();
                let user = super::llm::translate_user(&input, &task.options.glossary);
                record_part("translate", index, total);
                let translated = completer
                    .complete(&system, &user)
                    .map_err(|err| format!("翻译第 {}/{total} 段失败：{err}", index + 1))?;
                if translated.trim().is_empty() {
                    segment.translated_text = Some(input);
                    segment.translation_status = Some(TranslationStatus::Fallback);
                } else {
                    segment.translated_text = Some(translated);
                    segment.translation_status = Some(TranslationStatus::Translated);
                }
                cp.translation_fingerprint = Some(translation_fp.clone());
                cp.translation_completed_count = index + 1;
                checkpoint::save(&task.id, &cp)?;
                hooks.emit(task);
            }
            cp.translation_complete = true;
            checkpoint::save(&task.id, &cp)?;
        }
        polish_translated_subtitles(task, runtime, abort, hooks, &mut cp, &translation_fp)?;
    }

    check_abort(abort)?;
    set_status(task, TaskStatus::GeneratingSubtitles, 90.0);
    log_task(task, "info", "导出字幕文件");
    hooks.emit(task);
    write_subtitle_artifacts(task)?;

    if task.options.burn_subtitles {
        let ffmpeg = runtime.ffmpeg.as_ref().ok_or("烧录需要 FFmpeg")?;
        let burn_mode = if extract_only {
            SubtitleBurnMode::Original
        } else {
            task.options.burn_subtitle_mode
        };
        let track = match burn_mode {
            SubtitleBurnMode::Original => Track::Original,
            SubtitleBurnMode::Translated => Track::Translated,
            SubtitleBurnMode::Bilingual => Track::Bilingual,
        };
        let sub = tempfile::Builder::new()
            .prefix("vt-burn-")
            .suffix(".ass")
            .tempfile()
            .map_err(|err| format!("创建烧录字幕文件失败：{err}"))?;
        fs::write(
            sub.path(),
            generate_ass(
                &task.segments,
                track,
                &task.options.original_subtitle_color,
                &task.options.translated_subtitle_color,
            ),
        )
        .map_err(|err| format!("写入烧录字幕失败：{err}"))?;
        set_status(task, TaskStatus::BurningSubtitles, 95.0);

        let output_dir = PathBuf::from(
            &task
                .output_artifacts
                .as_ref()
                .map(|a| a.output_directory.clone())
                .unwrap_or_default(),
        );
        let burned = unique_path(output_dir.join(format!(
            "{}-burned.mp4",
            Path::new(&task.video_file.name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("video")
        )));
        let details = format!(
            "模式：{burn_mode:?}\n字幕：{}\n输出：{}",
            sub.path().display(),
            burned.display()
        );
        log_details(task, "info", "烧录硬字幕", details);
        hooks.emit(task);
        check_abort(abort)?;
        let path = ffmpeg.burn_subtitles_with_cancel(
            Path::new(&task.video_file.path),
            sub.path(),
            &burned,
            &|| abort.is_cancelled(),
        )?;
        check_abort(abort)?;
        if let Some(artifacts) = task.output_artifacts.as_mut() {
            artifacts.burned_video = Some(path.to_string_lossy().into_owned());
        }
    }
    Ok(())
}

fn polish_translated_subtitles(
    task: &mut TranslationTask,
    runtime: &Runtime,
    abort: &AbortFlag,
    hooks: &mut PipelineHooks,
    cp: &mut PipelineCheckpoint,
    translation_fp: &str,
) -> Result<(), String> {
    let system = polish_translation_system(&task.target_language, &task.options.glossary);
    let fingerprint = |task: &TranslationTask| {
        let content = segment_content_fingerprint(task, |segment| {
            segment.translated_text.as_deref().unwrap_or("")
        })?;
        Ok::<_, String>(checkpoint::fingerprint(&[
            translation_fp,
            &system,
            &content,
        ]))
    };
    let input = fingerprint(task)?;
    if cp.translation_polish.output.as_deref() == Some(&input)
        && cp.translation_polish.segments.len() == task.segments.len()
    {
        log_task(task, "info", "复用已润色的译文");
        return Ok(());
    }
    if cp.translation_polish.input != input
        || cp.translation_polish.segments.len() > task.segments.len()
    {
        cp.translation_polish = checkpoint::TranslationPolishCheckpoint {
            input,
            ..Default::default()
        };
    }

    let completer = runtime.completer.as_ref().ok_or("润色译文需要模型服务")?;
    set_status(task, TaskStatus::PolishingTranslation, 85.0);
    let total = task.segments.len();
    log_details(
        task,
        "info",
        "润色译文",
        format!(
            "模型：{} · {} 段 · 已处理 {} 段",
            task.options.polish_model,
            total,
            cp.translation_polish.segments.len()
        ),
    );
    hooks.emit(task);
    for (index, segment) in task
        .segments
        .iter()
        .enumerate()
        .skip(cp.translation_polish.segments.len())
    {
        check_abort(abort)?;
        let polished = match (
            segment.translation_status,
            segment.translated_text.as_deref(),
        ) {
            (Some(TranslationStatus::Fallback | TranslationStatus::Reviewed), _) | (_, None) => {
                None
            }
            (_, Some(translated)) => {
                record_part("polish_translation", index, total);
                let result = completer
                    .complete_with_model(&task.options.polish_model, &system, translated)
                    .map_err(|err| format!("润色译文第 {}/{total} 段失败：{err}", index + 1))?;
                (!result.trim().is_empty()).then_some(result)
            }
        };
        cp.translation_polish.segments.push(polished);
        checkpoint::save(&task.id, cp)?;
    }

    // Keep the draft translation intact until all polished segments are available.
    check_abort(abort)?;
    for (segment, text) in task
        .segments
        .iter_mut()
        .zip(&cp.translation_polish.segments)
    {
        if let Some(text) = text {
            segment.translated_text = Some(text.clone());
        }
    }
    cp.translation_polish.output = Some(fingerprint(task)?);
    checkpoint::save(&task.id, cp)?;
    Ok(())
}

fn model_fingerprint(thinking: ModelThinking, parts: &[&str]) -> String {
    let base = checkpoint::fingerprint(parts);
    if thinking.level == super::model::ThinkingLevel::Default {
        return base;
    }
    format!("{base}|{thinking:?}")
}

fn segment_content_fingerprint(
    task: &TranslationTask,
    text: impl Fn(&Segment) -> &str,
) -> Result<String, String> {
    use std::hash::Hasher;
    let content: Vec<_> = task
        .segments
        .iter()
        .map(|segment| (&segment.id, segment.start, segment.end, text(segment)))
        .collect();
    let encoded = serde_json::to_vec(&content).map_err(|error| error.to_string())?;
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    hash.write(&encoded);
    Ok(format!("{:016x}", hash.finish()))
}

fn complete_document_part(
    runtime: &Runtime,
    task: &TranslationTask,
    input: &str,
) -> Result<String, String> {
    let completer = runtime
        .completer
        .as_ref()
        .ok_or("整理文稿需要模型服务，请在设置中填写 Endpoint 和模型 ID")?;
    completer.complete_with_model(&task.options.polish_model, document_system(), input)
}

fn write_subtitle_track(
    task: &TranslationTask,
    dir: &Path,
    stem: &str,
    suffix: &str,
    track: Track,
) -> Result<String, String> {
    let format = task.options.output_format;
    let path = unique_path(dir.join(format!("{stem}.{suffix}.{}", format.extension())));
    let cues = cues_from_segments(&task.segments, track);
    let content = match format {
        SubtitleFormat::Srt => generate_srt(&cues),
        SubtitleFormat::Vtt => generate_vtt(&cues),
        SubtitleFormat::Txt => cues
            .into_iter()
            .map(|cue| cue.text)
            .collect::<Vec<_>>()
            .join("\n\n"),
    };
    fs::write(&path, content).map_err(|err| err.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

fn write_subtitle_artifacts(task: &mut TranslationTask) -> Result<(), String> {
    let source = PathBuf::from(&task.video_file.path);
    let dir = resolve_output_dir(&source, task.options.subtitle_output_location);
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("subtitle");
    let lang = task
        .detected_language
        .as_deref()
        .filter(|s| *s != "auto" && !s.is_empty())
        .unwrap_or("und");
    let original = write_subtitle_track(task, &dir, stem, lang, Track::Original)?;
    let mut artifacts = TaskOutputArtifacts {
        original_subtitle: Some(original),
        translated_subtitle: None,
        bilingual_subtitle: None,
        bilingual_ass: None,
        burned_video: None,
        polished_markdown: None,
        output_directory: dir.to_string_lossy().into_owned(),
    };
    if task.options.subtitle_processing_mode == SubtitleProcessingMode::Translate {
        let translated =
            write_subtitle_track(task, &dir, stem, &task.target_language, Track::Translated)?;
        let bilingual = write_subtitle_track(task, &dir, stem, "bilingual", Track::Bilingual)?;
        let ass = unique_path(dir.join(format!("{stem}.bilingual.ass")));
        fs::write(
            &ass,
            generate_ass(
                &task.segments,
                Track::Bilingual,
                &task.options.original_subtitle_color,
                &task.options.translated_subtitle_color,
            ),
        )
        .map_err(|err| err.to_string())?;
        artifacts.translated_subtitle = Some(translated);
        artifacts.bilingual_subtitle = Some(bilingual);
        artifacts.bilingual_ass = Some(ass.to_string_lossy().into_owned());
    }
    task.output_artifacts = Some(artifacts);
    Ok(())
}

pub fn regenerate_subtitles(task: &mut TranslationTask) -> Result<(), String> {
    write_subtitle_artifacts(task)
}

fn mark_asr(cp: &mut PipelineCheckpoint, task_id: &str, fingerprint: &str) -> Result<(), String> {
    cp.asr_complete = true;
    cp.asr_fingerprint = Some(fingerprint.to_string());
    checkpoint::save(task_id, cp)
}

pub fn is_playable_media(path: &str) -> bool {
    matches!(
        Path::new(path)
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "mp4" | "mkv" | "mov" | "webm" | "m4v" | "avi" | "mp3" | "wav" | "m4a" | "aac"
    )
}

pub fn file_url(path: &str) -> String {
    let mut url = String::from("file://");
    for ch in path.chars() {
        match ch {
            ' ' => url.push_str("%20"),
            '#' => url.push_str("%23"),
            _ => url.push(ch),
        }
    }
    url
}

pub fn retranslate_segment(
    task: &mut TranslationTask,
    segment_id: &str,
    completer: &dyn Completer,
) -> Result<(), String> {
    let system = translate_system(&task.target_language, &task.options.glossary);
    let Some(segment) = task.segments.iter_mut().find(|item| item.id == segment_id) else {
        return Err("找不到该字幕段".into());
    };
    let input = segment.translate_input().to_string();
    let user = super::llm::translate_user(&input, &task.options.glossary);
    let translated = completer.complete(&system, &user)?;
    if translated.trim().is_empty() {
        segment.translated_text = Some(input);
        segment.translation_status = Some(TranslationStatus::Fallback);
    } else {
        segment.translated_text = Some(translated);
        segment.translation_status = Some(TranslationStatus::Translated);
    }
    Ok(())
}

fn write_document_artifacts(task: &mut TranslationTask, markdown: &str) -> Result<(), String> {
    let source = PathBuf::from(&task.video_file.path);
    let dir = source
        .parent()
        .map(|p| p.join("output"))
        .unwrap_or_else(|| PathBuf::from("output"));
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("document");
    let path = unique_path(dir.join(format!("{stem}.md")));
    fs::write(&path, markdown).map_err(|err| err.to_string())?;
    task.output_artifacts = Some(TaskOutputArtifacts {
        polished_markdown: Some(path.to_string_lossy().into_owned()),
        output_directory: dir.to_string_lossy().into_owned(),
        ..TaskOutputArtifacts::default()
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::asr::MockTranscriber;
    use tempfile::tempdir;

    #[test]
    fn exports_selected_subtitle_format_and_ass_colors() {
        let dir = tempdir().unwrap();
        let source = dir.path().join("input.srt");
        let srt = "1\n00:00:01,000 --> 00:00:02,000\nHello\n";
        fs::write(&source, srt).unwrap();
        for (format, expected) in [
            (SubtitleFormat::Srt, srt),
            (
                SubtitleFormat::Vtt,
                "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n",
            ),
            (SubtitleFormat::Txt, "Hello"),
        ] {
            let settings = AppSettings {
                output_format: format,
                original_subtitle_color: "#123456".into(),
                ..AppSettings::default()
            };
            let mut task = create_task_from_input(
                source.to_str().unwrap(),
                TaskKind::Subtitle,
                &settings,
                SubtitleProcessingMode::Translate,
                false,
                SubtitleBurnMode::Bilingual,
            )
            .unwrap();
            task.segments = segments_from_cues(&task.id, &parse_subtitle(srt, Some("srt")));
            task.segments[0].translated_text = Some("你好".into());
            regenerate_subtitles(&mut task).unwrap();
            let artifacts = task.output_artifacts.unwrap();
            let original = artifacts.original_subtitle.unwrap();
            assert_eq!(Path::new(&original).extension().unwrap(), format.extension());
            assert_eq!(fs::read_to_string(original).unwrap(), expected);
            assert!(
                fs::read_to_string(artifacts.translated_subtitle.unwrap())
                    .unwrap()
                    .contains("你好")
            );
            let ass = fs::read_to_string(artifacts.bilingual_ass.unwrap()).unwrap();
            assert!(ass.contains("&H00563412"));
            assert!(ass.contains("你好"));
        }
    }

    #[test]
    fn import_srt_extract_only() {
        let dir = tempdir().unwrap();
        let srt = dir.path().join("talk.srt");
        fs::write(
            &srt,
            "1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:02,500 --> 00:00:04,000\nWorld\n",
        )
        .unwrap();
        let mut settings = AppSettings::default();
        settings.mock_asr = true;
        settings.mock_llm = true;
        let mut task = create_task_from_input(
            srt.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Extract,
            true,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        assert!(!task.options.burn_subtitles);
        // Simulate retrying an imported task saved before this validation.
        task.options.burn_subtitles = true;
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(MockCompleter)),
            ffmpeg: None,
        };
        let abort = AbortFlag::new();
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        task = run_task(task, &runtime, &abort, &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        assert!(!task.options.burn_subtitles);
        assert!(
            task.output_artifacts
                .as_ref()
                .unwrap()
                .burned_video
                .is_none()
        );
        assert_eq!(task.segments.len(), 2);
        let original = task
            .output_artifacts
            .as_ref()
            .and_then(|a| a.original_subtitle.as_ref())
            .unwrap();
        let body = fs::read_to_string(original).unwrap();
        assert!(body.contains("Hello"));
        assert!(
            task.output_artifacts
                .as_ref()
                .unwrap()
                .translated_subtitle
                .is_none()
        );
    }

    #[test]
    fn mock_translate_path() {
        let dir = tempdir().unwrap();
        let srt = dir.path().join("talk.srt");
        fs::write(&srt, "1\n00:00:01,000 --> 00:00:02,000\nHello\n").unwrap();
        let mut settings = AppSettings::default();
        settings.mock_llm = true;
        let mut task = create_task_from_input(
            srt.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Translate,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(MockCompleter)),
            ffmpeg: None,
        };
        let abort = AbortFlag::new();
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        task = run_task(task, &runtime, &abort, &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        assert_eq!(
            task.segments[0].translated_text.as_deref(),
            Some("译：Hello")
        );
    }

    #[test]
    fn resume_skips_successful_asr() {
        let dir = tempdir().unwrap();
        let media = dir.path().join("clip.mp4");
        fs::write(&media, b"fake").unwrap();
        let mut settings = AppSettings::default();
        settings.mock_asr = true;
        let mut task = create_task_from_input(
            media.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Extract,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        task.segments = vec![crate::domain::model::Segment {
            id: format!("{}:seg-1", task.id),
            start: 0.0,
            end: 1.0,
            original_text: "cached".into(),
            polished_text: None,
            translated_text: None,
            translation_status: None,
            confidence: 1.0,
        }];
        let (size, mtime) = checkpoint::file_mtime_size(&task.video_file.path);
        let fp = checkpoint::asr_fingerprint(
            &task.options.asr_engine,
            &task.video_file.path,
            size,
            mtime,
        );
        let mut cp = PipelineCheckpoint::default();
        mark_asr(&mut cp, &task.id, &fp).unwrap();
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: None,
            ffmpeg: None,
        };
        let abort = AbortFlag::new();
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        task = run_task(task, &runtime, &abort, &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        assert_eq!(task.segments[0].original_text, "cached");
        assert!(task.logs.iter().any(|log| log.message.contains("跳过 ASR")));
    }

    #[test]
    fn retranslate_uses_glossary() {
        let dir = tempdir().unwrap();
        let srt = dir.path().join("talk.srt");
        fs::write(&srt, "1\n00:00:01,000 --> 00:00:02,000\nHello\n").unwrap();
        let mut settings = AppSettings::default();
        settings.glossary = vec![crate::domain::model::GlossaryEntry {
            source: "Hello".into(),
            target: "你好".into(),
        }];
        let mut task = create_task_from_input(
            srt.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Translate,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        task.segments = vec![crate::domain::model::Segment {
            id: "s1".into(),
            start: 0.0,
            end: 1.0,
            original_text: "Hello".into(),
            polished_text: None,
            translated_text: None,
            translation_status: None,
            confidence: 1.0,
        }];
        retranslate_segment(&mut task, "s1", &MockCompleter).unwrap();
        let text = task.segments[0].translated_text.clone().unwrap();
        assert!(text.contains("你好"), "{text}");
    }

    #[test]
    fn reuse_transcript_creates_new_task_without_asr() {
        let dir = tempdir().unwrap();
        let srt = dir.path().join("talk.srt");
        fs::write(&srt, "1\n00:00:01,000 --> 00:00:02,000\nHello\n").unwrap();
        let mut settings = AppSettings::default();
        settings.mock_asr = true;
        settings.mock_llm = true;
        settings.target_language = "ja".into();
        let mut source = create_task_from_input(
            srt.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Extract,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(MockCompleter)),
            ffmpeg: None,
        };
        let abort = AbortFlag::new();
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        source = run_task(source, &runtime, &abort, &mut hooks);
        assert_eq!(source.status, TaskStatus::Completed);
        source.segments[0].translated_text = Some("旧译文".into());

        let reused = create_reused_task(&source, TaskKind::Subtitle, &settings).unwrap();
        assert_ne!(reused.id, source.id);
        assert_eq!(reused.kind, TaskKind::Subtitle);
        assert_eq!(reused.target_language, "ja");
        assert_eq!(
            reused.segments[0].original_text,
            source.segments[0].original_text
        );
        assert!(reused.segments[0].translated_text.is_none());
        assert!(reused.segments[0].polished_text.is_none());

        let reused = run_task(reused, &runtime, &abort, &mut hooks);
        assert_eq!(reused.status, TaskStatus::Completed);
        assert!(
            reused
                .logs
                .iter()
                .any(|log| log.message.contains("跳过 ASR"))
        );
        assert_ne!(reused.segments[0].original_text, "[mock]");

        let empty = TranslationTask {
            segments: Vec::new(),
            ..source.clone()
        };
        assert_eq!(
            create_reused_task(&empty, TaskKind::Document, &settings).unwrap_err(),
            "任务尚无可复用的识别结果"
        );
    }
    #[test]
    fn runtime_does_not_require_asr_for_subtitle_import() {
        let settings = AppSettings {
            asr_engine: "funasr-nano".into(),
            ..AppSettings::default()
        };
        let runtime =
            Runtime::from_settings(&settings).expect("ASR should be initialized only when needed");
        let dir = tempdir().unwrap();
        let srt = dir.path().join("input.srt");
        fs::write(&srt, "1\n00:00:00,000 --> 00:00:01,000\nHello\n").unwrap();
        let task = create_task_from_input(
            srt.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Extract,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        let task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
    }

    #[test]
    fn split_services_send_requests_with_their_own_models_and_keys() {
        use std::{
            io::{BufRead, BufReader, Read, Write},
            net::TcpListener,
            time::Duration,
        };

        use super::super::{
            model::{ThinkingLevel, ThinkingProtocol},
            settings::{LlmServiceConfig, ModelRoute},
        };

        fn server(
            expected_model: &'static str,
            expected_key: &'static str,
            expected_effort: &'static str,
            answer: &'static str,
            requests: usize,
        ) -> (String, std::thread::JoinHandle<()>) {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let endpoint = format!("http://{}", listener.local_addr().unwrap());
            let thread = std::thread::spawn(move || {
                for _ in 0..requests {
                    let (mut socket, _) = listener.accept().unwrap();
                    socket
                        .set_read_timeout(Some(Duration::from_secs(5)))
                        .unwrap();
                    let mut reader = BufReader::new(&mut socket);
                    let mut line = String::new();
                    assert!(reader.read_line(&mut line).unwrap() > 0);
                    assert!(line.starts_with("POST /v1/chat/completions "));
                    let mut length = None;
                    let mut auth = None;
                    loop {
                        line.clear();
                        assert!(reader.read_line(&mut line).unwrap() > 0);
                        if line == "\r\n" {
                            break;
                        }
                        if let Some((name, value)) = line.split_once(':') {
                            match name.to_ascii_lowercase().as_str() {
                                "authorization" => auth = Some(value.trim().to_owned()),
                                "content-length" => length = Some(value.trim().parse().unwrap()),
                                _ => {}
                            }
                        }
                    }
                    assert_eq!(auth.unwrap(), format!("Bearer {expected_key}"));
                    let mut payload = vec![0; length.unwrap()];
                    reader.read_exact(&mut payload).unwrap();
                    let request: serde_json::Value = serde_json::from_slice(&payload).unwrap();
                    assert_eq!(request["model"], expected_model);
                    assert_eq!(request["reasoning_effort"], expected_effort);
                    let response = serde_json::json!({
                        "choices": [{ "message": { "content": answer }}]
                    })
                    .to_string();
                    write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response}", response.len()).unwrap();
                }
            });
            (endpoint, thread)
        }

        let (translate_url, translate_server) =
            server("subtitle-model", "translate-key", "none", "字幕译文", 1);
        let (polish_url, polish_server) = server("style-model", "polish-key", "low", "润色正文", 3);
        let mut settings = AppSettings {
            llm_base_url: translate_url,
            ..AppSettings::default()
        };
        settings.llm_services.push(LlmServiceConfig {
            id: "polish-service".into(),
            name: "润色服务".into(),
            llm_base_url: polish_url,
            translate_model: String::new(),
            polish_model: String::new(),
            translate_thinking: ModelThinking::default(),
            polish_thinking: ModelThinking::default(),
        });
        let route = |service_id: &str, model: &str, level| ModelRoute {
            service_id: service_id.into(),
            model: model.into(),
            thinking: ModelThinking {
                level,
                protocol: ThinkingProtocol::ReasoningEffort,
            },
        };
        settings.translate_route = Some(route("legacy", "subtitle-model", ThinkingLevel::Off));
        settings.polish_route = Some(route("polish-service", "style-model", ThinkingLevel::Low));

        let dir = tempdir().unwrap();
        let input = dir.path().join("input.srt");
        fs::write(&input, "1\n00:00:00,000 --> 00:00:01,000\nHello\n").unwrap();
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        for kind in [TaskKind::Subtitle, TaskKind::Document] {
            let task = create_task_from_input(
                input.to_str().unwrap(),
                kind,
                &settings,
                SubtitleProcessingMode::Translate,
                false,
                SubtitleBurnMode::Original,
            )
            .unwrap();
            let runtime = Runtime::for_task(&settings, &task, "translate-key", "polish-key");
            let task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
            assert_eq!(
                task.status,
                TaskStatus::Completed,
                "{:?}",
                task.error_message
            );
            if kind == TaskKind::Subtitle {
                assert_eq!(task.segments[0].polished_text.as_deref(), Some("润色正文"));
                assert_eq!(
                    task.segments[0].translated_text.as_deref(),
                    Some("润色正文")
                );
            } else {
                let path = task.output_artifacts.unwrap().polished_markdown.unwrap();
                assert!(fs::read_to_string(path).unwrap().contains("润色正文"));
            }
        }
        translate_server.join().unwrap();
        polish_server.join().unwrap();
    }

    struct RecordingCompleter(std::sync::Arc<std::sync::Mutex<Vec<(String, String)>>>);
    impl Completer for RecordingCompleter {
        fn complete(&self, _: &str, user: &str) -> Result<String, String> {
            Ok(format!("译：{user}"))
        }
        fn complete_with_model(&self, model: &str, _: &str, user: &str) -> Result<String, String> {
            self.0.lock().unwrap().push((model.into(), user.into()));
            Ok(format!("正文：{user}"))
        }
    }

    #[test]
    fn document_uses_polish_model_in_bounded_parts_with_source_links() {
        let dir = tempdir().unwrap();
        let input = dir.path().join("long.srt");
        fs::write(
            &input,
            format!("1\n00:00:03,500 --> 00:00:05,000\n{}\n", "文".repeat(3000)),
        )
        .unwrap();
        let settings = AppSettings {
            polish_model: "polisher".into(),
            ..AppSettings::default()
        };
        let task = create_task_from_input(
            input.to_str().unwrap(),
            TaskKind::Document,
            &settings,
            SubtitleProcessingMode::Extract,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        let calls = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(RecordingCompleter(calls.clone()))),
            ffmpeg: None,
        };
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        let task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        let calls = calls.lock().unwrap();
        assert!(calls.len() >= 3);
        assert!(
            calls
                .iter()
                .all(|(model, input)| model == "polisher" && input.chars().count() <= 1200)
        );
        let markdown =
            fs::read_to_string(task.output_artifacts.unwrap().polished_markdown.unwrap()).unwrap();
        assert!(markdown.contains("#t=3.500"));
    }

    #[test]
    fn document_resume_keeps_successful_parts() {
        use std::sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        };
        struct CancelAfterFirst {
            calls: Arc<AtomicUsize>,
            abort: Arc<AbortFlag>,
        }
        impl Completer for CancelAfterFirst {
            fn complete(&self, _: &str, input: &str) -> Result<String, String> {
                if self.calls.fetch_add(1, Ordering::SeqCst) == 0 {
                    self.abort.cancel();
                }
                Ok(input.into())
            }
        }
        let dir = tempdir().unwrap();
        let input = dir.path().join("resume-doc.srt");
        fs::write(
            &input,
            format!("1\n00:00:01,000 --> 00:00:05,000\n{}\n", "文".repeat(3000)),
        )
        .unwrap();
        let task = create_task_from_input(
            input.to_str().unwrap(),
            TaskKind::Document,
            &AppSettings::default(),
            SubtitleProcessingMode::Extract,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        let abort = Arc::new(AbortFlag::new());
        let calls = Arc::new(AtomicUsize::new(0));
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(CancelAfterFirst {
                calls: calls.clone(),
                abort: abort.clone(),
            })),
            ffmpeg: None,
        };
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        let task = run_task(task, &runtime, &abort, &mut hooks);
        assert_eq!(task.status, TaskStatus::Cancelled);
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        let task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        assert_eq!(
            calls.load(Ordering::SeqCst),
            3,
            "resume must not request the first part again"
        );
    }

    #[test]
    fn subtitle_polishing_preserves_source_and_resumes_at_unfinished_translation() {
        struct OwnedCompleter {
            calls: std::sync::Arc<std::sync::Mutex<Vec<String>>>,
            abort: std::sync::Arc<AbortFlag>,
        }
        impl Completer for OwnedCompleter {
            fn complete(&self, system: &str, user: &str) -> Result<String, String> {
                let (stage, output) = if system == polish_system() {
                    ("原文", format!("{user}."))
                } else if system.contains("只输出译文") {
                    ("翻译", format!("译：{user}"))
                } else {
                    if user.contains("First") {
                        self.abort.cancel();
                    }
                    ("译文", format!("顺：{user}"))
                };
                self.calls.lock().unwrap().push(format!("{stage} {user}"));
                Ok(output)
            }
        }
        let dir = tempdir().unwrap();
        let input = dir.path().join("stages.srt");
        fs::write(
            &input,
            "1\n00:00:00,000 --> 00:00:01,000\nFirst\n\n2\n00:00:01,000 --> 00:00:02,000\nSecond\n",
        )
        .unwrap();
        let task = create_task_from_input(
            input.to_str().unwrap(),
            TaskKind::Subtitle,
            &AppSettings::default(),
            SubtitleProcessingMode::Translate,
            false,
            SubtitleBurnMode::Original,
        )
        .unwrap();
        let abort = std::sync::Arc::new(AbortFlag::new());
        let calls = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(OwnedCompleter {
                calls: calls.clone(),
                abort: abort.clone(),
            })),
            ffmpeg: None,
        };
        let mut hooks = PipelineHooks {
            on_event: Box::new(|_| {}),
        };
        let mut task = run_task(task, &runtime, &abort, &mut hooks);
        assert_eq!(task.status, TaskStatus::Cancelled);
        assert_eq!(
            task.segments[0].translated_text.as_deref(),
            Some("译：First.")
        );
        task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert_eq!(
            task.status,
            TaskStatus::Completed,
            "{:?}",
            task.error_message
        );
        assert_eq!(task.segments[0].original_text, "First");
        let artifacts = task.output_artifacts.as_ref().unwrap();
        let exported = fs::read_to_string(artifacts.bilingual_subtitle.as_ref().unwrap()).unwrap();
        assert!(exported.contains("First\n顺：译：First."));
        let task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        assert_eq!(
            calls.lock().unwrap().as_slice(),
            [
                "原文 First",
                "原文 Second",
                "翻译 First.",
                "翻译 Second.",
                "译文 译：First.",
                "译文 译：Second."
            ],
        );
    }

    #[test]
    fn resume_repairs_checkpoint_when_translated_segments_were_not_persisted() {
        let dir = tempdir().unwrap();
        let input = dir.path().join("crash.srt");
        fs::write(&input, "1\n00:00:00,000 --> 00:00:01,000\nHello\n").unwrap();
        let settings = AppSettings {
            polish_transcript: false,
            ..AppSettings::default()
        };
        let task = create_task_from_input(
            input.to_str().unwrap(),
            TaskKind::Subtitle,
            &settings,
            SubtitleProcessingMode::Translate,
            false,
            SubtitleBurnMode::Bilingual,
        )
        .unwrap();
        let runtime = Runtime {
            transcriber: Box::new(MockTranscriber),
            completer: Some(Box::new(MockCompleter)),
            ffmpeg: None,
        };
        let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let captured = events.clone();
        let mut hooks = PipelineHooks {
            on_event: Box::new(move |event| {
                captured.lock().unwrap().push(event.task);
            }),
        };
        let mut task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert!(
            events
                .lock()
                .unwrap()
                .iter()
                .any(|event| event.status == TaskStatus::Translating
                    && event.segments[0].translated_text.is_some())
        );
        task.segments[0].translated_text = None;
        task = run_task(task, &runtime, &AbortFlag::new(), &mut hooks);
        assert_eq!(task.status, TaskStatus::Completed);
        assert_eq!(
            task.segments[0].translated_text.as_deref(),
            Some("译：Hello")
        );
    }
}
