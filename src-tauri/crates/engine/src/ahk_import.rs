//! Import a subset of AutoHotkey v1 scripts into a Caster macro document.

use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::schema::{
    ActionNode, KeyMods, MacroDocument, MacroOnError, MacroProcessFilterMode, Trigger,
    SCHEMA_VERSION_CURRENT,
};

#[derive(Debug, Error)]
pub enum AhkImportError {
    #[error("{0}")]
    Message(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AhkImportWarning {
    pub line: usize,
    pub message: String,
    /// `info` | `warn` | `error`
    pub severity: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AhkImportResult {
    pub document: MacroDocument,
    pub warnings: Vec<AhkImportWarning>,
    pub action_count: usize,
}

fn new_id() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format!("ahk-{ms}-{n}")
}

fn strip_comment(line: &str) -> &str {
    let mut in_q = false;
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let c = bytes[i] as char;
        if c == '"' {
            in_q = !in_q;
            i += 1;
            continue;
        }
        if !in_q && c == ';' {
            return line[..i].trim_end();
        }
        i += 1;
    }
    line.trim_end()
}

fn parse_csv_args(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_q = false;
    for c in s.chars() {
        if c == '"' {
            in_q = !in_q;
            continue;
        }
        if c == ',' && !in_q {
            out.push(cur.trim().to_string());
            cur.clear();
            continue;
        }
        cur.push(c);
    }
    if !cur.trim().is_empty() || !out.is_empty() {
        out.push(cur.trim().to_string());
    }
    out
}

fn parse_xy(args: &[String]) -> Option<(i32, i32)> {
    if args.len() < 2 {
        return None;
    }
    let x = args[0].parse::<i32>().ok()?;
    let y = args[1].parse::<i32>().ok()?;
    Some((x, y))
}

fn button_from_token(tok: &str) -> String {
    match tok.trim().to_ascii_lowercase().as_str() {
        "right" | "r" | "rbutton" => "right".into(),
        "middle" | "m" | "mbutton" => "middle".into(),
        _ => "left".into(),
    }
}

/// Map simple Send tokens to key.tap / text.type.
fn emit_send(text: &str, actions: &mut Vec<ActionNode>, warnings: &mut Vec<AhkImportWarning>, line: usize) {
    let t = text.trim().trim_matches('"');
    if t.is_empty() {
        return;
    }
    // Brace keys: {Enter}, {Tab}, {Esc}, ^c, !{F4} style — keep simple
    if t.starts_with('{') && t.ends_with('}') && t.len() > 2 {
        let inner = &t[1..t.len() - 1];
        let inner_l = inner.to_ascii_lowercase();
        let key: String = match inner_l.as_str() {
            "enter" | "return" => "Enter".into(),
            "tab" => "Tab".into(),
            "esc" | "escape" => "Escape".into(),
            "space" => "Space".into(),
            "bs" | "backspace" => "Backspace".into(),
            "del" | "delete" => "Delete".into(),
            "up" => "ArrowUp".into(),
            "down" => "ArrowDown".into(),
            "left" => "ArrowLeft".into(),
            "right" => "ArrowRight".into(),
            "home" => "Home".into(),
            "end" => "End".into(),
            other if other.len() == 1 => other.to_string(),
            other => {
                warnings.push(AhkImportWarning {
                    line,
                    message: format!("Send key « {{{other}}} » not mapped"),
                    severity: "warn".into(),
                });
                return;
            }
        };
        actions.push(ActionNode::KeyTap {
            id: new_id(),
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
            key,
            mods: KeyMods::default(),
            hold_ms: None,
        });
        return;
    }
    // Modifier prefixes ^!+#
    let mut mods = KeyMods::default();
    let mut rest = t;
    let mut win = false;
    loop {
        let Some(c) = rest.chars().next() else { break };
        match c {
            '^' => {
                mods.ctrl = true;
                rest = &rest[1..];
            }
            '!' => {
                mods.alt = true;
                rest = &rest[1..];
            }
            '+' => {
                mods.shift = true;
                rest = &rest[1..];
            }
            '#' => {
                win = true;
                rest = &rest[1..];
            }
            _ => break,
        }
    }
    if win {
        mods.win = true;
    }
    if rest.starts_with('{') && rest.ends_with('}') {
        emit_send(rest, actions, warnings, line);
        if let Some(ActionNode::KeyTap { mods: m, .. }) = actions.last_mut() {
            *m = mods;
        }
        return;
    }
    if rest.len() == 1 && (mods.ctrl || mods.alt || mods.shift || mods.win) {
        actions.push(ActionNode::KeyTap {
            id: new_id(),
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
            key: rest.to_string(),
            mods,
            hold_ms: None,
        });
        return;
    }
    actions.push(ActionNode::TextType {
        id: new_id(),
        enabled: None,
        repeat: None,
        note: None,
        breakpoint: None,
        text: t.to_string(),
        interval_ms: None,
        jitter_ms: None,
    });
}

fn parse_hotkey_header(line: &str) -> Option<Trigger> {
    // e.g. ^!s::  or F1::
    let s = line.trim();
    if !s.ends_with("::") {
        return None;
    }
    let chord = s.trim_end_matches("::").trim();
    if chord.is_empty() || chord.contains(' ') {
        return None;
    }
    let mut mods = KeyMods::default();
    let mut rest = chord;
    loop {
        let Some(c) = rest.chars().next() else { break };
        match c {
            '^' => {
                mods.ctrl = true;
                rest = &rest[1..];
            }
            '!' => {
                mods.alt = true;
                rest = &rest[1..];
            }
            '+' => {
                mods.shift = true;
                rest = &rest[1..];
            }
            '#' => {
                // Win not in KeyMods — skip prefix so bare key still imports
                rest = &rest[1..];
            }
            _ => break,
        }
    }
    if rest.is_empty() {
        return None;
    }
    Some(Trigger::Hotkey {
        key: rest.to_string(),
        mods,
    })
}

/// Parse AHK source text into a macro + warnings.
pub fn import_ahk_source(source: &str, name_hint: &str) -> Result<AhkImportResult, AhkImportError> {
    let mut actions: Vec<ActionNode> = Vec::new();
    let mut warnings: Vec<AhkImportWarning> = Vec::new();
    let mut trigger = Trigger::Manual;
    let mut in_hotkey_body = false;

    for (idx, raw_line) in source.lines().enumerate() {
        let line_no = idx + 1;
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.starts_with(';') {
            continue;
        }
        let code = strip_comment(trimmed).trim();
        if code.is_empty() {
            continue;
        }

        if let Some(tr) = parse_hotkey_header(code) {
            if matches!(trigger, Trigger::Manual) {
                trigger = tr;
            } else {
                warnings.push(AhkImportWarning {
                    line: line_no,
                    message: "Additional hotkey ignored (first one kept)".into(),
                    severity: "info".into(),
                });
            }
            in_hotkey_body = true;
            // Inline body after :: e.g. F1::Click 100, 200
            if let Some(rest) = code.split_once("::").map(|(_, r)| r.trim()) {
                if !rest.is_empty() && !rest.eq_ignore_ascii_case("return") {
                    // Re-process rest as a command on same line
                    parse_command(rest, line_no, &mut actions, &mut warnings);
                }
            }
            continue;
        }

        if code.eq_ignore_ascii_case("return") {
            in_hotkey_body = false;
            continue;
        }

        let _ = in_hotkey_body;
        parse_command(code, line_no, &mut actions, &mut warnings);
    }

    let name = if name_hint.trim().is_empty() {
        "Imported AHK".into()
    } else {
        name_hint.trim().to_string()
    };

    let action_count = actions.len();
    let document = MacroDocument {
        schema_version: SCHEMA_VERSION_CURRENT,
        name,
        description: "Imported from AutoHotkey".into(),
        trigger,
        repeat_count: 1,
        process_filter: MacroProcessFilterMode::Inherit,
        local_process_filter: Default::default(),
        allow_network: false,
        allow_process: false,
        delay_scale: 1.0,
        on_error: MacroOnError::Stop,
        tags: vec!["ahk-import".into()],
        kind: None,
        params: vec![],
        retry_delay_ms: 250,
        on_error_goto: None,
        max_retries: 3,
        max_repeat_iterations: 10_000,
        param_defaults: Default::default(),
        return_vars: Vec::new(),
        coord_space: None,
        ref_x: None,
        ref_y: None,
        breakpoint_when: Default::default(),
        action_on_error: Default::default(),
        action_retry_delay_ms: Default::default(),
        action_on_error_goto: Default::default(),
        action_max_retries: Default::default(),
        window_relative: false,
        actions,
    };

    Ok(AhkImportResult {
        document,
        warnings,
        action_count,
    })
}

fn parse_command(
    code: &str,
    line_no: usize,
    actions: &mut Vec<ActionNode>,
    warnings: &mut Vec<AhkImportWarning>,
) {
    let lower = code.to_ascii_lowercase();

    if lower.starts_with("#include")
        || lower.starts_with("#requires")
        || lower.starts_with("#noenv")
        || lower.starts_with("#singleinstance")
        || lower.starts_with("#if")
    {
        warnings.push(AhkImportWarning {
            line: line_no,
            message: format!("Directive skipped: {code}"),
            severity: "info".into(),
        });
        return;
    }

    if lower.starts_with("loop")
        || lower.starts_with("while")
        || lower.starts_with("if ")
        || lower.starts_with("if(")
        || lower.starts_with("for ")
        || lower.starts_with("gosub")
        || lower.starts_with("goto")
        || lower.starts_with("settimer")
        || lower.starts_with("comobj")
        || lower.starts_with("dllcall")
        || lower.starts_with("run ")
        || lower.starts_with("run,")
    {
        warnings.push(AhkImportWarning {
            line: line_no,
            message: format!("Unsupported: {code}"),
            severity: "warn".into(),
        });
        return;
    }

    // Sleep, 500  or Sleep 500
    if lower.starts_with("sleep") {
        let rest = code["sleep".len()..].trim().trim_start_matches(',').trim();
        if let Ok(ms) = rest.parse::<u64>() {
            actions.push(ActionNode::Delay {
                id: new_id(),
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                ms,
            });
            return;
        }
        warnings.push(AhkImportWarning {
            line: line_no,
            message: format!("Sleep unparsed: {code}"),
            severity: "warn".into(),
        });
        return;
    }

    // MouseMove, x, y [, speed, relative]
    if lower.starts_with("mousemove") {
        let rest = code["mousemove".len()..].trim().trim_start_matches(',').trim();
        let args = parse_csv_args(rest);
        if let Some((x, y)) = parse_xy(&args) {
            let relative = args
                .get(3)
                .map(|s| s.eq_ignore_ascii_case("r") || s == "1")
                .unwrap_or(false);
            actions.push(ActionNode::MouseMove {
                id: new_id(),
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                x,
                y,
                relative,
                duration_ms: None,
                curve: None,
            });
            return;
        }
        warnings.push(AhkImportWarning {
            line: line_no,
            message: format!("MouseMove unparsed: {code}"),
            severity: "warn".into(),
        });
        return;
    }

    // Click [, Options]  — Click 100, 200  / Click right 100, 200
    if lower.starts_with("click") || lower.starts_with("mouseclick") {
        let cmd_len = if lower.starts_with("mouseclick") {
            "mouseclick".len()
        } else {
            "click".len()
        };
        let rest = code[cmd_len..].trim().trim_start_matches(',').trim();
        let args = parse_csv_args(rest);
        let mut button = "left".to_string();
        let mut coords: Option<(i32, i32)> = None;
        let mut count = 1u32;
        let mut i = 0;
        while i < args.len() {
            let a = args[i].as_str();
            let al = a.to_ascii_lowercase();
            if matches!(
                al.as_str(),
                "left" | "right" | "middle" | "l" | "r" | "m" | "lbutton" | "rbutton" | "mbutton"
            ) {
                button = button_from_token(a);
                i += 1;
                continue;
            }
            if a.parse::<i32>().is_ok() && i + 1 < args.len() && args[i + 1].parse::<i32>().is_ok()
            {
                coords = Some((
                    args[i].parse().unwrap_or(0),
                    args[i + 1].parse().unwrap_or(0),
                ));
                i += 2;
                continue;
            }
            if let Ok(n) = a.parse::<u32>() {
                if n >= 1 && n <= 10 {
                    count = n;
                }
            }
            i += 1;
        }
        actions.push(ActionNode::MouseClick {
            id: new_id(),
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
            button,
            x: coords.map(|(x, _)| x),
            y: coords.map(|(_, y)| y),
            count,
            post_delay_ms: None,
            jitter_px: None,
            return_to_position: None,
            repeat_mode: None,
            cps: None,
            initial_delay_ms: None,
            jitter_ms: None,
            hold_ms: None,
        });
        return;
    }

    // Send / SendInput / SendPlay
    if lower.starts_with("sendinput")
        || lower.starts_with("sendplay")
        || lower.starts_with("sendevent")
        || lower.starts_with("send")
    {
        let rest = if lower.starts_with("sendinput") {
            code["sendinput".len()..].trim()
        } else if lower.starts_with("sendplay") {
            code["sendplay".len()..].trim()
        } else if lower.starts_with("sendevent") {
            code["sendevent".len()..].trim()
        } else {
            code["send".len()..].trim()
        };
        let rest = rest.trim_start_matches(',').trim();
        emit_send(rest, actions, warnings, line_no);
        return;
    }

    warnings.push(AhkImportWarning {
        line: line_no,
        message: format!("Unrecognized: {code}"),
        severity: "warn".into(),
    });
}

pub fn import_ahk_from_path(path: &std::path::Path) -> Result<AhkImportResult, AhkImportError> {
    let raw = std::fs::read_to_string(path)
        .map_err(|e| AhkImportError::Message(format!("read {}: {e}", path.display())))?;
    let hint = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported AHK");
    import_ahk_source(&raw, hint)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sleep_click_send() {
        let src = r#"
; demo
^j::
Sleep, 200
Click 100, 200
Send, hello
return
"#;
        let r = import_ahk_source(src, "demo").unwrap();
        assert_eq!(r.action_count, 3);
        assert!(matches!(r.document.trigger, Trigger::Hotkey { .. }));
        assert!(r.warnings.is_empty());
    }

    #[test]
    fn warns_on_loop() {
        let src = "Loop 3\nClick\n";
        let r = import_ahk_source(src, "x").unwrap();
        assert!(!r.warnings.is_empty());
        assert_eq!(r.action_count, 1);
    }
}
