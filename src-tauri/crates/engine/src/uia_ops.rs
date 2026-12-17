//! Control targeting: UI Automation COM first, Win32 GetWindowText fallback.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowControlInfo {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub automation_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub control_type: Option<String>,
    pub x: i32,
    pub y: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub w: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub h: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiaElementInfo {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub automation_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub control_type: Option<String>,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_title: Option<String>,
}

#[cfg(windows)]
mod win {
    use super::{UiaElementInfo, WindowControlInfo};
    use crate::window_ops;
    use windows::core::BSTR;
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::Variant::{VariantToStringAlloc, VARIANT};
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern,
        IUIAutomationValuePattern, TreeScope_Descendants, UIA_AutomationIdPropertyId,
        UIA_InvokePatternId, UIA_LocalizedControlTypePropertyId, UIA_NamePropertyId,
        UIA_PROPERTY_ID, UIA_ValuePatternId,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetClientRect, GetWindowTextW, IsWindowVisible, SendMessageW, WM_SETTEXT,
    };

    fn ensure_com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }
    }

    fn automation() -> Result<IUIAutomation, String> {
        ensure_com();
        unsafe {
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
                .map_err(|e| format!("uia: CoCreateInstance: {e}"))
        }
    }

    fn element_from_hwnd(
        auto: &IUIAutomation,
        hwnd: HWND,
    ) -> Result<IUIAutomationElement, String> {
        unsafe {
            auto.ElementFromHandle(hwnd)
                .map_err(|e| format!("uia: ElementFromHandle: {e}"))
        }
    }

    fn bstr_prop(el: &IUIAutomationElement, prop: UIA_PROPERTY_ID) -> Option<String> {
        unsafe {
            let v = el.GetCurrentPropertyValue(prop).ok()?;
            let pw = VariantToStringAlloc(&v).ok()?;
            if pw.is_null() {
                return None;
            }
            let s = pw.to_string().unwrap_or_default();
            CoTaskMemFree(Some(pw.as_ptr() as *const _));
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
    }

    fn element_center(el: &IUIAutomationElement) -> Option<(i32, i32)> {
        let r = element_rect(el)?;
        Some((r.0 + r.2 / 2, r.1 + r.3 / 2))
    }

    fn element_rect(el: &IUIAutomationElement) -> Option<(i32, i32, i32, i32)> {
        unsafe {
            let r = el.CurrentBoundingRectangle().ok()?;
            if r.right <= r.left || r.bottom <= r.top {
                return None;
            }
            Some((r.left, r.top, r.right - r.left, r.bottom - r.top))
        }
    }

    fn info_from_element(el: &IUIAutomationElement) -> Option<WindowControlInfo> {
        let name = bstr_prop(el, UIA_NamePropertyId).unwrap_or_default();
        let aid = bstr_prop(el, UIA_AutomationIdPropertyId);
        if name.is_empty() && aid.as_ref().map(|s| s.is_empty()).unwrap_or(true) {
            return None;
        }
        let (x, y, w, h) = element_rect(el)?;
        let ctype = bstr_prop(el, UIA_LocalizedControlTypePropertyId);
        Some(WindowControlInfo {
            name: if name.is_empty() {
                aid.clone().unwrap_or_default()
            } else {
                name
            },
            automation_id: aid,
            control_type: ctype,
            x: x + w / 2,
            y: y + h / 2,
            w: Some(w),
            h: Some(h),
        })
    }

    pub fn element_from_point(x: i32, y: i32) -> Result<UiaElementInfo, String> {
        let auto = automation()?;
        let pt = POINT { x, y };
        let el = unsafe {
            auto.ElementFromPoint(pt)
                .map_err(|e| format!("uia: ElementFromPoint: {e}"))?
        };
        let name = bstr_prop(&el, UIA_NamePropertyId).unwrap_or_default();
        let aid = bstr_prop(&el, UIA_AutomationIdPropertyId);
        let ctype = bstr_prop(&el, UIA_LocalizedControlTypePropertyId);
        let (left, top, w, h) = element_rect(&el).unwrap_or((x, y, 1, 1));
        let window_title = find_window_title_for_element(&auto, &el);
        Ok(UiaElementInfo {
            name,
            automation_id: aid,
            control_type: ctype,
            x: left,
            y: top,
            w,
            h,
            window_title,
        })
    }

    fn hwnd_title(hwnd: HWND) -> Option<String> {
        unsafe {
            let mut buf = [0u16; 512];
            let n = GetWindowTextW(hwnd, &mut buf);
            if n <= 0 {
                return None;
            }
            let t = String::from_utf16_lossy(&buf[..n as usize]);
            let trimmed = t.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
    }

    fn find_window_title_for_element(
        auto: &IUIAutomation,
        el: &IUIAutomationElement,
    ) -> Option<String> {
        unsafe {
            if let Ok(hwnd) = el.CurrentNativeWindowHandle() {
                if let Some(t) = hwnd_title(hwnd) {
                    return Some(t);
                }
            }
            let walker = auto.ControlViewWalker().ok()?;
            let mut cur = el.clone();
            for _ in 0..32 {
                let parent = walker.GetParentElement(&cur).ok()?;
                if let Ok(hwnd) = parent.CurrentNativeWindowHandle() {
                    if let Some(t) = hwnd_title(hwnd) {
                        return Some(t);
                    }
                }
                cur = parent;
            }
            None
        }
    }

    fn find_uia_element(
        window_title: &str,
        name: Option<&str>,
        automation_id: Option<&str>,
    ) -> Result<IUIAutomationElement, String> {
        let hwnd = window_ops::find_hwnd(window_title)
            .ok_or_else(|| format!("uia: no window « {window_title} »"))?;
        let auto = automation()?;
        let root = element_from_hwnd(&auto, hwnd)?;

        let name = name.map(str::trim).filter(|s| !s.is_empty());
        let aid = automation_id.map(str::trim).filter(|s| !s.is_empty());

        if let Some(id) = aid {
            let cond = unsafe {
                let var = VARIANT::from(BSTR::from(id));
                auto.CreatePropertyCondition(UIA_AutomationIdPropertyId, &var)
                    .map_err(|e| format!("uia: CreatePropertyCondition AutomationId: {e}"))?
            };
            if let Ok(el) = unsafe { root.FindFirst(TreeScope_Descendants, &cond) } {
                return Ok(el);
            }
        }

        if let Some(n) = name {
            let cond = unsafe {
                let var = VARIANT::from(BSTR::from(n));
                auto.CreatePropertyCondition(UIA_NamePropertyId, &var)
                    .map_err(|e| format!("uia: CreatePropertyCondition Name: {e}"))?
            };
            if let Ok(el) = unsafe { root.FindFirst(TreeScope_Descendants, &cond) } {
                return Ok(el);
            }
            // Substring fallback via tree walk
            if let Some(el) = walk_find_by_name_contains(&root, n) {
                return Ok(el);
            }
        }

        Err(format!(
            "uia: no control name={name:?} automationId={aid:?} in « {window_title} »"
        ))
    }

    fn walk_find_by_name_contains(
        root: &IUIAutomationElement,
        needle: &str,
    ) -> Option<IUIAutomationElement> {
        let needle = needle.to_ascii_lowercase();
        let auto = automation().ok()?;
        let true_cond = unsafe { auto.CreateTrueCondition().ok()? };
        let arr = unsafe { root.FindAll(TreeScope_Descendants, &true_cond).ok()? };
        let len = unsafe { arr.Length().ok()? };
        let max = len.min(400);
        for i in 0..max {
            let el = unsafe { arr.GetElement(i).ok()? };
            let name = bstr_prop(&el, UIA_NamePropertyId)?.to_ascii_lowercase();
            if name.contains(&needle) {
                return Some(el);
            }
        }
        None
    }

    pub fn named_control_center(
        window_title: &str,
        name: &str,
        automation_id: Option<&str>,
    ) -> Option<(i32, i32)> {
        if let Ok(el) = find_uia_element(window_title, Some(name), automation_id) {
            if let Some(c) = element_center(&el) {
                return Some(c);
            }
        }
        // Win32 fallback
        win32_named_control_center(window_title, name)
    }

    pub fn invoke_or_click_center(
        window_title: &str,
        name: Option<&str>,
        automation_id: Option<&str>,
    ) -> Result<(i32, i32), String> {
        match find_uia_element(window_title, name, automation_id) {
            Ok(el) => {
                unsafe {
                    if let Ok(pat) = el.GetCurrentPatternAs::<IUIAutomationInvokePattern>(
                        UIA_InvokePatternId,
                    ) {
                        let _ = pat.Invoke();
                    }
                }
                element_center(&el).ok_or_else(|| "uia: no bounding rect".into())
            }
            Err(e) => {
                let n = name.unwrap_or("");
                win32_named_control_center(window_title, n)
                    .ok_or(e)
            }
        }
    }

    pub fn set_control_value(
        window_title: &str,
        name: Option<&str>,
        automation_id: Option<&str>,
        value: &str,
    ) -> Result<(), String> {
        match find_uia_element(window_title, name, automation_id) {
            Ok(el) => unsafe {
                if let Ok(pat) =
                    el.GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                {
                    pat.SetValue(&BSTR::from(value))
                        .map_err(|e| format!("uia: SetValue: {e}"))?;
                    return Ok(());
                }
                Err("uia: ValuePattern unavailable".into())
            },
            Err(_) => {
                let n = name.unwrap_or("");
                win32_set_named_control_text(window_title, n, value)
            }
        }
    }

    pub fn list_window_controls(window_title: &str) -> Vec<WindowControlInfo> {
        if let Ok(list) = list_uia_controls(window_title) {
            if !list.is_empty() {
                return list;
            }
        }
        win32_list_window_controls(window_title)
    }

    fn list_uia_controls(window_title: &str) -> Result<Vec<WindowControlInfo>, String> {
        let hwnd = window_ops::find_hwnd(window_title)
            .ok_or_else(|| format!("uia: no window « {window_title} »"))?;
        let auto = automation()?;
        let root = element_from_hwnd(&auto, hwnd)?;
        let true_cond = unsafe {
            auto.CreateTrueCondition()
                .map_err(|e| format!("uia: CreateTrueCondition: {e}"))?
        };
        let arr = unsafe {
            root.FindAll(TreeScope_Descendants, &true_cond)
                .map_err(|e| format!("uia: FindAll: {e}"))?
        };
        let len = unsafe { arr.Length().unwrap_or(0) };
        let max = len.min(400);
        let mut out = Vec::new();
        for i in 0..max {
            let Ok(el) = (unsafe { arr.GetElement(i) }) else {
                continue;
            };
            let Some(info) = info_from_element(&el) else {
                continue;
            };
            out.push(info);
        }
        out.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
        out.dedup_by(|a, b| {
            a.name.eq_ignore_ascii_case(&b.name)
                && a.automation_id == b.automation_id
        });
        Ok(out)
    }

    // —— Win32 fallback ——

    fn win32_named_control_center(window_title: &str, name: &str) -> Option<(i32, i32)> {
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

    fn win32_list_window_controls(window_title: &str) -> Vec<WindowControlInfo> {
        let Some(root) = window_ops::find_hwnd(window_title) else {
            return Vec::new();
        };
        let mut out: Vec<WindowControlInfo> = Vec::new();
        let mut state = ListState { out: &mut out };
        unsafe {
            let _ = EnumChildWindows(
                Some(root),
                Some(list_child_proc),
                LPARAM(&mut state as *mut _ as isize),
            );
        }
        out.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
        out.dedup_by(|a, b| a.name.eq_ignore_ascii_case(&b.name));
        out
    }

    struct ListState<'a> {
        out: &'a mut Vec<WindowControlInfo>,
    }

    unsafe extern "system" fn list_child_proc(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
        use windows::core::BOOL;
        let state = &mut *(lparam.0 as *mut ListState<'_>);
        if unsafe { IsWindowVisible(hwnd) }.as_bool() {
            let mut buf = [0u16; 512];
            let n = unsafe { GetWindowTextW(hwnd, &mut buf) };
            if n > 0 {
                let text = String::from_utf16_lossy(&buf[..n as usize]);
                let trimmed = text.trim();
                if !trimmed.is_empty() {
                    let mut rc = RECT::default();
                    if unsafe { GetClientRect(hwnd, &mut rc) }.is_ok() {
                        let mut pt = POINT {
                            x: (rc.left + rc.right) / 2,
                            y: (rc.top + rc.bottom) / 2,
                        };
                        let _ = unsafe { ClientToScreen(hwnd, &mut pt) };
                        state.out.push(WindowControlInfo {
                            name: trimmed.to_string(),
                            automation_id: None,
                            control_type: None,
                            x: pt.x,
                            y: pt.y,
                            w: Some((rc.right - rc.left).max(1)),
                            h: Some((rc.bottom - rc.top).max(1)),
                        });
                    }
                }
            }
        }
        BOOL(1)
    }

    fn win32_set_named_control_text(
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

    unsafe extern "system" fn enum_child_proc(hwnd: HWND, lparam: LPARAM) -> windows::core::BOOL {
        use windows::core::BOOL;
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

pub fn named_control_center(
    window_title: &str,
    name: &str,
    automation_id: Option<&str>,
) -> Option<(i32, i32)> {
    #[cfg(windows)]
    {
        win::named_control_center(window_title, name, automation_id)
    }
    #[cfg(not(windows))]
    {
        let _ = (window_title, name, automation_id);
        None
    }
}

pub fn invoke_control(
    window_title: &str,
    name: Option<&str>,
    automation_id: Option<&str>,
) -> Result<(i32, i32), String> {
    #[cfg(windows)]
    {
        win::invoke_or_click_center(window_title, name, automation_id)
    }
    #[cfg(not(windows))]
    {
        let _ = (window_title, name, automation_id);
        Err("uia: unsupported platform".into())
    }
}

pub fn list_window_controls(window_title: &str) -> Vec<WindowControlInfo> {
    #[cfg(windows)]
    {
        win::list_window_controls(window_title)
    }
    #[cfg(not(windows))]
    {
        let _ = window_title;
        Vec::new()
    }
}

pub fn uia_element_from_point(x: i32, y: i32) -> Result<UiaElementInfo, String> {
    #[cfg(windows)]
    {
        win::element_from_point(x, y)
    }
    #[cfg(not(windows))]
    {
        let _ = (x, y);
        Err("uia: unsupported platform".into())
    }
}

pub fn set_named_control_text(
    window_title: &str,
    name: &str,
    value: &str,
) -> Result<(), String> {
    set_control_value(window_title, Some(name), None, value)
}

pub fn set_control_value(
    window_title: &str,
    name: Option<&str>,
    automation_id: Option<&str>,
    value: &str,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        win::set_control_value(window_title, name, automation_id, value)
    }
    #[cfg(not(windows))]
    {
        let _ = (window_title, name, automation_id, value);
        Err("uia: unsupported platform".into())
    }
}
