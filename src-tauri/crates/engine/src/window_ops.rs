//! Window find / mutate helpers (Windows). Used by window.* and uia.* actions.

#[derive(Debug, Clone, Copy)]
pub struct WindowRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[cfg(windows)]
mod win {
    use super::WindowRect;
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowTextLengthW, GetWindowTextW, IsIconic, IsWindowVisible,
        PostMessageW, SetWindowPos, ShowWindow, HWND_TOP, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        SWP_SHOWWINDOW, SW_HIDE, SW_MAXIMIZE, SW_MINIMIZE, SW_RESTORE, SW_SHOW, WM_CLOSE,
    };

    fn hwnd_title(hwnd: HWND) -> String {
        unsafe {
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return String::new();
            }
            let mut buf = vec![0u16; (len + 1) as usize];
            let written = GetWindowTextW(hwnd, &mut buf);
            if written <= 0 {
                return String::new();
            }
            String::from_utf16_lossy(&buf[..written as usize])
        }
    }

    pub fn find_hwnd(needle: &str) -> Option<HWND> {
        let needle = needle.trim().to_ascii_lowercase();
        if needle.is_empty() {
            return None;
        }
        struct State {
            needle: String,
            found: Option<HWND>,
        }
        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
            let state = &mut *(lparam.0 as *mut State);
            if state.found.is_some() {
                return windows::core::BOOL(0);
            }
            unsafe {
                if !IsWindowVisible(hwnd).as_bool() {
                    return windows::core::BOOL(1);
                }
                let title = hwnd_title(hwnd).to_ascii_lowercase();
                if title.contains(&state.needle) {
                    state.found = Some(hwnd);
                    return windows::core::BOOL(0);
                }
            }
            windows::core::BOOL(1)
        }
        let mut state = State {
            needle,
            found: None,
        };
        unsafe {
            let _ = EnumWindows(Some(enum_cb), LPARAM(&mut state as *mut _ as isize));
        }
        state.found
    }

    pub fn close(title: &str) -> bool {
        let Some(hwnd) = find_hwnd(title) else {
            return false;
        };
        unsafe {
            PostMessageW(
                Some(hwnd),
                WM_CLOSE,
                windows::Win32::Foundation::WPARAM(0),
                windows::Win32::Foundation::LPARAM(0),
            )
            .is_ok()
        }
    }

    pub fn set_state(title: &str, state: &str) -> bool {
        let Some(hwnd) = find_hwnd(title) else {
            return false;
        };
        let cmd = match state.trim().to_ascii_lowercase().as_str() {
            "min" | "minimize" => SW_MINIMIZE,
            "max" | "maximize" => SW_MAXIMIZE,
            "restore" => SW_RESTORE,
            _ => return false,
        };
        unsafe { ShowWindow(hwnd, cmd).as_bool() }
    }

    pub fn set_visibility(title: &str, visible: bool) -> bool {
        let Some(hwnd) = find_hwnd(title) else {
            return false;
        };
        unsafe {
            ShowWindow(hwnd, if visible { SW_SHOW } else { SW_HIDE }).as_bool();
        }
        true
    }

    pub fn move_to(title: &str, x: i32, y: i32) -> bool {
        let Some(hwnd) = find_hwnd(title) else {
            return false;
        };
        unsafe {
            SetWindowPos(
                hwnd,
                Some(HWND_TOP),
                x,
                y,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_SHOWWINDOW,
            )
            .is_ok()
        }
    }

    pub fn resize(title: &str, w: i32, h: i32) -> bool {
        let Some(hwnd) = find_hwnd(title) else {
            return false;
        };
        unsafe {
            SetWindowPos(
                hwnd,
                Some(HWND_TOP),
                0,
                0,
                w,
                h,
                SWP_NOMOVE | SWP_NOZORDER | SWP_SHOWWINDOW,
            )
            .is_ok()
        }
    }

    pub fn get_rect(title: &str) -> Option<WindowRect> {
        let hwnd = find_hwnd(title)?;
        let mut rect = RECT::default();
        unsafe {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            GetWindowRect(hwnd, &mut rect).ok()?;
        }
        Some(WindowRect {
            x: rect.left,
            y: rect.top,
            w: rect.right - rect.left,
            h: rect.bottom - rect.top,
        })
    }

    pub fn title_exists(title: &str) -> bool {
        find_hwnd(title).is_some()
    }
}

pub fn close_window(title: &str) -> bool {
    #[cfg(windows)]
    {
        win::close(title)
    }
    #[cfg(not(windows))]
    {
        let _ = title;
        false
    }
}

pub fn set_window_state(title: &str, state: &str) -> bool {
    #[cfg(windows)]
    {
        win::set_state(title, state)
    }
    #[cfg(not(windows))]
    {
        let _ = (title, state);
        false
    }
}

pub fn set_window_visibility(title: &str, visible: bool) -> bool {
    #[cfg(windows)]
    {
        win::set_visibility(title, visible)
    }
    #[cfg(not(windows))]
    {
        let _ = (title, visible);
        false
    }
}

pub fn move_window(title: &str, x: i32, y: i32) -> bool {
    #[cfg(windows)]
    {
        win::move_to(title, x, y)
    }
    #[cfg(not(windows))]
    {
        let _ = (title, x, y);
        false
    }
}

pub fn resize_window(title: &str, w: i32, h: i32) -> bool {
    #[cfg(windows)]
    {
        win::resize(title, w, h)
    }
    #[cfg(not(windows))]
    {
        let _ = (title, w, h);
        false
    }
}

pub fn get_window_rect(title: &str) -> Option<WindowRect> {
    #[cfg(windows)]
    {
        win::get_rect(title)
    }
    #[cfg(not(windows))]
    {
        let _ = title;
        None
    }
}

pub fn window_title_exists(title: &str) -> bool {
    #[cfg(windows)]
    {
        win::title_exists(title)
    }
    #[cfg(not(windows))]
    {
        let _ = title;
        false
    }
}

#[cfg(windows)]
pub fn find_hwnd(title: &str) -> Option<windows::Win32::Foundation::HWND> {
    win::find_hwnd(title)
}

#[cfg(not(windows))]
pub fn find_hwnd(_title: &str) -> Option<()> {
    None
}

pub fn message_box(title: &str, text: &str, yes_no: bool) -> i32 {
    #[cfg(windows)]
    {
        use windows::core::PCWSTR;
        use windows::Win32::UI::WindowsAndMessaging::{
            MessageBoxW, MB_ICONINFORMATION, MB_OK, MB_YESNO,
        };
        let title_w: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
        let text_w: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
        let flags = if yes_no {
            MB_YESNO | MB_ICONINFORMATION
        } else {
            MB_OK | MB_ICONINFORMATION
        };
        unsafe {
            MessageBoxW(
                None,
                PCWSTR(text_w.as_ptr()),
                PCWSTR(title_w.as_ptr()),
                flags,
            )
        }
        .0
    }
    #[cfg(not(windows))]
    {
        let _ = (title, text, yes_no);
        1 // IDOK
    }
}

pub fn beep() {
    #[cfg(windows)]
    {
        // Fallback: short MessageBox-less beep via console BEL is unreliable —
        // use MessageBox beep style OK through MessageBox flags is overkill;
        // Play a system sound via rundll is heavy. Use `print!("\x07")` flush.
        use std::io::Write;
        let _ = std::io::stdout().write_all(b"\x07");
        let _ = std::io::stdout().flush();
    }
}

/// Simple prompt via PowerShell VisualBasic InputBox (Windows).
pub fn input_box(title: &str, prompt: &str, default: &str) -> Option<String> {
    #[cfg(windows)]
    {
        use std::process::Command;
        let ps = format!(
            "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.Interaction]::InputBox('{}','{}','{}')",
            prompt.replace('\'', "''"),
            title.replace('\'', "''"),
            default.replace('\'', "''"),
        );
        let out = Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps])
            .output()
            .ok()?;
        if !out.status.success() {
            return None;
        }
        let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if s.is_empty() {
            None
        } else {
            Some(s)
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (title, prompt, default);
        None
    }
}
