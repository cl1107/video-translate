use std::{
    cell::RefCell,
    collections::HashMap,
    env,
    path::{Path, PathBuf},
    process::Command,
    time::{Duration, Instant},
};

use serde_json::json;

use super::diagnostics;

pub fn common_bin_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
            let local = PathBuf::from(local_app_data);
            dirs.push(local.join("Microsoft/WinGet/Links"));
            dirs.push(local.join("Microsoft/WinGet/Packages"));
        }
        if let Some(home) = dirs::home_dir() {
            dirs.push(home.join("scoop/shims"));
            dirs.push(home.join(".local/bin"));
        }
        dirs.extend([
            PathBuf::from(r"C:\ffmpeg\bin"),
            PathBuf::from(r"C:\Program Files\ffmpeg\bin"),
            PathBuf::from(r"C:\ProgramData\chocolatey\bin"),
            PathBuf::from(r"C:\Program Files\nodejs"),
        ]);
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(prefix) = env::var("HOMEBREW_PREFIX") {
            let prefix = PathBuf::from(prefix);
            dirs.push(prefix.join("opt/ffmpeg-full/bin"));
            dirs.push(prefix.join("bin"));
        }
        dirs.extend([
            PathBuf::from("/opt/homebrew/opt/ffmpeg-full/bin"),
            PathBuf::from("/opt/homebrew/bin"),
            PathBuf::from("/usr/local/opt/ffmpeg-full/bin"),
            PathBuf::from("/usr/local/bin"),
            PathBuf::from("/usr/bin"),
        ]);
        if let Some(home) = dirs::home_dir() {
            dirs.push(home.join(".local/bin"));
        }
    }
    dirs
}

pub fn resolve_command(name: &str) -> Option<PathBuf> {
    resolve_command_all(name).into_iter().next()
}

pub fn resolve_command_all(name: &str) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut push_unique = |candidate: PathBuf| {
        if is_executable(&candidate) && !found.contains(&candidate) {
            found.push(candidate);
        }
    };
    if let Ok(explicit) = env::var(format!("{}_PATH", name.to_ascii_uppercase())) {
        push_unique(PathBuf::from(explicit));
    }
    if name.contains(std::path::MAIN_SEPARATOR) {
        push_unique(PathBuf::from(name));
        return found;
    }
    if let Ok(path_var) = env::var("PATH") {
        for dir in env::split_paths(&path_var) {
            push_unique(dir.join(command_file(name)));
        }
    }
    // Finder 启动的应用 PATH 通常没有 Homebrew / ~/.local/bin。
    for dir in common_bin_dirs() {
        push_unique(dir.join(command_file(name)));
    }
    found
}

fn command_file(name: &str) -> String {
    if cfg!(windows) && !name.ends_with(".exe") {
        format!("{name}.exe")
    } else {
        name.to_string()
    }
}

fn is_executable(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        path.metadata()
            .is_ok_and(|m| m.permissions().mode() & 0o111 != 0)
    }
    #[cfg(not(unix))]
    {
        true
    }
}

pub fn run_capture(program: &Path, args: &[&str]) -> Result<(i32, String, String), String> {
    run_capture_cancellable(program, args, &|| false)
}

pub fn run_capture_cancellable(
    program: &Path,
    args: &[&str],
    cancelled: &dyn Fn() -> bool,
) -> Result<(i32, String, String), String> {
    if !diagnostics::active() {
        return capture(program, args, cancelled);
    }
    let tool = known_tool(program);
    let mut start = json!({ "tool": tool });
    if !cancelled() {
        if let Some(version) = tool_version(program, tool, cancelled) {
            start["version"] = json!(version);
        }
    }
    diagnostics::record("command.started", start);
    let started = Instant::now();
    let result = capture(program, args, cancelled);
    let mut end = json!({ "tool": tool, "duration_ms": started.elapsed().as_millis() });
    match &result {
        Ok((code, stdout, stderr)) => {
            end["exit_code"] = json!(code);
            end["stdout_bytes"] = json!(stdout.len());
            end["stderr_bytes"] = json!(stderr.len());
            end["outcome"] = json!(if *code == 0 { "ok" } else { "failed" });
            if *code != 0 {
                end["stderr_summary"] = json!(stderr_summary(stderr));
            }
        }
        Err(message) => {
            end["outcome"] = json!(if message == "操作已取消" {
                "cancelled"
            } else {
                "failed"
            });
            end["error_kind"] = json!(if message.starts_with("无法启动 ") {
                "process_spawn"
            } else if message == "操作已取消" {
                "cancelled"
            } else {
                "process_io"
            });
        }
    }
    diagnostics::record("command.finished", end);
    result
}

fn known_tool(program: &Path) -> &'static str {
    match program.file_stem().and_then(|name| name.to_str()) {
        Some("ffmpeg") => "ffmpeg",
        Some("ffprobe") => "ffprobe",
        Some("yt-dlp") => "yt-dlp",
        Some("node") => "node",
        Some("tar") => "tar",
        Some("ego-browser") => "ego-browser",
        Some("sherpa-onnx" | "sherpa-onnx-offline" | "sherpa-onnx-offline-sense-voice") => {
            "sherpa-onnx"
        }
        _ => "external",
    }
}

thread_local! {
    static VERSIONS: RefCell<HashMap<PathBuf, Option<String>>> = RefCell::default();
}

fn tool_version(program: &Path, tool: &str, cancelled: &dyn Fn() -> bool) -> Option<String> {
    let flag = match tool {
        "ffmpeg" | "ffprobe" => "-version",
        "yt-dlp" | "node" | "tar" | "ego-browser" | "sherpa-onnx" => "--version",
        _ => return None,
    };
    VERSIONS.with_borrow_mut(|versions| {
        versions
            .entry(program.to_owned())
            .or_insert_with(|| {
                let started = Instant::now();
                let (code, stdout, stderr) = capture(program, &[flag], &|| {
                    cancelled() || started.elapsed() >= Duration::from_secs(2)
                })
                .ok()?;
                if code != 0 {
                    return None;
                }
                [stdout.as_str(), stderr.as_str()]
                    .into_iter()
                    .filter_map(|text| text.lines().next())
                    .flat_map(str::split_whitespace)
                    .map(|token| token.trim_start_matches('v'))
                    .find(|token| {
                        token.len() <= 32
                            && token.contains('.')
                            && token.split('.').all(|part| {
                                !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit())
                            })
                    })
                    .map(str::to_owned)
            })
            .clone()
    })
}

fn stderr_summary(stderr: &str) -> &'static str {
    // 工具常把路径、签名 URL 或字幕文本写入 stderr，只导出已知错误类别。
    let lower = stderr.to_ascii_lowercase();
    for (needle, summary) in [
        ("permission denied", "权限不足"),
        ("operation not permitted", "操作受限"),
        ("no space left", "磁盘空间不足"),
        ("no such file or directory", "文件不存在"),
        ("no such filter", "滤镜不可用"),
        ("unknown encoder", "编码器不可用"),
        ("invalid data found", "媒体数据无效"),
        ("does not contain any stream", "缺少媒体流"),
        ("matches no streams", "找不到指定的媒体流"),
        ("http error 403", "HTTP 403"),
        ("http error 429", "HTTP 429"),
        ("sign in", "需要登录验证"),
        ("timed out", "连接超时"),
        ("connection refused", "连接被拒绝"),
        ("out of memory", "内存不足"),
    ] {
        if lower.contains(needle) {
            return summary;
        }
    }
    if stderr.trim().is_empty() {
        "无错误输出"
    } else {
        "未识别的工具错误"
    }
}

fn capture(
    program: &Path,
    args: &[&str],
    cancelled: &dyn Fn() -> bool,
) -> Result<(i32, String, String), String> {
    use std::{io::Read, process::Stdio, thread};
    if cancelled() {
        return Err("操作已取消".into());
    }
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .spawn()
        .map_err(|err| format!("无法启动 {}: {err}", program.display()))?;
    let mut stdout = child.stdout.take().expect("piped stdout");
    let mut stderr = child.stderr.take().expect("piped stderr");
    let out = thread::spawn(move || {
        let mut bytes = Vec::new();
        stdout.read_to_end(&mut bytes).map(|_| bytes)
    });
    let err = thread::spawn(move || {
        let mut bytes = Vec::new();
        stderr.read_to_end(&mut bytes).map(|_| bytes)
    });
    let result = loop {
        if cancelled() {
            #[cfg(unix)]
            unsafe {
                unsafe extern "C" {
                    fn kill(pid: i32, signal: i32) -> i32;
                }
                kill(-(child.id() as i32), 9);
            }
            #[cfg(windows)]
            {
                let _ = Command::new("taskkill")
                    .args(["/F", "/T", "/PID", &child.id().to_string()])
                    .output();
            }
            let _ = child.kill();
            let _ = child.wait();
            break Err("操作已取消".to_string());
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status.code().unwrap_or(-1)),
            Ok(None) => thread::sleep(Duration::from_millis(30)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                break Err(error.to_string());
            }
        }
    };
    let stdout = out
        .join()
        .map_err(|_| "读取进程输出失败".to_string())?
        .map_err(|e| e.to_string())?;
    let stderr = err
        .join()
        .map_err(|_| "读取进程错误输出失败".to_string())?
        .map_err(|e| e.to_string())?;
    let code = result?;
    Ok((
        code,
        String::from_utf8_lossy(&stdout).into_owned(),
        String::from_utf8_lossy(&stderr).into_owned(),
    ))
}

pub fn first_version_line(text: &str) -> Option<String> {
    text.lines().next().map(|line| line.trim().to_string())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    #[test]
    fn captured_commands_have_no_terminal_input() {
        let (code, _, stderr) = run_capture(
            Path::new("/bin/sh"),
            &["-c", "test /dev/fd/0 -ef /dev/null"],
        )
        .unwrap();
        assert_eq!(code, 0, "{stderr}");
    }

    #[test]
    fn cancellation_stops_running_process_and_children() {
        let started = std::time::Instant::now();
        let result =
            run_capture_cancellable(Path::new("/bin/sh"), &["-c", "sleep 30 & wait"], &|| {
                started.elapsed() > std::time::Duration::from_millis(100)
            });
        assert_eq!(result.unwrap_err(), "操作已取消");
        assert!(started.elapsed() < std::time::Duration::from_secs(3));
    }
}
