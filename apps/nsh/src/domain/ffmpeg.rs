use std::{
    fs,
    path::{Path, PathBuf},
};

use serde_json::Value;

use super::command::{resolve_command, resolve_command_all, run_capture, run_capture_cancellable};

#[derive(Debug, Clone, PartialEq)]
pub struct MediaInfo {
    pub duration: f64,
    pub format: String,
    pub width: u32,
    pub height: u32,
    pub has_audio: bool,
}

#[derive(Debug, Clone)]
pub struct Ffmpeg {
    pub ffmpeg: PathBuf,
    pub ffprobe: PathBuf,
}

impl Ffmpeg {
    pub fn discover() -> Result<Self, String> {
        let candidates = resolve_command_all("ffmpeg");
        let ffmpeg = select_ffmpeg(&candidates, supports_subtitles_filter)
            .ok_or_else(|| "未找到 ffmpeg".to_string())?;
        let sibling_probe = ffmpeg
            .parent()
            .map(|dir| {
                dir.join(if cfg!(windows) {
                    "ffprobe.exe"
                } else {
                    "ffprobe"
                })
            })
            .filter(|path| path.is_file());
        let ffprobe = sibling_probe
            .or_else(|| resolve_command("ffprobe"))
            .ok_or_else(|| "未找到 ffprobe".to_string())?;
        Ok(Self { ffmpeg, ffprobe })
    }

    pub fn probe(&self, path: &Path) -> Result<MediaInfo, String> {
        self.probe_with_cancel(path, &|| false)
    }

    pub fn probe_with_cancel(
        &self,
        path: &Path,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<MediaInfo, String> {
        let path_str = path.to_string_lossy();
        let (code, stdout, stderr) = run_capture_cancellable(
            &self.ffprobe,
            &[
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                path_str.as_ref(),
            ],
            cancelled,
        )?;
        if code != 0 {
            return Err(format!("ffprobe 失败 (exit {code}): {stderr}"));
        }
        let json: Value = serde_json::from_str(&stdout)
            .map_err(|err| format!("解析 ffprobe JSON 失败: {err}"))?;
        let duration = json
            .pointer("/format/duration")
            .and_then(Value::as_str)
            .and_then(|s| s.parse().ok())
            .or_else(|| json.pointer("/format/duration").and_then(Value::as_f64))
            .unwrap_or(0.0);
        let format = json
            .pointer("/format/format_name")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string();
        let mut width = 0;
        let mut height = 0;
        let mut has_audio = false;
        if let Some(streams) = json.get("streams").and_then(Value::as_array) {
            for stream in streams {
                match stream.get("codec_type").and_then(Value::as_str) {
                    Some("audio") => has_audio = true,
                    Some("video") => {
                        width = stream.get("width").and_then(Value::as_u64).unwrap_or(0) as u32;
                        height = stream.get("height").and_then(Value::as_u64).unwrap_or(0) as u32;
                    }
                    _ => {}
                }
            }
        }
        Ok(MediaInfo {
            duration,
            format,
            width,
            height,
            has_audio,
        })
    }

    pub fn extract_audio(&self, video: &Path, output: &Path) -> Result<PathBuf, String> {
        self.extract_audio_with_cancel(video, output, &|| false)
    }

    pub fn extract_audio_with_cancel(
        &self,
        video: &Path,
        output: &Path,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<PathBuf, String> {
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let video_s = video.to_string_lossy();
        let output_s = output.to_string_lossy();
        let (code, _, stderr) = run_capture_cancellable(
            &self.ffmpeg,
            &[
                "-hide_banner",
                "-i",
                video_s.as_ref(),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-y",
                output_s.as_ref(),
            ],
            cancelled,
        )?;
        if code != 0 {
            if stderr.contains("does not contain any stream") || stderr.contains("Stream map") {
                return Err("源文件没有音轨，无法识别。请改用导入字幕。".into());
            }
            return Err(format!("提取音频失败 (exit {code}): {stderr}"));
        }
        let meta = fs::metadata(output).map_err(|err| err.to_string())?;
        if meta.len() == 0 {
            return Err("音频文件为空".into());
        }
        Ok(output.to_path_buf())
    }

    pub fn extract_clip(
        &self,
        input: &Path,
        start: f64,
        duration: f64,
        output: &Path,
    ) -> Result<PathBuf, String> {
        self.extract_clip_with_cancel(input, start, duration, output, &|| false)
    }

    pub fn extract_clip_with_cancel(
        &self,
        input: &Path,
        start: f64,
        duration: f64,
        output: &Path,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<PathBuf, String> {
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let input_s = input.to_string_lossy();
        let output_s = output.to_string_lossy();
        let start_s = format!("{start:.3}");
        let dur_s = format!("{duration:.3}");
        let (code, _, stderr) = run_capture_cancellable(
            &self.ffmpeg,
            &[
                "-hide_banner",
                "-ss",
                &start_s,
                "-t",
                &dur_s,
                "-i",
                input_s.as_ref(),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                "-y",
                output_s.as_ref(),
            ],
            cancelled,
        )?;
        if code != 0 {
            return Err(format!("切分音频失败: {stderr}"));
        }
        Ok(output.to_path_buf())
    }

    pub fn burn_subtitles(
        &self,
        video: &Path,
        subtitle: &Path,
        output: &Path,
    ) -> Result<PathBuf, String> {
        self.burn_subtitles_with_cancel(video, subtitle, output, &|| false)
    }

    pub fn burn_subtitles_with_cancel(
        &self,
        video: &Path,
        subtitle: &Path,
        output: &Path,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<PathBuf, String> {
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let video_s = video.to_string_lossy();
        let output_s = output.to_string_lossy();
        let sub = escape_filter_path(subtitle);
        let filter = format!("subtitles=filename='{sub}'");
        let (code, _, stderr) = run_capture_cancellable(
            &self.ffmpeg,
            &[
                "-hide_banner",
                "-i",
                video_s.as_ref(),
                "-vf",
                &filter,
                "-c:a",
                "copy",
                "-y",
                output_s.as_ref(),
            ],
            cancelled,
        )?;
        if code != 0 {
            if stderr.contains("No such filter: 'subtitles'") {
                return Err(format!(
                    "当前 FFmpeg（{}）未包含 subtitles/libass 滤镜，无法烧录硬字幕。macOS 请安装 ffmpeg-full（brew install ffmpeg-full）后重试。\n{stderr}",
                    self.ffmpeg.display()
                ));
            }
            return Err(format!("烧录字幕失败 (exit {code}): {stderr}"));
        }
        Ok(output.to_path_buf())
    }
}

fn select_ffmpeg(candidates: &[PathBuf], has_subtitles: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    candidates
        .iter()
        .find(|path| has_subtitles(path))
        .or_else(|| candidates.first())
        .cloned()
}

fn supports_subtitles_filter(ffmpeg: &Path) -> bool {
    run_capture(ffmpeg, &["-hide_banner", "-filters"])
        .map(|(code, stdout, stderr)| {
            code == 0
                && (stdout.lines().any(line_has_subtitles_filter)
                    || stderr.lines().any(line_has_subtitles_filter))
        })
        .unwrap_or(false)
}

fn line_has_subtitles_filter(line: &str) -> bool {
    line.split_whitespace().nth(1) == Some("subtitles")
}

fn escape_filter_path(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "\\\\")
        .replace(':', "\\:")
        .replace('\'', "'\\\\\\''")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_filter_path_handles_spaces_colons_quotes_and_brackets() {
        let escaped = escape_filter_path(Path::new("/Users/cl/Movies/AI 视频/a:b'c[1].srt"));
        assert_eq!(
            escaped,
            "/Users/cl/Movies/AI 视频/a\\:b'\\\\\\''c\\[1\\].srt"
        );
    }

    #[test]
    fn select_ffmpeg_prefers_binary_with_subtitles_filter() {
        let basic = PathBuf::from("/opt/homebrew/bin/ffmpeg");
        let full = PathBuf::from("/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg");
        let picked = select_ffmpeg(&[basic.clone(), full.clone()], |path| path == full);
        assert_eq!(picked, Some(full));
        let fallback = select_ffmpeg(&[basic.clone()], |_| false);
        assert_eq!(fallback, Some(basic));
    }

    #[test]
    fn line_has_subtitles_filter_matches_ffmpeg_filter_output() {
        assert!(line_has_subtitles_filter(
            " .. subtitles         V->V       Render text subtitles onto input video using the libass library."
        ));
        assert!(!line_has_subtitles_filter(
            " .. drawtext          V->V       Draw text on top of video frames."
        ));
    }
}
