use serde::{Deserialize, Deserializer, Serialize};
use thiserror::Error;

use crate::settings::ProcessFilter;

/// Current document format (v13 = onError goto, var ops, function contract, reference coords).
pub const SCHEMA_VERSION_CURRENT: u32 = 13;
pub const SCHEMA_VERSION_V13: u32 = 13;
pub const SCHEMA_VERSION_V12: u32 = 12;
pub const SCHEMA_VERSION_V11: u32 = 11;
pub const SCHEMA_VERSION_V10: u32 = 10;
pub const SCHEMA_VERSION_V9: u32 = 9;
pub const SCHEMA_VERSION_V8: u32 = 8;
pub const SCHEMA_VERSION_V6: u32 = 6;
pub const SCHEMA_VERSION_V7: u32 = 7;
pub const SCHEMA_VERSION_V5: u32 = 5;
pub const SCHEMA_VERSION_V4: u32 = 4;
pub const SCHEMA_VERSION_V3: u32 = 3;
pub const SCHEMA_VERSION_V2: u32 = 2;
pub const SCHEMA_VERSION_V1: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MacroDocument {
    pub schema_version: u32,
    pub name: String,
    /// Optional free-text description shown in the macro inspector.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    pub trigger: Trigger,
    /// How many times to run the action list. `0` = until cancelled.
    #[serde(default = "default_repeat")]
    pub repeat_count: u32,
    /// Per-macro override of the global process filter from settings.
    #[serde(default, rename = "processFilter")]
    pub process_filter: MacroProcessFilterMode,
    #[serde(default, rename = "localProcessFilter")]
    pub local_process_filter: ProcessFilter,
    /// When false, `http.request` is blocked.
    #[serde(default, rename = "allowNetwork")]
    pub allow_network: bool,
    /// When false, `process.run` is blocked.
    #[serde(default, rename = "allowProcess")]
    pub allow_process: bool,
    /// Multiplier applied to `delay` actions at runtime (`1.0` = normal).
    #[serde(default = "default_delay_scale", rename = "delayScale")]
    pub delay_scale: f64,
    /// When an action fails: stop (default) or continue.
    #[serde(default, rename = "onError")]
    pub on_error: MacroOnError,
    /// Optional library / filter tags.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// `"macro"` (default) or `"function"` for reusable callable sequences.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    /// Declared parameter names when `kind` is `"function"`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub params: Vec<String>,
    /// Delay used by `onError: retryDelay`.
    #[serde(default = "default_retry_delay_ms", rename = "retryDelayMs")]
    pub retry_delay_ms: u64,
    /// Label jumped to when `onError` is `goto`.
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "onErrorGoto")]
    pub on_error_goto: Option<String>,
    /// Max retry attempts when `onError` is retry / retryDelay.
    #[serde(default = "default_max_retries", rename = "maxRetries")]
    pub max_retries: u32,
    /// Cap for infinite `repeatCount: 0` (0 = default 10000).
    #[serde(default = "default_max_repeat_iterations", rename = "maxRepeatIterations")]
    pub max_repeat_iterations: u32,
    /// Default values for function params.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty", rename = "paramDefaults")]
    pub param_defaults: std::collections::HashMap<String, MacroValue>,
    /// Declared function return variable names.
    #[serde(default, skip_serializing_if = "Vec::is_empty", rename = "returnVars")]
    pub return_vars: Vec<String>,
    /// Coordinate space: `absolute` | `window` | `reference`.
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "coordSpace")]
    pub coord_space: Option<String>,
    /// Reference origin X when `coordSpace` is `reference`.
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "refX")]
    pub ref_x: Option<i32>,
    /// Reference origin Y when `coordSpace` is `reference`.
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "refY")]
    pub ref_y: Option<i32>,
    /// Optional breakpoint conditions keyed by action id.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty", rename = "breakpointWhen")]
    pub breakpoint_when: std::collections::HashMap<String, Condition>,
    /// Per-action onError override keyed by action id.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty", rename = "actionOnError")]
    pub action_on_error: std::collections::HashMap<String, MacroOnError>,
    /// Per-action retry delay (ms) keyed by action id.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty", rename = "actionRetryDelayMs")]
    pub action_retry_delay_ms: std::collections::HashMap<String, u64>,
    /// Per-action goto label when onError is goto.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty", rename = "actionOnErrorGoto")]
    pub action_on_error_goto: std::collections::HashMap<String, String>,
    /// Per-action max retries keyed by action id.
    #[serde(default, skip_serializing_if = "std::collections::HashMap::is_empty", rename = "actionMaxRetries")]
    pub action_max_retries: std::collections::HashMap<String, u32>,
    /// When true, mouse coords are relative to the foreground window origin.
    #[serde(default, rename = "windowRelative")]
    pub window_relative: bool,
    #[serde(deserialize_with = "deserialize_action_list")]
    pub actions: Vec<ActionNode>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum MacroOnError {
    #[default]
    Stop,
    Continue,
    Retry,
    RetryDelay,
    Goto,
}

fn default_delay_scale() -> f64 {
    1.0
}

fn default_retry_delay_ms() -> u64 {
    250
}

fn default_max_retries() -> u32 {
    3
}

fn default_max_repeat_iterations() -> u32 {
    10_000
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum MacroProcessFilterMode {
    #[default]
    Inherit,
    Off,
    Local,
}

fn default_repeat() -> u32 {
    1
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeyMods {
    #[serde(default)]
    pub ctrl: bool,
    #[serde(default)]
    pub alt: bool,
    #[serde(default)]
    pub shift: bool,
    #[serde(default)]
    pub win: bool,
}

impl KeyMods {
    pub fn any(self) -> bool {
        self.ctrl || self.alt || self.shift || self.win
    }
}

/// How [`Trigger::ForegroundProcess`] / [`Trigger::WindowTitle`] match.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ExeMatchMode {
    #[default]
    Eq,
    Contains,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Trigger {
    Hotkey {
        key: String,
        #[serde(default)]
        mods: KeyMods,
    },
    /// Fire on mouse button down (global). Does not swallow the click.
    Mouse {
        /// `left` | `right` | `middle`
        button: String,
        #[serde(default)]
        mods: KeyMods,
    },
    Manual,
    /// Fire once at local `hour`:`minute` (edge per calendar minute).
    /// `weekdays`: optional bitmask Mon=bit0 … Sun=bit6; `None` = every day.
    Schedule {
        hour: u8,
        minute: u8,
        #[serde(default)]
        weekdays: Option<u8>,
    },
    /// Fire on rising edge when the foreground process matches `exe`.
    ForegroundProcess {
        exe: String,
        #[serde(default, rename = "match")]
        match_mode: ExeMatchMode,
    },
    /// Fire on rising edge when the foreground window title matches `pattern`.
    /// Optional `exe` further restricts to that process basename.
    WindowTitle {
        pattern: String,
        #[serde(default, rename = "match")]
        match_mode: ExeMatchMode,
        #[serde(default)]
        exe: Option<String>,
    },
    /// Fire when file `path` appears / changes (mtime or existence rising edge).
    FileWatch {
        path: String,
        /// `change` = mtime/size change · `exists` = path becomes present
        #[serde(default = "default_file_watch_mode")]
        mode: String,
    },
    /// Fire when clipboard sequence number changes (any new clipboard content).
    Clipboard {
        #[serde(default)]
        contains: Option<String>,
    },
    /// Fire when user idle time reaches `idleMs` (rising edge once per idle episode).
    Idle {
        #[serde(default = "default_idle_ms", rename = "idleMs")]
        idle_ms: u64,
    },
    /// Fire when screen pixel at (x,y) matches `color` within `tolerance`.
    Pixel {
        x: i32,
        y: i32,
        color: String,
        #[serde(default = "default_pixel_tol")]
        tolerance: u8,
    },
    /// Fire when a matching process is no longer running (falling edge).
    ProcessClose {
        exe: String,
        #[serde(default, rename = "match")]
        match_mode: ExeMatchMode,
    },
    /// Fire when a PNG template appears on screen (rising edge).
    Image {
        path: String,
        #[serde(default = "default_image_threshold")]
        threshold: u8,
    },
    /// Fire when an in-process `event.emit` with this name is published.
    InternalEvent {
        name: String,
    },
}

/// Scalar or structured value stored in the macro environment.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum MacroValue {
    Bool(bool),
    Number(f64),
    List(Vec<MacroValue>),
    Object(std::collections::BTreeMap<String, MacroValue>),
    String(String),
}

/// Absolute-screen control points for a cubic Bézier mouse path.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MouseMoveCurve {
    #[serde(rename = "c1x")]
    pub c1x: i32,
    #[serde(rename = "c1y")]
    pub c1y: i32,
    #[serde(rename = "c2x")]
    pub c2x: i32,
    #[serde(rename = "c2y")]
    pub c2y: i32,
}

/// Argument passed into a nested `macro.run` child environment.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MacroRunArg {
    pub name: String,
    pub value: MacroValue,
}

/// Map a child variable back into the parent after `macro.run`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct MacroRunReturn {
    pub from: String,
    pub to: String,
}

/// Left/right side of a condition: literal or `{ "var": "name" }`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(untagged)]
pub enum Operand {
    Var { var: String },
    Literal(MacroValue),
}

impl Default for Operand {
    fn default() -> Self {
        Self::Literal(MacroValue::Number(0.0))
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum CompareOp {
    #[default]
    Eq,
    Ne,
    Gt,
    Lt,
    Gte,
    Lte,
    /// String contains (coerced to string).
    Contains,
    /// String starts with (coerced to string).
    #[serde(rename = "startsWith")]
    StartsWith,
    /// String ends with (coerced to string).
    #[serde(rename = "endsWith")]
    EndsWith,
    /// Left string is empty / whitespace-only (`right` ignored).
    Empty,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Condition {
    /// When set, `left`/`op`/`right` are ignored (except unused placeholders).
    /// Known predicates: `process.eq`, `process.contains`, `process.running`,
    /// `window.title.eq`, `window.title.contains`, `pixel.color`, `mouse.inRect`,
    /// `key.down`, `time.compare`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub predicate: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    /// Extra fields for non-compare predicates (coords, color, mods, …).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Value>,
    #[serde(default)]
    pub left: Operand,
    #[serde(default)]
    pub op: CompareOp,
    #[serde(default)]
    pub right: Operand,
    /// All nested conditions must be true.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub all: Option<Vec<Condition>>,
    /// Any nested condition must be true.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub any: Option<Vec<Condition>>,
    /// Nested condition is inverted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub not: Option<Box<Condition>>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HttpHeader {
    pub name: String,
    pub value: String,
}

/// One point for [`ActionNode::MouseMultiClick`].
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MultiClickPoint {
    pub x: i32,
    pub y: i32,
    #[serde(default = "default_button")]
    pub button: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type")]
pub enum ActionNode {
    #[serde(rename = "mouse.click")]
    MouseClick {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_button")]
        button: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
        #[serde(default = "default_click_count")]
        count: u32,
        #[serde(default, rename = "postDelayMs", skip_serializing_if = "Option::is_none")]
        post_delay_ms: Option<u64>,
        #[serde(default, rename = "jitterPx", skip_serializing_if = "Option::is_none")]
        jitter_px: Option<u32>,
        #[serde(default, rename = "returnToPosition", skip_serializing_if = "Option::is_none")]
        return_to_position: Option<bool>,
        /// `"count"` (default) or `"cps"` — CPS spaces clicks by 1000/cps ms.
        #[serde(default, rename = "repeatMode", skip_serializing_if = "Option::is_none")]
        repeat_mode: Option<String>,
        /// Clicks per second when `repeatMode` is `cps` (clamped 0.1–100).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        cps: Option<f64>,
        /// Delay before the first click of this action (ms).
        #[serde(default, rename = "initialDelayMs", skip_serializing_if = "Option::is_none")]
        initial_delay_ms: Option<u64>,
        /// Random ±ms applied to inter-click / post delays.
        #[serde(default, rename = "jitterMs", skip_serializing_if = "Option::is_none")]
        jitter_ms: Option<u64>,
        /// Hold duration before release (ms). 0/absent = click immédiat.
        #[serde(default, rename = "holdMs", skip_serializing_if = "Option::is_none")]
        hold_ms: Option<u64>,
    },
    /// Parallel PostMessage clicks at multiple screen points (no cursor move).
    #[serde(rename = "mouse.multiClick")]
    MouseMultiClick {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        points: Vec<MultiClickPoint>,
        /// Optional window title substring — all points target that HWND.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        /// Optional process basename to disambiguate HWND lookup.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exe: Option<String>,
        #[serde(default, rename = "postDelayMs", skip_serializing_if = "Option::is_none")]
        post_delay_ms: Option<u64>,
    },
    #[serde(rename = "mouse.move")]
    MouseMove {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
        #[serde(default)]
        relative: bool,
        /// Animate the move over this many ms (teleport if absent/0).
        #[serde(default, rename = "durationMs", skip_serializing_if = "Option::is_none")]
        duration_ms: Option<u64>,
        /// Absolute-screen cubic Bézier controls (C1, C2) for the path.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        curve: Option<MouseMoveCurve>,
    },
    #[serde(rename = "mouse.down")]
    MouseDown {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_button")]
        button: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
    },
    #[serde(rename = "mouse.up")]
    MouseUp {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_button")]
        button: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
    },
    #[serde(rename = "mouse.wheel")]
    MouseWheel {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        delta: i32,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
        /// `vertical` (default) or `horizontal`.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        axis: Option<String>,
    },
    #[serde(rename = "delay")]
    Delay {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        ms: u64,
    },
    #[serde(rename = "process.run")]
    ProcessRun {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        command: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default = "default_wait")]
        wait: bool,
        #[serde(default, rename = "timeoutMs")]
        timeout_ms: Option<u64>,
    },
    #[serde(rename = "http.request")]
    HttpRequest {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_method")]
        method: String,
        url: String,
        #[serde(default)]
        body: Option<String>,
        #[serde(default = "default_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default)]
        headers: Vec<HttpHeader>,
        #[serde(default, rename = "statusVar")]
        status_var: Option<String>,
        #[serde(default, rename = "bodyVar")]
        body_var: Option<String>,
        /// When true, status >= 400 aborts the macro with an error.
        #[serde(default, rename = "failOnStatus")]
        fail_on_status: bool,
    },
    #[serde(rename = "json.path")]
    JsonPath {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "sourceVar")]
        source_var: String,
        /// Dot-separated path into a JSON value (e.g. `user.name` or `items.0.id`).
        path: String,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
    /// Run another library macro nested in this VM (depth ≤ 3).
    #[serde(rename = "macro.run")]
    MacroRun {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "macroId")]
        macro_id: String,
        /// Variables injected into the child macro environment.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        args: Vec<MacroRunArg>,
        /// Copy child vars back into the parent env after the nested run.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        returns: Vec<MacroRunReturn>,
    },
    /// Stop the current macro and start a clicker preset (engine handoff).
    #[serde(rename = "clicker.start")]
    ClickerStart {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "presetId")]
        preset_id: String,
    },
    #[serde(rename = "key.tap")]
    KeyTap {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        key: String,
        #[serde(default)]
        mods: KeyMods,
        /// Hold duration before release (ms). 0/absent = tap immédiat.
        #[serde(default, rename = "holdMs", skip_serializing_if = "Option::is_none")]
        hold_ms: Option<u64>,
    },
    #[serde(rename = "key.down")]
    KeyDown {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        key: String,
        #[serde(default)]
        mods: KeyMods,
    },
    #[serde(rename = "key.up")]
    KeyUp {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        key: String,
        #[serde(default)]
        mods: KeyMods,
    },
    #[serde(rename = "clipboard.set")]
    ClipboardSet {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        text: String,
    },
    #[serde(rename = "clipboard.get")]
    ClipboardGet {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    #[serde(rename = "var.set")]
    VarSet {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        value: MacroValue,
    },
    #[serde(rename = "control.if")]
    ControlIf {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        condition: Condition,
        #[serde(deserialize_with = "deserialize_action_list")]
        then: Vec<ActionNode>,
        #[serde(default, rename = "else", deserialize_with = "deserialize_action_list")]
        else_branch: Vec<ActionNode>,
    },
    #[serde(rename = "control.while")]
    ControlWhile {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        condition: Condition,
        #[serde(deserialize_with = "deserialize_action_list")]
        body: Vec<ActionNode>,
        #[serde(default = "default_max_while_iters", rename = "maxIterations")]
        max_iterations: u32,
    },
    /// Bring a window matching `title` (substring) to the foreground.
    #[serde(rename = "window.focus")]
    WindowFocus {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
    },
    /// Show a native toast / balloon notification.
    #[serde(rename = "app.notify")]
    AppNotify {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        #[serde(default)]
        body: String,
    },
    /// Copy a file (gated by allowProcess).
    #[serde(rename = "file.copy")]
    FileCopy {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        from: String,
        to: String,
    },
    /// Save a named checkpoint (env marker) for resume.
    #[serde(rename = "checkpoint.save")]
    CheckpointSave {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    /// Jump playback to the matching `checkpoint.save`.
    #[serde(rename = "checkpoint.resume")]
    CheckpointResume {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    /// Wait until a template PNG matches the screen at (x, y) within threshold %.
    #[serde(rename = "screen.image")]
    ScreenImage {
        id: String,

        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        x: i32,
        y: i32,
        #[serde(default = "default_image_threshold")]
        threshold: u8,
        #[serde(default, rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default)]
        x2: Option<i32>,
        #[serde(default)]
        y2: Option<i32>,
        #[serde(default, rename = "destX")]
        dest_x: Option<String>,
        #[serde(default, rename = "destY")]
        dest_y: Option<String>,
        #[serde(default, rename = "moveCursor")]
        move_cursor: bool,
    },
    /// Type a multi-character string (Unicode via clipboard paste or key events).
    #[serde(rename = "text.type")]
    TextType {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        text: String,
        /// Delay between characters (ms). 0/absent = collage presse-papiers.
        #[serde(default, rename = "intervalMs", skip_serializing_if = "Option::is_none")]
        interval_ms: Option<u64>,
        /// Random ±ms on `intervalMs`.
        #[serde(default, rename = "jitterMs", skip_serializing_if = "Option::is_none")]
        jitter_ms: Option<u64>,
    },
    #[serde(rename = "wait.until")]
    WaitUntil {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        condition: Condition,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default = "default_wait_poll", rename = "pollMs")]
        poll_ms: u64,
        #[serde(default = "default_on_timeout", rename = "onTimeout")]
        on_timeout: String,
    },
    #[serde(rename = "control.break")]
    ControlBreak {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
    },
    #[serde(rename = "control.continue")]
    ControlContinue {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
    },
    #[serde(rename = "control.label")]
    ControlLabel {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    #[serde(rename = "control.goto")]
    ControlGoto {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        label: String,
    },
    #[serde(rename = "var.math")]
    VarMath {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        op: String,
        value: MacroValue,
    },
    #[serde(rename = "dialog.message")]
    DialogMessage {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        title: String,
        text: String,
    },
    #[serde(rename = "dialog.confirm")]
    DialogConfirm {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        title: String,
        text: String,
        #[serde(default, rename = "destVar")]
        dest_var: Option<String>,
    },
    #[serde(rename = "dialog.prompt")]
    DialogPrompt {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        title: String,
        text: String,
        #[serde(rename = "destVar")]
        dest_var: String,
        #[serde(default)]
        default: String,
    },
    #[serde(rename = "window.close")]
    WindowClose {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
    },
    /// Background click on a window (PostMessage, no focus steal).
    #[serde(rename = "window.click")]
    WindowClick {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        x: i32,
        y: i32,
        #[serde(default = "default_button")]
        button: String,
        #[serde(default = "default_click_count")]
        count: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exe: Option<String>,
    },
    /// Background key tap on a window (PostMessage, no focus steal).
    #[serde(rename = "window.key")]
    WindowKey {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        key: String,
        #[serde(default)]
        mods: KeyMods,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        exe: Option<String>,
    },
    #[serde(rename = "window.state")]
    WindowState {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        state: String,
    },
    #[serde(rename = "window.visibility")]
    WindowVisibility {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        #[serde(default = "default_true")]
        visible: bool,
    },
    #[serde(rename = "window.move")]
    WindowMove {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        x: i32,
        y: i32,
    },
    #[serde(rename = "window.resize")]
    WindowResize {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        #[serde(rename = "w")]
        width: i32,
        #[serde(rename = "h")]
        height: i32,
    },
    #[serde(rename = "window.get")]
    WindowGet {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        #[serde(default = "default_out_prefix", rename = "outPrefix")]
        out_prefix: String,
    },
    #[serde(rename = "file.move")]
    FileMove {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        from: String,
        to: String,
    },
    #[serde(rename = "file.delete")]
    FileDelete {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
    },
    #[serde(rename = "file.rename")]
    FileRename {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        from: String,
        to: String,
    },
    #[serde(rename = "file.read")]
    FileRead {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
    #[serde(rename = "file.write")]
    FileWrite {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        text: String,
    },
    #[serde(rename = "file.append")]
    FileAppend {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        text: String,
    },
    #[serde(rename = "folder.create")]
    FolderCreate {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
    },
    #[serde(rename = "folder.delete")]
    FolderDelete {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
    },
    #[serde(rename = "folder.zip")]
    FolderZip {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        from: String,
        to: String,
    },
    #[serde(rename = "folder.unzip")]
    FolderUnzip {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        from: String,
        to: String,
    },
    #[serde(rename = "screen.pixel")]
    ScreenPixel {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
    #[serde(rename = "screen.findPixel")]
    ScreenFindPixel {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        color: String,
        #[serde(default = "default_pixel_tol")]
        tolerance: u8,
        #[serde(default)]
        x1: Option<i32>,
        #[serde(default)]
        y1: Option<i32>,
        #[serde(default)]
        x2: Option<i32>,
        #[serde(default)]
        y2: Option<i32>,
        #[serde(default, rename = "destX")]
        dest_x: Option<String>,
        #[serde(default, rename = "destY")]
        dest_y: Option<String>,
        #[serde(default, rename = "moveCursor")]
        move_cursor: bool,
    },
    #[serde(rename = "screen.capture")]
    ScreenCapture {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        #[serde(default)]
        x: Option<i32>,
        #[serde(default)]
        y: Option<i32>,
        #[serde(default)]
        w: Option<i32>,
        #[serde(default)]
        h: Option<i32>,
    },
    #[serde(rename = "mouse.drag")]
    MouseDrag {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_button")]
        button: String,
        x1: i32,
        y1: i32,
        x2: i32,
        y2: i32,
    },
    #[serde(rename = "app.launch")]
    AppLaunch {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        #[serde(default)]
        args: Vec<String>,
    },
    #[serde(rename = "app.url")]
    AppUrl {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        url: String,
    },
    #[serde(rename = "app.beep")]
    AppBeep {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
    },
    #[serde(rename = "system.shutdown")]
    SystemShutdown {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
    },
    #[serde(rename = "system.sleep")]
    SystemSleep {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
    },
    #[serde(rename = "clipboard.clear")]
    ClipboardClear {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
    },
    #[serde(rename = "clipboard.math")]
    ClipboardMath {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_one")]
        delta: f64,
    },
    #[serde(rename = "wait.window")]
    WaitWindow {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        title: String,
        #[serde(default = "default_true")]
        appear: bool,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
    },
    #[serde(rename = "wait.process")]
    WaitProcess {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        exe: String,
        #[serde(default = "default_true")]
        appear: bool,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
    },
    #[serde(rename = "wait.pixel")]
    WaitPixel {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
        color: String,
        #[serde(default = "default_pixel_tol")]
        tolerance: u8,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
    },
    #[serde(rename = "wait.image")]
    WaitImage {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        x: i32,
        y: i32,
        #[serde(default = "default_image_threshold")]
        threshold: u8,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
    },
    #[serde(rename = "wait.user")]
    WaitUser {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        key: Option<String>,
        #[serde(default)]
        mods: KeyMods,
        #[serde(default, rename = "mouseMove")]
        mouse_move: bool,
        #[serde(default, rename = "timeoutMs")]
        timeout_ms: Option<u64>,
    },
    #[serde(rename = "text.replace")]
    TextReplace {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "sourceVar")]
        source_var: String,
        pattern: String,
        replacement: String,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
    #[serde(rename = "text.transform")]
    TextTransform {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "sourceVar")]
        source_var: String,
        op: String,
        #[serde(rename = "destVar")]
        dest_var: String,
        #[serde(default)]
        arg: String,
    },
    #[serde(rename = "text.typeDate")]
    TextTypeDate {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default = "default_date_fmt")]
        format: String,
    },
    #[serde(rename = "text.typeEnv")]
    TextTypeEnv {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    #[serde(rename = "var.datetime")]
    VarDatetime {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "destVar")]
        dest_var: String,
        #[serde(default = "default_date_fmt")]
        format: String,
        /// `string` (default) or `number` (timestamp ms).
        #[serde(default, skip_serializing_if = "Option::is_none", rename = "as")]
        as_type: Option<String>,
    },
    #[serde(rename = "var.copy")]
    VarCopy {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        from: String,
        to: String,
    },
    #[serde(rename = "var.reset")]
    VarReset {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    #[serde(rename = "var.convert")]
    VarConvert {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        #[serde(rename = "toType")]
        to_type: String,
    },
    #[serde(rename = "var.append")]
    VarAppend {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        value: MacroValue,
    },
    #[serde(rename = "uia.click")]
    UiaClick {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "windowTitle")]
        window_title: String,
        #[serde(default, rename = "automationId")]
        automation_id: Option<String>,
        #[serde(default)]
        name: Option<String>,
    },
    #[serde(rename = "uia.setValue")]
    UiaSetValue {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "windowTitle")]
        window_title: String,
        #[serde(default, rename = "automationId")]
        automation_id: Option<String>,
        #[serde(default)]
        name: Option<String>,
        value: String,
    },
    /// OCR screen region → variable (Windows.Media.Ocr).
    #[serde(rename = "screen.ocr")]
    ScreenOcr {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
        x2: i32,
        y2: i32,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
    /// Wait until OCR text in region contains needle.
    #[serde(rename = "wait.ocr")]
    WaitOcr {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        x: i32,
        y: i32,
        x2: i32,
        y2: i32,
        contains: String,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default, rename = "destVar")]
        dest_var: Option<String>,
    },

    /// Visual comment / separator in the action list (no-op at runtime).
    #[serde(rename = "meta.comment")]
    MetaComment {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        text: String,
    },

    /// Call a library function / macro with args/returns (same nesting as macro.run).
    #[serde(rename = "function.call")]
    FunctionCall {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(rename = "functionId")]
        function_id: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        args: Vec<MacroRunArg>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        returns: Vec<MacroRunReturn>,
    },
    #[serde(rename = "event.emit")]
    EventEmit {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        payload: Option<String>,
    },
    #[serde(rename = "event.wait")]
    EventWait {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        #[serde(default = "default_event_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default, rename = "destVar", skip_serializing_if = "Option::is_none")]
        dest_var: Option<String>,
    },
    /// Collapsible group of nested actions.
    #[serde(rename = "meta.group")]
    MetaGroup {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        color: Option<String>,
        #[serde(default)]
        actions: Vec<ActionNode>,
    },
    /// High-perf autoclicker block (runs ClickerSession). Children: point/zone/pixelGate.
    #[serde(rename = "click.loop")]
    ClickLoop {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        config: crate::clicker::ClickerConfig,
        #[serde(default, deserialize_with = "deserialize_action_list")]
        actions: Vec<ActionNode>,
    },
    #[serde(rename = "click.point")]
    ClickPoint {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        x: i32,
        #[serde(default)]
        y: i32,
        #[serde(default = "default_click_point_clicks")]
        clicks: u32,
        #[serde(default)]
        radius: i32,
        #[serde(default, rename = "pauseAfterMs")]
        pause_after_ms: u64,
    },
    #[serde(rename = "click.zone")]
    ClickZone {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        zone: crate::stop_zones::StopZone,
    },
    #[serde(rename = "click.pixelGate")]
    ClickPixelGate {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        #[serde(default)]
        x: i32,
        #[serde(default)]
        y: i32,
        #[serde(default)]
        r: u8,
        #[serde(default)]
        g: u8,
        #[serde(default)]
        b: u8,
        #[serde(default = "default_pixel_gate_tolerance")]
        tolerance: u8,
        #[serde(default = "crate::click_loop::default_pixel_gate_action")]
        action: crate::clicker::PixelConditionAction,
        #[serde(default, rename = "gateEnabled", skip_serializing_if = "Option::is_none")]
        gate_enabled: Option<bool>,
    },
    /// Hold a key or mouse button until a condition is true (or timeout).
    #[serde(rename = "input.until")]
    InputUntil {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        /// `key` or `mouse`.
        #[serde(default = "default_input_until_kind")]
        kind: String,
        #[serde(default)]
        key: String,
        #[serde(default = "default_button")]
        button: String,
        condition: Condition,
        #[serde(default = "default_wait_timeout", rename = "timeoutMs")]
        timeout_ms: u64,
        #[serde(default = "default_wait_poll", rename = "pollMs")]
        poll_ms: u64,
    },
    #[serde(rename = "mouse.moveRelative")]
    MouseMoveRelative {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        dx: i32,
        dy: i32,
    },
    #[serde(rename = "timer.start")]
    TimerStart {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
    },
    #[serde(rename = "timer.read")]
    TimerRead {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        name: String,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
    #[serde(rename = "log.write")]
    LogWrite {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        message: String,
    },
    #[serde(rename = "file.exists")]
    FileExists {
        id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        enabled: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        repeat: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        breakpoint: Option<bool>,
        path: String,
        #[serde(rename = "destVar")]
        dest_var: String,
    },
}

fn default_click_point_clicks() -> u32 {
    1
}

fn default_pixel_gate_tolerance() -> u8 {
    12
}

impl ActionNode {
    pub fn is_enabled(&self) -> bool {
        let enabled = match self {
            Self::MouseClick { enabled, .. }
            | Self::MouseMultiClick { enabled, .. }
            | Self::MouseMove { enabled, .. }
            | Self::MouseDown { enabled, .. }
            | Self::MouseUp { enabled, .. }
            | Self::MouseWheel { enabled, .. }
            | Self::Delay { enabled, .. }
            | Self::ProcessRun { enabled, .. }
            | Self::HttpRequest { enabled, .. }
            | Self::JsonPath { enabled, .. }
            | Self::MacroRun { enabled, .. }
            | Self::ClickerStart { enabled, .. }
            | Self::KeyTap { enabled, .. }
            | Self::KeyDown { enabled, .. }
            | Self::KeyUp { enabled, .. }
            | Self::ClipboardSet { enabled, .. }
            | Self::ClipboardGet { enabled, .. }
            | Self::VarSet { enabled, .. }
            | Self::ControlIf { enabled, .. }
            | Self::ControlWhile { enabled, .. }
            | Self::WindowFocus { enabled, .. }
            | Self::AppNotify { enabled, .. }
            | Self::FileCopy { enabled, .. }
            | Self::CheckpointSave { enabled, .. }
            | Self::CheckpointResume { enabled, .. }
            | Self::ScreenImage { enabled, .. }
            | Self::TextType { enabled, .. }
            | Self::WaitUntil { enabled, .. }
            | Self::ControlBreak { enabled, .. }
            | Self::ControlContinue { enabled, .. }
            | Self::ControlLabel { enabled, .. }
            | Self::ControlGoto { enabled, .. }
            | Self::VarMath { enabled, .. }
            | Self::DialogMessage { enabled, .. }
            | Self::DialogConfirm { enabled, .. }
            | Self::DialogPrompt { enabled, .. }
            | Self::WindowClose { enabled, .. }
            | Self::WindowClick { enabled, .. }
            | Self::WindowKey { enabled, .. }
            | Self::WindowState { enabled, .. }
            | Self::WindowVisibility { enabled, .. }
            | Self::WindowMove { enabled, .. }
            | Self::WindowResize { enabled, .. }
            | Self::WindowGet { enabled, .. }
            | Self::FileMove { enabled, .. }
            | Self::FileDelete { enabled, .. }
            | Self::FileRename { enabled, .. }
            | Self::FileRead { enabled, .. }
            | Self::FileWrite { enabled, .. }
            | Self::FileAppend { enabled, .. }
            | Self::FolderCreate { enabled, .. }
            | Self::FolderDelete { enabled, .. }
            | Self::FolderZip { enabled, .. }
            | Self::FolderUnzip { enabled, .. }
            | Self::ScreenPixel { enabled, .. }
            | Self::ScreenFindPixel { enabled, .. }
            | Self::ScreenCapture { enabled, .. }
            | Self::MouseDrag { enabled, .. }
            | Self::AppLaunch { enabled, .. }
            | Self::AppUrl { enabled, .. }
            | Self::AppBeep { enabled, .. }
            | Self::SystemShutdown { enabled, .. }
            | Self::SystemSleep { enabled, .. }
            | Self::ClipboardClear { enabled, .. }
            | Self::ClipboardMath { enabled, .. }
            | Self::WaitWindow { enabled, .. }
            | Self::WaitProcess { enabled, .. }
            | Self::WaitPixel { enabled, .. }
            | Self::WaitImage { enabled, .. }
            | Self::WaitUser { enabled, .. }
            | Self::TextReplace { enabled, .. }
            | Self::TextTransform { enabled, .. }
            | Self::TextTypeDate { enabled, .. }
            | Self::TextTypeEnv { enabled, .. }
            | Self::VarDatetime { enabled, .. }
            | Self::VarCopy { enabled, .. }
            | Self::VarReset { enabled, .. }
            | Self::VarConvert { enabled, .. }
            | Self::VarAppend { enabled, .. }
            | Self::UiaClick { enabled, .. }
            | Self::UiaSetValue { enabled, .. }
            | Self::ScreenOcr { enabled, .. }
            | Self::WaitOcr { enabled, .. }
            | Self::MetaComment { enabled, .. }
            | Self::MetaGroup { enabled, .. }
            | Self::FunctionCall { enabled, .. }
            | Self::EventEmit { enabled, .. }
            | Self::EventWait { enabled, .. }
            | Self::ClickLoop { enabled, .. }
            | Self::ClickPoint { enabled, .. }
            | Self::ClickZone { enabled, .. }
            | Self::ClickPixelGate { enabled, .. }
            | Self::InputUntil { enabled, .. }
            | Self::MouseMoveRelative { enabled, .. }
            | Self::TimerStart { enabled, .. }
            | Self::TimerRead { enabled, .. }
            | Self::LogWrite { enabled, .. }
            | Self::FileExists { enabled, .. } => enabled,
        };
        enabled.unwrap_or(true)
    }

    /// Stable action id.
    pub fn id(&self) -> &str {
        match self {
            Self::MouseClick { id, .. }
            | Self::MouseMultiClick { id, .. }
            | Self::MouseMove { id, .. }
            | Self::MouseDown { id, .. }
            | Self::MouseUp { id, .. }
            | Self::MouseWheel { id, .. }
            | Self::Delay { id, .. }
            | Self::ProcessRun { id, .. }
            | Self::HttpRequest { id, .. }
            | Self::JsonPath { id, .. }
            | Self::MacroRun { id, .. }
            | Self::ClickerStart { id, .. }
            | Self::KeyTap { id, .. }
            | Self::KeyDown { id, .. }
            | Self::KeyUp { id, .. }
            | Self::ClipboardSet { id, .. }
            | Self::ClipboardGet { id, .. }
            | Self::VarSet { id, .. }
            | Self::ControlIf { id, .. }
            | Self::ControlWhile { id, .. }
            | Self::WindowFocus { id, .. }
            | Self::AppNotify { id, .. }
            | Self::FileCopy { id, .. }
            | Self::CheckpointSave { id, .. }
            | Self::CheckpointResume { id, .. }
            | Self::ScreenImage { id, .. }
            | Self::TextType { id, .. }
            | Self::WaitUntil { id, .. }
            | Self::ControlBreak { id, .. }
            | Self::ControlContinue { id, .. }
            | Self::ControlLabel { id, .. }
            | Self::ControlGoto { id, .. }
            | Self::VarMath { id, .. }
            | Self::DialogMessage { id, .. }
            | Self::DialogConfirm { id, .. }
            | Self::DialogPrompt { id, .. }
            | Self::WindowClose { id, .. }
            | Self::WindowClick { id, .. }
            | Self::WindowKey { id, .. }
            | Self::WindowState { id, .. }
            | Self::WindowVisibility { id, .. }
            | Self::WindowMove { id, .. }
            | Self::WindowResize { id, .. }
            | Self::WindowGet { id, .. }
            | Self::FileMove { id, .. }
            | Self::FileDelete { id, .. }
            | Self::FileRename { id, .. }
            | Self::FileRead { id, .. }
            | Self::FileWrite { id, .. }
            | Self::FileAppend { id, .. }
            | Self::FolderCreate { id, .. }
            | Self::FolderDelete { id, .. }
            | Self::FolderZip { id, .. }
            | Self::FolderUnzip { id, .. }
            | Self::ScreenPixel { id, .. }
            | Self::ScreenFindPixel { id, .. }
            | Self::ScreenCapture { id, .. }
            | Self::MouseDrag { id, .. }
            | Self::AppLaunch { id, .. }
            | Self::AppUrl { id, .. }
            | Self::AppBeep { id, .. }
            | Self::SystemShutdown { id, .. }
            | Self::SystemSleep { id, .. }
            | Self::ClipboardClear { id, .. }
            | Self::ClipboardMath { id, .. }
            | Self::WaitWindow { id, .. }
            | Self::WaitProcess { id, .. }
            | Self::WaitPixel { id, .. }
            | Self::WaitImage { id, .. }
            | Self::WaitUser { id, .. }
            | Self::TextReplace { id, .. }
            | Self::TextTransform { id, .. }
            | Self::TextTypeDate { id, .. }
            | Self::TextTypeEnv { id, .. }
            | Self::VarDatetime { id, .. }
            | Self::VarCopy { id, .. }
            | Self::VarReset { id, .. }
            | Self::VarConvert { id, .. }
            | Self::VarAppend { id, .. }
            | Self::UiaClick { id, .. }
            | Self::UiaSetValue { id, .. }
            | Self::ScreenOcr { id, .. }
            | Self::WaitOcr { id, .. }
            | Self::MetaComment { id, .. }
            | Self::MetaGroup { id, .. }
            | Self::FunctionCall { id, .. }
            | Self::EventEmit { id, .. }
            | Self::EventWait { id, .. }
            | Self::ClickLoop { id, .. }
            | Self::ClickPoint { id, .. }
            | Self::ClickZone { id, .. }
            | Self::ClickPixelGate { id, .. }
            | Self::InputUntil { id, .. }
            | Self::MouseMoveRelative { id, .. }
            | Self::TimerStart { id, .. }
            | Self::TimerRead { id, .. }
            | Self::LogWrite { id, .. }
            | Self::FileExists { id, .. } => id.as_str(),
        }
    }


    /// True when this step should pause the VM before running.
    pub fn has_breakpoint(&self) -> bool {
        let breakpoint = match self {
            Self::MouseClick { breakpoint, .. }
            | Self::MouseMultiClick { breakpoint, .. }
            | Self::MouseMove { breakpoint, .. }
            | Self::MouseDown { breakpoint, .. }
            | Self::MouseUp { breakpoint, .. }
            | Self::MouseWheel { breakpoint, .. }
            | Self::Delay { breakpoint, .. }
            | Self::ProcessRun { breakpoint, .. }
            | Self::HttpRequest { breakpoint, .. }
            | Self::JsonPath { breakpoint, .. }
            | Self::MacroRun { breakpoint, .. }
            | Self::ClickerStart { breakpoint, .. }
            | Self::KeyTap { breakpoint, .. }
            | Self::KeyDown { breakpoint, .. }
            | Self::KeyUp { breakpoint, .. }
            | Self::ClipboardSet { breakpoint, .. }
            | Self::ClipboardGet { breakpoint, .. }
            | Self::VarSet { breakpoint, .. }
            | Self::ControlIf { breakpoint, .. }
            | Self::ControlWhile { breakpoint, .. }
            | Self::WindowFocus { breakpoint, .. }
            | Self::AppNotify { breakpoint, .. }
            | Self::FileCopy { breakpoint, .. }
            | Self::CheckpointSave { breakpoint, .. }
            | Self::CheckpointResume { breakpoint, .. }
            | Self::ScreenImage { breakpoint, .. }
            | Self::TextType { breakpoint, .. }
            | Self::WaitUntil { breakpoint, .. }
            | Self::ControlBreak { breakpoint, .. }
            | Self::ControlContinue { breakpoint, .. }
            | Self::ControlLabel { breakpoint, .. }
            | Self::ControlGoto { breakpoint, .. }
            | Self::VarMath { breakpoint, .. }
            | Self::DialogMessage { breakpoint, .. }
            | Self::DialogConfirm { breakpoint, .. }
            | Self::DialogPrompt { breakpoint, .. }
            | Self::WindowClose { breakpoint, .. }
            | Self::WindowClick { breakpoint, .. }
            | Self::WindowKey { breakpoint, .. }
            | Self::WindowState { breakpoint, .. }
            | Self::WindowVisibility { breakpoint, .. }
            | Self::WindowMove { breakpoint, .. }
            | Self::WindowResize { breakpoint, .. }
            | Self::WindowGet { breakpoint, .. }
            | Self::FileMove { breakpoint, .. }
            | Self::FileDelete { breakpoint, .. }
            | Self::FileRename { breakpoint, .. }
            | Self::FileRead { breakpoint, .. }
            | Self::FileWrite { breakpoint, .. }
            | Self::FileAppend { breakpoint, .. }
            | Self::FolderCreate { breakpoint, .. }
            | Self::FolderDelete { breakpoint, .. }
            | Self::FolderZip { breakpoint, .. }
            | Self::FolderUnzip { breakpoint, .. }
            | Self::ScreenPixel { breakpoint, .. }
            | Self::ScreenFindPixel { breakpoint, .. }
            | Self::ScreenCapture { breakpoint, .. }
            | Self::MouseDrag { breakpoint, .. }
            | Self::AppLaunch { breakpoint, .. }
            | Self::AppUrl { breakpoint, .. }
            | Self::AppBeep { breakpoint, .. }
            | Self::SystemShutdown { breakpoint, .. }
            | Self::SystemSleep { breakpoint, .. }
            | Self::ClipboardClear { breakpoint, .. }
            | Self::ClipboardMath { breakpoint, .. }
            | Self::WaitWindow { breakpoint, .. }
            | Self::WaitProcess { breakpoint, .. }
            | Self::WaitPixel { breakpoint, .. }
            | Self::WaitImage { breakpoint, .. }
            | Self::WaitUser { breakpoint, .. }
            | Self::TextReplace { breakpoint, .. }
            | Self::TextTransform { breakpoint, .. }
            | Self::TextTypeDate { breakpoint, .. }
            | Self::TextTypeEnv { breakpoint, .. }
            | Self::VarDatetime { breakpoint, .. }
            | Self::VarCopy { breakpoint, .. }
            | Self::VarReset { breakpoint, .. }
            | Self::VarConvert { breakpoint, .. }
            | Self::VarAppend { breakpoint, .. }
            | Self::UiaClick { breakpoint, .. }
            | Self::UiaSetValue { breakpoint, .. }
            | Self::ScreenOcr { breakpoint, .. }
            | Self::WaitOcr { breakpoint, .. }
            | Self::MetaComment { breakpoint, .. }
            | Self::MetaGroup { breakpoint, .. }
            | Self::FunctionCall { breakpoint, .. }
            | Self::EventEmit { breakpoint, .. }
            | Self::EventWait { breakpoint, .. }
            | Self::ClickLoop { breakpoint, .. }
            | Self::ClickPoint { breakpoint, .. }
            | Self::ClickZone { breakpoint, .. }
            | Self::ClickPixelGate { breakpoint, .. }
            | Self::InputUntil { breakpoint, .. }
            | Self::MouseMoveRelative { breakpoint, .. }
            | Self::TimerStart { breakpoint, .. }
            | Self::TimerRead { breakpoint, .. }
            | Self::LogWrite { breakpoint, .. }
            | Self::FileExists { breakpoint, .. } => breakpoint,
        };
        breakpoint.unwrap_or(false)
    }

    /// Per-step repeat (min 1). Comments always run once conceptually (still skipped if disabled).
    pub fn step_repeat(&self) -> u32 {
        let repeat = match self {
            Self::MouseClick { repeat, .. }
            | Self::MouseMultiClick { repeat, .. }
            | Self::MouseMove { repeat, .. }
            | Self::MouseDown { repeat, .. }
            | Self::MouseUp { repeat, .. }
            | Self::MouseWheel { repeat, .. }
            | Self::Delay { repeat, .. }
            | Self::ProcessRun { repeat, .. }
            | Self::HttpRequest { repeat, .. }
            | Self::JsonPath { repeat, .. }
            | Self::MacroRun { repeat, .. }
            | Self::ClickerStart { repeat, .. }
            | Self::KeyTap { repeat, .. }
            | Self::KeyDown { repeat, .. }
            | Self::KeyUp { repeat, .. }
            | Self::ClipboardSet { repeat, .. }
            | Self::ClipboardGet { repeat, .. }
            | Self::VarSet { repeat, .. }
            | Self::ControlIf { repeat, .. }
            | Self::ControlWhile { repeat, .. }
            | Self::WindowFocus { repeat, .. }
            | Self::AppNotify { repeat, .. }
            | Self::FileCopy { repeat, .. }
            | Self::CheckpointSave { repeat, .. }
            | Self::CheckpointResume { repeat, .. }
            | Self::ScreenImage { repeat, .. }
            | Self::TextType { repeat, .. }
            | Self::WaitUntil { repeat, .. }
            | Self::ControlBreak { repeat, .. }
            | Self::ControlContinue { repeat, .. }
            | Self::ControlLabel { repeat, .. }
            | Self::ControlGoto { repeat, .. }
            | Self::VarMath { repeat, .. }
            | Self::DialogMessage { repeat, .. }
            | Self::DialogConfirm { repeat, .. }
            | Self::DialogPrompt { repeat, .. }
            | Self::WindowClose { repeat, .. }
            | Self::WindowClick { repeat, .. }
            | Self::WindowKey { repeat, .. }
            | Self::WindowState { repeat, .. }
            | Self::WindowVisibility { repeat, .. }
            | Self::WindowMove { repeat, .. }
            | Self::WindowResize { repeat, .. }
            | Self::WindowGet { repeat, .. }
            | Self::FileMove { repeat, .. }
            | Self::FileDelete { repeat, .. }
            | Self::FileRename { repeat, .. }
            | Self::FileRead { repeat, .. }
            | Self::FileWrite { repeat, .. }
            | Self::FileAppend { repeat, .. }
            | Self::FolderCreate { repeat, .. }
            | Self::FolderDelete { repeat, .. }
            | Self::FolderZip { repeat, .. }
            | Self::FolderUnzip { repeat, .. }
            | Self::ScreenPixel { repeat, .. }
            | Self::ScreenFindPixel { repeat, .. }
            | Self::ScreenCapture { repeat, .. }
            | Self::MouseDrag { repeat, .. }
            | Self::AppLaunch { repeat, .. }
            | Self::AppUrl { repeat, .. }
            | Self::AppBeep { repeat, .. }
            | Self::SystemShutdown { repeat, .. }
            | Self::SystemSleep { repeat, .. }
            | Self::ClipboardClear { repeat, .. }
            | Self::ClipboardMath { repeat, .. }
            | Self::WaitWindow { repeat, .. }
            | Self::WaitProcess { repeat, .. }
            | Self::WaitPixel { repeat, .. }
            | Self::WaitImage { repeat, .. }
            | Self::WaitUser { repeat, .. }
            | Self::TextReplace { repeat, .. }
            | Self::TextTransform { repeat, .. }
            | Self::TextTypeDate { repeat, .. }
            | Self::TextTypeEnv { repeat, .. }
            | Self::VarDatetime { repeat, .. }
            | Self::VarCopy { repeat, .. }
            | Self::VarReset { repeat, .. }
            | Self::VarConvert { repeat, .. }
            | Self::VarAppend { repeat, .. }
            | Self::UiaClick { repeat, .. }
            | Self::UiaSetValue { repeat, .. }
            | Self::ScreenOcr { repeat, .. }
            | Self::WaitOcr { repeat, .. }
            | Self::MetaComment { repeat, .. }
            | Self::MetaGroup { repeat, .. }
            | Self::FunctionCall { repeat, .. }
            | Self::EventEmit { repeat, .. }
            | Self::EventWait { repeat, .. }
            | Self::ClickLoop { repeat, .. }
            | Self::ClickPoint { repeat, .. }
            | Self::ClickZone { repeat, .. }
            | Self::ClickPixelGate { repeat, .. }
            | Self::InputUntil { repeat, .. }
            | Self::MouseMoveRelative { repeat, .. }
            | Self::TimerStart { repeat, .. }
            | Self::TimerRead { repeat, .. }
            | Self::LogWrite { repeat, .. }
            | Self::FileExists { repeat, .. } => repeat,
        };
        (*repeat).unwrap_or(1).clamp(1, 9999)
    }

    /// Optional condition that must be true for a breakpoint to pause.
    pub fn breakpoint_condition(&self) -> Option<&Condition> {
        None
    }
}

fn default_image_threshold() -> u8 {
    85
}

fn default_wait_timeout() -> u64 { 30_000 }
fn default_event_wait_timeout() -> u64 { 30_000 }
fn default_wait_poll() -> u64 { 100 }
fn default_on_timeout() -> String { "fail".into() }
fn default_true() -> bool { true }
fn default_out_prefix() -> String { "win_".into() }
fn default_pixel_tol() -> u8 { 16 }
fn default_file_watch_mode() -> String { "change".into() }
fn default_idle_ms() -> u64 { 60_000 }
fn default_one() -> f64 { 1.0 }
fn default_date_fmt() -> String { "%Y-%m-%d".into() }
fn default_click_count() -> u32 { 1 }
fn default_input_until_kind() -> String { "key".into() }


/// Keep removed `script.run` skipped; reject any other unknown action type.
fn deserialize_action_list<'de, D>(deserializer: D) -> Result<Vec<ActionNode>, D::Error>
where
    D: Deserializer<'de>,
{
    let raw: Vec<serde_json::Value> = Vec::deserialize(deserializer)?;
    let mut out = Vec::with_capacity(raw.len());
    for (i, v) in raw.into_iter().enumerate() {
        let ty = v.get("type").and_then(|t| t.as_str()).unwrap_or("").to_string();
        if ty == "script.run" {
            continue;
        }
        match serde_json::from_value::<ActionNode>(v) {
            Ok(node) => out.push(node),
            Err(e) => {
                return Err(serde::de::Error::custom(format!(
                    "actions[{i}]: type d’action inconnu ou invalide « {ty} » ({e})"
                )));
            }
        }
    }
    Ok(out)
}

fn default_wait() -> bool {
    true
}

fn default_max_while_iters() -> u32 {
    10_000
}

fn default_button() -> String {
    "left".into()
}

fn default_method() -> String {
    "GET".into()
}

fn default_timeout() -> u64 {
    10_000
}

impl MacroDocument {
    pub fn new_empty(name: impl Into<String>) -> Self {
        Self {
            schema_version: SCHEMA_VERSION_CURRENT,
            name: name.into(),
            description: String::new(),
            trigger: Trigger::Manual,
            repeat_count: 1,
            process_filter: MacroProcessFilterMode::default(),
            local_process_filter: ProcessFilter::default(),
            allow_network: false,
            allow_process: false,
            delay_scale: 1.0,
            on_error: MacroOnError::Stop,
            tags: Vec::new(),
            kind: None,
            params: Vec::new(),
            retry_delay_ms: default_retry_delay_ms(),
            on_error_goto: None,
            max_retries: default_max_retries(),
            max_repeat_iterations: default_max_repeat_iterations(),
            param_defaults: std::collections::HashMap::new(),
            return_vars: Vec::new(),
            coord_space: None,
            ref_x: None,
            ref_y: None,
            breakpoint_when: std::collections::HashMap::new(),
            action_on_error: std::collections::HashMap::new(),
            action_retry_delay_ms: std::collections::HashMap::new(),
            action_on_error_goto: std::collections::HashMap::new(),
            action_max_retries: std::collections::HashMap::new(),
            window_relative: false,
            actions: Vec::new(),
        }
    }
}

fn actions_need_network(actions: &[ActionNode]) -> bool {
    for a in actions {
        match a {
            ActionNode::HttpRequest { .. } => return true,
            ActionNode::ControlIf {
                then,
                else_branch,
                ..
            } => {
                if actions_need_network(then) || actions_need_network(else_branch) {
                    return true;
                }
            }
            ActionNode::ControlWhile { body, .. } => {
                if actions_need_network(body) {
                    return true;
                }
            }
            ActionNode::MetaGroup { actions, .. }
            | ActionNode::ClickLoop { actions, .. } => {
                if actions_need_network(actions) {
                    return true;
                }
            }
            _ => {}
        }
    }
    false
}

fn actions_need_process(actions: &[ActionNode]) -> bool {
    for a in actions {
        match a {
            ActionNode::ProcessRun { .. }
            | ActionNode::FileCopy { .. }
            | ActionNode::FileMove { .. }
            | ActionNode::FileDelete { .. }
            | ActionNode::FileRename { .. }
            | ActionNode::FileRead { .. }
            | ActionNode::FileExists { .. }
            | ActionNode::FileWrite { .. }
            | ActionNode::FileAppend { .. }
            | ActionNode::FolderCreate { .. }
            | ActionNode::FolderDelete { .. }
            | ActionNode::FolderZip { .. }
            | ActionNode::FolderUnzip { .. }
            | ActionNode::AppLaunch { .. }
            | ActionNode::SystemShutdown { .. }
            | ActionNode::SystemSleep { .. } => return true,
            ActionNode::ControlIf {
                then,
                else_branch,
                ..
            } => {
                if actions_need_process(then) || actions_need_process(else_branch) {
                    return true;
                }
            }
            ActionNode::ControlWhile { body, .. } => {
                if actions_need_process(body) {
                    return true;
                }
            }
            ActionNode::MetaGroup { actions, .. }
            | ActionNode::ClickLoop { actions, .. } => {
                if actions_need_process(actions) {
                    return true;
                }
            }
            _ => {}
        }
    }
    false
}

/// Migrate pre-v9 macros: enable network/process only if those actions exist.
pub fn migrate_macro_permissions(doc: &mut MacroDocument) {
    if doc.schema_version >= SCHEMA_VERSION_V9 {
        return;
    }
    doc.allow_network = actions_need_network(&doc.actions);
    doc.allow_process = actions_need_process(&doc.actions);
    doc.schema_version = SCHEMA_VERSION_CURRENT;
}

/// Accept known schema versions and bump to current (v13 = goto onError / var ops / function contract).
pub fn migrate_macro_document(doc: &mut MacroDocument) {
    migrate_macro_permissions(doc);
    if doc.schema_version < SCHEMA_VERSION_CURRENT {
        doc.schema_version = SCHEMA_VERSION_CURRENT;
    }
}

#[derive(Debug, Error)]
pub enum SchemaError {
    #[error("unsupported schemaVersion: {0}")]
    UnsupportedVersion(u32),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

pub fn parse_macro_json(json: &str) -> Result<MacroDocument, SchemaError> {
    let mut doc: MacroDocument = serde_json::from_str(json)?;
    match doc.schema_version {
        SCHEMA_VERSION_V1
        | SCHEMA_VERSION_V2
        | SCHEMA_VERSION_V3
        | SCHEMA_VERSION_V4
        | SCHEMA_VERSION_V5
        | SCHEMA_VERSION_V6
        | SCHEMA_VERSION_V7
        | SCHEMA_VERSION_V8
        | SCHEMA_VERSION_V9
        | SCHEMA_VERSION_V10
        |         SCHEMA_VERSION_V11
        | SCHEMA_VERSION_V12
        | SCHEMA_VERSION_CURRENT => {
            migrate_macro_document(&mut doc);
            Ok(doc)
        }
        other => Err(SchemaError::UnsupportedVersion(other)),
    }
}

/// Compact JSON for hot-path saves (autosave / library).
pub fn macro_to_json(doc: &MacroDocument) -> Result<String, SchemaError> {
    Ok(serde_json::to_string(doc)?)
}

/// Pretty JSON for export / human-readable backups.
pub fn macro_to_json_pretty(doc: &MacroDocument) -> Result<String, SchemaError> {
    Ok(serde_json::to_string_pretty(doc)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXAMPLE_V3: &str = r#"{
      "schemaVersion": 3,
      "name": "HttpKey",
      "trigger": { "type": "manual" },
      "repeatCount": 1,
      "actions": [
        { "id": "k1", "type": "key.tap", "key": "A" },
        { "id": "h1", "type": "http.request", "method": "GET", "url": "https://example.com", "timeoutMs": 5000 }
      ]
    }"#;

    const EXAMPLE_V4: &str = r#"{
      "schemaVersion": 4,
      "name": "IfVar",
      "trigger": { "type": "manual" },
      "repeatCount": 1,
      "actions": [
        { "id": "v1", "type": "var.set", "name": "n", "value": 2 },
        {
          "id": "i1",
          "type": "control.if",
          "condition": { "left": { "var": "n" }, "op": "gt", "right": 1 },
          "then": [
            { "id": "k1", "type": "key.tap", "key": "A" }
          ],
          "else": [
            { "id": "k2", "type": "key.tap", "key": "B" }
          ]
        }
      ]
    }"#;

    #[test]
    fn parses_v3_http_and_key() {
        let doc = parse_macro_json(EXAMPLE_V3).unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        assert!(doc.allow_network);
        assert!(!doc.allow_process);
        assert!(matches!(&doc.actions[0], ActionNode::KeyTap { key, .. } if key == "A"));
        assert!(matches!(
            &doc.actions[1],
            ActionNode::HttpRequest { method, url, .. }
                if method == "GET" && url == "https://example.com"
        ));
    }

    #[test]
    fn parses_v4_var_and_if() {
        let doc = parse_macro_json(EXAMPLE_V4).unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        assert!(matches!(
            &doc.actions[0],
            ActionNode::VarSet { name, value: MacroValue::Number(n), .. }
                if name == "n" && (*n - 2.0).abs() < f64::EPSILON
        ));
        assert!(matches!(
            &doc.actions[1],
            ActionNode::ControlIf { then, else_branch, .. }
                if then.len() == 1 && else_branch.len() == 1
        ));
    }

    #[test]
    fn accepts_v1_and_v2() {
        assert!(parse_macro_json(
            r#"{"schemaVersion":1,"name":"x","trigger":{"type":"manual"},"actions":[]}"#
        )
        .is_ok());
        assert!(parse_macro_json(
            r#"{"schemaVersion":2,"name":"x","trigger":{"type":"manual"},"actions":[]}"#
        )
        .is_ok());
    }

    #[test]
    fn rejects_unknown_schema_version() {
        let err = parse_macro_json(
            r#"{"schemaVersion":99,"name":"x","trigger":{"type":"manual"},"actions":[]}"#,
        )
        .unwrap_err();
        assert!(matches!(err, SchemaError::UnsupportedVersion(99)));
    }

    #[test]
    fn parses_macro_run_and_clicker_start() {
        let doc = parse_macro_json(
            r#"{
              "schemaVersion": 9,
              "name": "Handoff",
              "trigger": { "type": "manual" },
              "actions": [
                { "id": "m1", "type": "macro.run", "macroId": "Other" },
                { "id": "c1", "type": "clicker.start", "presetId": "Fast" }
              ]
            }"#,
        )
        .unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        assert!(matches!(
            &doc.actions[0],
            ActionNode::MacroRun { macro_id, .. } if macro_id == "Other"
        ));
        assert!(matches!(
            &doc.actions[1],
            ActionNode::ClickerStart { preset_id, .. } if preset_id == "Fast"
        ));
    }

    #[test]
    fn parses_v5_mouse_gestures() {
        let doc = parse_macro_json(
            r#"{
              "schemaVersion": 5,
              "name": "Drag",
              "trigger": { "type": "manual" },
              "actions": [
                { "id": "d", "type": "mouse.down", "button": "left", "x": 10, "y": 20 },
                { "id": "m", "type": "mouse.move", "x": 40, "y": 80 },
                { "id": "u", "type": "mouse.up", "button": "left", "x": 40, "y": 80 }
              ]
            }"#,
        )
        .unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        assert!(matches!(&doc.actions[0], ActionNode::MouseDown { x: Some(10), .. }));
        assert!(matches!(&doc.actions[1], ActionNode::MouseMove { x: 40, y: 80, .. }));
        assert!(matches!(&doc.actions[2], ActionNode::MouseUp { y: Some(80), .. }));
    }

    #[test]
    fn parses_v6_key_wheel_clipboard() {
        let doc = parse_macro_json(
            r#"{
              "schemaVersion": 6,
              "name": "V6",
              "trigger": { "type": "manual" },
              "actions": [
                { "id": "k", "type": "key.tap", "key": "C", "mods": { "ctrl": true } },
                { "id": "d", "type": "key.down", "key": "A" },
                { "id": "u", "type": "key.up", "key": "A" },
                { "id": "w", "type": "mouse.wheel", "delta": -120 },
                { "id": "s", "type": "clipboard.set", "text": "hi" },
                { "id": "g", "type": "clipboard.get", "name": "clip" },
                { "id": "h", "type": "http.request", "url": "https://example.com", "headers": [{ "name": "Accept", "value": "text/plain" }], "statusVar": "st" }
              ]
            }"#,
        )
        .unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        assert!(doc.allow_network);
        assert!(matches!(
            &doc.actions[0],
            ActionNode::KeyTap { key, mods, .. } if key == "C" && mods.ctrl
        ));
        assert!(matches!(&doc.actions[3], ActionNode::MouseWheel { delta: -120, .. }));
        assert!(matches!(&doc.actions[4], ActionNode::ClipboardSet { text, .. } if text == "hi"));
        assert!(matches!(
            &doc.actions[6],
            ActionNode::HttpRequest { status_var: Some(v), headers, .. }
                if v == "st" && headers.len() == 1
        ));
    }

    #[test]
    fn compact_json_smaller_than_pretty_and_fast() {
        let mut actions = Vec::new();
        for i in 0..200 {
            actions.push(ActionNode::KeyTap {
                id: format!("k{i}"),
                key: "A".into(),
                mods: KeyMods::default(),
                hold_ms: None,
                enabled: None,
                note: Some(format!("step {i}")),
                breakpoint: None,
                repeat: None,
            });
        }
        let doc = MacroDocument {
            schema_version: SCHEMA_VERSION_CURRENT,
            name: "Bench".into(),
            description: String::new(),
            trigger: Trigger::Manual,
            repeat_count: 1,
            process_filter: MacroProcessFilterMode::default(),
            local_process_filter: ProcessFilter::default(),
            allow_network: false,
            allow_process: false,
            delay_scale: 1.0,
            on_error: MacroOnError::default(),
            tags: Vec::new(),
            kind: None,
            params: Vec::new(),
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
        let t0 = std::time::Instant::now();
        let compact = macro_to_json(&doc).unwrap();
        let pretty = macro_to_json_pretty(&doc).unwrap();
        let elapsed = t0.elapsed();
        assert!(compact.len() < pretty.len());
        assert!(elapsed.as_millis() < 200, "serialize too slow: {elapsed:?}");
        let back = parse_macro_json(&compact).unwrap();
        assert_eq!(back.actions.len(), 200);
    }

    #[test]
    fn round_trip_background_and_multi_click() {
        let json = r#"{
          "schemaVersion": 10,
          "name": "BgMulti",
          "trigger": { "type": "manual" },
          "repeatCount": 1,
          "actions": [
            {
              "id": "m1",
              "type": "mouse.multiClick",
              "points": [
                { "x": 10, "y": 20, "button": "left" },
                { "x": 30, "y": 40, "button": "right" }
              ],
              "title": "Notepad"
            },
            {
              "id": "w1",
              "type": "window.click",
              "title": "Notepad",
              "x": 100,
              "y": 200,
              "button": "left",
              "count": 2
            },
            {
              "id": "w2",
              "type": "window.key",
              "title": "Notepad",
              "key": "A",
              "mods": { "ctrl": true }
            }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert!(matches!(
            &doc.actions[0],
            ActionNode::MouseMultiClick { points, title, .. }
                if points.len() == 2 && title.as_deref() == Some("Notepad")
        ));
        assert!(matches!(
            &doc.actions[1],
            ActionNode::WindowClick { title, x, y, count, .. }
                if title == "Notepad" && *x == 100 && *y == 200 && *count == 2
        ));
        assert!(matches!(
            &doc.actions[2],
            ActionNode::WindowKey { key, mods, .. }
                if key == "A" && mods.ctrl
        ));
        let out = macro_to_json(&doc).unwrap();
        let back = parse_macro_json(&out).unwrap();
        assert_eq!(back.actions.len(), 3);
    }

    #[test]
    fn v10_click_migrates_to_v11() {
        let json = r#"{
          "schemaVersion": 10,
          "name": "ClickV10",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c1", "type": "mouse.click", "button": "left", "postDelayMs": 50 }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        match &doc.actions[0] {
            ActionNode::MouseClick {
                post_delay_ms,
                repeat_mode,
                cps,
                ..
            } => {
                assert_eq!(*post_delay_ms, Some(50));
                assert!(repeat_mode.is_none());
                assert!(cps.is_none());
            }
            other => panic!("expected click, got {other:?}"),
        }
    }

    #[test]
    fn rejects_unknown_action_type() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "bad",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "x", "type": "not.a.real.action" }
          ]
        }"#;
        let err = parse_macro_json(json).unwrap_err();
        let msg = err.to_string();
        assert!(
            msg.contains("inconnu") || msg.contains("not.a.real.action") || msg.contains("unknown"),
            "{msg}"
        );
    }

    #[test]
    fn skips_legacy_script_run() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "legacy",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "s", "type": "script.run", "scriptId": "x" },
            { "id": "d", "type": "delay", "ms": 1 }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert_eq!(doc.actions.len(), 1);
    }

    #[test]
    fn parses_v12_and_migrates_to_v13() {
        let json = r#"{
          "schemaVersion": 12,
          "name": "legacy12",
          "trigger": { "type": "manual" },
          "actions": [{ "id": "d", "type": "delay", "ms": 1 }]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert_eq!(doc.schema_version, SCHEMA_VERSION_CURRENT);
        assert!(doc.on_error_goto.is_none());
    }

    #[test]
    fn parses_v13_function_contract() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "fn",
          "kind": "function",
          "params": ["n"],
          "paramDefaults": { "n": 1 },
          "returnVars": ["n"],
          "onError": "goto",
          "onErrorGoto": "recover",
          "maxRetries": 5,
          "trigger": { "type": "manual" },
          "actions": [{ "id": "d", "type": "delay", "ms": 1 }]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert_eq!(doc.schema_version, 13);
        assert_eq!(doc.param_defaults.get("n"), Some(&MacroValue::Number(1.0)));
        assert_eq!(doc.return_vars, vec!["n".to_string()]);
        assert_eq!(doc.on_error_goto.as_deref(), Some("recover"));
        assert_eq!(doc.max_retries, 5);
    }
}
