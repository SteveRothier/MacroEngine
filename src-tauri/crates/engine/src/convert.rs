//! Convert library items between macro / clicker.
//! Post-fusion: clicker→macro is lossless (`click.loop`); macro→clicker is refused.

use std::path::Path;

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::library_index::LibraryKind;

#[derive(Debug, Error)]
pub enum ConvertError {
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConvertMode {
    Transpile,
    Wrap,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertReport {
    pub kept: Vec<String>,
    pub dropped: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertResult {
    pub new_id: String,
    pub new_name: String,
    pub to_kind: String,
    pub report: ConvertReport,
}

/// Convert a library item to another kind. Creates a **new** item; source is kept.
pub fn convert_library_item(
    config_dir: &Path,
    from_kind: LibraryKind,
    id: &str,
    to_kind: LibraryKind,
    _mode: ConvertMode,
) -> Result<ConvertResult, ConvertError> {
    if from_kind == to_kind {
        return Err(ConvertError::Message("same kind".into()));
    }

    match (from_kind, to_kind) {
        (LibraryKind::Clicker, LibraryKind::Macro) => clicker_to_macro(config_dir, id),
        (LibraryKind::Macro, LibraryKind::Clicker) => Err(ConvertError::Message(
            "macro→clicker retiré : utilisez un bloc click.loop dans la macro".into(),
        )),
        _ => Err(ConvertError::Message("unsupported conversion".into())),
    }
}

fn clicker_to_macro(config_dir: &Path, id: &str) -> Result<ConvertResult, ConvertError> {
    crate::migrate_clickers::convert_clicker_to_macro_lossless(config_dir, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::macro_library::{create_macro, save_macro};
    use crate::schema::ActionNode;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> std::path::PathBuf {
        use std::sync::atomic::{AtomicU64, Ordering};
        static N: AtomicU64 = AtomicU64::new(0);
        let n = N.fetch_add(1, Ordering::Relaxed);
        let ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let p = std::env::temp_dir().join(format!(
            "caster-convert-{}-{}-{}",
            std::process::id(),
            ms,
            n
        ));
        let _ = fs::create_dir_all(&p);
        p
    }

    #[test]
    fn macro_to_clicker_refused_after_fusion() {
        let dir = temp_dir();
        let mut m = create_macro(&dir, Some("Burst")).unwrap();
        let id = m.name.clone();
        m.actions = vec![ActionNode::MouseClick {
            id: "c0".into(),
            button: "left".into(),
            x: Some(100),
            y: Some(200),
            count: 1,
            post_delay_ms: None,
            jitter_px: None,
            return_to_position: None,
            repeat_mode: None,
            cps: None,
            initial_delay_ms: None,
            jitter_ms: None,
            hold_ms: None,
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
        }];
        save_macro(&dir, &id, &m).unwrap();
        let err = convert_library_item(
            &dir,
            LibraryKind::Macro,
            &id,
            LibraryKind::Clicker,
            ConvertMode::Wrap,
        )
        .unwrap_err();
        assert!(err.to_string().contains("macro→clicker"));
        let _ = fs::remove_dir_all(&dir);
    }
}
