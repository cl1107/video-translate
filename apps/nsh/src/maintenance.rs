//! 软件更新检查与任务临时文件管理。

use std::{
    collections::HashSet,
    fs,
    io::{self, ErrorKind},
    path::{Path, PathBuf},
    time::Duration,
};

use nsh_core::prelude::JsObject;
use semver::Version;
use serde::Deserialize;

use crate::domain::{db::Database, model::TaskStatus, paths};

const RELEASE_REPOSITORY: &str = "cl1107/video-translate";

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
}

#[derive(JsObject)]
pub struct AppUpdate {
    /// 最新正式版版本号。
    pub version: String,
    /// 对应的 GitHub 发布页。
    pub url: String,
}

pub fn check_update() -> Result<Option<AppUpdate>, String> {
    let url = format!("https://api.github.com/repos/{RELEASE_REPOSITORY}/releases/latest");
    let release: GitHubRelease = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(10))
        .build()
        .get(&url)
        .set("User-Agent", "video-translate")
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|err| err.to_string())?
        .into_json()
        .map_err(|err| format!("读取版本信息失败：{err}"))?;
    let version = Version::parse(
        release
            .tag_name
            .strip_prefix('v')
            .unwrap_or(&release.tag_name),
    )
    .map_err(|err| format!("无效的发布版本号：{err}"))?;
    let current = Version::parse(env!("CARGO_PKG_VERSION")).map_err(|err| err.to_string())?;
    Ok((version > current).then(|| AppUpdate {
        version: version.to_string(),
        url: format!(
            "https://github.com/{RELEASE_REPOSITORY}/releases/tag/{}",
            release.tag_name
        ),
    }))
}

#[derive(Default, JsObject)]
pub struct TemporaryCache {
    /// 任务临时文件目录。
    pub path: String,
    /// 可清理或已清理的文件数。
    pub files: u64,
    /// 可清理或已释放的字节数。
    pub bytes: u64,
    /// 临时文件目录是否存在。
    pub exists: bool,
}

fn metadata(path: &Path) -> io::Result<Option<fs::Metadata>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) => Ok(Some(metadata)),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err),
    }
}

fn cache_entries(root: &Path, retained: &HashSet<String>) -> io::Result<Vec<PathBuf>> {
    let mut entries = Vec::new();
    for task in fs::read_dir(root)? {
        let task = task?;
        let name = task.file_name();
        let Some(id) = name.to_str() else { continue };
        if retained.contains(id)
            || uuid::Uuid::parse_str(id).is_err()
            || !task.file_type()?.is_dir()
        {
            continue;
        }
        for entry in fs::read_dir(task.path())? {
            let entry = entry?;
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            let audio_chunk = name
                .strip_prefix("chunk-")
                .and_then(|name| name.strip_suffix(".wav"))
                .is_some_and(|index| {
                    !index.is_empty() && index.bytes().all(|b| b.is_ascii_digit())
                });
            if audio_chunk || matches!(name, "audio.wav" | "audio.source" | "asr-chunks") {
                entries.push(entry.path());
            }
        }
    }
    Ok(entries)
}

fn visit_entry(path: &Path, clear: bool, cache: &mut TemporaryCache) -> io::Result<()> {
    let Some(metadata) = metadata(path)? else {
        return Ok(());
    };
    if metadata.is_dir() {
        for entry in fs::read_dir(path)? {
            visit_entry(&entry?.path(), clear, cache)?;
        }
        if clear {
            fs::remove_dir(path)?;
        }
    } else if metadata.is_file() {
        if clear {
            fs::remove_file(path)?;
        }
        cache.files += 1;
        cache.bytes += metadata.len();
    } else if clear && metadata.is_symlink() {
        fs::remove_file(path)?;
    }
    Ok(())
}

pub fn temporary_cache(
    mut retained: HashSet<String>,
    clear: bool,
) -> Result<TemporaryCache, String> {
    let root = paths::work_dir("").to_path_buf();
    let mut cache = TemporaryCache {
        path: root.to_string_lossy().into_owned(),
        ..TemporaryCache::default()
    };
    let Some(root_metadata) = metadata(&root).map_err(|err| err.to_string())? else {
        return Ok(cache);
    };
    if !root_metadata.is_dir() {
        return Err("临时缓存路径不是目录".into());
    }
    cache.exists = true;
    let db = Database::open_default()?;
    for task in db.load_all()? {
        if !matches!(task.status, TaskStatus::Completed | TaskStatus::Cancelled) {
            retained.insert(task.id);
        }
    }
    for path in cache_entries(&root, &retained).map_err(|err| err.to_string())? {
        visit_entry(&path, clear, &mut cache)
            .map_err(|err| format!("{}：{err}", path.display()))?;
    }
    Ok(cache)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clears_only_inactive_tasks_audio_and_recognition_chunks() {
        let root = tempfile::tempdir().unwrap();
        let active = uuid::Uuid::new_v4().to_string();
        let finished = uuid::Uuid::new_v4().to_string();
        let active_dir = root.path().join(&active);
        let finished_dir = root.path().join(finished);
        fs::create_dir(&active_dir).unwrap();
        fs::create_dir_all(finished_dir.join("asr-chunks")).unwrap();
        fs::write(active_dir.join("audio.wav"), b"active").unwrap();
        fs::write(finished_dir.join("audio.wav"), b"audio").unwrap();
        fs::write(finished_dir.join("chunk-0.wav"), b"clip").unwrap();
        fs::write(finished_dir.join("asr-chunks/part.wav"), b"chunk").unwrap();
        fs::write(finished_dir.join("checkpoint.json"), b"checkpoint").unwrap();

        let entries = cache_entries(root.path(), &HashSet::from([active])).unwrap();
        let mut measured = TemporaryCache::default();
        let mut cleared = TemporaryCache::default();
        for path in &entries {
            visit_entry(path, false, &mut measured).unwrap();
        }
        assert_eq!((measured.files, measured.bytes), (3, 14));
        assert!(finished_dir.join("audio.wav").exists());
        for path in &entries {
            visit_entry(path, true, &mut cleared).unwrap();
        }
        assert_eq!((cleared.files, cleared.bytes), (3, 14));
        assert!(!finished_dir.join("audio.wav").exists());
        assert!(!finished_dir.join("chunk-0.wav").exists());
        assert!(!finished_dir.join("asr-chunks").exists());
        assert!(active_dir.join("audio.wav").exists());
        assert!(finished_dir.join("checkpoint.json").exists());
    }
}
