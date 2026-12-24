//! Window find / mutate helpers (Windows). Used by window.* and uia.* actions.

#[derive(Debug, Clone, Copy)]
pub struct WindowRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Mouse button for HWND PostMessage clicks (background-capable).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PostMouseButton {
    Left,
    Right,
    Middle,
}

impl PostMouseButton {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "right" => Self::Right,
            "middle" | "mid" => Self::Middle,
            _ => Self::Left,
        }
    }
}

/// One screen-space click target for parallel PostMessage injection.
#[derive(Debug, Clone, Copy)]
pub struct PostClickTarget {
    pub screen_x: i32,
    pub screen_y: i32,
    pub button: PostMouseButton,
}

#[cfg(windows)]
mod win {
    use super::{PostClickTarget, PostMouseButton, WindowRect};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::ScreenToClient;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowRect, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsIconic, IsWindowVisible, PostMessageW, SetWindowPos, ShowWindow, WindowFromPoint,
        HWND_TOP, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SW_HIDE, SW_MAXIMIZE,
        SW_MINIMIZE, SW_RESTORE, SW_SHOW, WM_CLOSE, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN,
        WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_MOUSEMOVE, WM_RBUTTONDOWN, WM_RBUTTONUP,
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

    fn hwnd_exe_matches(hwnd: HWND, exe: Option<&str>) -> bool {
        let Some(want) = exe.map(str::trim).filter(|s| !s.is_empty()) else {
            return true;
        };
        let want = want
            .rsplit(['\\', '/'])
            .next()
            .unwrap_or(want)
            .to_ascii_lowercase();
        exe_basename_for_hwnd(hwnd)
            .map(|got| got.eq_ignore_ascii_case(&want))
            .unwrap_or(false)
    }

    pub fn find_hwnd(needle: &str) -> Option<HWND> {
        find_hwnd_ex(needle, None)
    }

    pub fn find_hwnd_ex(needle: &str, exe: Option<&str>) -> Option<HWND> {
        let needle = needle.trim().to_ascii_lowercase();
        if needle.is_empty() {
            return None;
        }
        struct State {
            needle: String,
            exe: Option<String>,
            exact: Option<HWND>,
            partial: Option<HWND>,
        }
        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
            let state = &mut *(lparam.0 as *mut State);
            unsafe {
                if !IsWindowVisible(hwnd).as_bool() {
                    return windows::core::BOOL(1);
                }
                if !hwnd_exe_matches(hwnd, state.exe.as_deref()) {
                    return windows::core::BOOL(1);
                }
                let title = hwnd_title(hwnd).to_ascii_lowercase();
                if title == state.needle {
                    state.exact = Some(hwnd);
                    return windows::core::BOOL(0);
                }
                if state.partial.is_none() && title.contains(&state.needle) {
                    state.partial = Some(hwnd);
                }
            }
            windows::core::BOOL(1)
        }
        let mut state = State {
            needle,
            exe: exe.map(|s| s.to_string()),
            exact: None,
            partial: None,
        };
        unsafe {
            let _ = EnumWindows(Some(enum_cb), LPARAM(&mut state as *mut _ as isize));
        }
        state.exact.or(state.partial)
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

    fn make_lparam(x: i32, y: i32) -> LPARAM {
        let lo = (x as u16) as u32;
        let hi = (y as u16) as u32;
        LPARAM(((hi << 16) | lo) as isize)
    }

    fn button_msgs(button: PostMouseButton) -> (u32, u32, usize) {
        match button {
            PostMouseButton::Left => (WM_LBUTTONDOWN, WM_LBUTTONUP, 0x0001), // MK_LBUTTON
            PostMouseButton::Right => (WM_RBUTTONDOWN, WM_RBUTTONUP, 0x0002), // MK_RBUTTON
            PostMouseButton::Middle => (WM_MBUTTONDOWN, WM_MBUTTONUP, 0x0010), // MK_MBUTTON
        }
    }

    pub fn screen_to_client(hwnd: HWND, screen_x: i32, screen_y: i32) -> Option<(i32, i32)> {
        let mut pt = POINT {
            x: screen_x,
            y: screen_y,
        };
        unsafe {
            if !ScreenToClient(hwnd, &mut pt).as_bool() {
                return None;
            }
        }
        Some((pt.x, pt.y))
    }

    pub fn hwnd_from_screen_point(screen_x: i32, screen_y: i32) -> Option<HWND> {
        let hwnd = unsafe {
            WindowFromPoint(POINT {
                x: screen_x,
                y: screen_y,
            })
        };
        if hwnd.0.is_null() {
            None
        } else {
            Some(hwnd)
        }
    }

    fn exe_path_for_pid(pid: u32) -> Option<String> {
        unsafe {
            if pid == 0 {
                return None;
            }
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 260];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                windows::core::PWSTR(buf.as_mut_ptr()),
                &mut size,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if !ok || size == 0 {
                return None;
            }
            Some(String::from_utf16_lossy(&buf[..size as usize]))
        }
    }

    pub fn exe_basename_for_hwnd(hwnd: HWND) -> Option<String> {
        unsafe {
            let mut pid = 0u32;
            let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
            let path = exe_path_for_pid(pid)?;
            Some(crate::settings::normalize_exe_name(&path))
        }
    }

    pub fn exe_basename_for_title(title: &str) -> Option<String> {
        let hwnd = find_hwnd(title)?;
        exe_basename_for_hwnd(hwnd)
    }

    fn post_mouse_button(
        hwnd: HWND,
        client_x: i32,
        client_y: i32,
        button: PostMouseButton,
        down: bool,
    ) -> bool {
        let (down_msg, up_msg, mk) = button_msgs(button);
        let msg = if down { down_msg } else { up_msg };
        let wparam = if down { WPARAM(mk) } else { WPARAM(0) };
        let lparam = make_lparam(client_x, client_y);
        unsafe { PostMessageW(Some(hwnd), msg, wparam, lparam).is_ok() }
    }

    pub fn post_mouse_move(hwnd: HWND, client_x: i32, client_y: i32) -> bool {
        unsafe {
            PostMessageW(
                Some(hwnd),
                WM_MOUSEMOVE,
                WPARAM(0),
                make_lparam(client_x, client_y),
            )
            .is_ok()
        }
    }

    /// Single click at screen coords on `hwnd` (converted to client).
    pub fn post_click_screen(
        hwnd: HWND,
        screen_x: i32,
        screen_y: i32,
        button: PostMouseButton,
    ) -> Result<(), String> {
        let (cx, cy) = screen_to_client(hwnd, screen_x, screen_y)
            .ok_or_else(|| "screen_to_client failed".to_string())?;
        let _ = post_mouse_move(hwnd, cx, cy);
        if !post_mouse_button(hwnd, cx, cy, button, true) {
            return Err("PostMessage button down failed".into());
        }
        if !post_mouse_button(hwnd, cx, cy, button, false) {
            return Err("PostMessage button up failed".into());
        }
        Ok(())
    }

    /// Parallel-ish clicks: all DOWN then all UP (no cursor move / SendInput).
    pub fn post_clicks_parallel(
        hwnd: HWND,
        targets: &[PostClickTarget],
    ) -> Result<(), String> {
        if targets.is_empty() {
            return Err("no click targets".into());
        }
        let mut client_pts: Vec<(i32, i32, PostMouseButton)> = Vec::with_capacity(targets.len());
        for t in targets {
            let (cx, cy) = screen_to_client(hwnd, t.screen_x, t.screen_y)
                .ok_or_else(|| "screen_to_client failed".to_string())?;
            client_pts.push((cx, cy, t.button));
        }
        for &(cx, cy, button) in &client_pts {
            let _ = post_mouse_move(hwnd, cx, cy);
            if !post_mouse_button(hwnd, cx, cy, button, true) {
                return Err("PostMessage button down failed".into());
            }
        }
        for &(cx, cy, button) in &client_pts {
            if !post_mouse_button(hwnd, cx, cy, button, false) {
                return Err("PostMessage button up failed".into());
            }
        }
        Ok(())
    }

    /// Parallel clicks where each target may resolve to a different HWND via WindowFromPoint.
    pub fn post_clicks_parallel_at_points(targets: &[PostClickTarget]) -> Result<(), String> {
        if targets.is_empty() {
            return Err("no click targets".into());
        }
        struct Resolved {
            hwnd: HWND,
            cx: i32,
            cy: i32,
            button: PostMouseButton,
        }
        let mut resolved = Vec::with_capacity(targets.len());
        for t in targets {
            let hwnd = hwnd_from_screen_point(t.screen_x, t.screen_y)
                .ok_or_else(|| format!("no window at {},{}", t.screen_x, t.screen_y))?;
            let (cx, cy) = screen_to_client(hwnd, t.screen_x, t.screen_y)
                .ok_or_else(|| "screen_to_client failed".to_string())?;
            resolved.push(Resolved {
                hwnd,
                cx,
                cy,
                button: t.button,
            });
        }
        for r in &resolved {
            let _ = post_mouse_move(r.hwnd, r.cx, r.cy);
            if !post_mouse_button(r.hwnd, r.cx, r.cy, r.button, true) {
                return Err("PostMessage button down failed".into());
            }
        }
        for r in &resolved {
            if !post_mouse_button(r.hwnd, r.cx, r.cy, r.button, false) {
                return Err("PostMessage button up failed".into());
            }
        }
        Ok(())
    }

    fn key_vk_code(name: &str) -> Result<u16, String> {
        let upper = name.trim().to_ascii_uppercase();
        let code: u16 = match upper.as_str() {
            "ENTER" | "RETURN" => 0x0D,
            "ESC" | "ESCAPE" => 0x1B,
            "TAB" => 0x09,
            "SPACE" | " " => 0x20,
            "BACKSPACE" | "BACK" => 0x08,
            "DELETE" | "DEL" => 0x2E,
            "LEFT" => 0x25,
            "UP" => 0x26,
            "RIGHT" => 0x27,
            "DOWN" => 0x28,
            "SHIFT" => 0x10,
            "CTRL" | "CONTROL" => 0x11,
            "ALT" | "MENU" => 0x12,
            "HOME" => 0x24,
            "END" => 0x23,
            "PAGEUP" | "PRIOR" | "PGUP" => 0x21,
            "PAGEDOWN" | "NEXT" | "PGDN" => 0x22,
            "INSERT" | "INS" => 0x2D,
            "F1" => 0x70,
            "F2" => 0x71,
            "F3" => 0x72,
            "F4" => 0x73,
            "F5" => 0x74,
            "F6" => 0x75,
            "F7" => 0x76,
            "F8" => 0x77,
            "F9" => 0x78,
            "F10" => 0x79,
            "F11" => 0x7A,
            "F12" => 0x7B,
            s if s.len() == 1 => {
                let c = s.chars().next().unwrap();
                if c.is_ascii_alphanumeric() {
                    c as u16
                } else {
                    return Err(format!("unknown key: {name}"));
                }
            }
            _ => return Err(format!("unknown key: {name}")),
        };
        Ok(code)
    }

    fn post_vk(hwnd: HWND, vk: u16, down: bool) -> bool {
        let msg = if down { WM_KEYDOWN } else { WM_KEYUP };
        // lParam: repeat count 1, scan 0 — good enough for most Win32 apps
        let lparam = if down {
            LPARAM(1)
        } else {
            LPARAM(1 | (1 << 30) | (1 << 31))
        };
        unsafe { PostMessageW(Some(hwnd), msg, WPARAM(vk as usize), lparam).is_ok() }
    }

    pub fn post_key_tap(
        hwnd: HWND,
        key: &str,
        ctrl: bool,
        alt: bool,
        shift: bool,
    ) -> Result<(), String> {
        let vk = key_vk_code(key)?;
        const VK_CONTROL: u16 = 0x11;
        const VK_MENU: u16 = 0x12;
        const VK_SHIFT: u16 = 0x10;
        if ctrl && !post_vk(hwnd, VK_CONTROL, true) {
            return Err("PostMessage Ctrl down failed".into());
        }
        if alt && !post_vk(hwnd, VK_MENU, true) {
            return Err("PostMessage Alt down failed".into());
        }
        if shift && !post_vk(hwnd, VK_SHIFT, true) {
            return Err("PostMessage Shift down failed".into());
        }
        if !post_vk(hwnd, vk, true) {
            return Err("PostMessage key down failed".into());
        }
        if !post_vk(hwnd, vk, false) {
            return Err("PostMessage key up failed".into());
        }
        if shift && !post_vk(hwnd, VK_SHIFT, false) {
            return Err("PostMessage Shift up failed".into());
        }
        if alt && !post_vk(hwnd, VK_MENU, false) {
            return Err("PostMessage Alt up failed".into());
        }
        if ctrl && !post_vk(hwnd, VK_CONTROL, false) {
            return Err("PostMessage Ctrl up failed".into());
        }
        Ok(())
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

/// Basename (`notepad.exe`) of the process owning the first visible window matching `title`.
pub fn exe_basename_for_title(title: &str) -> Option<String> {
    #[cfg(windows)]
    {
        win::exe_basename_for_title(title)
    }
    #[cfg(not(windows))]
    {
        let _ = title;
        None
    }
}

/// Click at screen coordinates on the window matching `title` (no focus / no cursor move).
pub fn click_window_at(
    title: &str,
    screen_x: i32,
    screen_y: i32,
    button: PostMouseButton,
    count: u32,
) -> Result<(), String> {
    click_window_at_ex(title, None, screen_x, screen_y, button, count)
}

pub fn click_window_at_ex(
    title: &str,
    exe: Option<&str>,
    screen_x: i32,
    screen_y: i32,
    button: PostMouseButton,
    count: u32,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let hwnd = win::find_hwnd_ex(title, exe)
            .ok_or_else(|| format!("no window « {title} »"))?;
        let n = count.max(1);
        for _ in 0..n {
            win::post_click_screen(hwnd, screen_x, screen_y, button)?;
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (title, exe, screen_x, screen_y, button, count);
        Err("window click unsupported on this platform".into())
    }
}

/// Key tap on the window matching `title` (no focus).
pub fn key_window(
    title: &str,
    key: &str,
    ctrl: bool,
    alt: bool,
    shift: bool,
) -> Result<(), String> {
    key_window_ex(title, None, key, ctrl, alt, shift)
}

pub fn key_window_ex(
    title: &str,
    exe: Option<&str>,
    key: &str,
    ctrl: bool,
    alt: bool,
    shift: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let hwnd = win::find_hwnd_ex(title, exe)
            .ok_or_else(|| format!("no window « {title} »"))?;
        win::post_key_tap(hwnd, key, ctrl, alt, shift)
    }
    #[cfg(not(windows))]
    {
        let _ = (title, exe, key, ctrl, alt, shift);
        Err("window key unsupported on this platform".into())
    }
}

/// Parallel multi-click via PostMessage.
/// If `title` is some non-empty string, all points target that window; otherwise each point
/// uses `WindowFromPoint`.
pub fn multi_click_parallel(
    title: Option<&str>,
    targets: &[PostClickTarget],
) -> Result<(), String> {
    multi_click_parallel_ex(title, None, targets)
}

pub fn multi_click_parallel_ex(
    title: Option<&str>,
    exe: Option<&str>,
    targets: &[PostClickTarget],
) -> Result<(), String> {
    #[cfg(windows)]
    {
        if targets.len() < 2 {
            return Err("mouse.multiClick needs at least 2 points".into());
        }
        if let Some(t) = title.map(str::trim).filter(|s| !s.is_empty()) {
            let hwnd = win::find_hwnd_ex(t, exe).ok_or_else(|| format!("no window « {t} »"))?;
            win::post_clicks_parallel(hwnd, targets)
        } else {
            win::post_clicks_parallel_at_points(targets)
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (title, exe, targets);
        Err("multi-click unsupported on this platform".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multi_click_requires_two_points() {
        let err = multi_click_parallel(None, &[]).unwrap_err();
        assert!(err.contains("2") || err.contains("no click") || err.contains("points"));
        let one = [PostClickTarget {
            screen_x: 0,
            screen_y: 0,
            button: PostMouseButton::Left,
        }];
        let err2 = multi_click_parallel(None, &one).unwrap_err();
        assert!(err2.contains("2") || err2.contains("points"));
    }

    #[test]
    fn post_mouse_button_parse() {
        assert_eq!(PostMouseButton::parse("right"), PostMouseButton::Right);
        assert_eq!(PostMouseButton::parse("LEFT"), PostMouseButton::Left);
        assert_eq!(PostMouseButton::parse("middle"), PostMouseButton::Middle);
    }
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
