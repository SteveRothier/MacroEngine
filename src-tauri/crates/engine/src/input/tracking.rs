//! Tracks held keys / mouse buttons so stop and F8 can release them.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};

use super::{InputError, MouseButton, MouseInjector, Point};

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct HeldChord {
    key: String,
    ctrl: bool,
    alt: bool,
    shift: bool,
    win: bool,
}

/// Wraps an injector and remembers downs until the matching up.
pub struct TrackingInjector {
    inner: Arc<dyn MouseInjector>,
    buttons: Mutex<HashSet<MouseButton>>,
    chords: Mutex<Vec<HeldChord>>,
}

impl TrackingInjector {
    pub fn new(inner: Arc<dyn MouseInjector>) -> Self {
        Self {
            inner,
            buttons: Mutex::new(HashSet::new()),
            chords: Mutex::new(Vec::new()),
        }
    }

    pub fn release_all(&self) {
        let buttons: Vec<MouseButton> = self
            .buttons
            .lock()
            .expect("held buttons")
            .drain()
            .collect();
        for button in buttons {
            let _ = self.inner.mouse_up(button);
        }
        let chords: Vec<HeldChord> = self.chords.lock().expect("held keys").drain(..).collect();
        for chord in chords.into_iter().rev() {
            let _ = self.inner.key_chord_up_win(
                &chord.key,
                chord.ctrl,
                chord.alt,
                chord.shift,
                chord.win,
            );
        }
    }
}

impl MouseInjector for TrackingInjector {
    fn click(&self, button: MouseButton) -> Result<(), InputError> {
        self.inner.click(button)
    }

    fn mouse_down(&self, button: MouseButton) -> Result<(), InputError> {
        self.inner.mouse_down(button)?;
        self.buttons.lock().expect("held buttons").insert(button);
        Ok(())
    }

    fn mouse_up(&self, button: MouseButton) -> Result<(), InputError> {
        self.buttons.lock().expect("held buttons").remove(&button);
        self.inner.mouse_up(button)
    }

    fn move_to(&self, point: Point) -> Result<(), InputError> {
        self.inner.move_to(point)
    }

    fn cursor_position(&self) -> Result<Point, InputError> {
        self.inner.cursor_position()
    }

    fn screen_size(&self) -> Result<(i32, i32), InputError> {
        self.inner.screen_size()
    }

    fn screen_geom(&self) -> Result<crate::stop_zones::ScreenGeom, InputError> {
        self.inner.screen_geom()
    }

    fn read_pixel(&self, x: i32, y: i32) -> Result<(u8, u8, u8), InputError> {
        self.inner.read_pixel(x, y)
    }

    fn key_tap(&self, key: &str) -> Result<(), InputError> {
        self.inner.key_tap(key)
    }

    fn key_tap_shifted(&self, key: &str, shift: bool) -> Result<(), InputError> {
        self.inner.key_tap_shifted(key, shift)
    }

    fn key_down_shifted(&self, key: &str, shift: bool) -> Result<(), InputError> {
        self.inner.key_down_shifted(key, shift)?;
        self.chords.lock().expect("held keys").push(HeldChord {
            key: key.to_string(),
            ctrl: false,
            alt: false,
            shift,
            win: false,
        });
        Ok(())
    }

    fn key_up_shifted(&self, key: &str, shift: bool) -> Result<(), InputError> {
        self.chords.lock().expect("held keys").retain(|c| {
            !(c.key.eq_ignore_ascii_case(key) && c.shift == shift && !c.ctrl && !c.alt && !c.win)
        });
        self.inner.key_up_shifted(key, shift)
    }

    fn key_chord_down(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
    ) -> Result<(), InputError> {
        self.key_chord_down_win(key, ctrl, alt, shift, false)
    }

    fn key_chord_up(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
    ) -> Result<(), InputError> {
        self.key_chord_up_win(key, ctrl, alt, shift, false)
    }

    fn key_chord_tap(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
    ) -> Result<(), InputError> {
        self.inner.key_chord_tap(key, ctrl, alt, shift)
    }

    fn key_chord_down_win(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        win: bool,
    ) -> Result<(), InputError> {
        self.inner
            .key_chord_down_win(key, ctrl, alt, shift, win)?;
        self.chords.lock().expect("held keys").push(HeldChord {
            key: key.to_string(),
            ctrl,
            alt,
            shift,
            win,
        });
        Ok(())
    }

    fn key_chord_up_win(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        win: bool,
    ) -> Result<(), InputError> {
        self.chords.lock().expect("held keys").retain(|c| {
            !(c.key.eq_ignore_ascii_case(key)
                && c.ctrl == ctrl
                && c.alt == alt
                && c.shift == shift
                && c.win == win)
        });
        self.inner.key_chord_up_win(key, ctrl, alt, shift, win)
    }

    fn key_chord_tap_win(
        &self,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
        win: bool,
    ) -> Result<(), InputError> {
        self.inner
            .key_chord_tap_win(key, ctrl, alt, shift, win)
    }

    fn mouse_wheel(&self, delta: i32) -> Result<(), InputError> {
        self.inner.mouse_wheel(delta)
    }

    fn mouse_wheel_h(&self, delta: i32) -> Result<(), InputError> {
        self.inner.mouse_wheel_h(delta)
    }

    fn clipboard_set(&self, text: &str) -> Result<(), InputError> {
        self.inner.clipboard_set(text)
    }

    fn clipboard_get(&self) -> Result<String, InputError> {
        self.inner.clipboard_get()
    }

    fn foreground_exe(&self) -> Option<String> {
        self.inner.foreground_exe()
    }

    fn release_held_inputs(&self) -> Result<(), InputError> {
        self.release_all();
        Ok(())
    }
}
