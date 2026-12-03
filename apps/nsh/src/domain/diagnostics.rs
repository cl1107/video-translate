//! 开发者模式的任务诊断日志。每条记录是一行 JSON，不含密钥或原文。

use std::{
    cell::RefCell,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
};

use chrono::Utc;
use serde_json::{Value, json};

use super::paths;

struct Context {
    path: Option<PathBuf>,
    error: Option<String>,
}

thread_local! {
    static CONTEXT: RefCell<Option<Context>> = const { RefCell::new(None) };
}

/// 在当前线程为一次任务运行建立诊断上下文。未开启时只执行闭包。
pub fn with_task<T>(id: &str, enabled: bool, body: impl FnOnce() -> T) -> T {
    if !enabled {
        return body();
    }
    let (path, error) = match log_path(id) {
        Ok(path) => match fs::create_dir_all(path.parent().unwrap_or(Path::new("."))) {
            Ok(()) => (Some(path), None),
            Err(err) => (None, Some(format!("无法创建诊断目录：{err}"))),
        },
        Err(err) => (None, Some(err)),
    };
    CONTEXT.with(|slot| {
        let previous = slot.replace(Some(Context { path, error }));
        let result = body();
        *slot.borrow_mut() = previous;
        result
    })
}

pub fn active() -> bool {
    CONTEXT.with(|slot| slot.borrow().as_ref().is_some_and(|ctx| ctx.path.is_some()))
}

pub fn record(event: &str, fields: Value) {
    CONTEXT.with(|slot| {
        let mut guard = slot.borrow_mut();
        let Some(ctx) = guard.as_mut() else {
            return;
        };
        let Some(path) = ctx.path.clone() else {
            return;
        };
        if let Err(err) = append_event(&path, event, &fields) {
            if ctx.error.is_none() {
                ctx.error = Some(err);
            }
        }
    });
}

pub fn take_error() -> Option<String> {
    CONTEXT.with(|slot| slot.borrow_mut().as_mut().and_then(|ctx| ctx.error.take()))
}

pub fn path(id: &str) -> Result<PathBuf, String> {
    log_path(id)
}

pub fn read(id: &str) -> Result<String, String> {
    let path = log_path(id)?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(text),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Err("该任务没有诊断日志".into()),
        Err(err) => Err(err.to_string()),
    }
}

pub fn remove(id: &str) -> Result<(), String> {
    let path = log_path(id)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

fn log_path(id: &str) -> Result<PathBuf, String> {
    if id.is_empty()
        || id.contains(['/', '\\'])
        || id.contains("..")
        || !id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("任务标识无效，无法定位诊断日志".into());
    }
    Ok(paths::data_dir()
        .join("diagnostics")
        .join(format!("{id}.jsonl")))
}

fn append_event(path: &Path, event: &str, fields: &Value) -> Result<(), String> {
    let mut record = json!({
        "t": Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        "event": event,
    });
    if let (Some(object), Some(extra)) = (record.as_object_mut(), fields.as_object()) {
        for (key, value) in extra {
            object.insert(key.clone(), value.clone());
        }
    } else if !fields.is_null() {
        record["data"] = fields.clone();
    }
    let mut line = serde_json::to_string(&record).map_err(|err| err.to_string())?;
    line.push('\n');
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|err| format!("无法写入诊断日志：{err}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = file.set_permissions(fs::Permissions::from_mode(0o600));
    }
    file.write_all(line.as_bytes())
        .map_err(|err| format!("无法写入诊断日志：{err}"))
}
