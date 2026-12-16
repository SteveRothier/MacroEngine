//! Shareable local pack zip: subset of macros (+ optional clickers).
//! Offline marketplace v0 — no cloud, no accounts.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use thiserror::Error;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::clicker_presets::{load_preset, save_preset_with_trigger};
use crate::macro_library::{load_macro, save_macro};

const MANIFEST_NAME: &str = "manifest.json";
const MANIFEST_VERSION: u32 = 1;

#[derive(Debug, Error)]
pub enum PackBackupError {
    #[error("{0}")]
    Message(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Zip(#[from] zip::result::ZipError),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackItem {
    pub kind: String,
    pub id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackManifest {
    pub schema_version: u32,
    pub kind: String,
    pub name: String,
    pub items: Vec<PackItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackZipPeek {
    pub name: String,
    pub items: Vec<PackItem>,
    pub packed_macros: Vec<String>,
    pub packed_clickers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackZipImportResult {
    pub name: String,
    pub macro_ids: Vec<String>,
    pub clicker_ids: Vec<String>,
    pub missing_macros: Vec<String>,
    pub missing_clickers: Vec<String>,
    pub remapped_macros: HashMap<String, String>,
    pub remapped_clickers: HashMap<String, String>,
}

fn safe_archive_path(name: &str) -> Result<PathBuf, PackBackupError> {
    let path = Path::new(name);
    if path.is_absolute() {
        return Err(PackBackupError::Message(
            "invalid archive path (absolute)".into(),
        ));
    }
    for c in path.components() {
        match c {
            Component::Normal(_) => {}
            Component::CurDir => {}
            _ => {
                return Err(PackBackupError::Message(format!(
                    "invalid archive path: {name}"
                )));
            }
        }
    }
    Ok(path.to_path_buf())
}

fn sanitize_file_stem(id: &str) -> String {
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

fn unique_name(preferred: &str, taken: &mut std::collections::HashSet<String>) -> String {
    if !taken.contains(preferred) {
        taken.insert(preferred.to_string());
        return preferred.to_string();
    }
    let mut n = 2;
    loop {
        let candidate = format!("{preferred} (import {n})");
        if !taken.contains(&candidate) {
            taken.insert(candidate.clone());
            return candidate;
        }
        n += 1;
    }
}

/// Export selected macros/clickers into a shareable pack zip.
pub fn export_pack_zip(
    config_dir: &Path,
    zip_path: &Path,
    name: &str,
    macro_ids: &[String],
    clicker_ids: &[String],
) -> Result<PackManifest, PackBackupError> {
    if let Some(parent) = zip_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = File::create(zip_path)?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut items = Vec::new();
    let mut packed_macros = Vec::new();
    let mut packed_clickers = Vec::new();

    for id in macro_ids {
        match load_macro(config_dir, id) {
            Ok(doc) => {
                let archive = format!("macros/{}.json", sanitize_file_stem(id));
                zip.start_file(&archive, options)?;
                zip.write_all(serde_json::to_string_pretty(&doc)?.as_bytes())?;
                packed_macros.push(id.clone());
                items.push(PackItem {
                    kind: "macro".into(),
                    id: id.clone(),
                });
            }
            Err(_) => {}
        }
    }

    for id in clicker_ids {
        match load_preset(config_dir, id) {
            Ok(preset) => {
                let archive = format!("clickers/{}.json", sanitize_file_stem(id));
                zip.start_file(&archive, options)?;
                zip.write_all(serde_json::to_string_pretty(&preset)?.as_bytes())?;
                packed_clickers.push(id.clone());
                items.push(PackItem {
                    kind: "clicker".into(),
                    id: id.clone(),
                });
            }
            Err(_) => {}
        }
    }

    if items.is_empty() {
        return Err(PackBackupError::Message(
            "pack is empty — no macros or clickers found".into(),
        ));
    }

    let manifest = PackManifest {
        schema_version: MANIFEST_VERSION,
        kind: "caster-pack".into(),
        name: if name.trim().is_empty() {
            "Pack".into()
        } else {
            name.trim().to_string()
        },
        items,
    };
    zip.start_file(MANIFEST_NAME, options)?;
    zip.write_all(serde_json::to_string_pretty(&manifest)?.as_bytes())?;
    zip.finish()?;
    Ok(manifest)
}

/// Read pack manifest without writing to the library.
pub fn peek_pack_zip(zip_path: &Path) -> Result<PackZipPeek, PackBackupError> {
    let file = File::open(zip_path)?;
    let mut archive = ZipArchive::new(file)?;
    let mut manifest: Option<PackManifest> = None;
    let mut packed_macros = Vec::new();
    let mut packed_clickers = Vec::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().to_string();
        if name.ends_with('/') {
            continue;
        }
        let _ = safe_archive_path(&name)?;
        if name == MANIFEST_NAME {
            let mut buf = Vec::new();
            entry.read_to_end(&mut buf)?;
            manifest = Some(serde_json::from_slice(&buf)?);
            continue;
        }
        if let Some(rest) = name.strip_prefix("macros/") {
            packed_macros.push(
                Path::new(rest)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(rest)
                    .to_string(),
            );
        } else if let Some(rest) = name.strip_prefix("clickers/") {
            packed_clickers.push(
                Path::new(rest)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or(rest)
                    .to_string(),
            );
        }
    }

    let Some(man) = manifest else {
        return Err(PackBackupError::Message(
            "not a Caster pack (missing manifest.json)".into(),
        ));
    };
    if man.kind != "caster-pack" {
        return Err(PackBackupError::Message(format!(
            "unexpected archive kind: {}",
            man.kind
        )));
    }

    Ok(PackZipPeek {
        name: man.name,
        items: man.items,
        packed_macros,
        packed_clickers,
    })
}

/// Import pack into library; remaps colliding ids unless `replace_colliding`.
pub fn import_pack_zip(
    config_dir: &Path,
    zip_path: &Path,
    replace_colliding: bool,
) -> Result<PackZipImportResult, PackBackupError> {
    let file = File::open(zip_path)?;
    let mut archive = ZipArchive::new(file)?;

    let mut manifest: Option<PackManifest> = None;
    let mut macro_files: HashMap<String, Vec<u8>> = HashMap::new();
    let mut clicker_files: HashMap<String, Vec<u8>> = HashMap::new();

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().to_string();
        if name.ends_with('/') {
            continue;
        }
        let _ = safe_archive_path(&name)?;
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf)?;
        if name == MANIFEST_NAME {
            manifest = Some(serde_json::from_slice(&buf)?);
            continue;
        }
        if let Some(rest) = name.strip_prefix("macros/") {
            let stem = Path::new(rest)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(rest)
                .to_string();
            macro_files.insert(stem, buf);
        } else if let Some(rest) = name.strip_prefix("clickers/") {
            let stem = Path::new(rest)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(rest)
                .to_string();
            clicker_files.insert(stem, buf);
        }
    }

    let Some(man) = manifest else {
        return Err(PackBackupError::Message(
            "not a Caster pack (missing manifest.json)".into(),
        ));
    };
    if man.kind != "caster-pack" {
        return Err(PackBackupError::Message(format!(
            "unexpected archive kind: {}",
            man.kind
        )));
    }

    let existing_macros: std::collections::HashSet<String> =
        crate::macro_library::list_macros(config_dir)
            .unwrap_or_default()
            .into_iter()
            .collect();
    let existing_clickers: std::collections::HashSet<String> =
        crate::clicker_presets::list_presets(config_dir)
            .unwrap_or_default()
            .into_iter()
            .collect();

    let mut taken_macros = existing_macros.clone();
    let mut taken_clickers = existing_clickers.clone();
    let mut remapped_macros = HashMap::new();
    let mut remapped_clickers = HashMap::new();
    let mut final_macro_ids = Vec::new();
    let mut final_clicker_ids = Vec::new();
    let mut missing_macros = Vec::new();
    let mut missing_clickers = Vec::new();

    let macro_ids: Vec<String> = man
        .items
        .iter()
        .filter(|i| i.kind == "macro")
        .map(|i| i.id.clone())
        .collect();
    let clicker_ids: Vec<String> = man
        .items
        .iter()
        .filter(|i| i.kind == "clicker")
        .map(|i| i.id.clone())
        .collect();

    // Also install orphaned files listed only as archive entries.
    let mut all_macro_ids = macro_ids;
    for stem in macro_files.keys() {
        if !all_macro_ids.iter().any(|id| sanitize_file_stem(id) == *stem) {
            all_macro_ids.push(stem.clone());
        }
    }
    let mut all_clicker_ids = clicker_ids;
    for stem in clicker_files.keys() {
        if !all_clicker_ids
            .iter()
            .any(|id| sanitize_file_stem(id) == *stem)
        {
            all_clicker_ids.push(stem.clone());
        }
    }

    for id in &all_macro_ids {
        let stem = sanitize_file_stem(id);
        let Some(bytes) = macro_files.get(&stem).or_else(|| macro_files.get(id)) else {
            missing_macros.push(id.clone());
            continue;
        };
        let mut doc: crate::schema::MacroDocument = serde_json::from_slice(bytes)?;
        let target = if replace_colliding || !taken_macros.contains(id) {
            taken_macros.insert(id.clone());
            id.clone()
        } else {
            let next = unique_name(id, &mut taken_macros);
            remapped_macros.insert(id.clone(), next.clone());
            next
        };
        doc.name = target.clone();
        save_macro(config_dir, &target, &doc)
            .map_err(|e| PackBackupError::Message(e.to_string()))?;
        final_macro_ids.push(target);
    }

    for id in &all_clicker_ids {
        let stem = sanitize_file_stem(id);
        let Some(bytes) = clicker_files.get(&stem).or_else(|| clicker_files.get(id)) else {
            missing_clickers.push(id.clone());
            continue;
        };
        let preset: crate::clicker_presets::ClickerPreset = serde_json::from_slice(bytes)?;
        let target = if replace_colliding || !taken_clickers.contains(id) {
            taken_clickers.insert(id.clone());
            id.clone()
        } else {
            let next = unique_name(id, &mut taken_clickers);
            remapped_clickers.insert(id.clone(), next.clone());
            next
        };
        save_preset_with_trigger(config_dir, &target, &preset.config, preset.trigger)
            .map_err(|e| PackBackupError::Message(e.to_string()))?;
        final_clicker_ids.push(target);
    }

    Ok(PackZipImportResult {
        name: man.name,
        macro_ids: final_macro_ids,
        clicker_ids: final_clicker_ids,
        missing_macros,
        missing_clickers,
        remapped_macros,
        remapped_clickers,
    })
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
            "caster-pack-backup-{}-{}",
            std::process::id(),
            n
        ));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn export_peek_import_pack_roundtrip() {
        let dir = temp_dir();
        let config = dir.join("config");
        fs::create_dir_all(config.join("macros")).unwrap();

        let doc = MacroDocument::new_empty("Demo");
        save_macro(&config, "Demo", &doc).unwrap();

        let zip = dir.join("pack.zip");
        let man = export_pack_zip(
            &config,
            &zip,
            "My Pack",
            &["Demo".into()],
            &[],
        )
        .unwrap();
        assert_eq!(man.kind, "caster-pack");
        assert_eq!(man.items.len(), 1);

        let peek = peek_pack_zip(&zip).unwrap();
        assert_eq!(peek.name, "My Pack");
        assert!(peek.packed_macros.iter().any(|s| s == "Demo"));

        let other = dir.join("other");
        fs::create_dir_all(&other).unwrap();
        let imported = import_pack_zip(&other, &zip, false).unwrap();
        assert_eq!(imported.macro_ids, vec!["Demo".to_string()]);
        assert!(other.join("macros").join("Demo.json").is_file());

        let _ = fs::remove_dir_all(&dir);
    }
}
