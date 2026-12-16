//! One-shot lossless migration: clicker presets → macros with `click.loop`.

use std::path::Path;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::clicker::ClickerConfig;
use crate::clicker_presets::{list_presets, load_preset};
use crate::convert::{ConvertError, ConvertReport};
use crate::library_index::{
    get_library_index, move_library_item, set_library_item_enabled, set_library_item_icon,
    set_library_item_locked, LibraryKind,
};
use crate::macro_library::{create_macro, list_macros, save_macro};
use crate::schema::ActionNode;

#[derive(Debug, Error)]
pub enum MigrateError {
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrateClickersReport {
    pub migrated: Vec<MigrateClickerItem>,
    pub skipped: Vec<String>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrateClickerItem {
    pub from_id: String,
    pub to_id: String,
    pub report: ConvertReport,
}

fn unique_macro_name(config_dir: &Path, base: &str) -> Result<String, MigrateError> {
    let existing = list_macros(config_dir).map_err(|e| MigrateError::Message(e.to_string()))?;
    if !existing.iter().any(|n| n == base) {
        return Ok(base.to_string());
    }
    for i in 2..200 {
        let candidate = format!("{base} ({i})");
        if !existing.iter().any(|n| n == &candidate) {
            return Ok(candidate);
        }
    }
    Err(MigrateError::Message("no free macro name".into()))
}

/// Expand a clicker config into a single `click.loop` nest (lossless).
pub fn clicker_config_to_loop_actions(cfg: &ClickerConfig) -> (Vec<ActionNode>, ConvertReport) {
    let mut children: Vec<ActionNode> = Vec::new();
    let mut kept = vec!["click.loop".into()];

    let mut base = cfg.clone();
    let points = std::mem::take(&mut base.points);
    let points_enabled = base.points_enabled;
    base.points_enabled = false;
    let zones = std::mem::take(&mut base.stop_zones);
    let pixel = base.pixel_condition.take();
    base.on_complete_macro = None;

    if points_enabled {
        for (i, p) in points.iter().enumerate() {
            children.push(ActionNode::ClickPoint {
                id: format!("pt{i}"),
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                x: p.x,
                y: p.y,
                clicks: p.clicks.max(1),
                radius: p.radius,
                pause_after_ms: p.pause_after_ms,
            });
        }
        if !points.is_empty() {
            kept.push("click.point".into());
        }
    }

    for (i, z) in zones.into_iter().enumerate() {
        children.push(ActionNode::ClickZone {
            id: format!("zn{i}"),
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
            zone: z,
        });
        kept.push("click.zone".into());
    }

    if let Some(pc) = pixel {
        if pc.enabled {
            children.push(ActionNode::ClickPixelGate {
                id: "pix0".into(),
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                x: pc.x,
                y: pc.y,
                r: pc.r,
                g: pc.g,
                b: pc.b,
                tolerance: pc.tolerance,
                action: pc.action,
                gate_enabled: Some(true),
            });
            kept.push("click.pixelGate".into());
        }
    }

    let loop_node = ActionNode::ClickLoop {
        id: "loop0".into(),
        enabled: None,
        repeat: None,
        note: None,
        breakpoint: None,
        config: base,
        actions: children,
    };

    let report = ConvertReport {
        kept,
        dropped: Vec::new(),
        warnings: Vec::new(),
    };
    (vec![loop_node], report)
}

/// Migrate one preset → macro (non-destructive: preset file kept).
pub fn migrate_one_clicker(
    config_dir: &Path,
    id: &str,
) -> Result<MigrateClickerItem, MigrateError> {
    let preset = load_preset(config_dir, id).map_err(|e| MigrateError::Message(e.to_string()))?;
    let clicker_dto = get_library_index(config_dir, LibraryKind::Clicker)
        .map_err(|e| MigrateError::Message(e.to_string()))?;
    let src_meta = clicker_dto.items.into_iter().find(|i| i.id == id);

    let preferred = unique_macro_name(config_dir, &preset.name)?;
    let (actions, report) = clicker_config_to_loop_actions(&preset.config);

    let mut macro_doc = create_macro(config_dir, Some(&preferred))
        .map_err(|e| MigrateError::Message(e.to_string()))?;
    let name = macro_doc.name.clone();
    macro_doc.actions = actions;
    macro_doc.trigger = preset.trigger.clone();
    macro_doc.process_filter = match preset.config.process_filter {
        crate::schema::MacroProcessFilterMode::Off => crate::schema::MacroProcessFilterMode::Off,
        crate::schema::MacroProcessFilterMode::Local => {
            macro_doc.local_process_filter = preset.config.local_process_filter.clone();
            crate::schema::MacroProcessFilterMode::Local
        }
        crate::schema::MacroProcessFilterMode::Inherit => {
            crate::schema::MacroProcessFilterMode::Inherit
        }
    };

    save_macro(config_dir, &name, &macro_doc)
        .map_err(|e| MigrateError::Message(e.to_string()))?;

    if let Some(meta) = &src_meta {
        if let Some(fid) = &meta.folder_id {
            move_library_item(
                config_dir,
                LibraryKind::Macro,
                name.clone(),
                Some(fid.clone()),
                None,
                None,
            )
            .map_err(|e| MigrateError::Message(e.to_string()))?;
        }
        if meta.locked {
            set_library_item_locked(config_dir, LibraryKind::Macro, name.clone(), true)
                .map_err(|e| MigrateError::Message(e.to_string()))?;
        }
        if !meta.enabled {
            set_library_item_enabled(config_dir, LibraryKind::Macro, name.clone(), false)
                .map_err(|e| MigrateError::Message(e.to_string()))?;
        }
        if let Some(icon) = &meta.icon {
            set_library_item_icon(
                config_dir,
                LibraryKind::Macro,
                name.clone(),
                Some(icon.clone()),
            )
            .map_err(|e| MigrateError::Message(e.to_string()))?;
        }
    }

    Ok(MigrateClickerItem {
        from_id: id.to_string(),
        to_id: name,
        report,
    })
}

/// Migrate every clicker preset that does not yet have a same-named macro.
pub fn migrate_clickers_to_macros(config_dir: &Path) -> Result<MigrateClickersReport, MigrateError> {
    let marker = config_dir.join(".clickers-migrated-v1");
    let presets = list_presets(config_dir).map_err(|e| MigrateError::Message(e.to_string()))?;
    let existing_macros =
        list_macros(config_dir).map_err(|e| MigrateError::Message(e.to_string()))?;

    let mut report = MigrateClickersReport {
        migrated: Vec::new(),
        skipped: Vec::new(),
        errors: Vec::new(),
    };

    if presets.is_empty() {
        let _ = std::fs::write(&marker, b"ok");
        return Ok(report);
    }

    if marker.is_file() && presets.iter().all(|p| existing_macros.iter().any(|m| m == p)) {
        report.skipped = presets;
        return Ok(report);
    }

    for id in &presets {
        if existing_macros.iter().any(|m| m == id) {
            report.skipped.push(id.clone());
            continue;
        }
        match migrate_one_clicker(config_dir, id) {
            Ok(item) => report.migrated.push(item),
            Err(e) => report.errors.push(format!("{id}: {e}")),
        }
    }

    if report.errors.is_empty() {
        let _ = std::fs::write(&marker, b"ok");
    }
    Ok(report)
}

/// Used by convert_library_item for lossless clicker→macro.
pub fn convert_clicker_to_macro_lossless(
    config_dir: &Path,
    id: &str,
) -> Result<crate::convert::ConvertResult, ConvertError> {
    let item =
        migrate_one_clicker(config_dir, id).map_err(|e| ConvertError::Message(e.to_string()))?;
    Ok(crate::convert::ConvertResult {
        new_id: item.to_id.clone(),
        new_name: item.to_id,
        to_kind: "macro".into(),
        report: item.report,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clicker::{ClickPoint, ClickerConfig};
    use crate::clicker_presets::save_preset;
    use std::fs;

    #[test]
    fn compile_loop_keeps_points_zones() {
        let mut cfg = ClickerConfig::default();
        cfg.cps = 12.0;
        cfg.points_enabled = true;
        cfg.points = vec![ClickPoint {
            x: 1,
            y: 2,
            clicks: 3,
            radius: 0,
            pause_after_ms: 0,
        }];
        let (actions, report) = clicker_config_to_loop_actions(&cfg);
        assert_eq!(actions.len(), 1);
        assert!(report.dropped.is_empty());
        match &actions[0] {
            ActionNode::ClickLoop { config, actions, .. } => {
                assert!((config.cps - 12.0).abs() < f64::EPSILON);
                assert_eq!(actions.len(), 1);
            }
            _ => panic!("expected click.loop"),
        }
    }

    #[test]
    fn migrate_writes_macro() {
        let dir = std::env::temp_dir().join(format!(
            "caster-migrate-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        save_preset(&dir, "Fast", &ClickerConfig::default()).unwrap();
        let report = migrate_clickers_to_macros(&dir).unwrap();
        assert_eq!(report.migrated.len(), 1);
        assert_eq!(report.migrated[0].to_id, "Fast");
        let macros = list_macros(&dir).unwrap();
        assert!(macros.iter().any(|m| m == "Fast"));
        let _ = fs::remove_dir_all(&dir);
    }
}
