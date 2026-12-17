//! Local revision snapshots for macros / clickers (max N per item).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::clicker_presets::{load_preset, presets_dir, save_preset_with_trigger};
use crate::macro_library::{load_macro, macro_path, save_macro};
use crate::library_index::LibraryKind;

const MAX_REVISIONS: usize = 10;

#[derive(Debug, Error)]
pub enum RevisionError {
    #[error("{0}")]
    Message(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionMeta {
    pub id: String,
    pub saved_at: u64,
    pub bytes: u64,
}

fn sanitize_stem(id: &str) -> String {
    let mut out = String::with_capacity(id.len());
    for ch in id.chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
            out.push(ch);
        } else {
            out.push('_');
        }
    }
    if out.is_empty() {
        "item".into()
    } else {
        out
    }
}

fn kind_dir(kind: LibraryKind) -> &'static str {
    match kind {
        LibraryKind::Macro => "macros",
        LibraryKind::Clicker => "clickers",
    }
}

fn revisions_dir(config_dir: &Path, kind: LibraryKind, id: &str) -> PathBuf {
    config_dir
        .join("revisions")
        .join(kind_dir(kind))
        .join(sanitize_stem(id))
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn on_disk_item_path(config_dir: &Path, kind: LibraryKind, id: &str) -> Option<PathBuf> {
    match kind {
        LibraryKind::Macro => macro_path(config_dir, id).ok(),
        LibraryKind::Clicker => {
            let stem = sanitize_stem(id);
            Some(presets_dir(config_dir).join(format!("{stem}.json")))
        }
    }
}

/// Snapshot current on-disk item before overwrite (no-op if missing).
/// Copies raw file bytes — avoids load + re-serialize on every autosave.
pub fn snapshot_before_save(
    config_dir: &Path,
    kind: LibraryKind,
    id: &str,
) -> Result<Option<RevisionMeta>, RevisionError> {
    let Some(src) = on_disk_item_path(config_dir, kind, id) else {
        return Ok(None);
    };
    if !src.is_file() {
        return Ok(None);
    }
    let meta = fs::metadata(&src)?;
    let bytes = meta.len();
    if bytes == 0 {
        return Ok(None);
    }

    let dir = revisions_dir(config_dir, kind, id);
    fs::create_dir_all(&dir)?;
    let ts = now_ms();
    let rev_id = format!("{ts}");
    let dest = dir.join(format!("{rev_id}.json"));
    fs::copy(&src, &dest)?;

    prune_old(config_dir, kind, id)?;

    Ok(Some(RevisionMeta {
        id: rev_id,
        saved_at: ts,
        bytes,
    }))
}

fn prune_old(config_dir: &Path, kind: LibraryKind, id: &str) -> Result<(), RevisionError> {
    let mut list = list_revisions(config_dir, kind, id)?;
    if list.len() <= MAX_REVISIONS {
        return Ok(());
    }
    list.sort_by(|a, b| b.saved_at.cmp(&a.saved_at));
    let dir = revisions_dir(config_dir, kind, id);
    for old in list.into_iter().skip(MAX_REVISIONS) {
        let _ = fs::remove_file(dir.join(format!("{}.json", old.id)));
    }
    Ok(())
}

pub fn list_revisions(
    config_dir: &Path,
    kind: LibraryKind,
    id: &str,
) -> Result<Vec<RevisionMeta>, RevisionError> {
    let dir = revisions_dir(config_dir, kind, id);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let saved_at = stem.parse::<u64>().unwrap_or(0);
        let bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        out.push(RevisionMeta {
            id: stem.to_string(),
            saved_at,
            bytes,
        });
    }
    out.sort_by(|a, b| b.saved_at.cmp(&a.saved_at));
    Ok(out)
}

/// Read a revision snapshot as JSON (no engine side effects).
pub fn read_revision(
    config_dir: &Path,
    kind: LibraryKind,
    id: &str,
    revision_id: &str,
) -> Result<serde_json::Value, RevisionError> {
    let path = revisions_dir(config_dir, kind, id).join(format!("{revision_id}.json"));
    if !path.is_file() {
        return Err(RevisionError::Message(format!(
            "revision not found: {revision_id}"
        )));
    }
    let raw = fs::read_to_string(&path)?;
    let value: serde_json::Value = serde_json::from_str(&raw)?;
    Ok(value)
}

/// Read the current on-disk item as JSON (no engine side effects).
pub fn read_current(
    config_dir: &Path,
    kind: LibraryKind,
    id: &str,
) -> Result<serde_json::Value, RevisionError> {
    let buf = match kind {
        LibraryKind::Macro => {
            let doc = load_macro(config_dir, id)
                .map_err(|e| RevisionError::Message(e.to_string()))?;
            serde_json::to_value(&doc)?
        }
        LibraryKind::Clicker => {
            let preset = load_preset(config_dir, id)
                .map_err(|e| RevisionError::Message(e.to_string()))?;
            serde_json::to_value(&preset)?
        }
    };
    Ok(buf)
}

pub fn restore_revision(
    config_dir: &Path,
    kind: LibraryKind,
    id: &str,
    revision_id: &str,
) -> Result<(), RevisionError> {
    let path = revisions_dir(config_dir, kind, id).join(format!("{revision_id}.json"));
    if !path.is_file() {
        return Err(RevisionError::Message(format!(
            "revision not found: {revision_id}"
        )));
    }
    // Snapshot current before restore so we can undo.
    let _ = snapshot_before_save(config_dir, kind, id);

    let raw = fs::read_to_string(&path)?;
    match kind {
        LibraryKind::Macro => {
            let mut doc: crate::schema::MacroDocument = serde_json::from_str(&raw)?;
            doc.name = id.to_string();
            save_macro(config_dir, id, &doc)
                .map_err(|e| RevisionError::Message(e.to_string()))?;
        }
        LibraryKind::Clicker => {
            let preset: crate::clicker_presets::ClickerPreset = serde_json::from_str(&raw)?;
            save_preset_with_trigger(config_dir, id, &preset.config, preset.trigger)
                .map_err(|e| RevisionError::Message(e.to_string()))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::MacroDocument;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn temp_dir() -> PathBuf {
        static N: AtomicU64 = AtomicU64::new(0);
        let n = N.fetch_add(1, Ordering::Relaxed);
        let p = std::env::temp_dir().join(format!(
            "caster-revisions-{}-{}",
            std::process::id(),
            n
        ));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn snapshot_list_restore() {
        let dir = temp_dir();
        fs::create_dir_all(dir.join("macros")).unwrap();
        let doc = MacroDocument::new_empty("Demo");
        save_macro(&dir, "Demo", &doc).unwrap();

        let snap = snapshot_before_save(&dir, LibraryKind::Macro, "Demo")
            .unwrap()
            .expect("snap");
        let list = list_revisions(&dir, LibraryKind::Macro, "Demo").unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, snap.id);

        let mut edited = MacroDocument::new_empty("Demo");
        edited.description = "v2".into();
        save_macro(&dir, "Demo", &edited).unwrap();
        snapshot_before_save(&dir, LibraryKind::Macro, "Demo").unwrap();

        restore_revision(&dir, LibraryKind::Macro, "Demo", &snap.id).unwrap();
        let loaded = load_macro(&dir, "Demo").unwrap();
        assert!(loaded.description.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }
}
