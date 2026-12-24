//! Input recording via low-level mouse + keyboard hooks (Windows).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::event_bus::{EngineEvent, EventBus, LogLevel};
use crate::hotkeys::HotkeyBindings;
use crate::input::INJECT_EXTRA_INFO;
use crate::schema::{ActionNode, KeyMods};

use serde::{Deserialize, Serialize};

#[cfg(windows)]
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, PeekMessageW, SetWindowsHookExW, TranslateMessage,
    UnhookWindowsHookEx, KBDLLHOOKSTRUCT, MSLLHOOKSTRUCT, MSG, PM_REMOVE, WH_KEYBOARD_LL,
    WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP,
    WM_MOUSEMOVE, WM_MOUSEWHEEL, WM_QUIT, WM_RBUTTONDOWN, WM_RBUTTONUP, WM_SYSKEYDOWN, WM_SYSKEYUP,
};

struct RecordShared {
    actions: Mutex<Vec<ActionNode>>,
    last_event: Mutex<Instant>,
    stop: AtomicBool,
    paused: AtomicBool,
    mouse_only: bool,
    keyboard_only: bool,
    window_relative: bool,
    reference_relative: bool,
    ref_x: i32,
    ref_y: i32,
    round_coords_px: u32,
    sample_min_ms: u64,
    last_move_at: Mutex<Instant>,
    bindings: HotkeyBindings,
    skip_vks: Vec<u16>,
    gesture: Mutex<GestureRecorder>,
    keys: Mutex<KeyGestureRecorder>,
    mods: Mutex<KeyMods>,
    bus: Arc<EventBus>,
    id_counter: Mutex<u64>,
}

/// Capture filter for a recording session.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecordOptions {
    #[serde(default)]
    pub mouse_only: bool,
    #[serde(default)]
    pub keyboard_only: bool,
    /// Drop all free mouse-move events (clicks still keep coordinates).
    #[serde(default)]
    pub ignore_mouse_moves: bool,
    /// Merge delays shorter than this (ms). `0` = use default 30.
    #[serde(default)]
    pub merge_delay_below_ms: u64,
    /// Snap delay values to this grid (ms). `0` = off.
    #[serde(default)]
    pub normalize_delay_ms: u64,
    /// Prefer coordinates relative to the foreground window client origin.
    #[serde(default)]
    pub window_relative: bool,
    /// Ignore mouse moves smaller than this many pixels. `0` = default 8.
    #[serde(default)]
    pub move_threshold_px: u32,
    /// Round captured coords to this grid (0 = off).
    #[serde(default)]
    pub round_coords_px: u32,
    /// Drop isolated delays shorter than this (ms). `0` = off.
    #[serde(default)]
    pub drop_delay_below_ms: u64,
    /// Cap mouse-move sample rate. `0` = unlimited.
    #[serde(default)]
    pub sample_hz: u32,
    /// Coordinates relative to `ref_x` / `ref_y`.
    #[serde(default)]
    pub reference_relative: bool,
    #[serde(default)]
    pub ref_x: i32,
    #[serde(default)]
    pub ref_y: i32,
}

/// Heuristics applied when a session ends.
#[derive(Debug, Clone, Copy)]
pub struct RecordPostProcess {
    pub merge_delay_below_ms: u64,
    pub simplify_move_px: i32,
    pub normalize_delay_ms: u64,
    pub drop_moves: bool,
    pub round_coords_px: u32,
    pub drop_delay_below_ms: u64,
}

impl Default for RecordPostProcess {
    fn default() -> Self {
        Self {
            merge_delay_below_ms: 30,
            simplify_move_px: MOVE_PX,
            normalize_delay_ms: 0,
            drop_moves: false,
            round_coords_px: 0,
            drop_delay_below_ms: 0,
        }
    }
}

impl RecordOptions {
    pub fn to_postprocess(self) -> RecordPostProcess {
        RecordPostProcess {
            merge_delay_below_ms: if self.merge_delay_below_ms > 0 {
                self.merge_delay_below_ms
            } else {
                30
            },
            simplify_move_px: if self.ignore_mouse_moves {
                i32::MAX / 4
            } else if self.move_threshold_px > 0 {
                self.move_threshold_px as i32
            } else {
                MOVE_PX
            },
            normalize_delay_ms: self.normalize_delay_ms,
            drop_moves: self.ignore_mouse_moves,
            round_coords_px: self.round_coords_px,
            drop_delay_below_ms: self.drop_delay_below_ms,
        }
    }
}

const MOVE_PX: i32 = 8;
const CLICK_MS: u128 = 400;

#[derive(Debug, Clone)]
enum MouseRec {
    Click { button: String, x: i32, y: i32 },
    Down { button: String, x: i32, y: i32 },
    Move { x: i32, y: i32 },
    Up { button: String, x: i32, y: i32 },
}

struct ActivePress {
    button: String,
    x: i32,
    y: i32,
    at: Instant,
    flushed_down: bool,
    last_x: i32,
    last_y: i32,
}

struct GestureRecorder {
    press: Option<ActivePress>,
    last_free_x: Option<i32>,
    last_free_y: Option<i32>,
    move_px: i32,
}

impl GestureRecorder {
    fn new(move_px: i32) -> Self {
        Self {
            press: None,
            last_free_x: None,
            last_free_y: None,
            move_px: move_px.max(1),
        }
    }

    fn on_down(&mut self, button: &str, x: i32, y: i32, now: Instant) -> Vec<MouseRec> {
        let mut out = Vec::new();
        if self.press.is_some() {
            out.extend(self.on_up(button, x, y, now));
        }
        self.last_free_x = None;
        self.last_free_y = None;
        self.press = Some(ActivePress {
            button: button.to_string(),
            x,
            y,
            at: now,
            flushed_down: false,
            last_x: x,
            last_y: y,
        });
        out
    }

    fn on_move(&mut self, x: i32, y: i32) -> Vec<MouseRec> {
        if let Some(press) = self.press.as_mut() {
            let dx = (x - press.last_x).abs();
            let dy = (y - press.last_y).abs();
            if dx < self.move_px && dy < self.move_px {
                return Vec::new();
            }
            let mut out = Vec::new();
            if !press.flushed_down {
                out.push(MouseRec::Down {
                    button: press.button.clone(),
                    x: press.x,
                    y: press.y,
                });
                press.flushed_down = true;
            }
            press.last_x = x;
            press.last_y = y;
            out.push(MouseRec::Move { x, y });
            return out;
        }

        if let (Some(lx), Some(ly)) = (self.last_free_x, self.last_free_y) {
            if (x - lx).abs() < self.move_px && (y - ly).abs() < self.move_px {
                return Vec::new();
            }
        }
        self.last_free_x = Some(x);
        self.last_free_y = Some(y);
        vec![MouseRec::Move { x, y }]
    }

    fn on_up(&mut self, button: &str, x: i32, y: i32, now: Instant) -> Vec<MouseRec> {
        let Some(press) = self.press.take() else {
            self.last_free_x = Some(x);
            self.last_free_y = Some(y);
            return vec![MouseRec::Up {
                button: button.to_string(),
                x,
                y,
            }];
        };
        if press.button != button {
            self.press = Some(press);
            return vec![MouseRec::Up {
                button: button.to_string(),
                x,
                y,
            }];
        }
        let held = now.saturating_duration_since(press.at).as_millis();
        let dx = (x - press.x).abs();
        let dy = (y - press.y).abs();
        self.last_free_x = Some(x);
        self.last_free_y = Some(y);
        if !press.flushed_down && held <= CLICK_MS && dx < self.move_px && dy < self.move_px {
            return vec![MouseRec::Click {
                button: press.button,
                x: press.x,
                y: press.y,
            }];
        }
        let mut out = Vec::new();
        if !press.flushed_down {
            out.push(MouseRec::Down {
                button: press.button.clone(),
                x: press.x,
                y: press.y,
            });
        }
        if (x - press.last_x).abs() >= self.move_px || (y - press.last_y).abs() >= self.move_px {
            out.push(MouseRec::Move { x, y });
        }
        out.push(MouseRec::Up {
            button: press.button,
            x,
            y,
        });
        out
    }
}

fn mouse_rec_to_action(id: String, rec: MouseRec) -> ActionNode {
    match rec {
        MouseRec::Click { button, x, y } => ActionNode::MouseClick {
            id,
            button,
            x: Some(x),
            y: Some(y), enabled: None, repeat: None, note: None, breakpoint: None, post_delay_ms: None, jitter_px: None, return_to_position: None, count: 1, repeat_mode: None, cps: None, initial_delay_ms: None, jitter_ms: None, hold_ms: None},
        MouseRec::Down { button, x, y } => ActionNode::MouseDown {
            id,
            button,
            x: Some(x),
            y: Some(y), enabled: None, repeat: None, note: None, breakpoint: None},
        MouseRec::Move { x, y } => ActionNode::MouseMove {
            id,
            x,
            y,
            enabled: None,
            repeat: None,
            note: None,
            breakpoint: None,
            relative: false,
            duration_ms: None,
            curve: None,
        },
        MouseRec::Up { button, x, y } => ActionNode::MouseUp {
            id,
            button,
            x: Some(x),
            y: Some(y), enabled: None, repeat: None, note: None, breakpoint: None},
    }
}

const KEY_TAP_MS: u128 = 400;

#[derive(Debug, Clone)]
enum KeyRec {
    Tap { key: String, mods: KeyMods },
    Down { key: String, mods: KeyMods },
    Up { key: String, mods: KeyMods },
}

struct ActiveKey {
    key: String,
    mods: KeyMods,
    at: Instant,
    flushed_down: bool,
}

struct KeyGestureRecorder {
    presses: Vec<ActiveKey>,
}

impl KeyGestureRecorder {
    fn new() -> Self {
        Self {
            presses: Vec::new(),
        }
    }

    fn on_down(&mut self, key: &str, mods: KeyMods, now: Instant) -> Vec<KeyRec> {
        let mut out = self.tick(now);
        out.extend(self.flush_unflushed_downs());
        self.presses.push(ActiveKey {
            key: key.to_string(),
            mods,
            at: now,
            flushed_down: false,
        });
        out
    }

    fn on_up(&mut self, key: &str, mods: KeyMods, now: Instant) -> Vec<KeyRec> {
        let mut out = self.tick(now);
        let Some(idx) = self.presses.iter().position(|p| p.key == key) else {
            out.push(KeyRec::Up {
                key: key.to_string(),
                mods,
            });
            return out;
        };
        let press = self.presses.remove(idx);
        let held = now.saturating_duration_since(press.at).as_millis();
        if !press.flushed_down && held <= KEY_TAP_MS {
            out.push(KeyRec::Tap {
                key: press.key,
                mods: press.mods,
            });
            return out;
        }
        if !press.flushed_down {
            out.push(KeyRec::Down {
                key: press.key.clone(),
                mods: press.mods,
            });
        }
        out.push(KeyRec::Up {
            key: press.key,
            mods,
        });
        out
    }

    /// Emit `key.down` for presses held longer than the tap threshold.
    fn tick(&mut self, now: Instant) -> Vec<KeyRec> {
        let mut out = Vec::new();
        for press in &mut self.presses {
            if press.flushed_down {
                continue;
            }
            let held = now.saturating_duration_since(press.at).as_millis();
            if held > KEY_TAP_MS {
                press.flushed_down = true;
                out.push(KeyRec::Down {
                    key: press.key.clone(),
                    mods: press.mods,
                });
            }
        }
        out
    }

    fn flush_unflushed_downs(&mut self) -> Vec<KeyRec> {
        let mut out = Vec::new();
        for press in &mut self.presses {
            if press.flushed_down {
                continue;
            }
            press.flushed_down = true;
            out.push(KeyRec::Down {
                key: press.key.clone(),
                mods: press.mods,
            });
        }
        out
    }

    fn finish(&mut self) -> Vec<KeyRec> {
        self.flush_unflushed_downs()
    }
}

fn key_rec_to_action(id: String, rec: KeyRec) -> ActionNode {
    match rec {
        KeyRec::Tap { key, mods } => ActionNode::KeyTap {id, key, mods, hold_ms: None, enabled: None, repeat: None, note: None, breakpoint: None},
        KeyRec::Down { key, mods } => ActionNode::KeyDown {id, key, mods, enabled: None, repeat: None, note: None, breakpoint: None},
        KeyRec::Up { key, mods } => ActionNode::KeyUp {id, key, mods, enabled: None, repeat: None, note: None, breakpoint: None},
    }
}

fn is_modifier_vk(vk: u16) -> bool {
    matches!(
        vk,
        0x10 | 0x11 | 0x12 | 0xA0 | 0xA1 | 0xA2 | 0xA3 | 0xA4 | 0xA5 | 0x5B | 0x5C
    )
}

fn apply_modifier(mods: &mut KeyMods, vk: u16, down: bool) {
    match vk {
        0x11 | 0xA2 | 0xA3 => mods.ctrl = down,
        0x12 | 0xA4 | 0xA5 => mods.alt = down,
        0x10 | 0xA0 | 0xA1 => mods.shift = down,
        0x5B | 0x5C => mods.win = down,
        _ => {}
    }
}

fn round_coord(v: i32, step: u32) -> i32 {
    if step <= 1 {
        return v;
    }
    let s = step as i32;
    ((v + s / 2) / s) * s
}

fn vk_to_key_name(vk: u16) -> Option<String> {
    match vk {
        0x0D => Some("Enter".into()),
        0x1B => Some("Escape".into()),
        0x09 => Some("Tab".into()),
        0x20 => Some("Space".into()),
        0x08 => Some("Backspace".into()),
        0x2E => Some("Delete".into()),
        0x25 => Some("Left".into()),
        0x26 => Some("Up".into()),
        0x27 => Some("Right".into()),
        0x28 => Some("Down".into()),
        0x24 => Some("Home".into()),
        0x23 => Some("End".into()),
        0x21 => Some("PageUp".into()),
        0x22 => Some("PageDown".into()),
        0x2D => Some("Insert".into()),
        0xBA => Some(";".into()),
        0xBB => Some("=".into()),
        0xBC => Some(",".into()),
        0xBD => Some("-".into()),
        0xBE => Some(".".into()),
        0xBF => Some("/".into()),
        0xC0 => Some("`".into()),
        0xDB => Some("[".into()),
        0xDC => Some("\\".into()),
        0xDD => Some("]".into()),
        0xDE => Some("'".into()),
        0x70..=0x7B => Some(format!("F{}", vk - 0x6F)),
        c if (0x30..=0x39).contains(&c) || (0x41..=0x5A).contains(&c) => {
            Some(((c as u8) as char).to_string())
        }
        _ => None,
    }
}

fn skip_record_vk(vk: u16, bindings: &HotkeyBindings, extra: &[u16]) -> bool {
    vk == bindings.action_vk
        || vk == bindings.macro_vk
        || vk == bindings.pause_vk
        || vk == bindings.emergency_vk
        || extra.contains(&vk)
}

static RECORD_STATE: OnceLock<Mutex<Option<Arc<RecordShared>>>> = OnceLock::new();

fn record_state() -> &'static Mutex<Option<Arc<RecordShared>>> {
    RECORD_STATE.get_or_init(|| Mutex::new(None))
}

fn next_id(shared: &RecordShared) -> String {
    let mut c = shared.id_counter.lock().expect("id");
    *c += 1;
    format!("r{c}")
}

fn flush_pending_key_holds(shared: &RecordShared) {
    if shared.paused.load(Ordering::SeqCst) || shared.mouse_only {
        return;
    }
    let now = Instant::now();
    let recs = {
        let mut g = shared.keys.lock().expect("keys");
        g.tick(now)
    };
    for rec in recs {
        let id = next_id(shared);
        push_with_delay(shared, key_rec_to_action(id, rec));
    }
}

fn push_with_delay(shared: &RecordShared, action: ActionNode) {
    if shared.paused.load(Ordering::SeqCst) {
        return;
    }
    let now = Instant::now();
    let mut last = shared.last_event.lock().expect("last");
    let elapsed = now.saturating_duration_since(*last);
    *last = now;
    drop(last);

    let mut actions = shared.actions.lock().expect("actions");
    if elapsed >= Duration::from_millis(30) && !actions.is_empty() {
        let id = {
            let mut c = shared.id_counter.lock().expect("id");
            *c += 1;
            format!("r{c}")
        };
        actions.push(ActionNode::Delay {
            id,
            ms: elapsed.as_millis() as u64, enabled: None, repeat: None, note: None, breakpoint: None});
    }
    actions.push(action);
    let count = actions.len();
    drop(actions);
    shared.bus.publish(EngineEvent::RecordProgress { count });
}

#[cfg(windows)]
unsafe extern "system" fn mouse_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        if let Ok(guard) = record_state().lock() {
            if let Some(shared) = guard.as_ref() {
                if shared.keyboard_only {
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                let info = &*(lparam.0 as *const MSLLHOOKSTRUCT);
                if info.dwExtraInfo == INJECT_EXTRA_INFO {
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                let msg = wparam.0 as u32;
                let mut x = info.pt.x;
                let mut y = info.pt.y;
                if shared.reference_relative {
                    x -= shared.ref_x;
                    y -= shared.ref_y;
                } else if shared.window_relative {
                    if let Some((ox, oy)) = crate::input::foreground_window_origin() {
                        x -= ox;
                        y -= oy;
                    }
                }
                if shared.round_coords_px > 0 {
                    x = round_coord(x, shared.round_coords_px);
                    y = round_coord(y, shared.round_coords_px);
                }
                let now = Instant::now();
                if msg == WM_MOUSEMOVE && shared.sample_min_ms > 0 {
                    let mut last = shared.last_move_at.lock().expect("move at");
                    if now.saturating_duration_since(*last)
                        < Duration::from_millis(shared.sample_min_ms)
                    {
                        return CallNextHookEx(None, code, wparam, lparam);
                    }
                    *last = now;
                }
                let recs = {
                    let mut g = shared.gesture.lock().expect("gesture");
                    match msg {
                        WM_LBUTTONDOWN => g.on_down("left", x, y, now),
                        WM_RBUTTONDOWN => g.on_down("right", x, y, now),
                        WM_MBUTTONDOWN => g.on_down("middle", x, y, now),
                        WM_LBUTTONUP => g.on_up("left", x, y, now),
                        WM_RBUTTONUP => g.on_up("right", x, y, now),
                        WM_MBUTTONUP => g.on_up("middle", x, y, now),
                        WM_MOUSEMOVE => g.on_move(x, y),
                        WM_MOUSEWHEEL => {
                            let delta = ((info.mouseData >> 16) as i16) as i32;
                            drop(g);
                            let id = next_id(shared);
                            push_with_delay(
                                shared,
                                ActionNode::MouseWheel {
                                    id,
                                    delta,
                                    x: Some(x),
                                    y: Some(y), enabled: None, repeat: None, note: None, breakpoint: None, axis: None},
                            );
                            return CallNextHookEx(None, code, wparam, lparam);
                        }
                        _ => Vec::new(),
                    }
                };
                for rec in recs {
                    let id = next_id(shared);
                    push_with_delay(shared, mouse_rec_to_action(id, rec));
                }
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

#[cfg(windows)]
unsafe extern "system" fn keyboard_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code >= 0 {
        if let Ok(guard) = record_state().lock() {
            if let Some(shared) = guard.as_ref() {
                if shared.mouse_only {
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                let kb = &*(lparam.0 as *const KBDLLHOOKSTRUCT);
                if kb.dwExtraInfo == INJECT_EXTRA_INFO {
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                let msg = wparam.0 as u32;
                let vk = kb.vkCode as u16;
                if skip_record_vk(vk, &shared.bindings, &shared.skip_vks) {
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                let down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
                let up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
                if !down && !up {
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                if is_modifier_vk(vk) {
                    let mut mods = shared.mods.lock().expect("mods");
                    apply_modifier(&mut mods, vk, down);
                    return CallNextHookEx(None, code, wparam, lparam);
                }
                let Some(key) = vk_to_key_name(vk) else {
                    return CallNextHookEx(None, code, wparam, lparam);
                };
                let mods = *shared.mods.lock().expect("mods");
                let now = Instant::now();
                let recs = {
                    let mut g = shared.keys.lock().expect("keys");
                    if down {
                        g.on_down(&key, mods, now)
                    } else {
                        g.on_up(&key, mods, now)
                    }
                };
                for rec in recs {
                    let id = next_id(shared);
                    push_with_delay(shared, key_rec_to_action(id, rec));
                }
            }
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

pub fn postprocess_actions(
    actions: Vec<ActionNode>,
    cfg: &RecordPostProcess,
) -> Vec<ActionNode> {
    let dropped = if cfg.drop_moves {
        actions
            .into_iter()
            .filter(|a| !matches!(a, ActionNode::MouseMove { .. }))
            .collect()
    } else {
        actions
    };
    let merged = merge_short_delays(dropped, cfg.merge_delay_below_ms);
    let dropped_short = drop_short_delays(merged, cfg.drop_delay_below_ms);
    let rounded = round_action_coords(dropped_short, cfg.round_coords_px);
    let simplified = simplify_moves(rounded, cfg.simplify_move_px);
    if cfg.normalize_delay_ms > 1 {
        quantize_delays(simplified, cfg.normalize_delay_ms)
    } else {
        simplified
    }
}

fn quantize_delays(actions: Vec<ActionNode>, step_ms: u64) -> Vec<ActionNode> {
    let step = step_ms.max(1);
    actions
        .into_iter()
        .map(|a| match a {
            ActionNode::Delay { id, ms, ..} => {
                let q = ((ms + step / 2) / step) * step;
                ActionNode::Delay {
                    id,
                    ms: q.max(step), enabled: None, repeat: None, note: None, breakpoint: None}
            }
            other => other,
        })
        .collect()
}

fn drop_short_delays(actions: Vec<ActionNode>, threshold_ms: u64) -> Vec<ActionNode> {
    if threshold_ms == 0 {
        return actions;
    }
    actions
        .into_iter()
        .filter(|a| !matches!(a, ActionNode::Delay { ms, .. } if *ms < threshold_ms))
        .collect()
}

fn round_action_coords(actions: Vec<ActionNode>, step: u32) -> Vec<ActionNode> {
    if step == 0 {
        return actions;
    }
    actions
        .into_iter()
        .map(|mut a| {
            match &mut a {
                ActionNode::MouseMove { x, y, .. } => {
                    *x = round_coord(*x, step);
                    *y = round_coord(*y, step);
                }
                ActionNode::MouseClick { x, y, .. }
                | ActionNode::MouseDown { x, y, .. }
                | ActionNode::MouseUp { x, y, .. } => {
                    if let Some(v) = x {
                        *v = round_coord(*v, step);
                    }
                    if let Some(v) = y {
                        *v = round_coord(*v, step);
                    }
                }
                _ => {}
            }
            a
        })
        .collect()
}

fn merge_short_delays(actions: Vec<ActionNode>, threshold_ms: u64) -> Vec<ActionNode> {
    let mut out: Vec<ActionNode> = Vec::new();
    for action in actions {
        if let ActionNode::Delay { id, ms, ..} = &action {
            if ms <= &threshold_ms {
                if let Some(ActionNode::Delay { ms: prev, .. }) = out.last_mut() {
                    *prev = prev.saturating_add(*ms);
                    continue;
                }
            }
            out.push(ActionNode::Delay { id: id.clone(), ms: *ms, enabled: None, repeat: None, note: None, breakpoint: None});
        } else {
            out.push(action);
        }
    }
    out
}

fn simplify_moves(actions: Vec<ActionNode>, min_px: i32) -> Vec<ActionNode> {
    let mut out: Vec<ActionNode> = Vec::new();
    let mut i = 0;
    while i < actions.len() {
        let action = &actions[i];
        if let ActionNode::MouseMove { id, x, y, .. } = action {
            let mut last_x = *x;
            let mut last_y = *y;
            let mut last_id = id.clone();
            let mut j = i + 1;
            while j < actions.len() {
                match &actions[j] {
                    ActionNode::MouseMove { x, y, id, .. } => {
                        let dx = (*x - last_x).abs();
                        let dy = (*y - last_y).abs();
                        if dx < min_px && dy < min_px {
                            j += 1;
                            continue;
                        }
                        last_x = *x;
                        last_y = *y;
                        last_id = id.clone();
                        j += 1;
                    }
                    _ => break,
                }
            }
            out.push(ActionNode::MouseMove {
                id: last_id,
                x: last_x,
                y: last_y,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                relative: false,
                duration_ms: None,
                curve: None,
            });
            i = j;
        } else {
            out.push(action.clone());
            i += 1;
        }
    }
    out
}

pub struct RecordSession;

impl RecordSession {
    pub fn start(
        bindings: HotkeyBindings,
        bus: Arc<EventBus>,
        skip_vks: Vec<u16>,
        options: RecordOptions,
    ) -> Result<(Arc<AtomicBool>, JoinHandle<Vec<ActionNode>>), String> {
        #[cfg(not(windows))]
        {
            let _ = (bindings, bus, skip_vks, options);
            return Err("record requires Windows".into());
        }
        #[cfg(windows)]
        {
            {
                let guard = record_state().lock().expect("record");
                if guard.is_some() {
                    return Err("record already active".into());
                }
            }
            let shared = Arc::new(RecordShared {
                actions: Mutex::new(Vec::new()),
                last_event: Mutex::new(Instant::now()),
                stop: AtomicBool::new(false),
                paused: AtomicBool::new(false),
                mouse_only: options.mouse_only,
                keyboard_only: options.keyboard_only,
                window_relative: options.window_relative,
                reference_relative: options.reference_relative,
                ref_x: options.ref_x,
                ref_y: options.ref_y,
                round_coords_px: options.round_coords_px,
                sample_min_ms: if options.sample_hz > 0 {
                    (1000 / options.sample_hz.max(1)) as u64
                } else {
                    0
                },
                last_move_at: Mutex::new(Instant::now()),
                bindings,
                skip_vks,
                gesture: Mutex::new(GestureRecorder::new(
                    if options.move_threshold_px > 0 {
                        options.move_threshold_px as i32
                    } else {
                        MOVE_PX
                    },
                )),
                keys: Mutex::new(KeyGestureRecorder::new()),
                mods: Mutex::new(KeyMods::default()),
                bus: Arc::clone(&bus),
                id_counter: Mutex::new(0),
            });
            *record_state().lock().expect("record") = Some(Arc::clone(&shared));
            let stop_flag = Arc::new(AtomicBool::new(false));
            let stop_c = Arc::clone(&stop_flag);
            let shared_c = Arc::clone(&shared);

            let handle = thread::spawn(move || {
                let mouse = unsafe { SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), None, 0) };
                let keyboard =
                    unsafe { SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), None, 0) };
                if mouse.is_err() || keyboard.is_err() {
                    shared_c.bus.publish(EngineEvent::Log {
                        level: LogLevel::Error,
                        message: "failed to install record hooks".into(),
                    });
                }
                let mut msg = MSG::default();
                while !stop_c.load(Ordering::SeqCst) && !shared_c.stop.load(Ordering::SeqCst) {
                    let has = unsafe { PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE) };
                    if has.as_bool() {
                        if msg.message == WM_QUIT {
                            break;
                        }
                        unsafe {
                            let _ = TranslateMessage(&msg);
                            DispatchMessageW(&msg);
                        }
                    } else {
                        flush_pending_key_holds(&shared_c);
                        thread::sleep(Duration::from_millis(10));
                    }
                }
                if let Ok(h) = mouse {
                    unsafe {
                        let _ = UnhookWindowsHookEx(h);
                    }
                }
                if let Ok(h) = keyboard {
                    unsafe {
                        let _ = UnhookWindowsHookEx(h);
                    }
                }
                *record_state().lock().expect("record") = None;
                {
                    let leftover = shared_c.keys.lock().expect("keys").finish();
                    for rec in leftover {
                        let id = next_id(&shared_c);
                        push_with_delay(&shared_c, key_rec_to_action(id, rec));
                    }
                }
                shared_c.actions.lock().expect("actions").clone()
            });

            bus.publish(EngineEvent::Log {
                level: LogLevel::Info,
                message: "record started".into(),
            });
            Ok((stop_flag, handle))
        }
    }

    pub fn request_stop(stop: &AtomicBool) {
        stop.store(true, Ordering::SeqCst);
        if let Ok(guard) = record_state().lock() {
            if let Some(shared) = guard.as_ref() {
                shared.stop.store(true, Ordering::SeqCst);
            }
        }
    }

    pub fn pause() -> Result<(), String> {
        let guard = record_state().lock().expect("record");
        let Some(shared) = guard.as_ref() else {
            return Err("record not active".into());
        };
        shared.paused.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub fn resume() -> Result<(), String> {
        let guard = record_state().lock().expect("record");
        let Some(shared) = guard.as_ref() else {
            return Err("record not active".into());
        };
        shared.paused.store(false, Ordering::SeqCst);
        *shared.last_event.lock().expect("last") = Instant::now();
        Ok(())
    }

    pub fn is_paused() -> bool {
        record_state()
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|s| s.paused.load(Ordering::SeqCst)))
            .unwrap_or(false)
    }

    /// Current recorded action count while a session is active (0 if idle).
    pub fn action_count() -> usize {
        let Ok(guard) = record_state().lock() else {
            return 0;
        };
        guard
            .as_ref()
            .map(|shared| shared.actions.lock().map(|a| a.len()).unwrap_or(0))
            .unwrap_or(0)
    }

    /// Clone of actions captured so far (empty if idle). Raw — postprocess runs on stop.
    pub fn snapshot_actions() -> Vec<ActionNode> {
        let Ok(guard) = record_state().lock() else {
            return Vec::new();
        };
        guard
            .as_ref()
            .and_then(|shared| shared.actions.lock().ok().map(|a| a.clone()))
            .unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inject_tag_constant_stable() {
        assert_eq!(INJECT_EXTRA_INFO, 0x4D45_0001);
    }

    #[test]
    fn compact_click_without_drag() {
        let mut g = GestureRecorder::new(MOVE_PX);
        let t0 = Instant::now();
        assert!(g.on_down("left", 10, 10, t0).is_empty());
        let out = g.on_up("left", 11, 10, t0 + Duration::from_millis(80));
        assert!(matches!(
            &out[..],
            [MouseRec::Click {
                button,
                x: 10,
                y: 10
            }] if button == "left"
        ));
    }

    #[test]
    fn drag_emits_down_move_up() {
        let mut g = GestureRecorder::new(MOVE_PX);
        let t0 = Instant::now();
        assert!(g.on_down("left", 0, 0, t0).is_empty());
        let mid = g.on_move(40, 0);
        assert!(matches!(&mid[0], MouseRec::Down { x: 0, y: 0, .. }));
        assert!(matches!(&mid[1], MouseRec::Move { x: 40, y: 0 }));
        let up = g.on_up("left", 40, 0, t0 + Duration::from_millis(200));
        assert!(matches!(&up[..], [MouseRec::Up { x: 40, y: 0, .. }]));
    }

    #[test]
    fn free_move_without_button() {
        let mut g = GestureRecorder::new(MOVE_PX);
        let first = g.on_move(10, 10);
        assert!(matches!(&first[..], [MouseRec::Move { x: 10, y: 10 }]));
        assert!(g.on_move(12, 10).is_empty());
        let far = g.on_move(40, 10);
        assert!(matches!(&far[..], [MouseRec::Move { x: 40, y: 10 }]));
    }

    #[test]
    fn skip_dedicated_trigger_vk() {
        let b = HotkeyBindings::default();
        assert!(skip_record_vk(b.macro_vk, &b, &[]));
        assert!(skip_record_vk(0x41, &b, &[0x41]));
        assert!(!skip_record_vk(0x42, &b, &[0x41]));
    }

    #[test]
    fn compact_key_tap() {
        let mut g = KeyGestureRecorder::new();
        let t0 = Instant::now();
        assert!(g.on_down("C", KeyMods { ctrl: true, ..KeyMods::default() }, t0).is_empty());
        let out = g.on_up("C", KeyMods { ctrl: true, ..KeyMods::default() }, t0 + Duration::from_millis(50));
        assert!(matches!(
            &out[..],
            [KeyRec::Tap { key, mods }] if key == "C" && mods.ctrl
        ));
    }

    #[test]
    fn held_key_emits_down() {
        let mut g = KeyGestureRecorder::new();
        let t0 = Instant::now();
        assert!(g.on_down("A", KeyMods::default(), t0).is_empty());
        let second = g.on_down("B", KeyMods::default(), t0 + Duration::from_millis(80));
        assert!(matches!(&second[..], [KeyRec::Down { key, .. }] if key == "A"));
        let up = g.on_up("B", KeyMods::default(), t0 + Duration::from_millis(120));
        assert!(matches!(&up[..], [KeyRec::Tap { key, .. }] if key == "B"));
    }

    #[test]
    fn hold_emits_down_after_tap_timeout() {
        let mut g = KeyGestureRecorder::new();
        let t0 = Instant::now();
        assert!(g.on_down("A", KeyMods::default(), t0).is_empty());
        let tick = g.tick(t0 + Duration::from_millis(450));
        assert!(matches!(&tick[..], [KeyRec::Down { key, .. }] if key == "A"));
        let up = g.on_up("A", KeyMods::default(), t0 + Duration::from_millis(500));
        assert!(matches!(&up[..], [KeyRec::Up { key, .. }] if key == "A"));
    }

    #[test]
    fn multi_key_hold_keeps_both_active() {
        let mut g = KeyGestureRecorder::new();
        let t0 = Instant::now();
        assert!(g.on_down("A", KeyMods::default(), t0).is_empty());
        let second = g.on_down("B", KeyMods::default(), t0 + Duration::from_millis(50));
        assert!(matches!(&second[..], [KeyRec::Down { key, .. }] if key == "A"));
        let up_a = g.on_up("A", KeyMods::default(), t0 + Duration::from_millis(100));
        assert!(matches!(&up_a[..], [KeyRec::Up { key, .. }] if key == "A"));
        let up_b = g.on_up("B", KeyMods::default(), t0 + Duration::from_millis(120));
        assert!(matches!(&up_b[..], [KeyRec::Tap { key, .. }] if key == "B"));
    }

    #[test]
    fn merge_short_delays_combines() {
        let actions = vec![
            ActionNode::Delay {
                id: "d1".into(),
                ms: 10, enabled: None, repeat: None, note: None, breakpoint: None},
            ActionNode::Delay {
                id: "d2".into(),
                ms: 15, enabled: None, repeat: None, note: None, breakpoint: None},
            ActionNode::KeyTap {
                id: "k".into(),
                key: "A".into(),
                mods: KeyMods::default(),
                hold_ms: None, enabled: None, repeat: None, note: None, breakpoint: None},
        ];
        let out = merge_short_delays(actions, 30);
        assert_eq!(out.len(), 2);
        assert!(matches!(&out[0], ActionNode::Delay { ms: 25, .. }));
    }

    #[test]
    fn simplify_moves_keeps_last_in_chain() {
        let actions = vec![
            ActionNode::MouseMove {
                id: "m1".into(),
                x: 0,
                y: 0,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                relative: false,
                duration_ms: None,
                curve: None,
            },
            ActionNode::MouseMove {
                id: "m2".into(),
                x: 2,
                y: 1,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                relative: false,
                duration_ms: None,
                curve: None,
            },
            ActionNode::MouseMove {
                id: "m3".into(),
                x: 40,
                y: 0,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                relative: false,
                duration_ms: None,
                curve: None,
            },
        ];
        let out = simplify_moves(actions, 8);
        assert_eq!(out.len(), 1);
        assert!(matches!(
            &out[0],
            ActionNode::MouseMove { x: 40, y: 0, .. }
        ));
    }

    #[test]
    fn maps_punctuation_and_nav() {
        assert_eq!(vk_to_key_name(0x24).as_deref(), Some("Home"));
        assert_eq!(vk_to_key_name(0xBA).as_deref(), Some(";"));
        assert_eq!(vk_to_key_name(0x11), None);
        assert!(is_modifier_vk(0x5B));
        let mut mods = KeyMods::default();
        apply_modifier(&mut mods, 0x5B, true);
        assert!(mods.win);
    }

    #[test]
    fn postprocess_rounds_and_drops_short_delays() {
        let actions = vec![
            ActionNode::Delay {
                id: "d".into(),
                ms: 5,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
            },
            ActionNode::MouseMove {
                id: "m".into(),
                x: 13,
                y: 17,
                relative: false,
                duration_ms: None,
                curve: None,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
            },
        ];
        let out = postprocess_actions(
            actions,
            &RecordPostProcess {
                merge_delay_below_ms: 1,
                simplify_move_px: 1,
                normalize_delay_ms: 0,
                drop_moves: false,
                round_coords_px: 5,
                drop_delay_below_ms: 10,
            },
        );
        assert_eq!(out.len(), 1);
        match &out[0] {
            ActionNode::MouseMove { x, y, .. } => {
                assert_eq!((*x, *y), (15, 15));
            }
            other => panic!("{other:?}"),
        }
    }
}
