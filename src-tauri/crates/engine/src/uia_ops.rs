//! Lightweight Win32 control targeting by parent title + child window text.

#[cfg(windows)]
mod win {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetClientRect, GetWindowTextW, IsWindowVisible, SendMessageW, WM_SETTEXT,
    };

    use crate::window_ops;

    pub fn named_control_center(window_title: &str, name: &str) -> Option<(i32, i32)> {
        let root = window_ops::find_hwnd(window_title)?;
        let child = find_child_hwnd(root, name)?;
        unsafe {
            let mut rc = RECT::default();
            GetClientRect(child, &mut rc).ok()?;
            let mut pt = POINT {
                x: (rc.left + rc.right) / 2,
                y: (rc.top + rc.bottom) / 2,
            };
            let _ = ClientToScreen(child, &mut pt);
            Some((pt.x, pt.y))
        }
    }

    pub fn set_named_control_text(
        window_title: &str,
        name: &str,
        value: &str,
    ) -> Result<(), String> {
        let root = window_ops::find_hwnd(window_title)
            .ok_or_else(|| format!("uia: no window « {window_title} »"))?;
        let child = find_child_hwnd(root, name)
            .ok_or_else(|| format!("uia: no control « {name} »"))?;
        let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            SendMessageW(
                child,
                WM_SETTEXT,
                Some(WPARAM(0)),
                Some(LPARAM(wide.as_ptr() as isize)),
            );
        }
        Ok(())
    }

    fn find_child_hwnd(root: HWND, needle: &str) -> Option<HWND> {
        let needle = needle.trim().to_ascii_lowercase();
        if needle.is_empty() {
            return None;
        }
        let mut found: Option<HWND> = None;
        let mut state = EnumState {
            needle: &needle,
            found: &mut found,
        };
        unsafe {
            let _ = EnumChildWindows(
                Some(root),
                Some(enum_child_proc),
                LPARAM(&mut state as *mut _ as isize),
            );
        }
        found
    }

    struct EnumState<'a> {
        needle: &'a str,
        found: &'a mut Option<HWND>,
    }

    unsafe extern "system" fn enum_child_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let state = &mut *(lparam.0 as *mut EnumState<'_>);
        if unsafe { IsWindowVisible(hwnd) }.as_bool() {
            let mut buf = [0u16; 512];
            let n = unsafe { GetWindowTextW(hwnd, &mut buf) };
            if n > 0 {
                let text = String::from_utf16_lossy(&buf[..n as usize]).to_ascii_lowercase();
                if text.contains(state.needle) {
                    *state.found = Some(hwnd);
                    return BOOL(0);
                }
            }
        }
        BOOL(1)
    }
}

pub fn named_control_center(window_title: &str, name: &str) -> Option<(i32, i32)> {
    #[cfg(windows)]
    {
        win::named_control_center(window_title, name)
    }
    #[cfg(not(windows))]
    {
        let _ = (window_title, name);
        None
    }
}

pub fn set_named_control_text(
    window_title: &str,
    name: &str,
    value: &str,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        win::set_named_control_text(window_title, name, value)
    }
    #[cfg(not(windows))]
    {
        let _ = (window_title, name, value);
        Err("uia: unsupported platform".into())
    }
}
