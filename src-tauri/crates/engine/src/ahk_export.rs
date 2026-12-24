//! Export a Caster macro document to a subset of AutoHotkey v1.

use serde::{Deserialize, Serialize};

use crate::schema::{ActionNode, KeyMods, MacroDocument, Trigger};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AhkExportWarning {
    pub action_id: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AhkExportResult {
    pub source: String,
    pub warnings: Vec<AhkExportWarning>,
    pub exported_count: usize,
}

fn warn(warnings: &mut Vec<AhkExportWarning>, id: &str, message: impl Into<String>) {
    warnings.push(AhkExportWarning {
        action_id: id.to_string(),
        message: message.into(),
    });
}

fn enabled_flag(enabled: Option<bool>) -> bool {
    enabled.unwrap_or(true)
}

fn mods_prefix(mods: KeyMods) -> String {
    let mut s = String::new();
    if mods.ctrl {
        s.push('^');
    }
    if mods.alt {
        s.push('!');
    }
    if mods.shift {
        s.push('+');
    }
    if mods.win {
        s.push('#');
    }
    s
}

fn ahk_key_token(key: &str) -> String {
    match key {
        "Enter" | "Return" => "{Enter}".into(),
        "Tab" => "{Tab}".into(),
        "Escape" | "Esc" => "{Esc}".into(),
        "Space" => "{Space}".into(),
        "Backspace" => "{Backspace}".into(),
        "Delete" => "{Delete}".into(),
        "ArrowUp" | "Up" => "{Up}".into(),
        "ArrowDown" | "Down" => "{Down}".into(),
        "ArrowLeft" | "Left" => "{Left}".into(),
        "ArrowRight" | "Right" => "{Right}".into(),
        "Home" => "{Home}".into(),
        "End" => "{End}".into(),
        other if other.len() == 1 => other.to_string(),
        other => format!("{{{other}}}"),
    }
}

fn send_key(key: &str, mods: KeyMods, down: Option<bool>) -> String {
    let token = ahk_key_token(key);
    let mut inner = format!("{}{token}", mods_prefix(mods));
    if let Some(is_down) = down {
        if token.starts_with('{') && token.ends_with('}') {
            let name = &token[1..token.len() - 1];
            inner = format!(
                "{}{{{name} {}}}",
                mods_prefix(mods),
                if is_down { "down" } else { "up" }
            );
        } else {
            inner = format!(
                "{}{} {}",
                mods_prefix(mods),
                token,
                if is_down { "down" } else { "up" }
            );
        }
    }
    format!("Send, {inner}")
}

fn button_token(button: &str) -> &'static str {
    match button.to_ascii_lowercase().as_str() {
        "right" => "Right",
        "middle" => "Middle",
        _ => "Left",
    }
}

fn click_line(button: &str, x: Option<i32>, y: Option<i32>, count: u32, down: Option<bool>) -> String {
    let mut parts = vec![button_token(button).to_string()];
    if let (Some(x), Some(y)) = (x, y) {
        parts.push(x.to_string());
        parts.push(y.to_string());
    }
    if count > 1 {
        parts.push(count.to_string());
    }
    if let Some(is_down) = down {
        parts.push(if is_down { "Down".into() } else { "Up".into() });
    }
    format!("Click, {}", parts.join(", "))
}

fn quote_send_text(text: &str) -> String {
    text.replace('`', "``")
        .replace(';', "`;")
        .replace('{', "{{}")
        .replace('}', "{}}")
}

fn emit_actions(
    actions: &[ActionNode],
    lines: &mut Vec<String>,
    warnings: &mut Vec<AhkExportWarning>,
    exported: &mut usize,
) {
    for action in actions {
        emit_action(action, lines, warnings, exported);
    }
}

fn emit_action(
    action: &ActionNode,
    lines: &mut Vec<String>,
    warnings: &mut Vec<AhkExportWarning>,
    exported: &mut usize,
) {
    match action {
        ActionNode::Delay { id, enabled, ms, note, .. } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled delay ({id})"));
                return;
            }
            if let Some(n) = note.as_deref().filter(|s| !s.is_empty()) {
                lines.push(format!("; {n}"));
            }
            lines.push(format!("Sleep, {ms}"));
            *exported += 1;
        }
        ActionNode::MouseMove {
            id,
            enabled,
            x,
            y,
            relative,
            note,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled mouse.move ({id})"));
                return;
            }
            if let Some(n) = note.as_deref().filter(|s| !s.is_empty()) {
                lines.push(format!("; {n}"));
            }
            if *relative {
                lines.push(format!("MouseMove, {x}, {y}, 0, R"));
            } else {
                lines.push(format!("MouseMove, {x}, {y}"));
            }
            *exported += 1;
        }
        ActionNode::MouseClick {
            id,
            enabled,
            button,
            x,
            y,
            count,
            note,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled mouse.click ({id})"));
                return;
            }
            if let Some(n) = note.as_deref().filter(|s| !s.is_empty()) {
                lines.push(format!("; {n}"));
            }
            lines.push(click_line(button, *x, *y, *count, None));
            *exported += 1;
        }
        ActionNode::MouseDown {
            id,
            enabled,
            button,
            x,
            y,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled mouse.down ({id})"));
                return;
            }
            lines.push(click_line(button, *x, *y, 1, Some(true)));
            *exported += 1;
        }
        ActionNode::MouseUp {
            id,
            enabled,
            button,
            x,
            y,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled mouse.up ({id})"));
                return;
            }
            lines.push(click_line(button, *x, *y, 1, Some(false)));
            *exported += 1;
        }
        ActionNode::MouseWheel {
            id,
            enabled,
            delta,
            axis,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled mouse.wheel ({id})"));
                return;
            }
            let horiz = axis.as_deref() == Some("horizontal");
            let dir = if *delta >= 0 {
                if horiz { "WheelRight" } else { "WheelUp" }
            } else if horiz {
                "WheelLeft"
            } else {
                "WheelDown"
            };
            let n = delta.unsigned_abs().max(1);
            lines.push(format!("Click, {dir}, {n}"));
            *exported += 1;
        }
        ActionNode::KeyTap {
            id,
            enabled,
            key,
            mods,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled key.tap ({id})"));
                return;
            }
            lines.push(send_key(key, *mods, None));
            *exported += 1;
        }
        ActionNode::KeyDown {
            id,
            enabled,
            key,
            mods,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled key.down ({id})"));
                return;
            }
            lines.push(send_key(key, *mods, Some(true)));
            *exported += 1;
        }
        ActionNode::KeyUp {
            id,
            enabled,
            key,
            mods,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled key.up ({id})"));
                return;
            }
            lines.push(send_key(key, *mods, Some(false)));
            *exported += 1;
        }
        ActionNode::TextType {
            id,
            enabled,
            text,
            note,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled text.type ({id})"));
                return;
            }
            if let Some(n) = note.as_deref().filter(|s| !s.is_empty()) {
                lines.push(format!("; {n}"));
            }
            lines.push(format!("Send, {}", quote_send_text(text)));
            *exported += 1;
        }
        ActionNode::ControlIf {
            id,
            enabled,
            then,
            else_branch,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled control.if ({id})"));
                return;
            }
            warn(
                warnings,
                id,
                "control.if exported as sequential then/else comments (AHK If not generated)",
            );
            lines.push("; Caster if — then".into());
            emit_actions(then, lines, warnings, exported);
            if !else_branch.is_empty() {
                lines.push("; Caster if — else".into());
                emit_actions(else_branch, lines, warnings, exported);
            }
        }
        ActionNode::ControlWhile {
            id,
            enabled,
            body,
            max_iterations,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled control.while ({id})"));
                return;
            }
            warn(
                warnings,
                id,
                "control.while exported as Loop (condition not translated)",
            );
            lines.push(format!("Loop, {max_iterations}"));
            lines.push("{".into());
            emit_actions(body, lines, warnings, exported);
            lines.push("}".into());
        }
        ActionNode::MetaGroup {
            id,
            enabled,
            name,
            actions,
            ..
        } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled meta.group ({id})"));
                return;
            }
            if !name.is_empty() {
                lines.push(format!("; group {name}"));
            }
            emit_actions(actions, lines, warnings, exported);
        }
        ActionNode::ClickLoop { id, enabled, actions, .. } => {
            if !enabled_flag(*enabled) {
                lines.push(format!("; skipped disabled click.loop ({id})"));
                return;
            }
            warn(warnings, id, "click.loop children exported; clicker cadence not translated");
            emit_actions(actions, lines, warnings, exported);
        }
        other => {
            let id = action_id(other);
            warn(
                warnings,
                id,
                format!("unsupported action skipped ({})", action_type_name(other)),
            );
            lines.push(format!(
                "; unsupported {}",
                action_type_name(other)
            ));
        }
    }
}

fn action_id(action: &ActionNode) -> &str {
    match action {
        ActionNode::MouseClick { id, .. }
        | ActionNode::MouseMove { id, .. }
        | ActionNode::MouseDown { id, .. }
        | ActionNode::MouseUp { id, .. }
        | ActionNode::MouseWheel { id, .. }
        | ActionNode::Delay { id, .. }
        | ActionNode::KeyTap { id, .. }
        | ActionNode::KeyDown { id, .. }
        | ActionNode::KeyUp { id, .. }
        | ActionNode::TextType { id, .. }
        | ActionNode::ControlIf { id, .. }
        | ActionNode::ControlWhile { id, .. }
        | ActionNode::MetaGroup { id, .. }
        | ActionNode::ClickLoop { id, .. } => id,
        _ => "",
    }
}

fn action_type_name(action: &ActionNode) -> &'static str {
    match action {
        ActionNode::MouseClick { .. } => "mouse.click",
        ActionNode::MouseMove { .. } => "mouse.move",
        ActionNode::Delay { .. } => "delay",
        ActionNode::KeyTap { .. } => "key.tap",
        ActionNode::TextType { .. } => "text.type",
        _ => "action",
    }
}

fn trigger_header(trigger: &Trigger) -> Option<String> {
    match trigger {
        Trigger::Hotkey { key, mods } => Some(format!("{}{}::", mods_prefix(*mods), key)),
        _ => None,
    }
}

/// Serialize a macro to AHK v1 source plus warnings for skipped actions.
pub fn export_ahk_document(doc: &MacroDocument) -> AhkExportResult {
    let mut lines = vec![
        "; Generated by Caster".into(),
        format!("; Macro: {}", doc.name),
        "#NoEnv".into(),
        "SendMode Input".into(),
        "SetWorkingDir %A_ScriptDir%".into(),
        String::new(),
    ];
    let mut warnings = Vec::new();
    let mut exported = 0usize;
    if let Some(header) = trigger_header(&doc.trigger) {
        lines.push(header);
    }
    emit_actions(&doc.actions, &mut lines, &mut warnings, &mut exported);
    if matches!(doc.trigger, Trigger::Hotkey { .. }) {
        lines.push("return".into());
    }
    AhkExportResult {
        source: lines.join("\r\n") + "\r\n",
        warnings,
        exported_count: exported,
    }
}

pub fn export_ahk_to_path(
    doc: &MacroDocument,
    path: &std::path::Path,
) -> Result<AhkExportResult, String> {
    let result = export_ahk_document(doc);
    std::fs::write(path, &result.source).map_err(|e| format!("write {}: {e}", path.display()))?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ahk_import::import_ahk_source;

    #[test]
    fn exports_sleep_click_send() {
        let imported = import_ahk_source(
            "^j::\nSleep, 200\nClick 100, 200\nSend, hello\nreturn\n",
            "demo",
        )
        .unwrap();
        let exported = export_ahk_document(&imported.document);
        assert!(exported.source.contains("Sleep, 200"));
        assert!(exported.source.contains("Click, Left, 100, 200"));
        assert!(exported.source.contains("Send, hello"));
        assert!(exported.source.contains("^j::") || exported.source.contains("j::"));
        assert_eq!(exported.exported_count, 3);
    }

    #[test]
    fn warns_on_unsupported() {
        let mut doc = import_ahk_source("Click\n", "x").unwrap().document;
        doc.actions.push(ActionNode::AppBeep {
            id: "b".into(),
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
        });
        let exported = export_ahk_document(&doc);
        assert!(exported.exported_count >= 1);
        assert!(!exported.warnings.is_empty());
        assert!(exported.source.contains("; unsupported"));
    }
}
