//! Pack / unpack an app profile zip: manifest + embedded macros/clickers.
//! Profile metadata lives in the FE (localStorage); this module only ships
//! library payloads and returns the profile JSON for the UI to persist.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::clicker_presets::{load_preset, save_preset_with_trigger};
use crate::macro_library::{load_macro, save_macro};

const MANIFEST_NAME: &str = "manifest.json";
const MANIFEST_VERSION: u32 = 1;

#[derive(Debug, Error)]
pub enum ProfileBackupError {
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
pub struct ProfileZipManifest {
    pub schema_version: u32,
    pub kind: String,
    pub profile: Value,
    pub macro_ids: Vec<String>,
    pub clicker_preset_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileZipImportResult {
    pub profile: Value,
    pub macro_ids: Vec<String>,
    pub clicker_preset_ids: Vec<String>,
    pub missing_macros: Vec<String>,
    pub missing_clickers: Vec<String>,
    pub remapped_macros: HashMap<String, String>,
    pub remapped_clickers: HashMap<String, String>,
}

fn safe_archive_path(name: &str) -> Result<PathBuf, ProfileBackupError> {
    let path = Path::new(name);
    if path.is_absolute() {
        return Err(ProfileBackupError::Message(
            "invalid archive path (absolute)".into(),
        ));
    }
    for c in path.components() {
        match c {
            Component::Normal(_) => {}
            Component::CurDir => {}
            _ => {
                return Err(ProfileBackupError::Message(format!(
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

/// Export profile + selected library docs into `zip_path`.
pub fn export_profile_zip(
    config_dir: &Path,
    zip_path: &Path,
    profile: Value,
    macro_ids: &[String],
    clicker_ids: &[String],
) -> Result<ProfileZipManifest, ProfileBackupError> {
    if let Some(parent) = zip_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = File::create(zip_path)?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut packed_macros = Vec::new();
    let mut packed_clickers = Vec::new();

    for id in macro_ids {
        match load_macro(config_dir, id) {
            Ok(doc) => {
                let name = format!("macros/{}.json", sanitize_file_stem(id));
                zip.start_file(&name, options)?;
                zip.write_all(serde_json::to_string_pretty(&doc)?.as_bytes())?;
                packed_macros.push(id.clone());
            }
            Err(_) => {
                // Skip missing — FE can warn via returned list vs requested.
            }
        }
    }

    for id in clicker_ids {
        match load_preset(config_dir, id) {
            Ok(preset) => {
                let name = format!("clickers/{}.json", sanitize_file_stem(id));
                zip.start_file(&name, options)?;
                zip.write_all(serde_json::to_string_pretty(&preset)?.as_bytes())?;
                packed_clickers.push(id.clone());
            }
            Err(_) => {}
        }
    }

    let mut profile_out = profile;
    if let Some(obj) = profile_out.as_object_mut() {
        obj.insert("enabled".into(), Value::Bool(false));
        obj.insert(
            "macroIds".into(),
            Value::Array(
                packed_macros
                    .iter()
                    .map(|s| Value::String(s.clone()))
                    .collect(),
            ),
        );
        obj.insert(
            "clickerPresetIds".into(),
            Value::Array(
                packed_clickers
                    .iter()
                    .map(|s| Value::String(s.clone()))
                    .collect(),
            ),
        );
    }

    let manifest = ProfileZipManifest {
        schema_version: MANIFEST_VERSION,
        kind: "caster-profile".into(),
        profile: profile_out,
        macro_ids: packed_macros,
        clicker_preset_ids: packed_clickers,
    };
    zip.start_file(MANIFEST_NAME, options)?;
    zip.write_all(serde_json::to_string_pretty(&manifest)?.as_bytes())?;
    zip.finish()?;
    Ok(manifest)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileZipPeek {
    pub profile: Value,
    pub macro_ids: Vec<String>,
    pub clicker_preset_ids: Vec<String>,
    pub packed_macros: Vec<String>,
    pub packed_clickers: Vec<String>,
}

/// Read manifest + entry names without writing to the library.
pub fn peek_profile_zip(zip_path: &Path) -> Result<ProfileZipPeek, ProfileBackupError> {
    let file = File::open(zip_path)?;
    let mut archive = ZipArchive::new(file)?;
    let mut manifest: Option<ProfileZipManifest> = None;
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
        return Err(ProfileBackupError::Message(
            "not a Caster profile archive (missing manifest.json)".into(),
        ));
    };
    if man.kind != "caster-profile" {
        return Err(ProfileBackupError::Message(format!(
            "unexpected archive kind: {}",
            man.kind
        )));
    }

    Ok(ProfileZipPeek {
        profile: man.profile,
        macro_ids: man.macro_ids,
        clicker_preset_ids: man.clicker_preset_ids,
        packed_macros,
        packed_clickers,
    })
}

/// Import zip into library; returns profile + remaps for FE persistence.
/// `replace_colliding` = true overwrites same-named macros/clickers; false remaps.
pub fn import_profile_zip(
    config_dir: &Path,
    zip_path: &Path,
    replace_colliding: bool,
) -> Result<ProfileZipImportResult, ProfileBackupError> {
    let file = File::open(zip_path)?;
    let mut archive = ZipArchive::new(file)?;

    let mut manifest: Option<ProfileZipManifest> = None;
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

    let Some(mut man) = manifest else {
        return Err(ProfileBackupError::Message(
            "not a Caster profile archive (missing manifest.json)".into(),
        ));
    };
    if man.kind != "caster-profile" {
        return Err(ProfileBackupError::Message(format!(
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

    for id in &man.macro_ids {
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
            .map_err(|e| ProfileBackupError::Message(e.to_string()))?;
        final_macro_ids.push(target);
    }

    for id in &man.clicker_preset_ids {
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
            .map_err(|e| ProfileBackupError::Message(e.to_string()))?;
        final_clicker_ids.push(target);
    }

    if let Some(obj) = man.profile.as_object_mut() {
        obj.insert("enabled".into(), Value::Bool(false));
        obj.insert(
            "macroIds".into(),
            Value::Array(
                final_macro_ids
                    .iter()
                    .map(|s| Value::String(s.clone()))
                    .collect(),
            ),
        );
        obj.insert(
            "clickerPresetIds".into(),
            Value::Array(
                final_clicker_ids
                    .iter()
                    .map(|s| Value::String(s.clone()))
                    .collect(),
            ),
        );
    }

    Ok(ProfileZipImportResult {
        profile: man.profile,
        macro_ids: final_macro_ids,
        clicker_preset_ids: final_clicker_ids,
        missing_macros,
        missing_clickers,
        remapped_macros,
        remapped_clickers,
    })
}
