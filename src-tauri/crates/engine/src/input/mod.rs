//! Mouse / keyboard input injection abstraction.
//!
//! Production path uses Win32 `SendInput`. Tests use [`RecordingInjector`].

mod recording;
mod tracking;
#[cfg(windows)]
mod win32;

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub use recording::RecordingInjector;
pub use tracking::TrackingInjector;
#[cfg(windows)]
pub use win32::SendInputInjector;

use crate::stop_zones::ScreenGeom;

/// Tagged into `dwExtraInfo` so record hooks can ignore our own injections.
pub const INJECT_EXTRA_INFO: usize = 0x4D45_0001; // "ME" + tag

/// Visible-window process entry for the process picker (basename + path + icon).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessExeEntry {
    pub name: String,
    pub path: String,
    /// `data:image/png;base64,...` when extraction succeeds.
    pub icon_data_url: Option<String>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum InputError {
    #[error("input injection failed: {0}")]
    InjectionFailed(String),
    #[error("platform input unavailable")]
    UnsupportedPlatform,
    #[error("unknown key: {0}")]
    UnknownKey(String),
}

/// Injects mouse clicks, moves, and key taps.
pub trait MouseInjector: Send + Sync {
    fn click(&self, button: MouseButton) -> Result<(), InputError>;

    fn mouse_down(&self, button: MouseButton) -> Result<(), InputError> {
        let _ = button;
        Err(InputError::UnsupportedPlatform)
    }

    fn mouse_up(&self, button: MouseButton) -> Result<(), InputError> {
        let _ = button;
        Err(InputError::UnsupportedPlatform)
    }

    fn move_to(&self, point: Point) -> Result<(), InputError> {
        let _ = point;
        Err(InputError::UnsupportedPlatform)
    }

    fn cursor_position(&self) -> Result<Point, InputError> {
        Err(InputError::UnsupportedPlatform)
    }

    fn screen_size(&self) -> Result<(i32, i32), InputError> {
        Err(InputError::UnsupportedPlatform)
    }

    fn screen_geom(&self) -> Result<ScreenGeom, InputError> {
        let (w, h) = self.screen_size()?;
        Ok(ScreenGeom::from_size(w, h))
    }

    /// Read RGB at absolute screen coordinates (Win32 GetPixel).
    fn read_pixel(&self, x: i32, y: i32) -> Result<(u8, u8, u8), InputError> {
        let _ = (x, y);
        Err(InputError::UnsupportedPlatform)
    }

    fn key_tap(&self, key: &str) -> Result<(), InputError> {
        let _ = key;
        Err(InputError::UnsupportedPlatform)
    }

    fn key_tap_shifted(&self, key: &str, shift: bool) -> Result<(), InputError> {
        if !shift {
            return self.key_tap(key);
        }
        // Default: tap as "Shift+key" string for recorders; real injectors override.
        self.key_tap(&format!("Shift+{key}"))
    }

    fn key_down_shifted(&self, key: &str, shift: bool) -> Result<(), InputError> {
        let _ = (key, shift);
        Err(InputError::UnsupportedPlatform)
    }

    fn key_up_shifted(&self, key: &str, shift: bool) -> Result<(), InputError> {
        let _ = (key, shift);
        Err(InputError::UnsupportedPlatform)
    }

    fn key_chord_down(&self, key: &str, ctrl: bool, alt: bool, shift: bool) -> Result<(), InputError> {
        self.key_chord_down_win(key, ctrl, alt, shift, false)
    }

    fn key_chord_up(&self, key: &str, ctrl: bool, alt: bool, shift: bool) -> Result<(), InputError> {
        self.key_chord_up_win(key, ctrl, alt, shift, false)
    }

    fn key_chord_tap(&self, key: &str, ctrl: bool, alt: bool, shift: bool) -> Result<(), InputError> {
        self.key_chord_tap_win(key, ctrl, alt, shift, false)
    }

    fn key_chord_down_win(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        win: bool,
    ) -> Result<(), InputError> {
        let _ = (key, ctrl, alt, win);
        self.key_down_shifted(key, shift)
    }

    fn key_chord_up_win(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        win: bool,
    ) -> Result<(), InputError> {
        let _ = (key, ctrl, alt, win);
        self.key_up_shifted(key, shift)
    }

    fn key_chord_tap_win(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        win: bool,
    ) -> Result<(), InputError> {
        self.key_chord_down_win(key, ctrl, alt, shift, win)?;
        self.key_chord_up_win(key, ctrl, alt, shift, win)
    }

    /// Release any keys / buttons still held after stop or F8.
    fn release_held_inputs(&self) -> Result<(), InputError> {
        Ok(())
    }

    fn mouse_wheel(&self, delta: i32) -> Result<(), InputError> {
        let _ = delta;
        Err(InputError::UnsupportedPlatform)
    }

    fn mouse_wheel_h(&self, delta: i32) -> Result<(), InputError> {
        self.mouse_wheel(delta)
    }

    fn clipboard_set(&self, text: &str) -> Result<(), InputError> {
        let _ = text;
        Err(InputError::UnsupportedPlatform)
    }

    fn clipboard_get(&self) -> Result<String, InputError> {
        Err(InputError::UnsupportedPlatform)
    }

    /// Foreground window process image name (`game.exe`), if known.
    fn foreground_exe(&self) -> Option<String> {
        None
    }
}

/// Default injector for the current platform.
pub fn default_injector() -> Result<std::sync::Arc<dyn MouseInjector>, InputError> {
    #[cfg(windows)]
    {
        Ok(std::sync::Arc::new(SendInputInjector::new()))
    }
    #[cfg(not(windows))]
    {
        Err(InputError::UnsupportedPlatform)
    }
}

/// Unique `.exe` basenames of visible top-level windows (Windows).
pub fn list_visible_process_exes() -> Vec<String> {
    #[cfg(windows)]
    {
        win32::list_visible_process_exes()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// Visible processes with path + shell icon (Windows).
pub fn list_visible_process_exe_entries() -> Vec<ProcessExeEntry> {
    #[cfg(windows)]
    {
        win32::list_visible_process_exe_entries()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

/// Top-left of the foreground window (Windows).
pub fn foreground_window_origin() -> Option<(i32, i32)> {
    #[cfg(windows)]
    {
        win32::foreground_window_origin()
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// Foreground window title (Windows).
pub fn foreground_window_title() -> Option<String> {
    #[cfg(windows)]
    {
        win32::foreground_window_title()
    }
    #[cfg(not(windows))]
    {
        None
    }
}

/// Focus a top-level window by title substring (Windows).
pub fn focus_window_by_title(title: &str) -> bool {
    #[cfg(windows)]
    {
        win32::focus_window_by_title(title)
    }
    #[cfg(not(windows))]
    {
        let _ = title;
        false
    }
}

/// Virtual desktop geometry, or a 1920×1080 fallback off Windows.
pub fn virtual_screen_geom() -> ScreenGeom {
    #[cfg(windows)]
    {
        win32::virtual_screen_geom()
    }
    #[cfg(not(windows))]
    {
        ScreenGeom::from_size(1920, 1080)
    }
}

/// Capture an RGB screen rectangle (Windows).
pub fn capture_screen_rgb(
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> Option<crate::screen_match::RgbImage> {
    #[cfg(windows)]
    {
        win32::capture_screen_rgb(x, y, w, h)
    }
    #[cfg(not(windows))]
    {
        let _ = (x, y, w, h);
        None
    }
}

/// Whether any process with this exe basename is running (Windows).
pub fn is_process_running(exe: &str) -> bool {
    #[cfg(windows)]
    {
        win32::is_process_running(exe)
    }
    #[cfg(not(windows))]
    {
        let _ = exe;
        false
    }
}

/// Whether a named key is currently down (Windows `GetAsyncKeyState`).
pub fn is_key_down(key: &str) -> bool {
    #[cfg(windows)]
    {
        win32::is_key_down(key)
    }
    #[cfg(not(windows))]
    {
        let _ = key;
        false
    }
}

/// Local wall clock (hour/minute/weekday/day/month/year).
pub fn local_clock() -> crate::condition_probe::LocalClock {
    #[cfg(windows)]
    {
        win32::local_clock()
    }
    #[cfg(not(windows))]
    {
        crate::condition_probe::LocalClock::default()
    }
}

/// Whether a mouse button is currently down (`left` / `right` / `middle`).
pub fn is_mouse_button_down(button: &str) -> bool {
    #[cfg(windows)]
    {
        win32::is_mouse_button_down(button)
    }
    #[cfg(not(windows))]
    {
        let _ = button;
        false
    }
}
