//! Runtime handlers for extended ActionNode catalog (waves A–F).

use std::path::Path;
use std::time::{Duration, Instant};

use crate::actions::registry::ActionError;
use crate::cancel::CancellationToken;
use crate::env::MacroEnv;
use crate::input::{MouseButton, MouseInjector, Point};
use crate::scheduler::wait_until;
use crate::schema::{ActionNode, MacroValue};
use crate::window_ops;

pub fn execute_catalog_action(
    action: &ActionNode,
    env: &mut MacroEnv,
    injector: &dyn MouseInjector,
    cancel: &CancellationToken,
    allow_process: bool,
    allow_network: bool,
    delay_scale: f64,
    bus: &crate::event_bus::EventBus,
    trace: &mut Vec<String>,
    dry_run: bool,
) -> Result<(), ActionError> {
    let delay_scale = if delay_scale.is_finite() && delay_scale > 0.0 {
        delay_scale.clamp(0.05, 20.0)
    } else {
        1.0
    };
    let _ = allow_network;
    match action {
        ActionNode::WaitUntil {
            id,
            condition,
            timeout_ms,
            poll_ms,
            on_timeout,
            ..
        } => {
            let poll = (*poll_ms).max(10);
            let deadline = Instant::now() + Duration::from_millis(*timeout_ms);
            loop {
                if cancel.is_cancelled() {
                    return Err(ActionError::Cancelled);
                }
                if env.eval_condition(condition)? {
                    break;
                }
                if Instant::now() >= deadline {
                    if on_timeout.eq_ignore_ascii_case("continue") {
                        break;
                    }
                    return Err(ActionError::Message(format!(
                        "wait.until {id}: timeout ({timeout_ms} ms)"
                    )));
                }
                if !wait_until(Instant::now() + Duration::from_millis(poll), cancel) {
                    return Err(ActionError::Cancelled);
                }
            }
            trace.push(format!("wait.until:{id}"));
        }
        ActionNode::ControlBreak { id, .. } => {
            trace.push(format!("control.break:{id}"));
            return Err(ActionError::FlowBreak);
        }
        ActionNode::ControlContinue { id, .. } => {
            trace.push(format!("control.continue:{id}"));
            return Err(ActionError::FlowContinue);
        }
        ActionNode::ControlLabel { id, name, .. } => {
            trace.push(format!("control.label:{id}:{name}"));
        }
        ActionNode::ControlGoto { id, label, .. } => {
            trace.push(format!("control.goto:{id}:{label}"));
            return Err(ActionError::FlowGoto(label.clone()));
        }
        ActionNode::VarMath {
            id, name, op, value, ..
        } => {
            let cur = match env.get(name) {
                Some(MacroValue::Number(n)) => *n,
                Some(MacroValue::String(s)) => s.parse::<f64>().unwrap_or(0.0),
                Some(MacroValue::Bool(b)) => {
                    if *b {
                        1.0
                    } else {
                        0.0
                    }
                }
                Some(MacroValue::List(_)) | Some(MacroValue::Object(_)) | None => 0.0,
            };
            let rhs = match value {
                MacroValue::Number(n) => *n,
                MacroValue::String(s) => env
                    .interpolate(s)
                    .parse::<f64>()
                    .unwrap_or(0.0),
                MacroValue::Bool(b) => {
                    if *b {
                        1.0
                    } else {
                        0.0
                    }
                }
                MacroValue::List(_) | MacroValue::Object(_) => 0.0,
            };
            let next = match op.trim().to_ascii_lowercase().as_str() {
                "add" | "+" => cur + rhs,
                "sub" | "-" => cur - rhs,
                "mul" | "*" => cur * rhs,
                "div" | "/" => {
                    if rhs == 0.0 {
                        return Err(ActionError::Message("var.math: division by zero".into()));
                    }
                    cur / rhs
                }
                _ => {
                    return Err(ActionError::Message(format!("var.math: unknown op « {op} »")));
                }
            };
            env.set(name.clone(), MacroValue::Number(next));
            trace.push(format!("var.math:{id}:{name}"));
        }
        ActionNode::DialogMessage { id, title, text, .. } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "dialog.message", id) {
                let title = env.interpolate(title);
                let text = env.interpolate(text);
                let _ = window_ops::message_box(&title, &text, false);
                trace.push(format!("dialog.message:{id}"));
            }
        }
        ActionNode::DialogConfirm {
            id,
            title,
            text,
            dest_var,
            ..
        } => {
            if dry_run {
                if let Some(v) = dest_var {
                    env.set(v.clone(), MacroValue::Bool(true));
                }
                let _ = skip_host_in_dry_run(true, bus, trace, "dialog.confirm", id);
            } else {
                let title = env.interpolate(title);
                let text = env.interpolate(text);
                let result = window_ops::message_box(&title, &text, true);
                let yes = result == 6; // IDYES
                if let Some(v) = dest_var {
                    env.set(v.clone(), MacroValue::Bool(yes));
                } else if !yes {
                    return Err(ActionError::Message("dialog.confirm: cancelled".into()));
                }
                trace.push(format!("dialog.confirm:{id}:{yes}"));
            }
        }
        ActionNode::DialogPrompt {
            id,
            title,
            text,
            dest_var,
            default,
            ..
        } => {
            let default = env.interpolate(default);
            if dry_run {
                env.set(dest_var.clone(), MacroValue::String(default));
                let _ = skip_host_in_dry_run(true, bus, trace, "dialog.prompt", id);
            } else {
                let title = env.interpolate(title);
                let text = env.interpolate(text);
                let value = window_ops::input_box(&title, &text, &default).unwrap_or_default();
                env.set(dest_var.clone(), MacroValue::String(value));
                trace.push(format!("dialog.prompt:{id}"));
            }
        }
        ActionNode::WindowClose { id, title, .. } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.close", id) {
                let title = env.interpolate(title);
                if !window_ops::close_window(&title) {
                    return Err(ActionError::Message(format!(
                        "window.close: no window « {title} »"
                    )));
                }
                trace.push(format!("window.close:{id}"));
            }
        }
        ActionNode::WindowState {
            id, title, state, ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.state", id) {
                let title = env.interpolate(title);
                if !window_ops::set_window_state(&title, state) {
                    return Err(ActionError::Message(format!(
                        "window.state: failed « {title} » / {state}"
                    )));
                }
                trace.push(format!("window.state:{id}"));
            }
        }
        ActionNode::WindowVisibility {
            id,
            title,
            visible,
            ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.visibility", id) {
                let title = env.interpolate(title);
                if !window_ops::set_window_visibility(&title, *visible) {
                    return Err(ActionError::Message(format!(
                        "window.visibility: no window « {title} »"
                    )));
                }
                trace.push(format!("window.visibility:{id}"));
            }
        }
        ActionNode::WindowMove {
            id, title, x, y, ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.move", id) {
                let title = env.interpolate(title);
                if !window_ops::move_window(&title, *x, *y) {
                    return Err(ActionError::Message(format!(
                        "window.move: no window « {title} »"
                    )));
                }
                trace.push(format!("window.move:{id}"));
            }
        }
        ActionNode::WindowResize {
            id,
            title,
            width,
            height,
            ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.resize", id) {
                let title = env.interpolate(title);
                if !window_ops::resize_window(&title, *width, *height) {
                    return Err(ActionError::Message(format!(
                        "window.resize: no window « {title} »"
                    )));
                }
                trace.push(format!("window.resize:{id}"));
            }
        }
        ActionNode::WindowGet {
            id,
            title,
            out_prefix,
            ..
        } => {
            let title = env.interpolate(title);
            let rect = window_ops::get_window_rect(&title).ok_or_else(|| {
                ActionError::Message(format!("window.get: no window « {title} »"))
            })?;
            let p = out_prefix.clone();
            env.set(format!("{p}x"), MacroValue::Number(rect.x as f64));
            env.set(format!("{p}y"), MacroValue::Number(rect.y as f64));
            env.set(format!("{p}w"), MacroValue::Number(rect.w as f64));
            env.set(format!("{p}h"), MacroValue::Number(rect.h as f64));
            trace.push(format!("window.get:{id}"));
        }
        ActionNode::WindowClick {
            id,
            title,
            x,
            y,
            button,
            count,
            exe,
            ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.click", id) {
                let title = env.interpolate(title);
                let exe = exe
                    .as_ref()
                    .map(|e| env.interpolate(e))
                    .filter(|e| !e.trim().is_empty());
                let btn = window_ops::PostMouseButton::parse(button);
                window_ops::click_window_at_ex(&title, exe.as_deref(), *x, *y, btn, *count).map_err(
                    |e| ActionError::Message(format!("window.click: {e}")),
                )?;
                trace.push(format!("window.click:{id}"));
            }
        }
        ActionNode::WindowKey {
            id,
            title,
            key,
            mods,
            exe,
            ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "window.key", id) {
                let title = env.interpolate(title);
                let key = env.interpolate(key);
                let exe = exe
                    .as_ref()
                    .map(|e| env.interpolate(e))
                    .filter(|e| !e.trim().is_empty());
                window_ops::key_window_ex(&title, exe.as_deref(), &key, mods.ctrl, mods.alt, mods.shift)
                    .map_err(|e| ActionError::Message(format!("window.key: {e}")))?;
                trace.push(format!("window.key:{id}"));
            }
        }
        ActionNode::MouseMultiClick {
            id,
            points,
            title,
            exe,
            post_delay_ms,
            ..
        } => {
            if dry_run {
                let _ = skip_host_in_dry_run(true, bus, trace, "mouse.multiClick", id);
            } else {
                let title = title
                    .as_ref()
                    .map(|t| env.interpolate(t))
                    .filter(|t| !t.trim().is_empty());
                let exe = exe
                    .as_ref()
                    .map(|e| env.interpolate(e))
                    .filter(|e| !e.trim().is_empty());
                let targets: Vec<window_ops::PostClickTarget> = points
                    .iter()
                    .map(|p| window_ops::PostClickTarget {
                        screen_x: p.x,
                        screen_y: p.y,
                        button: window_ops::PostMouseButton::parse(&p.button),
                    })
                    .collect();
                window_ops::multi_click_parallel_ex(title.as_deref(), exe.as_deref(), &targets)
                    .map_err(|e| ActionError::Message(format!("mouse.multiClick: {e}")))?;
                if let Some(ms) = post_delay_ms.filter(|m| *m > 0) {
                    let scaled = ((ms as f64) * delay_scale).round().max(0.0) as u64;
                    if scaled > 0
                        && !wait_until(Instant::now() + Duration::from_millis(scaled), cancel)
                    {
                        return Err(ActionError::Cancelled);
                    }
                }
                trace.push(format!("mouse.multiClick:{id}:{}", points.len()));
            }
        }
        ActionNode::FileMove { id, from, to, .. }
        | ActionNode::FileRename { id, from, to, .. } => {
            require_process(allow_process, "file.move")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "file.move", id) {
                let from = env.interpolate(from);
                let to = env.interpolate(to);
                std::fs::rename(&from, &to).map_err(|e| {
                    ActionError::Message(format!("file.move {from} → {to}: {e}"))
                })?;
                trace.push(format!("file.move:{id}"));
            }
        }
        ActionNode::FileDelete { id, path, .. } => {
            require_process(allow_process, "file.delete")?;
            let path = env.interpolate(path);
            if dry_run {
                bus.publish(crate::event_bus::EngineEvent::Log {
                    level: crate::event_bus::LogLevel::Info,
                    message: format!("dry-run skip file.delete {path}"),
                });
                trace.push(format!("file.delete-dry:{id}"));
            } else {
                std::fs::remove_file(&path)
                    .map_err(|e| ActionError::Message(format!("file.delete {path}: {e}")))?;
                trace.push(format!("file.delete:{id}"));
            }
        }
        ActionNode::FileRead {
            id, path, dest_var, ..
        } => {
            require_process(allow_process, "file.read")?;
            let path = env.interpolate(path);
            let text = std::fs::read_to_string(&path)
                .map_err(|e| ActionError::Message(format!("file.read {path}: {e}")))?;
            env.set(dest_var.clone(), MacroValue::String(text));
            trace.push(format!("file.read:{id}"));
        }
        ActionNode::FileWrite { id, path, text, .. } => {
            require_process(allow_process, "file.write")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "file.write", id) {
                let path = env.interpolate(path);
                let text = env.interpolate(text);
                std::fs::write(&path, text)
                    .map_err(|e| ActionError::Message(format!("file.write {path}: {e}")))?;
                trace.push(format!("file.write:{id}"));
            }
        }
        ActionNode::FileAppend { id, path, text, .. } => {
            require_process(allow_process, "file.append")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "file.append", id) {
                let path = env.interpolate(path);
                let text = env.interpolate(text);
                use std::io::Write;
                let mut f = std::fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(&path)
                    .map_err(|e| ActionError::Message(format!("file.append {path}: {e}")))?;
                f.write_all(text.as_bytes())
                    .map_err(|e| ActionError::Message(format!("file.append {path}: {e}")))?;
                trace.push(format!("file.append:{id}"));
            }
        }
        ActionNode::FolderCreate { id, path, .. } => {
            require_process(allow_process, "folder.create")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "folder.create", id) {
                let path = env.interpolate(path);
                std::fs::create_dir_all(&path)
                    .map_err(|e| ActionError::Message(format!("folder.create {path}: {e}")))?;
                trace.push(format!("folder.create:{id}"));
            }
        }
        ActionNode::FolderDelete { id, path, .. } => {
            require_process(allow_process, "folder.delete")?;
            let path = env.interpolate(path);
            if dry_run {
                bus.publish(crate::event_bus::EngineEvent::Log {
                    level: crate::event_bus::LogLevel::Info,
                    message: format!("dry-run skip folder.delete {path}"),
                });
                trace.push(format!("folder.delete-dry:{id}"));
            } else {
                std::fs::remove_dir_all(&path)
                    .map_err(|e| ActionError::Message(format!("folder.delete {path}: {e}")))?;
                trace.push(format!("folder.delete:{id}"));
            }
        }
        ActionNode::FolderZip { id, from, to, .. } => {
            require_process(allow_process, "folder.zip")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "folder.zip", id) {
                let from = env.interpolate(from);
                let to = env.interpolate(to);
                zip_dir(Path::new(&from), Path::new(&to))?;
                trace.push(format!("folder.zip:{id}"));
            }
        }
        ActionNode::FolderUnzip { id, from, to, .. } => {
            require_process(allow_process, "folder.unzip")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "folder.unzip", id) {
                let from = env.interpolate(from);
                let to = env.interpolate(to);
                unzip_file(Path::new(&from), Path::new(&to))?;
                trace.push(format!("folder.unzip:{id}"));
            }
        }
        ActionNode::ScreenPixel {
            id,
            x,
            y,
            dest_var,
            ..
        } => {
            let (r, g, b) = injector
                .read_pixel(*x, *y)
                .map_err(|e| ActionError::Message(e.to_string()))?;
            let hex = format!("#{r:02X}{g:02X}{b:02X}");
            env.set(dest_var.clone(), MacroValue::String(hex));
            trace.push(format!("screen.pixel:{id}"));
        }
        ActionNode::ScreenFindPixel {
            id,
            color,
            tolerance,
            x1,
            y1,
            x2,
            y2,
            dest_x,
            dest_y,
            move_cursor,
            ..
        } => {
            let color = env.interpolate(color);
            let (tr, tg, tb) = parse_hex_color(&color)?;
            let x1 = x1.unwrap_or(0);
            let y1 = y1.unwrap_or(0);
            let x2 = x2.unwrap_or(x1 + 400);
            let y2 = y2.unwrap_or(y1 + 300);
            let tol = *tolerance as i32;
            let mut found = None;
            'search: for yy in y1..=y2 {
                for xx in x1..=x2 {
                    if cancel.is_cancelled() {
                        return Err(ActionError::Cancelled);
                    }
                    if let Ok((r, g, b)) = injector.read_pixel(xx, yy) {
                        if (r as i32 - tr).abs() <= tol
                            && (g as i32 - tg).abs() <= tol
                            && (b as i32 - tb).abs() <= tol
                        {
                            found = Some((xx, yy));
                            break 'search;
                        }
                    }
                }
            }
            let Some((fx, fy)) = found else {
                return Err(ActionError::Message(
                    "screen.findPixel: color not found".into(),
                ));
            };
            if let Some(v) = dest_x {
                env.set(v.clone(), MacroValue::Number(fx as f64));
            }
            if let Some(v) = dest_y {
                env.set(v.clone(), MacroValue::Number(fy as f64));
            }
            if *move_cursor {
                injector
                    .move_to(Point { x: fx, y: fy })
                    .map_err(|e| ActionError::Message(e.to_string()))?;
            }
            trace.push(format!("screen.findPixel:{id}:{fx},{fy}"));
        }
        ActionNode::ScreenCapture {
            id, path, x, y, w, h, ..
        } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "screen.capture", id) {
                let path = env.interpolate(path);
                let x = x.unwrap_or(0);
                let y = y.unwrap_or(0);
                let w = w.unwrap_or(800).max(1) as u32;
                let h = h.unwrap_or(600).max(1) as u32;
                let img = crate::input::capture_screen_rgb(x, y, w, h).ok_or_else(|| {
                    ActionError::Message("screen.capture: failed to capture".into())
                })?;
                write_png(&path, &img)?;
                trace.push(format!("screen.capture:{id}"));
            }
        }
        ActionNode::MouseDrag {
            id,
            button,
            x1,
            y1,
            x2,
            y2,
            ..
        } => {
            let btn = parse_button(button);
            injector
                .move_to(Point { x: *x1, y: *y1 })
                .map_err(|e| ActionError::Message(e.to_string()))?;
            injector
                .mouse_down(btn)
                .map_err(|e| ActionError::Message(e.to_string()))?;
            injector
                .move_to(Point { x: *x2, y: *y2 })
                .map_err(|e| ActionError::Message(e.to_string()))?;
            injector
                .mouse_up(btn)
                .map_err(|e| ActionError::Message(e.to_string()))?;
            trace.push(format!("mouse.drag:{id}"));
        }
        ActionNode::AppLaunch { id, path, args, .. } => {
            require_process(allow_process, "app.launch")?;
            if !skip_host_in_dry_run(dry_run, bus, trace, "app.launch", id) {
                let path = env.interpolate(path);
                let args: Vec<String> = args.iter().map(|a| env.interpolate(a)).collect();
                std::process::Command::new(&path)
                    .args(&args)
                    .spawn()
                    .map_err(|e| ActionError::Message(format!("app.launch {path}: {e}")))?;
                trace.push(format!("app.launch:{id}"));
            }
        }
        ActionNode::AppUrl { id, url, .. } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "app.url", id) {
                let url = env.interpolate(url);
                open_url(&url)?;
                trace.push(format!("app.url:{id}"));
            }
        }
        ActionNode::AppBeep { id, .. } => {
            if !skip_host_in_dry_run(dry_run, bus, trace, "app.beep", id) {
                window_ops::beep();
                trace.push(format!("app.beep:{id}"));
            }
        }
        ActionNode::SystemShutdown { id, .. } => {
            require_process(allow_process, "system.shutdown")?;
            if dry_run {
                bus.publish(crate::event_bus::EngineEvent::Log {
                    level: crate::event_bus::LogLevel::Info,
                    message: "dry-run skip system.shutdown".into(),
                });
                trace.push(format!("system.shutdown-dry:{id}"));
            } else {
                #[cfg(windows)]
                {
                    let _ = std::process::Command::new("shutdown")
                        .args(["/s", "/t", "0"])
                        .spawn();
                }
                trace.push(format!("system.shutdown:{id}"));
            }
        }
        ActionNode::SystemSleep { id, .. } => {
            require_process(allow_process, "system.sleep")?;
            if dry_run {
                bus.publish(crate::event_bus::EngineEvent::Log {
                    level: crate::event_bus::LogLevel::Info,
                    message: "dry-run skip system.sleep".into(),
                });
                trace.push(format!("system.sleep-dry:{id}"));
            } else {
                #[cfg(windows)]
                {
                    let _ = std::process::Command::new("rundll32")
                        .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                        .spawn();
                }
                trace.push(format!("system.sleep:{id}"));
            }
        }
        ActionNode::ClipboardClear { id, .. } => {
            injector
                .clipboard_set("")
                .map_err(|e| ActionError::Message(e.to_string()))?;
            trace.push(format!("clipboard.clear:{id}"));
        }
        ActionNode::ClipboardMath { id, delta, .. } => {
            let cur = injector
                .clipboard_get()
                .map_err(|e| ActionError::Message(e.to_string()))?;
            let n: f64 = cur.trim().parse().unwrap_or(0.0);
            injector
                .clipboard_set(&(n + *delta).to_string())
                .map_err(|e| ActionError::Message(e.to_string()))?;
            trace.push(format!("clipboard.math:{id}"));
        }
        ActionNode::WaitWindow {
            id,
            title,
            appear,
            timeout_ms,
            ..
        } => {
            let title = env.interpolate(title);
            wait_predicate(
                cancel,
                *timeout_ms,
                || Ok(window_ops::window_title_exists(&title) == *appear),
                &format!("wait.window:{id}"),
            )?;
            trace.push(format!("wait.window:{id}"));
        }
        ActionNode::WaitProcess {
            id,
            exe,
            appear,
            timeout_ms,
            ..
        } => {
            let exe = env.interpolate(exe).to_ascii_lowercase();
            wait_predicate(
                cancel,
                *timeout_ms,
                || {
                    let running = crate::input::list_visible_process_exes()
                        .iter()
                        .any(|e| e.to_ascii_lowercase().contains(&exe));
                    Ok(running == *appear)
                },
                &format!("wait.process:{id}"),
            )?;
            trace.push(format!("wait.process:{id}"));
        }
        ActionNode::WaitPixel {
            id,
            x,
            y,
            color,
            tolerance,
            timeout_ms,
            ..
        } => {
            let color = env.interpolate(color);
            let (tr, tg, tb) = parse_hex_color(&color)?;
            let tol = *tolerance as i32;
            wait_predicate(
                cancel,
                *timeout_ms,
                || {
                    let (r, g, b) = injector
                        .read_pixel(*x, *y)
                        .map_err(|e| ActionError::Message(e.to_string()))?;
                    Ok((r as i32 - tr).abs() <= tol
                        && (g as i32 - tg).abs() <= tol
                        && (b as i32 - tb).abs() <= tol)
                },
                &format!("wait.pixel:{id}"),
            )?;
            trace.push(format!("wait.pixel:{id}"));
        }
        ActionNode::WaitImage {
            id,
            path,
            x,
            y,
            threshold,
            timeout_ms,
            ..
        } => {
            let img_path = env.interpolate(path);
            let threshold = (*threshold).clamp(1, 100);
            wait_predicate(
                cancel,
                *timeout_ms,
                || {
                    crate::screen_match::template_matches(
                        Path::new(&img_path),
                        *x,
                        *y,
                        threshold,
                    )
                    .map_err(|e| ActionError::Message(e.to_string()))
                },
                &format!("wait.image:{id}"),
            )?;
            trace.push(format!("wait.image:{id}"));
        }
        ActionNode::WaitUser {
            id,
            key,
            mods,
            timeout_ms,
            mouse_move,
            ..
        } => {
            if skip_host_in_dry_run(dry_run, bus, trace, "wait.user", id) {
                return Ok(());
            }
            let ms = timeout_ms.unwrap_or(60_000);
            let key_name = key
                .as_ref()
                .map(|k| env.interpolate(k))
                .filter(|k| !k.is_empty());
            if key_name.is_none() && !*mouse_move {
                if !wait_until(Instant::now() + Duration::from_millis(ms), cancel) {
                    return Err(ActionError::Cancelled);
                }
            } else {
                let start_pos = injector.cursor_position().ok();
                wait_predicate(
                    cancel,
                    ms,
                    || {
                        if let Some(k) = &key_name {
                            let params = serde_json::json!({
                                "key": k,
                                "mods": {
                                    "ctrl": mods.ctrl,
                                    "alt": mods.alt,
                                    "shift": mods.shift,
                                }
                            });
                            if env.eval_condition(&crate::schema::Condition {
                                predicate: Some("key.down".into()),
                                value: None,
                                params: Some(params),
                                left: crate::schema::Operand::default(),
                                op: crate::schema::CompareOp::Eq,
                                right: crate::schema::Operand::default(),
                                ..Default::default()
                            })? {
                                return Ok(true);
                            }
                        }
                        if *mouse_move {
                            if let (Some(start), Ok(cur)) =
                                (start_pos.as_ref(), injector.cursor_position())
                            {
                                if (cur.x - start.x).abs() > 2 || (cur.y - start.y).abs() > 2 {
                                    return Ok(true);
                                }
                            }
                        }
                        Ok(false)
                    },
                    &format!("wait.user:{id}"),
                )?;
            }
            trace.push(format!("wait.user:{id}"));
        }
        ActionNode::TextReplace {
            id,
            source_var,
            pattern,
            replacement,
            dest_var,
            ..
        } => {
            let src = env
                .get(source_var)
                .map(crate::env::value_to_string_pub)
                .unwrap_or_default();
            let pattern = env.interpolate(pattern);
            let replacement = env.interpolate(replacement);
            let out = src.replace(&pattern, &replacement);
            env.set(dest_var.clone(), MacroValue::String(out));
            trace.push(format!("text.replace:{id}"));
        }
        ActionNode::TextTransform {
            id,
            source_var,
            op,
            dest_var,
            arg,
            ..
        } => {
            let src = env
                .get(source_var)
                .map(crate::env::value_to_string_pub)
                .unwrap_or_default();
            let arg = env.interpolate(arg);
            let out = match op.trim().to_ascii_lowercase().as_str() {
                "trim" => src.trim().to_string(),
                "upper" => src.to_uppercase(),
                "lower" => src.to_lowercase(),
                "prefix" => format!("{arg}{src}"),
                "suffix" => format!("{src}{arg}"),
                _ => {
                    return Err(ActionError::Message(format!(
                        "text.transform: unknown op « {op} »"
                    )));
                }
            };
            env.set(dest_var.clone(), MacroValue::String(out));
            trace.push(format!("text.transform:{id}"));
        }
        ActionNode::TextTypeDate { id, format, .. } => {
            let text = format_now(format);
            type_text(injector, &text)?;
            trace.push(format!("text.typeDate:{id}"));
        }
        ActionNode::TextTypeEnv { id, name, .. } => {
            let name = env.interpolate(name);
            let text = std::env::var(&name).unwrap_or_default();
            type_text(injector, &text)?;
            trace.push(format!("text.typeEnv:{id}"));
        }
        ActionNode::VarDatetime {
            id,
            dest_var,
            format,
            as_type,
            ..
        } => {
            if as_type.as_deref() == Some("number") {
                let ms = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis() as f64)
                    .unwrap_or(0.0);
                env.set(dest_var.clone(), MacroValue::Number(ms));
            } else {
                env.set(dest_var.clone(), MacroValue::String(format_now(format)));
            }
            trace.push(format!("var.datetime:{id}"));
        }
        ActionNode::VarCopy { id, from, to, .. } => {
            let value = env.get(from).cloned().ok_or_else(|| {
                ActionError::Message(format!("var.copy: variable « {from} » absente"))
            })?;
            env.set(to.clone(), value);
            trace.push(format!("var.copy:{id}:{from}->{to}"));
        }
        ActionNode::VarReset { id, name, .. } => {
            env.remove(name);
            trace.push(format!("var.reset:{id}:{name}"));
        }
        ActionNode::VarConvert {
            id,
            name,
            to_type,
            ..
        } => {
            let cur = env.get(name).cloned().ok_or_else(|| {
                ActionError::Message(format!("var.convert: variable « {name} » absente"))
            })?;
            env.set(name.clone(), convert_macro_value(cur, to_type)?);
            trace.push(format!("var.convert:{id}:{name}:{to_type}"));
        }
        ActionNode::VarAppend {
            id, name, value, ..
        } => {
            let incoming = match value {
                MacroValue::String(s) => {
                    let interpolated = env.interpolate(s);
                    parse_append_value(&interpolated)
                }
                other => other.clone(),
            };
            match env.get(name).cloned() {
                Some(MacroValue::List(mut list)) => {
                    list.push(incoming);
                    env.set(name.clone(), MacroValue::List(list));
                }
                Some(MacroValue::String(mut s)) => {
                    s.push_str(&macro_value_to_string(&incoming));
                    env.set(name.clone(), MacroValue::String(s));
                }
                None => env.set(name.clone(), incoming),
                Some(other) => {
                    let mut s = macro_value_to_string(&other);
                    s.push_str(&macro_value_to_string(&incoming));
                    env.set(name.clone(), MacroValue::String(s));
                }
            }
            trace.push(format!("var.append:{id}:{name}"));
        }
        ActionNode::UiaClick {
            id,
            window_title,
            name,
            automation_id,
            ..
        } => {
            let title = env.interpolate(window_title);
            if !crate::input::focus_window_by_title(&title) {
                return Err(ActionError::Message(format!(
                    "uia.click: no window « {title} »"
                )));
            }
            let n = name
                .as_ref()
                .map(|s| env.interpolate(s))
                .filter(|s| !s.is_empty());
            let aid = automation_id
                .as_ref()
                .map(|s| env.interpolate(s))
                .filter(|s| !s.is_empty());
            if n.is_some() || aid.is_some() {
                let (x, y) = crate::uia_ops::invoke_control(
                    &title,
                    n.as_deref(),
                    aid.as_deref(),
                )
                .map_err(ActionError::Message)?;
                injector
                    .move_to(Point { x, y })
                    .map_err(|e| ActionError::Message(e.to_string()))?;
            }
            injector
                .click(MouseButton::Left)
                .map_err(|e| ActionError::Message(e.to_string()))?;
            trace.push(format!("uia.click:{id}"));
        }
        ActionNode::UiaSetValue {
            id,
            window_title,
            name,
            automation_id,
            value,
            ..
        } => {
            let title = env.interpolate(window_title);
            let value = env.interpolate(value);
            if !crate::input::focus_window_by_title(&title) {
                return Err(ActionError::Message(format!(
                    "uia.setValue: no window « {title} »"
                )));
            }
            let n = name
                .as_ref()
                .map(|s| env.interpolate(s))
                .filter(|s| !s.is_empty());
            let aid = automation_id
                .as_ref()
                .map(|s| env.interpolate(s))
                .filter(|s| !s.is_empty());
            if n.is_some() || aid.is_some() {
                match crate::uia_ops::set_control_value(
                    &title,
                    n.as_deref(),
                    aid.as_deref(),
                    &value,
                ) {
                    Ok(()) => {}
                    Err(_) => {
                        let (x, y) = crate::uia_ops::invoke_control(
                            &title,
                            n.as_deref(),
                            aid.as_deref(),
                        )
                        .map_err(ActionError::Message)?;
                        injector
                            .move_to(Point { x, y })
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                        injector
                            .click(MouseButton::Left)
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                        type_text(injector, &value)?;
                    }
                }
            } else {
                type_text(injector, &value)?;
            }
            trace.push(format!("uia.setValue:{id}"));
        }
        ActionNode::ScreenOcr {
            id,
            x,
            y,
            x2,
            y2,
            dest_var,
            ..
        } => {
            let left = (*x).min(*x2);
            let top = (*y).min(*y2);
            let w = ((*x).abs_diff(*x2)).max(1);
            let h = ((*y).abs_diff(*y2)).max(1);
            let text = crate::ocr_ops::ocr_screen_region(left, top, w, h)
                .map_err(|e| ActionError::Message(e.to_string()))?;
            env.set(dest_var.clone(), MacroValue::String(text));
            trace.push(format!("screen.ocr:{id}"));
        }
        ActionNode::WaitOcr {
            id,
            x,
            y,
            x2,
            y2,
            contains,
            timeout_ms,
            dest_var,
            ..
        } => {
            let left = (*x).min(*x2);
            let top = (*y).min(*y2);
            let w = ((*x).abs_diff(*x2)).max(1);
            let h = ((*y).abs_diff(*y2)).max(1);
            let needle = env.interpolate(contains).to_ascii_lowercase();
            let mut last = String::new();
            wait_predicate(
                cancel,
                *timeout_ms,
                || {
                    let text = crate::ocr_ops::ocr_screen_region(left, top, w, h)
                        .map_err(|e| ActionError::Message(e.to_string()))?;
                    last = text.clone();
                    Ok(text.to_ascii_lowercase().contains(&needle))
                },
                &format!("wait.ocr:{id}"),
            )?;
            if let Some(v) = dest_var.as_ref().filter(|s| !s.is_empty()) {
                env.set(v.clone(), MacroValue::String(last));
            }
            trace.push(format!("wait.ocr:{id}"));
        }
        ActionNode::MouseMoveRelative { id, dx, dy, .. } => {
            let cur = injector
                .cursor_position()
                .map_err(|e| ActionError::Message(e.to_string()))?;
            injector
                .move_to(Point {
                    x: cur.x + *dx,
                    y: cur.y + *dy,
                })
                .map_err(|e| ActionError::Message(e.to_string()))?;
            trace.push(format!("moverel:{id}:{dx},{dy}"));
        }
        ActionNode::TimerStart { id, name, .. } => {
            let name = env.interpolate(name);
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as f64)
                .unwrap_or(0.0);
            env.set(format!("__timer_{name}"), MacroValue::Number(now));
            trace.push(format!("timer.start:{id}:{name}"));
        }
        ActionNode::TimerRead { id, name, dest_var, .. } => {
            let name = env.interpolate(name);
            let start = match env.get(&format!("__timer_{name}")) {
                Some(MacroValue::Number(n)) => *n,
                _ => {
                    return Err(ActionError::Message(format!(
                        "timer.read: « {name} » non démarré"
                    )));
                }
            };
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as f64)
                .unwrap_or(0.0);
            env.set(dest_var.clone(), MacroValue::Number((now - start).max(0.0)));
            trace.push(format!("timer.read:{id}:{name}"));
        }
        ActionNode::LogWrite { id, message, .. } => {
            let message = env.interpolate(message);
            bus.publish(crate::event_bus::EngineEvent::Log {
                level: crate::event_bus::LogLevel::Info,
                message: message.clone(),
            });
            trace.push(format!("log:{id}:{message}"));
        }
        ActionNode::FileExists { id, path, dest_var, .. } => {
            require_process(allow_process, "file.exists")?;
            let path = env.interpolate(path);
            let exists = Path::new(&path).exists();
            env.set(dest_var.clone(), MacroValue::Bool(exists));
            trace.push(format!("file.exists:{id}:{exists}"));
        }
        ActionNode::InputUntil {
            id,
            kind,
            key,
            button,
            condition,
            timeout_ms,
            poll_ms,
            ..
        } => {
            let poll = (*poll_ms).max(10);
            let deadline = Instant::now() + Duration::from_millis(*timeout_ms);
            let is_mouse = kind.eq_ignore_ascii_case("mouse");
            if is_mouse {
                injector
                    .mouse_down(match button.to_ascii_lowercase().as_str() {
                        "right" => MouseButton::Right,
                        "middle" => MouseButton::Middle,
                        _ => MouseButton::Left,
                    })
                    .map_err(|e| ActionError::Message(e.to_string()))?;
            } else {
                let key = env.interpolate(key);
                injector
                    .key_chord_down(&key, false, false, false)
                    .map_err(|e| ActionError::Message(e.to_string()))?;
            }
            let release = |inj: &dyn MouseInjector| {
                if is_mouse {
                    let _ = inj.mouse_up(match button.to_ascii_lowercase().as_str() {
                        "right" => MouseButton::Right,
                        "middle" => MouseButton::Middle,
                        _ => MouseButton::Left,
                    });
                } else {
                    let key = env.interpolate(key);
                    let _ = inj.key_chord_up(&key, false, false, false);
                }
            };
            loop {
                if cancel.is_cancelled() {
                    release(injector);
                    return Err(ActionError::Cancelled);
                }
                if env.eval_condition(condition)? {
                    break;
                }
                if Instant::now() >= deadline {
                    release(injector);
                    return Err(ActionError::Message(format!(
                        "input.until {id}: timeout ({timeout_ms} ms)"
                    )));
                }
                if !wait_until(Instant::now() + Duration::from_millis(poll), cancel) {
                    release(injector);
                    return Err(ActionError::Cancelled);
                }
            }
            release(injector);
            trace.push(format!("input.until:{id}"));
        }
        _ => {
            return Err(ActionError::Message(format!(
                "catalog: unhandled action {:?}",
                std::mem::discriminant(action)
            )));
        }
    }
    Ok(())
}

fn parse_append_value(raw: &str) -> MacroValue {
    let trimmed = raw.trim();
    if (trimmed.starts_with('[') && trimmed.ends_with(']'))
        || (trimmed.starts_with('{') && trimmed.ends_with('}'))
    {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
            return crate::json_path::json_to_macro_value(&v);
        }
    }
    if let Ok(n) = trimmed.parse::<f64>() {
        return MacroValue::Number(n);
    }
    if trimmed.eq_ignore_ascii_case("true") {
        return MacroValue::Bool(true);
    }
    if trimmed.eq_ignore_ascii_case("false") {
        return MacroValue::Bool(false);
    }
    MacroValue::String(raw.to_string())
}

fn macro_value_to_string(v: &MacroValue) -> String {
    match v {
        MacroValue::Bool(b) => b.to_string(),
        MacroValue::Number(n) => n.to_string(),
        MacroValue::String(s) => s.clone(),
        MacroValue::List(_) | MacroValue::Object(_) => serde_json::to_string(v).unwrap_or_default(),
    }
}

fn convert_macro_value(v: MacroValue, to_type: &str) -> Result<MacroValue, ActionError> {
    let t = to_type.trim().to_ascii_lowercase();
    match t.as_str() {
        "string" | "text" => Ok(MacroValue::String(macro_value_to_string(&v))),
        "number" => {
            let n = match &v {
                MacroValue::Number(n) => *n,
                MacroValue::Bool(b) => {
                    if *b {
                        1.0
                    } else {
                        0.0
                    }
                }
                MacroValue::String(s) => s.parse::<f64>().map_err(|_| {
                    ActionError::Message(format!("var.convert: « {s} » n’est pas un nombre"))
                })?,
                _ => {
                    return Err(ActionError::Message(
                        "var.convert: type incompatible vers number".into(),
                    ))
                }
            };
            Ok(MacroValue::Number(n))
        }
        "bool" | "boolean" => {
            let b = match &v {
                MacroValue::Bool(b) => *b,
                MacroValue::Number(n) => *n != 0.0,
                MacroValue::String(s) => {
                    matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes")
                }
                MacroValue::List(l) => !l.is_empty(),
                MacroValue::Object(o) => !o.is_empty(),
            };
            Ok(MacroValue::Bool(b))
        }
        "list" => match v {
            MacroValue::List(l) => Ok(MacroValue::List(l)),
            MacroValue::String(s) => {
                if let Ok(parsed) = serde_json::from_str::<Vec<MacroValue>>(&s) {
                    Ok(MacroValue::List(parsed))
                } else {
                    Ok(MacroValue::List(vec![MacroValue::String(s)]))
                }
            }
            other => Ok(MacroValue::List(vec![other])),
        },
        "object" | "json" => match v {
            MacroValue::Object(o) => Ok(MacroValue::Object(o)),
            MacroValue::String(s) => {
                let parsed: serde_json::Value = serde_json::from_str(&s).map_err(|e| {
                    ActionError::Message(format!("var.convert object: {e}"))
                })?;
                Ok(crate::json_path::json_to_macro_value(&parsed))
            }
            _ => Err(ActionError::Message(
                "var.convert: type incompatible vers object".into(),
            )),
        },
        other => Err(ActionError::Message(format!(
            "var.convert: type inconnu « {other} »"
        ))),
    }
}

fn require_process(allow: bool, kind: &str) -> Result<(), ActionError> {
    if !allow {
        return Err(ActionError::Message(format!(
            "{kind} blocked (allowProcess=false)"
        )));
    }
    Ok(())
}

fn skip_host_in_dry_run(
    dry_run: bool,
    bus: &crate::event_bus::EventBus,
    trace: &mut Vec<String>,
    label: &str,
    id: &str,
) -> bool {
    if !dry_run {
        return false;
    }
    bus.publish(crate::event_bus::EngineEvent::Log {
        level: crate::event_bus::LogLevel::Info,
        message: format!("dry-run skip {label}"),
    });
    trace.push(format!("{label}-dry:{id}"));
    true
}

fn parse_button(s: &str) -> MouseButton {
    match s {
        "right" => MouseButton::Right,
        "middle" => MouseButton::Middle,
        _ => MouseButton::Left,
    }
}

fn parse_hex_color(raw: &str) -> Result<(i32, i32, i32), ActionError> {
    let s = raw.trim().trim_start_matches('#');
    if s.len() != 6 {
        return Err(ActionError::Message(format!(
            "invalid color « {raw} » (expected #RRGGBB)"
        )));
    }
    let r = i32::from_str_radix(&s[0..2], 16)
        .map_err(|_| ActionError::Message(format!("invalid color « {raw} »")))?;
    let g = i32::from_str_radix(&s[2..4], 16)
        .map_err(|_| ActionError::Message(format!("invalid color « {raw} »")))?;
    let b = i32::from_str_radix(&s[4..6], 16)
        .map_err(|_| ActionError::Message(format!("invalid color « {raw} »")))?;
    Ok((r, g, b))
}

fn wait_predicate<F>(
    cancel: &CancellationToken,
    timeout_ms: u64,
    mut pred: F,
    label: &str,
) -> Result<(), ActionError>
where
    F: FnMut() -> Result<bool, ActionError>,
{
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(1));
    loop {
        if cancel.is_cancelled() {
            return Err(ActionError::Cancelled);
        }
        if pred()? {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err(ActionError::Message(format!("{label}: timeout")));
        }
        if !wait_until(Instant::now() + Duration::from_millis(100), cancel) {
            return Err(ActionError::Cancelled);
        }
    }
}

fn type_text(injector: &dyn MouseInjector, text: &str) -> Result<(), ActionError> {
    let previous = injector.clipboard_get().unwrap_or_default();
    injector
        .clipboard_set(text)
        .map_err(|e| ActionError::Message(e.to_string()))?;
    injector
        .key_chord_tap("V", true, false, false)
        .map_err(|e| ActionError::Message(e.to_string()))?;
    let _ = injector.clipboard_set(&previous);
    Ok(())
}

fn format_now(fmt: &str) -> String {
    // Minimal strftime-ish without chrono dep: support %Y %m %d %H %M %S
    use std::time::SystemTime;
    let _ = SystemTime::now();
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::GetLocalTime;
        let st = unsafe { GetLocalTime() };
        fmt.replace("%Y", &format!("{:04}", st.wYear))
            .replace("%m", &format!("{:02}", st.wMonth))
            .replace("%d", &format!("{:02}", st.wDay))
            .replace("%H", &format!("{:02}", st.wHour))
            .replace("%M", &format!("{:02}", st.wMinute))
            .replace("%S", &format!("{:02}", st.wSecond))
    }
    #[cfg(not(windows))]
    {
        fmt.to_string()
    }
}

fn open_url(url: &str) -> Result<(), ActionError> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| ActionError::Message(format!("app.url: {e}")))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = url;
        Err(ActionError::Message("app.url requires Windows".into()))
    }
}

fn write_png(path: &str, img: &crate::screen_match::RgbImage) -> Result<(), ActionError> {
    let file = std::fs::File::create(path)
        .map_err(|e| ActionError::Message(format!("screen.capture write: {e}")))?;
    let mut enc = png::Encoder::new(file, img.width, img.height);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    let mut writer = enc
        .write_header()
        .map_err(|e| ActionError::Message(format!("screen.capture png: {e}")))?;
    writer
        .write_image_data(&img.pixels)
        .map_err(|e| ActionError::Message(format!("screen.capture png: {e}")))?;
    Ok(())
}

fn zip_dir(from: &Path, to: &Path) -> Result<(), ActionError> {
    let file = std::fs::File::create(to)
        .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    fn add(
        zip: &mut zip::ZipWriter<std::fs::File>,
        opts: zip::write::SimpleFileOptions,
        base: &Path,
        path: &Path,
    ) -> Result<(), ActionError> {
        let meta = std::fs::metadata(path)
            .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
        let rel = path
            .strip_prefix(base)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        if meta.is_dir() {
            for entry in std::fs::read_dir(path)
                .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?
            {
                let entry = entry.map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
                add(zip, opts, base, &entry.path())?;
            }
        } else {
            zip.start_file(rel, opts)
                .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
            let bytes = std::fs::read(path)
                .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
            use std::io::Write;
            zip.write_all(&bytes)
                .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
        }
        Ok(())
    }
    let base = if from.is_file() {
        from.parent().unwrap_or(from)
    } else {
        from
    };
    add(&mut zip, opts, base, from)?;
    zip.finish()
        .map_err(|e| ActionError::Message(format!("folder.zip: {e}")))?;
    Ok(())
}

fn unzip_file(from: &Path, to: &Path) -> Result<(), ActionError> {
    let file = std::fs::File::open(from)
        .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
    std::fs::create_dir_all(to)
        .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
    for i in 0..archive.len() {
        let mut file = archive
            .by_index(i)
            .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
        let outpath = to.join(file.name());
        if file.name().ends_with('/') {
            std::fs::create_dir_all(&outpath)
                .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
        } else {
            if let Some(p) = outpath.parent() {
                std::fs::create_dir_all(p)
                    .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
            }
            let mut outfile = std::fs::File::create(&outpath)
                .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
            std::io::copy(&mut file, &mut outfile)
                .map_err(|e| ActionError::Message(format!("folder.unzip: {e}")))?;
        }
    }
    Ok(())
}
