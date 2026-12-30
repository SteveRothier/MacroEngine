use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use caster_engine::{
    assert_not_locked, convert_library_item, create_library_folder, create_macro, delete_library_folder, delete_macro,
    delete_preset, duplicate_macro, duplicate_preset, enrich_macro_summaries,
    migrate_clickers_to_macros, MigrateClickersReport,
    export_macro_to_path, export_preset_to_path, get_library_index,
    import_macro_from_path, import_preset_from_path, list_library_items,
    list_library_items_from_index, list_macro_summaries, list_macros, list_preset_summaries,
    list_presets, load_macro, load_preset, load_quick_access,
    load_settings, list_visible_process_exe_entries,
    list_visible_process_exes, macro_to_json,
    move_library_item, overlay_bands, overlay_markers_fixed, overlay_markers_points,
    parse_macro_json, prepare_library_index, prune_orphans,
    remove_library_entry, rename_library_entry_key, rename_library_folder,
    reorder_library_folders, rename_macro, rename_preset, save_macro_checked, save_preset,
    set_library_folder_linked_exe, set_library_folder_parent, save_preset_with_trigger,
    save_quick_access, save_settings,
    set_favorite, set_library_item_enabled, set_library_item_icon, set_library_item_locked,
    normalize_app_settings, AccueilPrefs,
    AppearancePrefs, AppSettings, AppState, AutomationPrefs, ClickPoint, ClickerConfig,
    MacroDebugLaunch,
    ClickerMetrics,
    ClickerPreset, ClickerPresetSummary, ConfirmationsPrefs, ConvertMode, ConvertResult, DrawnRect,
    EngineEvent, EngineState, HotkeyBindings, LibraryFolder, LibraryIndexDto, LibraryKind,
    ActionNode, ListLibraryQuery, LogLevel, MacroDocument, MacroSummary, NativeZoneOverlay, PickedPoint,
    ProcessFilter, ProcessFilterPreset, QuickAccess, QuickKind, RecordOptions, ScreenGeom, ScreenGeomDto,
    ShellPrefs, StopZone,
    ThemeMode, Trigger, UiLocale, WindowBounds, clamp_overlay_opacity,
    virtual_screen_geom,
    pick_on_click, settings_path, CancellationToken,
};
use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    window::Color,
    AppHandle, Emitter, Listener, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_log::{Target, TargetKind};

struct SettingsDir(PathBuf);

/// Set when the picker webview has registered click/Esc handlers (`picker://ready`).
static PICKER_READY: AtomicBool = AtomicBool::new(false);

/// Wall-clock start of an active zone-draw session (failsafe timeout).
struct ZoneDrawWatch(Mutex<Option<Instant>>);

/// When true, frontend must not show main after paint (autostart + start_in_tray).
struct BootStayHidden(Mutex<bool>);

/// Keep in sync with `app.windows[main].minWidth` / `minHeight` in tauri.conf.json.
const MAIN_MIN_W: u32 = 720;
const MAIN_MIN_H: u32 = 540;

struct UiPrefs {
    advanced_ui: bool,
    overlay_visible: bool,
    overlay_opacity: f32,
    process_filter: ProcessFilter,
    process_filter_presets: Vec<ProcessFilterPreset>,
    theme: ThemeMode,
    display_id: Option<String>,
    sidebar_collapsed: bool,
    journal_open: bool,
    close_to_tray: bool,
    minimize_hides_to_tray: bool,
    start_with_windows: bool,
    accueil: AccueilPrefs,
    shell: ShellPrefs,
    automation: AutomationPrefs,
    confirmations: ConfirmationsPrefs,
    appearance: AppearancePrefs,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppPathsDto {
    config_dir: String,
    settings_path: String,
    log_dir: String,
    version: String,
    library_path: String,
    quick_access_path: String,
    /// `store` (MSIX), `direct` (NSIS), or `dev`.
    install_channel: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DisplayDto {
    id: String,
    label: String,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    scale_factor: f64,
    is_primary: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ZoneOverlaySnap {
    visible: bool,
    drawing: bool,
    geom: ScreenGeomDto,
    zones: Vec<StopZone>,
}

impl Default for ZoneOverlaySnap {
    fn default() -> Self {
        Self {
            visible: false,
            drawing: false,
            geom: ScreenGeomDto::default(),
            zones: Vec::new(),
        }
    }
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct TargetFixedDto {
    x: i32,
    y: i32,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TargetOverlaySnap {
    visible: bool,
    geom: ScreenGeomDto,
    /// "cursor" | "fixed" | "sequence"
    mode: String,
    fixed: Option<TargetFixedDto>,
    points: Vec<ClickPoint>,
}

impl Default for TargetOverlaySnap {
    fn default() -> Self {
        Self {
            visible: false,
            geom: ScreenGeomDto::default(),
            mode: "cursor".into(),
            fixed: None,
            points: Vec::new(),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EngineStatusPayload {
    state: EngineState,
    cancelled: bool,
    message: Option<String>,
    session_kind: Option<String>,
    session_name: Option<String>,
}

#[tauri::command]
fn start_clicker(
    app: AppHandle,
    engine: State<'_, AppState>,
    request: ClickerConfig,
) -> Result<EngineStatusPayload, String> {
    engine.start_clicker(request)?;
    persist(&app, &engine);
    Ok(status_of(&engine, Some("running".into())))
}

#[tauri::command]
fn pick_point(engine: State<'_, AppState>) -> Result<PickedPoint, String> {
    // Legacy delay pick (kept for callers that do not use the overlay).
    engine.pick_point_after(Duration::from_secs(2))
}

#[tauri::command]
fn show_screen_picker(app: AppHandle, engine: State<'_, AppState>) -> Result<(), String> {
    engine.set_picking(true);
    match show_picker_inner(&app) {
        Ok(()) => Ok(()),
        Err(e) => {
            engine.set_picking(false);
            Err(e)
        }
    }
}

/// Native screen pick: wait for LMB (Esc / RMB cancel). No picker webview.
/// Polling runs on a blocking pool so the UI event loop stays responsive.
#[tauri::command]
async fn pick_screen_point_native(app: AppHandle) -> Result<PickedPoint, String> {
    let engine = app
        .try_state::<AppState>()
        .ok_or_else(|| "engine missing".to_string())?;
    let injector = engine.injector();
    engine.set_picking(true);
    park_zone_overlay(&app);

    let result = tauri::async_runtime::spawn_blocking(move || {
        let token = CancellationToken::new();
        pick_on_click(injector.as_ref(), &token, Duration::from_secs(15)).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("pick join: {e}"))?;

    engine.set_picking(false);
    restore_zone_overlay(&app, engine.inner());
    result
}

/// Color pick uses start/get/stop_pixel_color_capture (point-capture style).
#[tauri::command]
fn pick_pixel_color() -> Result<PixelSampleDto, String> {
    Err("use start_pixel_color_capture".into())
}

#[tauri::command]
fn get_cursor_position(engine: State<'_, AppState>) -> Result<PickedPoint, String> {
    engine.pick_point_now()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PixelCaptureState {
    active: bool,
    cancelled: bool,
    sample: Option<PixelSampleDto>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PixelSampleDto {
    x: i32,
    y: i32,
    r: u8,
    g: u8,
    b: u8,
}

fn pixel_capture_state_of(engine: &AppState) -> PixelCaptureState {
    let (active, cancelled, sample) = engine.pixel_color_capture_state();
    PixelCaptureState {
        active,
        cancelled,
        sample: sample.map(|s| PixelSampleDto {
            x: s.x,
            y: s.y,
            r: s.r,
            g: s.g,
            b: s.b,
        }),
    }
}

#[tauri::command]
fn start_pixel_color_capture(
    engine: State<'_, AppState>,
) -> Result<PixelCaptureState, String> {
    engine.start_pixel_color_capture()?;
    Ok(pixel_capture_state_of(&engine))
}

#[tauri::command]
fn get_pixel_color_capture_state(engine: State<'_, AppState>) -> PixelCaptureState {
    pixel_capture_state_of(&engine)
}

#[tauri::command]
fn stop_pixel_color_capture(
    engine: State<'_, AppState>,
) -> Result<Option<PixelSampleDto>, String> {
    let sample = engine.stop_pixel_color_capture()?;
    Ok(sample.map(|s| PixelSampleDto {
        x: s.x,
        y: s.y,
        r: s.r,
        g: s.g,
        b: s.b,
    }))
}

/// Legacy stubs — picker webview path is unused; prefer pick_screen_point_native.
#[tauri::command]
fn confirm_screen_pick(_app: AppHandle, _engine: State<'_, AppState>) -> Result<PickedPoint, String> {
    Err("use pick_screen_point_native".into())
}

#[tauri::command]
fn cancel_screen_pick(_app: AppHandle, _engine: State<'_, AppState>) -> Result<(), String> {
    Err("use pick_screen_point_native".into())
}

/// Pick cursor + hide picker + restore overlays. Invoke from **main** only.
#[tauri::command]
fn complete_screen_pick(
    app: AppHandle,
    engine: State<'_, AppState>,
) -> Result<PickedPoint, String> {
    let point = engine.pick_point_now()?;
    hide_picker_inner(&app, &engine)?;
    restore_zone_overlay(&app, &engine);
    Ok(point)
}

#[tauri::command]
fn start_zone_draw(engine: State<'_, AppState>) -> Result<DrawnRect, String> {
    // 30s to press-drag-release LMB for a custom safety zone.
    engine.draw_zone_rect(Duration::from_secs(30))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ClickerCaptureState {
    active: bool,
    count: usize,
    cancelled: bool,
    points: Vec<ClickPoint>,
}

fn capture_state_of(engine: &AppState) -> ClickerCaptureState {
    let (active, count, cancelled, points) = engine.clicker_point_capture_state();
    ClickerCaptureState {
        active,
        count,
        cancelled,
        points,
    }
}

#[tauri::command]
fn start_clicker_point_capture(
    engine: State<'_, AppState>,
) -> Result<ClickerCaptureState, String> {
    engine.start_clicker_point_capture()?;
    Ok(capture_state_of(&engine))
}

#[tauri::command]
fn get_clicker_point_capture_state(engine: State<'_, AppState>) -> ClickerCaptureState {
    capture_state_of(&engine)
}

#[tauri::command]
fn stop_clicker_point_capture(
    engine: State<'_, AppState>,
) -> Result<Vec<ClickPoint>, String> {
    engine.stop_clicker_point_capture()
}

#[tauri::command]
fn get_screen_geom(app: AppHandle, engine: State<'_, AppState>) -> ScreenGeomDto {
    geom_of(&app, &engine)
}

#[tauri::command]
fn list_displays(app: AppHandle) -> Result<Vec<DisplayDto>, String> {
    collect_displays(&app)
}

#[tauri::command]
fn set_active_display(
    app: AppHandle,
    engine: State<'_, AppState>,
    prefs: State<'_, Mutex<UiPrefs>>,
    snap: State<'_, Mutex<ZoneOverlaySnap>>,
    target_snap: State<'_, Mutex<TargetOverlaySnap>>,
    // Callers send `displayId`; keep the snake_case name so Tauri maps it.
    display_id: Option<String>,
) -> Result<DisplayDto, String> {
    let display = resolve_display(&app, display_id.as_deref())?;
    apply_display(&engine, &display);
    {
        let mut p = prefs.lock().map_err(|e| e.to_string())?;
        p.display_id = Some(display.id.clone());
    }
    let geom = geom_dto_of_display(&display);
    {
        let mut t = target_snap.lock().map_err(|e| e.to_string())?;
        t.geom = geom.clone();
    }
    let overlay_on = {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.geom = geom;
        let payload = s.clone();
        let vis = s.visible;
        let drawing = s.drawing;
        drop(s);
        emit_zones_state(&app, &payload);
        vis || drawing
    };
    let target_on = target_snap
        .lock()
        .map(|t| t.visible)
        .unwrap_or(false);
    if overlay_on {
        let drawing = snap
            .lock()
            .map(|s| s.drawing)
            .unwrap_or(false);
        let _ = apply_zone_window(&app, &engine, true, drawing);
    } else if target_on {
        sync_native_overlay(&app, false, false);
    }
    let overlay_visible = prefs
        .lock()
        .map(|p| p.overlay_visible)
        .unwrap_or(false);
    if overlay_visible {
        let _ = place_status_overlay(&app, &display);
    }
    persist(&app, &engine);
    Ok(display)
}

#[tauri::command]
fn get_zone_overlay_snapshot(snap: State<'_, Mutex<ZoneOverlaySnap>>) -> ZoneOverlaySnap {
    snap.lock().map(|s| s.clone()).unwrap_or_else(|p| p.into_inner().clone())
}

fn emit_zones_state(app: &AppHandle, payload: &ZoneOverlaySnap) {
    if let Some(win) = app.get_webview_window("zones") {
        let _ = win.emit("zones://state", payload);
        if let Ok(json) = serde_json::to_string(payload) {
            let _ = win.eval(format!(
                "try{{window.__macroZonesApply&&window.__macroZonesApply({json})}}catch(_e){{}}"
            ));
        }
    }
    let _ = app.emit("zones://state", payload);
}

#[tauri::command]
fn push_zone_overlay_state(
    app: AppHandle,
    engine: State<'_, AppState>,
    snap: State<'_, Mutex<ZoneOverlaySnap>>,
    geom: ScreenGeomDto,
    zones: Vec<StopZone>,
) -> Result<(), String> {
    let (payload, visible, drawing) = {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.geom = geom;
        s.zones = zones;
        (s.clone(), s.visible, s.drawing)
    };
    emit_zones_state(&app, &payload);
    if drawing {
        apply_zone_window(&app, &engine, visible, drawing)?;
    } else if visible {
        sync_native_overlay(&app, true, false);
    }
    Ok(())
}

#[tauri::command]
fn set_zone_overlay_visible(
    app: AppHandle,
    engine: State<'_, AppState>,
    snap: State<'_, Mutex<ZoneOverlaySnap>>,
    visible: bool,
) -> Result<(), String> {
    let payload = {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.visible = visible;
        s.geom = geom_of(&app, &engine);
        s.clone()
    };
    apply_zone_window(&app, &engine, visible, payload.drawing)?;
    if visible || payload.drawing {
        emit_zones_state(&app, &payload);
    }
    Ok(())
}

#[tauri::command]
fn begin_zone_overlay_draw(
    app: AppHandle,
    engine: State<'_, AppState>,
    snap: State<'_, Mutex<ZoneOverlaySnap>>,
    watch: State<'_, ZoneDrawWatch>,
) -> Result<(), String> {
    {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.drawing = true;
        s.geom = geom_of(&app, &engine);
        let payload = s.clone();
        drop(s);
        emit_zones_state(&app, &payload);
    }
    if let Ok(mut w) = watch.0.lock() {
        *w = Some(Instant::now());
    }
    apply_zone_window(&app, &engine, true, true)?;
    if let Some(win) = app.get_webview_window("zones") {
        let _ = win.emit("zones://draw-begin", ());
    }
    let _ = app.emit("zones://draw-begin", ());
    Ok(())
}

#[tauri::command]
fn complete_zone_overlay_draw(
    app: AppHandle,
    engine: State<'_, AppState>,
    snap: State<'_, Mutex<ZoneOverlaySnap>>,
    watch: State<'_, ZoneDrawWatch>,
    rect: Option<DrawnRect>,
) -> Result<(), String> {
    if let Ok(mut w) = watch.0.lock() {
        *w = None;
    }
    let visible = {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.drawing = false;
        s.visible
    };
    apply_zone_window(&app, &engine, visible, false)?;
    if let Some(r) = rect {
        let _ = app.emit("zones://drawn", &r);
    } else {
        let _ = app.emit("zones://draw-cancel", ());
    }
    Ok(())
}

fn enrich_macro_summaries_cmd(dir: &PathBuf) -> Result<Vec<MacroSummary>, String> {
    let mut summaries = list_macro_summaries(dir).map_err(|e| e.to_string())?;
    enrich_macro_summaries(dir, &mut summaries).map_err(|e| e.to_string())?;
    Ok(summaries)
}

#[tauri::command]
fn get_library_index_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
) -> Result<LibraryIndexDto, String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    get_library_index(&dir.0, kind).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_library_items_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    folder_id: Option<String>,
    query: Option<String>,
    favorites_only: Option<bool>,
    favorite_ids: Option<Vec<String>>,
) -> Result<LibraryIndexDto, String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    list_library_items(
        &dir.0,
        kind,
        ListLibraryQuery {
            folder_id,
            query,
            favorites_only: favorites_only.unwrap_or(false),
            favorite_ids: favorite_ids.unwrap_or_default(),
        },
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_library_folder_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    name: String,
    parent_id: Option<String>,
) -> Result<LibraryFolder, String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    create_library_folder(&dir.0, kind, name, parent_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn rename_library_folder_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
    name: String,
) -> Result<LibraryFolder, String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    rename_library_folder(&dir.0, kind, id, name).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_library_folder_linked_exe_cmd(
    dir: State<'_, SettingsDir>,
    id: String,
    linked_exe: Option<String>,
) -> Result<LibraryFolder, String> {
    set_library_folder_linked_exe(&dir.0, id, linked_exe).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_library_folder_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
) -> Result<(), String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    delete_library_folder(&dir.0, kind, id).map_err(|e| e.to_string())
}

#[tauri::command]
fn reorder_library_folders_cmd(
    dir: State<'_, SettingsDir>,
    ordered_ids: Vec<String>,
) -> Result<Vec<LibraryFolder>, String> {
    reorder_library_folders(&dir.0, ordered_ids).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_library_folder_parent_cmd(
    dir: State<'_, SettingsDir>,
    id: String,
    parent_id: Option<String>,
) -> Result<LibraryFolder, String> {
    set_library_folder_parent(&dir.0, id, parent_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn move_library_item_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
    folder_id: Option<String>,
    before_id: Option<String>,
    before_kind: Option<String>,
) -> Result<(), String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    let before_kind = match before_kind.as_deref() {
        None => None,
        Some(s) => Some(LibraryKind::parse(s).map_err(|e| e.to_string())?),
    };
    // Folder filing / reorder stays allowed while locked (edit/delete still blocked).
    move_library_item(&dir.0, kind, id, folder_id, before_id, before_kind).map_err(|e| e.to_string())
}

#[tauri::command]
fn convert_library_item_cmd(
    dir: State<'_, SettingsDir>,
    from_kind: String,
    id: String,
    to_kind: String,
    mode: String,
) -> Result<ConvertResult, String> {
    let from = LibraryKind::parse(&from_kind).map_err(|e| e.to_string())?;
    let to = LibraryKind::parse(&to_kind).map_err(|e| e.to_string())?;
    assert_not_locked(&dir.0, from, &id).map_err(|e| e.to_string())?;
    let mode = match mode.as_str() {
        "transpile" => ConvertMode::Transpile,
        _ => ConvertMode::Wrap,
    };
    convert_library_item(&dir.0, from, &id, to, mode).map_err(|e| e.to_string())
}

#[tauri::command]
fn migrate_clickers_to_macros_cmd(
    dir: State<'_, SettingsDir>,
) -> Result<MigrateClickersReport, String> {
    migrate_clickers_to_macros(&dir.0).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_library_item_locked_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
    locked: bool,
) -> Result<(), String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    set_library_item_locked(&dir.0, kind, id, locked).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_library_item_enabled_cmd(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    kind: String,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    set_library_item_enabled(&dir.0, kind, id, enabled).map_err(|e| e.to_string())?;
    rebuild_triggers(&engine);
    Ok(())
}

#[tauri::command]
fn set_library_item_icon_cmd(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
    icon: Option<String>,
) -> Result<(), String> {
    let kind = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    set_library_item_icon(&dir.0, kind, id, icon).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_library_macro_path(
    dir: State<'_, SettingsDir>,
    id: String,
    path: String,
) -> Result<(), String> {
    export_macro_to_path(&dir.0, &id, Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_library_macro_path(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    path: String,
) -> Result<MacroDocument, String> {
    let doc = import_macro_from_path(&dir.0, Path::new(&path)).map_err(|e| e.to_string())?;
    rebuild_triggers(&engine);
    Ok(doc)
}


#[tauri::command]
fn list_clicker_library(dir: State<'_, SettingsDir>) -> Result<Vec<ClickerPresetSummary>, String> {
    list_preset_summaries(&dir.0).map_err(|e| e.to_string())
}

#[tauri::command]
fn rename_clicker_preset(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    from: String,
    to: String,
) -> Result<ClickerPreset, String> {
    assert_not_locked(&dir.0, LibraryKind::Clicker, &from).map_err(|e| e.to_string())?;
    let preset = rename_preset(&dir.0, &from, &to).map_err(|e| e.to_string())?;
    rename_library_entry_key(&dir.0, LibraryKind::Clicker, &from, &to)
        .map_err(|e| e.to_string())?;
    if engine.active_clicker_preset().as_deref() == Some(from.as_str()) {
        engine.set_active_clicker_preset(Some(preset.name.clone()));
    }
    let _ = engine.rebuild_clicker_triggers();
    Ok(preset)
}

#[tauri::command]
fn duplicate_clicker_preset(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<ClickerPreset, String> {
    let preset = duplicate_preset(&dir.0, &name).map_err(|e| e.to_string())?;
    engine.set_active_clicker_preset(Some(preset.name.clone()));
    Ok(preset)
}

#[tauri::command]
fn list_clicker_presets(dir: State<'_, SettingsDir>) -> Result<Vec<String>, String> {
    list_presets(&dir.0).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_clicker_preset(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
    config: ClickerConfig,
    trigger: Option<Trigger>,
) -> Result<ClickerPreset, String> {
    assert_not_locked(&dir.0, LibraryKind::Clicker, &name).map_err(|e| e.to_string())?;
    let _ = caster_engine::snapshot_before_save(&dir.0, LibraryKind::Clicker, &name);
    let preset = if let Some(t) = trigger {
        save_preset_with_trigger(&dir.0, &name, &config, t).map_err(|e| e.to_string())?
    } else {
        save_preset(&dir.0, &name, &config).map_err(|e| e.to_string())?
    };
    engine.set_active_clicker_preset(Some(preset.name.clone()));
    let _ = engine.rebuild_clicker_triggers();
    Ok(preset)
}

#[tauri::command]
fn list_item_revisions(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
) -> Result<Vec<caster_engine::RevisionMeta>, String> {
    let k = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    caster_engine::list_revisions(&dir.0, k, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_item_revision(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
    revision_id: String,
) -> Result<serde_json::Value, String> {
    let k = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    caster_engine::read_revision(&dir.0, k, &id, &revision_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_item_current(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
) -> Result<serde_json::Value, String> {
    let k = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    caster_engine::read_current(&dir.0, k, &id).map_err(|e| e.to_string())
}

#[tauri::command]
fn restore_item_revision(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    kind: String,
    id: String,
    revision_id: String,
) -> Result<(), String> {
    let k = LibraryKind::parse(&kind).map_err(|e| e.to_string())?;
    assert_not_locked(&dir.0, k, &id).map_err(|e| e.to_string())?;
    caster_engine::restore_revision(&dir.0, k, &id, &revision_id).map_err(|e| e.to_string())?;
    if k == LibraryKind::Macro {
        if let Ok(doc) = load_macro(&dir.0, &id) {
            let active = engine.loaded_macro();
            if active.as_ref().is_some_and(|d| d.name == id) {
                engine.set_macro(doc);
                rebuild_triggers(&engine);
            }
        }
    } else if let Ok(preset) = load_preset(&dir.0, &id) {
        if engine.active_clicker_preset().as_deref() == Some(id.as_str()) {
            engine.set_clicker_config(preset.config);
            let _ = engine.rebuild_clicker_triggers();
        }
    }
    Ok(())
}

#[tauri::command]
fn list_window_controls(window_title: String) -> Vec<caster_engine::WindowControlInfo> {
    caster_engine::list_window_controls(&window_title)
}

#[tauri::command]
fn uia_element_from_point(
    x: i32,
    y: i32,
) -> Result<caster_engine::UiaElementInfo, String> {
    caster_engine::uia_element_from_point(x, y)
}

#[tauri::command]
fn capture_template_png_at(
    dir: State<'_, SettingsDir>,
    x: i32,
    y: i32,
    size: Option<u32>,
) -> Result<String, String> {
    caster_engine::capture_template_png_at(&dir.0, x, y, size.unwrap_or(64))
        .map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ScreenRegionPreview {
    png_base64: String,
    origin_x: i32,
    origin_y: i32,
    width: u32,
    height: u32,
}

#[tauri::command]
fn capture_screen_region_png(
    x: i32,
    y: i32,
    width: Option<u32>,
    height: Option<u32>,
) -> Result<ScreenRegionPreview, String> {
    let width = width.unwrap_or(280).clamp(32, 640);
    let height = height.unwrap_or(180).clamp(32, 480);
    let geom = virtual_screen_geom();
    let max_x = geom.x + geom.w.saturating_sub(width as i32);
    let max_y = geom.y + geom.h.saturating_sub(height as i32);
    let origin_x = x
        .saturating_sub((width / 2) as i32)
        .clamp(geom.x, max_x.max(geom.x));
    let origin_y = y
        .saturating_sub((height / 2) as i32)
        .clamp(geom.y, max_y.max(geom.y));
    let png_base64 = caster_engine::capture_screen_region_png(origin_x, origin_y, width, height)
        .map_err(|e| e.to_string())?;
    Ok(ScreenRegionPreview {
        png_base64,
        origin_x,
        origin_y,
        width,
        height,
    })
}

#[tauri::command]
fn load_clicker_preset(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<ClickerPreset, String> {
    let preset = load_preset(&dir.0, &name).map_err(|e| e.to_string())?;
    engine.set_clicker_config(preset.config.clone());
    engine.set_active_clicker_preset(Some(preset.name.clone()));
    Ok(preset)
}

#[tauri::command]
fn delete_clicker_preset(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<(), String> {
    assert_not_locked(&dir.0, LibraryKind::Clicker, &name).map_err(|e| e.to_string())?;
    delete_preset(&dir.0, &name).map_err(|e| e.to_string())?;
    let _ = remove_library_entry(&dir.0, LibraryKind::Clicker, &name);
    if engine.active_clicker_preset().as_deref() == Some(name.as_str()) {
        engine.set_active_clicker_preset(None);
    }
    let _ = engine.rebuild_clicker_triggers();
    Ok(())
}

#[tauri::command]
fn get_quick_access(dir: State<'_, SettingsDir>) -> Result<QuickAccess, String> {
    let mut qa = load_quick_access(&dir.0).map_err(|e| e.to_string())?;
    let clicker = list_presets(&dir.0).unwrap_or_default();
    let macros = list_macros(&dir.0).unwrap_or_default();
    if prune_orphans(&mut qa, &clicker, &macros) {
        let _ = save_quick_access(&dir.0, &qa);
    }
    Ok(qa)
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AutomationsHomeDto {
    macros: LibraryIndexDto,
    clickers: LibraryIndexDto,
    macro_summaries: Vec<MacroSummary>,
    clicker_summaries: Vec<ClickerPresetSummary>,
    quick_access: QuickAccess,
    hotkeys: HotkeyBindings,
}

#[tauri::command]
fn get_automations_home_cmd(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
) -> Result<AutomationsHomeDto, String> {
    let empty_q = ListLibraryQuery {
        folder_id: None,
        query: None,
        favorites_only: false,
        favorite_ids: Vec::new(),
    };
    let index = prepare_library_index(&dir.0).map_err(|e| e.to_string())?;
    let macros = list_library_items_from_index(
        &index,
        &dir.0,
        LibraryKind::Macro,
        empty_q.clone(),
    )
    .map_err(|e| e.to_string())?;
    let clickers = list_library_items_from_index(
        &index,
        &dir.0,
        LibraryKind::Clicker,
        empty_q,
    )
    .map_err(|e| e.to_string())?;
    let macro_summaries = enrich_macro_summaries_cmd(&dir.0)?;
    let clicker_summaries = list_preset_summaries(&dir.0).map_err(|e| e.to_string())?;
    let mut qa = load_quick_access(&dir.0).map_err(|e| e.to_string())?;
    let clicker_ids = list_presets(&dir.0).unwrap_or_default();
    let macro_ids = list_macros(&dir.0).unwrap_or_default();
    if prune_orphans(&mut qa, &clicker_ids, &macro_ids) {
        let _ = save_quick_access(&dir.0, &qa);
    }
    let hotkeys = engine.hotkey_bindings();
    Ok(AutomationsHomeDto {
        macros,
        clickers,
        macro_summaries,
        clicker_summaries,
        quick_access: qa,
        hotkeys,
    })
}

#[tauri::command]
fn list_process_exes() -> Vec<String> {
    list_visible_process_exes()
}

#[tauri::command]
fn list_process_exe_entries() -> Vec<caster_engine::ProcessExeEntry> {
    list_visible_process_exe_entries()
}

#[tauri::command]
fn set_quick_favorite(
    dir: State<'_, SettingsDir>,
    kind: String,
    id: String,
    favorite: bool,
) -> Result<QuickAccess, String> {
    let kind = parse_quick_kind(&kind)?;
    set_favorite(&dir.0, kind, &id, favorite).map_err(|e| e.to_string())
}

#[tauri::command]
fn launch_clicker_preset(
    app: AppHandle,
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<EngineStatusPayload, String> {
    let preset = load_preset(&dir.0, &name).map_err(|e| e.to_string())?;
    engine.set_active_clicker_preset(Some(preset.name.clone()));
    engine.start_clicker(preset.config)?;
    persist(&app, &engine);
    Ok(status_of(&engine, Some(format!("clicker:{}", preset.name))))
}

#[tauri::command]
fn launch_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
    from_path: Option<Vec<usize>>,
    dry_run: Option<bool>,
    step: Option<bool>,
    until_path: Option<Vec<usize>>,
    group_path: Option<Vec<usize>>,
    seed_vars: Option<std::collections::HashMap<String, String>>,
    confirm_sensitive: Option<bool>,
) -> Result<EngineStatusPayload, String> {
    let dry = dry_run.unwrap_or(false);
    if confirm_sensitive.unwrap_or(false) {
        engine.confirm_sensitive_once();
    }
    if let Some(map) = seed_vars {
        let seed = map
            .into_iter()
            .map(|(k, v)| (k, caster_engine::schema::MacroValue::String(v)))
            .collect();
        engine.set_macro_seed(seed);
    } else {
        engine.set_macro_seed(Vec::new());
    }
    engine.set_macro_debug_launch(MacroDebugLaunch {
        step: step.unwrap_or(false),
        until: until_path.filter(|p| !p.is_empty()),
        group: group_path.filter(|p| !p.is_empty()),
    });
    if let Some(path) = from_path.filter(|p| !p.is_empty()) {
        engine.activate_macro_by_name_from_path_opts(&dir.0, &name, path, dry)?;
    } else {
        engine.activate_macro_by_name_opts(&dir.0, &name, dry)?;
    }
    Ok(status_of(&engine, Some(format!("macro:{name}"))))
}

#[tauri::command]
fn set_confirm_sensitive_actions(engine: State<'_, AppState>, on: bool) {
    engine.set_confirm_sensitive_actions(on);
}

fn parse_quick_kind(kind: &str) -> Result<QuickKind, String> {
    match kind {
        "clicker" => Ok(QuickKind::Clicker),
        "macro" => Ok(QuickKind::Macro),
                _ => Err(format!("unknown quick kind: {kind}")),
    }
}

#[tauri::command]
fn set_active_clicker_preset(
    engine: State<'_, AppState>,
    name: Option<String>,
) -> Result<(), String> {
    engine.set_active_clicker_preset(name.filter(|n| !n.trim().is_empty()));
    Ok(())
}

#[tauri::command]
fn set_overlay_visible(app: AppHandle, prefs: State<'_, Mutex<UiPrefs>>, visible: bool) -> Result<(), String> {
    prefs.lock().map_err(|e| e.to_string())?.overlay_visible = visible;
    // Prefs alone do not hide during an active clicker session (session HUD).
    refresh_status_overlay(&app)
}

#[tauri::command]
fn focus_main_window(app: AppHandle) {
    show_main_window(&app);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ResolvedLocale {
    Fr,
    En,
}

struct TrayStrings {
    relaunch_clicker: &'static str,
    relaunch_macro: &'static str,
    stop: &'static str,
    overlay: &'static str,
    open: &'static str,
    quit: &'static str,
    recording: &'static str,
    active: &'static str,
}

const TRAY_FR: TrayStrings = TrayStrings {
    relaunch_clicker: "Relancer le dernier clicker",
    relaunch_macro: "Relancer la dernière macro",
    stop: "Arrêter",
    overlay: "Afficher/Masquer overlay",
    open: "Ouvrir Caster",
    quit: "Quitter",
    recording: "enregistrement",
    active: "actif",
};

const TRAY_EN: TrayStrings = TrayStrings {
    relaunch_clicker: "Relaunch last clicker",
    relaunch_macro: "Relaunch last macro",
    stop: "Stop",
    overlay: "Show/Hide overlay",
    open: "Open Caster",
    quit: "Quit",
    recording: "recording",
    active: "active",
};

impl ResolvedLocale {
    fn tray(self) -> &'static TrayStrings {
        match self {
            Self::Fr => &TRAY_FR,
            Self::En => &TRAY_EN,
        }
    }
}

fn os_locale_tag() -> Option<String> {
    for key in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(v) = std::env::var(key) {
            let t = v.trim();
            if !t.is_empty() {
                // Strip encoding suffix (e.g. fr_FR.UTF-8).
                let base = t.split('.').next().unwrap_or(t);
                return Some(base.replace('_', "-"));
            }
        }
    }
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetUserDefaultLocaleName(lpLocaleName: *mut u16, cchLocaleName: i32) -> i32;
        }
        let mut buf = [0u16; 85];
        let len = unsafe { GetUserDefaultLocaleName(buf.as_mut_ptr(), buf.len() as i32) };
        if len > 1 {
            return Some(String::from_utf16_lossy(&buf[..(len as usize - 1)]));
        }
    }
    None
}

fn resolve_ui_locale(pref: UiLocale) -> ResolvedLocale {
    match pref {
        UiLocale::Fr => ResolvedLocale::Fr,
        UiLocale::En => ResolvedLocale::En,
        UiLocale::System => {
            let tag = os_locale_tag().unwrap_or_default();
            let lower = tag.to_ascii_lowercase();
            if lower == "fr" || lower.starts_with("fr-") {
                ResolvedLocale::Fr
            } else if lower == "en" || lower.starts_with("en-") {
                ResolvedLocale::En
            } else {
                // Match front-end FALLBACK_LOCALE.
                ResolvedLocale::Fr
            }
        }
    }
}

fn prefs_resolved_locale(app: &AppHandle) -> ResolvedLocale {
    app.try_state::<Mutex<UiPrefs>>()
        .and_then(|p| p.lock().ok().map(|g| resolve_ui_locale(g.shell.ui_locale)))
        .unwrap_or(ResolvedLocale::Fr)
}

fn format_macro_label(locale: ResolvedLocale, name: &str) -> String {
    match locale {
        ResolvedLocale::Fr => format!("macro « {name} »"),
        ResolvedLocale::En => format!("macro \"{name}\""),
    }
}

fn tray_tooltip(engine: &AppState, locale: ResolvedLocale) -> String {
    let strings = locale.tray();
    let running = matches!(
        engine.state(),
        EngineState::Running | EngineState::Paused | EngineState::Stopping
    );
    let (kind, name) = engine.session_kind_and_name();
    if running {
        let detail = match kind {
            Some("clicker") => match name {
                Some(n) => format!("clicker · {n}"),
                None => "clicker".into(),
            },
            Some("macro") => match name {
                Some(n) => format_macro_label(locale, &n),
                None => "macro".into(),
            },
                        Some("record") => strings.recording.into(),
            _ => strings.active.into(),
        };
        return format!("Caster — {detail}");
    }
    if let Some(doc) = engine.loaded_macro() {
        return format!("Caster — {}", format_macro_label(locale, &doc.name));
    }
    "Caster".into()
}

fn build_tray_menu(
    app: &AppHandle,
    locale: ResolvedLocale,
) -> tauri::Result<Menu<tauri::Wry>> {
    let s = locale.tray();
    let start = MenuItem::with_id(app, "start", s.relaunch_clicker, true, None::<&str>)?;
    let start_macro =
        MenuItem::with_id(app, "start_macro", s.relaunch_macro, true, None::<&str>)?;
        let stop = MenuItem::with_id(app, "stop", s.stop, true, None::<&str>)?;
    let overlay_item = MenuItem::with_id(app, "overlay", s.overlay, true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", s.open, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", s.quit, true, None::<&str>)?;
    Menu::with_items(
        app,
        &[
            &start,
            &start_macro,
            &stop,
            &overlay_item,
            &show,
            &quit,
        ],
    )
}

fn update_tray_tooltip(app: &AppHandle, engine: &AppState) {
    let locale = prefs_resolved_locale(app);
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(tray_tooltip(engine, locale)));
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.unminimize();
        // If a previous bad save parked the window off-screen, bring it back.
        if let Ok(pos) = main.outer_position() {
            if pos.x <= -10_000 || pos.y <= -10_000 {
                let _ = main.center();
            }
        }
        let _ = main.show();
        let _ = main.set_focus();
    }
}

fn refresh_tray_for_locale(app: &AppHandle, engine: &AppState, pref: UiLocale) {
    let locale = resolve_ui_locale(pref);
    if let Some(tray) = app.tray_by_id("main") {
        match build_tray_menu(app, locale) {
            Ok(menu) => {
                let _ = tray.set_menu(Some(menu));
            }
            Err(e) => log::warn!("tray menu rebuild failed: {e}"),
        }
        let _ = tray.set_tooltip(Some(tray_tooltip(engine, locale)));
    }
}

fn status_of(engine: &AppState, message: Option<String>) -> EngineStatusPayload {
    engine.sync_pause_gate_state();
    let (kind, name) = engine.session_kind_and_name();
    EngineStatusPayload {
        state: engine.state(),
        cancelled: engine.cancellation().is_cancelled(),
        message,
        session_kind: kind.map(|k| k.to_string()),
        session_name: name,
    }
}

fn prefs_to_settings(engine: &AppState, p: &UiPrefs) -> AppSettings {
    let mut s = AppSettings {
        clicker: engine.clicker_config(),
        advanced_ui: p.advanced_ui,
        overlay_visible: p.overlay_visible,
        overlay_opacity: p.overlay_opacity,
        hotkeys: engine.hotkey_bindings(),
        process_filter: p.process_filter.clone(),
        process_filter_presets: p.process_filter_presets.clone(),
        theme: p.theme,
        display_id: p.display_id.clone(),
        sidebar_collapsed: p.sidebar_collapsed,
        journal_open: p.journal_open,
        close_to_tray: p.close_to_tray,
        minimize_hides_to_tray: p.minimize_hides_to_tray,
        start_with_windows: p.start_with_windows,
        accueil: p.accueil.clone(),
        shell: p.shell.clone(),
        automation: p.automation.clone(),
        confirmations: p.confirmations.clone(),
        appearance: p.appearance.clone(),
    };
    normalize_app_settings(&mut s);
    s
}

fn apply_prefs(p: &mut UiPrefs, settings: &AppSettings) {
    p.advanced_ui = settings.advanced_ui;
    p.overlay_visible = settings.overlay_visible;
    p.overlay_opacity = clamp_overlay_opacity(settings.overlay_opacity);
    p.process_filter = settings.process_filter.clone();
    p.process_filter_presets = settings.process_filter_presets.clone();
    p.theme = settings.theme;
    p.display_id = settings.display_id.clone();
    p.sidebar_collapsed = settings.sidebar_collapsed;
    p.journal_open = settings.journal_open;
    p.close_to_tray = settings.close_to_tray;
    p.minimize_hides_to_tray = settings.minimize_hides_to_tray;
    p.start_with_windows = settings.start_with_windows;
    p.accueil = settings.accueil.clone();
    p.shell = settings.shell.clone();
    p.automation = settings.automation.clone();
    p.confirmations = settings.confirmations.clone();
    p.appearance = settings.appearance.clone();
}

fn apply_overlay_opacity(app: &AppHandle, opacity: f32) {
    let o = clamp_overlay_opacity(opacity);
    let _ = app.emit("overlay://opacity", o);
}

fn is_autostart_launch() -> bool {
    std::env::args().any(|a| a == "--autostart")
}

fn session_is_active(engine: &AppState) -> bool {
    matches!(
        engine.state(),
        EngineState::Running | EngineState::Paused | EngineState::Stopping
    )
}

fn window_bounds_sane(b: &WindowBounds) -> bool {
    // Windows reports ~(-32000,-32000) while minimized; never restore that.
    if b.x <= -10_000 || b.y <= -10_000 {
        return false;
    }
    if b.width < MAIN_MIN_W || b.height < MAIN_MIN_H {
        return false;
    }
    // Guard against absurd sizes from bad saves.
    if b.width > 16_000 || b.height > 16_000 {
        return false;
    }
    true
}

fn apply_main_window_shell(
    app: &AppHandle,
    shell: &ShellPrefs,
    hide_for_autostart: bool,
    apply_bounds: bool,
) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    let _ = main.set_always_on_top(shell.always_on_top);
    if apply_bounds && shell.remember_window_bounds {
        if let Some(b) = &shell.window_bounds {
            if window_bounds_sane(b) {
                let _ = main.set_position(tauri::PhysicalPosition::new(b.x, b.y));
                let _ = main.set_size(tauri::PhysicalSize::new(
                    b.width.max(MAIN_MIN_W),
                    b.height.max(MAIN_MIN_H),
                ));
            } else {
                log::warn!(
                    "ignoring invalid windowBounds ({}, {}) {}x{}",
                    b.x,
                    b.y,
                    b.width,
                    b.height
                );
            }
        }
    }
    let stay_hidden = hide_for_autostart && shell.start_in_tray;
    if let Some(flag) = app.try_state::<BootStayHidden>() {
        if let Ok(mut g) = flag.0.lock() {
            *g = stay_hidden;
        }
    }
    if stay_hidden {
        let _ = main.hide();
    }
}

#[tauri::command]
fn show_main_when_frontend_ready(app: AppHandle) -> Result<(), String> {
    let stay_hidden = app
        .try_state::<BootStayHidden>()
        .and_then(|f| f.0.lock().ok().map(|g| *g))
        .unwrap_or(false);
    if stay_hidden {
        return Ok(());
    }
    show_main_window(&app);
    Ok(())
}

fn persist_main_window_bounds(app: &AppHandle, engine: &AppState) {
    let Some(main) = app.get_webview_window("main") else {
        return;
    };
    // Avoid persisting garbage geometry while hidden or minimized.
    if !main.is_visible().unwrap_or(false) || main.is_minimized().unwrap_or(false) {
        return;
    }
    let Some(prefs) = app.try_state::<Mutex<UiPrefs>>() else {
        return;
    };
    let Ok(mut p) = prefs.lock() else {
        return;
    };
    if !p.shell.remember_window_bounds {
        return;
    }
    let Ok(pos) = main.outer_position() else {
        return;
    };
    let Ok(size) = main.outer_size() else {
        return;
    };
    let next = WindowBounds {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
    };
    if !window_bounds_sane(&next) {
        return;
    }
    p.shell.window_bounds = Some(next);
    drop(p);
    persist(app, engine);
}

fn force_app_exit(app: &AppHandle, engine: &AppState) {
    persist(app, engine);
    sync_native_overlay(app, false, false);
    engine.shutdown_hotkeys();
    engine.stop_clicker();
    app.exit(0);
}

fn request_app_exit(app: &AppHandle, engine: &AppState) {
    let (confirm_running, warn_unsaved) = app
        .try_state::<Mutex<UiPrefs>>()
        .and_then(|p| {
            p.lock().ok().map(|g| {
                (
                    g.shell.confirm_quit_if_running,
                    g.shell.warn_on_unsaved_quit,
                )
            })
        })
        .unwrap_or((true, true));
    if (confirm_running && session_is_active(engine)) || warn_unsaved {
        show_main_window(app);
        let _ = app.emit("app://confirm-quit", ());
        return;
    }
    force_app_exit(app, engine);
}

#[tauri::command]
fn confirm_app_exit(app: AppHandle, engine: State<'_, AppState>) {
    force_app_exit(&app, &engine);
}

fn startup_cmd_path() -> Option<PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(
        PathBuf::from(appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup")
            .join("Caster.cmd"),
    )
}

/// True when running inside an MSIX/AppX package (Store or sideload).
fn is_msix_packaged() -> bool {
    #[cfg(windows)]
    {
        use windows::core::PWSTR;
        use windows::Win32::Storage::Packaging::Appx::GetCurrentPackageFullName;
        let mut len: u32 = 0;
        // First call returns the required length (or APPMODEL_ERROR_NO_PACKAGE).
        let _ = unsafe { GetCurrentPackageFullName(&mut len, None) };
        if len > 0 {
            let mut buf = vec![0u16; len as usize];
            let r = unsafe {
                GetCurrentPackageFullName(&mut len, Some(PWSTR(buf.as_mut_ptr())))
            };
            if r.is_ok() {
                return true;
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            let s = exe.to_string_lossy().to_ascii_lowercase();
            if s.contains(r"\windowsapps\") {
                return true;
            }
        }
        false
    }
    #[cfg(not(windows))]
    {
        false
    }
}

fn install_channel() -> &'static str {
    if is_msix_packaged() {
        "store"
    } else if cfg!(debug_assertions) {
        "dev"
    } else {
        "direct"
    }
}

#[cfg(windows)]
fn set_start_msix_run_key(enable: bool) -> Result<(), String> {
    use windows::core::w;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegSetValueExW, HKEY_CURRENT_USER, KEY_WRITE,
        REG_SZ,
    };

    let mut hkey = Default::default();
    let status = unsafe {
        RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Windows\CurrentVersion\Run"),
            Some(0),
            KEY_WRITE,
            &mut hkey,
        )
    };
    if status != ERROR_SUCCESS {
        return Err(format!("RegOpenKeyEx failed: {status:?}"));
    }

    let name = w!("Caster");
    let result = if enable {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let value = format!("\"{}\" --autostart", exe.display());
        let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
        let bytes = unsafe {
            std::slice::from_raw_parts(
                wide.as_ptr() as *const u8,
                wide.len() * std::mem::size_of::<u16>(),
            )
        };
        unsafe { RegSetValueExW(hkey, name, Some(0), REG_SZ, Some(bytes)) }
    } else {
        unsafe { RegDeleteValueW(hkey, name) }
    };
    let _ = unsafe { RegCloseKey(hkey) };
    if result != ERROR_SUCCESS && !(!enable && result == ERROR_FILE_NOT_FOUND) {
        return Err(format!("registry Run key update failed: {result:?}"));
    }
    Ok(())
}

fn set_start_startup_cmd(enable: bool) -> Result<(), String> {
    let path = startup_cmd_path().ok_or_else(|| "APPDATA manquant".to_string())?;
    if enable {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let body = format!(
            "@echo off\r\nstart \"\" \"{}\" --autostart\r\n",
            exe.display()
        );
        std::fs::write(&path, body).map_err(|e| e.to_string())?;
    } else if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn set_start_with_windows(enable: bool) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        let _ = enable;
        return Ok(());
    }
    #[cfg(windows)]
    {
        if is_msix_packaged() {
            // Sole MSIX autostart path: HKCU Run (rewritten on enable).
            // No Appx StartupTask — keeps Store manifest and runtime aligned.
            let _ = set_start_startup_cmd(false);
            set_start_msix_run_key(enable)
        } else {
            let _ = set_start_msix_run_key(false);
            set_start_startup_cmd(enable)
        }
    }
}

fn persist(app: &AppHandle, engine: &AppState) {
    let Some(dir) = app.try_state::<SettingsDir>() else {
        return;
    };
    let settings = app
        .try_state::<Mutex<UiPrefs>>()
        .and_then(|p| p.lock().ok().map(|g| prefs_to_settings(engine, &g)))
        .unwrap_or_else(|| AppSettings {
            clicker: engine.clicker_config(),
            hotkeys: engine.hotkey_bindings(),
            ..AppSettings::default()
        });
    if let Err(e) = save_settings(&dir.0, &settings) {
        log::warn!("save settings failed: {e}");
    }
}

#[tauri::command]
fn get_engine_state(app: AppHandle, engine: State<'_, AppState>) -> EngineStatusPayload {
    // Failsafe: if we are not in an active pick, never leave a capturing picker up.
    if !engine.is_picking() {
        let _ = ensure_picker_released(&app, &engine);
    }
    ensure_zone_draw_released(&app, &engine);
    status_of(&engine, None)
}

#[tauri::command]
fn request_cancel(app: AppHandle, engine: State<'_, AppState>) -> EngineStatusPayload {
    let _ = hide_picker_inner(&app, &engine);
    let state = engine.stop_engine();
    persist(&app, &engine);
    log::info!("stop requested from UI → {state:?}");
    status_of(&engine, Some("Arrêt demandé".into()))
}

#[tauri::command]
fn emergency_stop(app: AppHandle, engine: State<'_, AppState>) -> EngineStatusPayload {
    let _ = hide_picker_inner(&app, &engine);
    engine.emergency_stop();
    persist(&app, &engine);
    log::info!("emergency stop from UI → {:?}", engine.state());
    status_of(&engine, Some("Arrêt d’urgence".into()))
}

#[tauri::command]
fn get_clicker_metrics(engine: State<'_, AppState>) -> ClickerMetrics {
    engine.metrics()
}

#[tauri::command]
fn get_foreground_exe(engine: State<'_, AppState>) -> Option<String> {
    engine.foreground_exe()
}

#[tauri::command]
fn apply_loaded_settings(
    app: &AppHandle,
    engine: &AppState,
    prefs: &Mutex<UiPrefs>,
    settings: AppSettings,
    apply_window_bounds: bool,
) -> Result<AppSettings, String> {
    let prev_locale = prefs
        .lock()
        .ok()
        .map(|p| p.shell.ui_locale)
        .unwrap_or(UiLocale::System);
    engine.set_clicker_config(settings.clicker.clone());
    engine.set_hotkey_bindings(settings.hotkeys);
    engine.set_process_filter(settings.process_filter.clone());
    let kept_display = {
        let mut p = prefs.lock().map_err(|e| e.to_string())?;
        apply_prefs(&mut p, &settings);
        p.display_id.clone()
    };
    if let Err(e) = set_start_with_windows(settings.start_with_windows) {
        log::warn!("start with windows: {e}");
    }
    // Routine preference saves must not re-apply persisted geometry (that was
    // snapping the window wider on every Settings toggle). Startup + import do.
    apply_main_window_shell(app, &settings.shell, false, apply_window_bounds);
    if let Ok(display) = resolve_display(app, kept_display.as_deref()) {
        apply_display(engine, &display);
    }
    apply_overlay_opacity(app, settings.overlay_opacity);
    refresh_status_overlay(app)?;
    persist(app, engine);
    if settings.shell.ui_locale != prev_locale {
        refresh_tray_for_locale(app, engine, settings.shell.ui_locale);
    }
    let p = prefs.lock().map_err(|e| e.to_string())?;
    Ok(prefs_to_settings(engine, &p))
}

#[tauri::command]
fn get_settings(
    engine: State<'_, AppState>,
    prefs: State<'_, Mutex<UiPrefs>>,
) -> AppSettings {
    let p = prefs.lock().expect("prefs");
    prefs_to_settings(&engine, &p)
}

#[tauri::command]
fn save_app_settings(
    app: AppHandle,
    engine: State<'_, AppState>,
    prefs: State<'_, Mutex<UiPrefs>>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    apply_loaded_settings(&app, &engine, &prefs, settings, false)
}

#[tauri::command]
fn get_paths(app: AppHandle, dir: State<'_, SettingsDir>) -> Result<AppPathsDto, String> {
    let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    Ok(AppPathsDto {
        config_dir: dir.0.to_string_lossy().into_owned(),
        settings_path: settings_path(&dir.0).to_string_lossy().into_owned(),
        log_dir: log_dir.to_string_lossy().into_owned(),
        version: env!("CARGO_PKG_VERSION").into(),
        library_path: dir.0.join("library.json").to_string_lossy().into_owned(),
        quick_access_path: dir
            .0
            .join("quick-access.json")
            .to_string_lossy()
            .into_owned(),
        install_channel: install_channel().into(),
    })
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
                .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err(format!("ouvrir {path} : non supporté"))
    }
}

#[tauri::command]
fn reveal_library_entry(
    dir: State<'_, SettingsDir>,
    kind: String,
    name: String,
) -> Result<(), String> {
    let path = match kind.as_str() {
        "macro" => {
            load_macro(&dir.0, &name).map_err(|e| e.to_string())?;
            dir.0.join("macros").join(format!("{name}.json"))
        }
        "clicker" => {
            load_preset(&dir.0, &name).map_err(|e| e.to_string())?;
            dir.0.join("clicker-presets").join(format!("{name}.json"))
        }
        _ => return Err("Type d'automation inconnu".into()),
    };
    if !path.exists() {
        return Err("Fichier introuvable".into());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", path.display()))
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        open_path(path.to_string_lossy().into_owned())
    }
}


#[tauri::command]
fn export_app_settings(
    engine: State<'_, AppState>,
    prefs: State<'_, Mutex<UiPrefs>>,
    path: String,
) -> Result<(), String> {
    let p = prefs.lock().map_err(|e| e.to_string())?;
    let settings = prefs_to_settings(&engine, &p);
    let raw = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(path, raw).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_app_settings(
    app: AppHandle,
    engine: State<'_, AppState>,
    prefs: State<'_, Mutex<UiPrefs>>,
    path: String,
) -> Result<AppSettings, String> {
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let settings: AppSettings = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    apply_loaded_settings(&app, &engine, &prefs, settings, true)
}

#[tauri::command]
fn export_library_backup(dir: State<'_, SettingsDir>, path: String) -> Result<(), String> {
    caster_engine::export_library_zip(&dir.0, Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_library_backup(dir: State<'_, SettingsDir>, path: String) -> Result<(), String> {
    caster_engine::import_library_zip(&dir.0, Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_profile_zip(
    dir: State<'_, SettingsDir>,
    path: String,
    profile: serde_json::Value,
    macro_ids: Vec<String>,
    clicker_preset_ids: Vec<String>,
) -> Result<caster_engine::ProfileZipManifest, String> {
    caster_engine::export_profile_zip(
        &dir.0,
        Path::new(&path),
        profile,
        &macro_ids,
        &clicker_preset_ids,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn peek_profile_zip(path: String) -> Result<caster_engine::ProfileZipPeek, String> {
    caster_engine::peek_profile_zip(Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_profile_zip(
    dir: State<'_, SettingsDir>,
    path: String,
    replace_colliding: bool,
) -> Result<caster_engine::ProfileZipImportResult, String> {
    caster_engine::import_profile_zip(&dir.0, Path::new(&path), replace_colliding)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn export_pack_zip(
    dir: State<'_, SettingsDir>,
    path: String,
    name: String,
    macro_ids: Vec<String>,
    clicker_ids: Vec<String>,
) -> Result<caster_engine::PackManifest, String> {
    caster_engine::export_pack_zip(
        &dir.0,
        Path::new(&path),
        &name,
        &macro_ids,
        &clicker_ids,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn peek_pack_zip(path: String) -> Result<caster_engine::PackZipPeek, String> {
    caster_engine::peek_pack_zip(Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_pack_zip(
    dir: State<'_, SettingsDir>,
    path: String,
    replace_colliding: bool,
) -> Result<caster_engine::PackZipImportResult, String> {
    caster_engine::import_pack_zip(&dir.0, Path::new(&path), replace_colliding)
        .map_err(|e| e.to_string())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RecordStatePayload {
    recording: bool,
    paused: bool,
    action_count: usize,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct StartRecordArgs {
    replace: Option<bool>,
    mouse_only: Option<bool>,
    keyboard_only: Option<bool>,
    ignore_mouse_moves: Option<bool>,
    merge_delay_below_ms: Option<u64>,
    normalize_delay_ms: Option<u64>,
    window_relative: Option<bool>,
    move_threshold_px: Option<u32>,
    round_coords_px: Option<u32>,
    drop_delay_below_ms: Option<u64>,
    sample_hz: Option<u32>,
    reference_relative: Option<bool>,
    ref_x: Option<i32>,
    ref_y: Option<i32>,
}

#[tauri::command]
fn start_record(
    engine: State<'_, AppState>,
    args: StartRecordArgs,
) -> Result<RecordStatePayload, String> {
    let options = RecordOptions {
        mouse_only: args.mouse_only.unwrap_or(false),
        keyboard_only: args.keyboard_only.unwrap_or(false),
        ignore_mouse_moves: args.ignore_mouse_moves.unwrap_or(false),
        merge_delay_below_ms: args.merge_delay_below_ms.unwrap_or(0),
        normalize_delay_ms: args.normalize_delay_ms.unwrap_or(0),
        window_relative: args.window_relative.unwrap_or(false),
        move_threshold_px: args.move_threshold_px.unwrap_or(0),
        round_coords_px: args.round_coords_px.unwrap_or(0),
        drop_delay_below_ms: args.drop_delay_below_ms.unwrap_or(0),
        sample_hz: args.sample_hz.unwrap_or(0),
        reference_relative: args.reference_relative.unwrap_or(false),
        ref_x: args.ref_x.unwrap_or(0),
        ref_y: args.ref_y.unwrap_or(0),
    };
    engine.start_record(args.replace.unwrap_or(false), options)?;
    Ok(RecordStatePayload {
        recording: true,
        paused: false,
        action_count: 0,
    })
}

#[tauri::command]
fn pause_record(engine: State<'_, AppState>) -> Result<RecordStatePayload, String> {
    engine.pause_record()?;
    Ok(RecordStatePayload {
        recording: true,
        paused: true,
        action_count: engine.record_action_count(),
    })
}

#[tauri::command]
fn resume_record(engine: State<'_, AppState>) -> Result<RecordStatePayload, String> {
    engine.resume_record()?;
    Ok(RecordStatePayload {
        recording: true,
        paused: false,
        action_count: engine.record_action_count(),
    })
}

#[tauri::command]
fn stop_record(engine: State<'_, AppState>) -> Result<MacroDocument, String> {
    engine.stop_record()
}

#[tauri::command]
fn get_record_state(engine: State<'_, AppState>) -> RecordStatePayload {
    RecordStatePayload {
        recording: engine.is_recording(),
        paused: engine.record_paused(),
        action_count: engine.record_action_count(),
    }
}

#[tauri::command]
fn get_record_actions(engine: State<'_, AppState>) -> Vec<ActionNode> {
    engine.record_snapshot_actions()
}

#[tauri::command]
fn get_hotkey_bindings(engine: State<'_, AppState>) -> HotkeyBindings {
    engine.hotkey_bindings()
}

#[tauri::command]
fn set_hotkey_bindings(
    app: AppHandle,
    engine: State<'_, AppState>,
    bindings: HotkeyBindings,
) -> Result<HotkeyBindings, String> {
    engine.set_hotkey_bindings(bindings);
    if let Err(e) = engine.rebuild_macro_triggers() {
        log::warn!("rebuild macro triggers after hotkey change: {e}");
    }
    if let Err(e) = engine.rebuild_clicker_triggers() {
        log::warn!("rebuild clicker triggers after hotkey change: {e}");
    }
        persist(&app, &engine);
    Ok(engine.hotkey_bindings())
}

#[tauri::command]
fn get_macro(engine: State<'_, AppState>) -> Option<MacroDocument> {
    engine.loaded_macro()
}

#[tauri::command]
fn set_macro(engine: State<'_, AppState>, doc: MacroDocument) -> Result<MacroDocument, String> {
    if doc.actions.is_empty() {
        // Allow empty while editing; play will refuse.
    }
    engine.set_macro(doc.clone());
    Ok(doc)
}

#[tauri::command]
fn clear_macro(engine: State<'_, AppState>) -> Result<(), String> {
    engine.clear_macro();
    Ok(())
}

fn reserved_vks(engine: &AppState) -> [u16; 3] {
    let b = engine.hotkey_bindings();
    [b.action_vk, b.macro_vk, b.emergency_vk]
}

fn rebuild_triggers(engine: &AppState) {
    if let Err(e) = engine.rebuild_macro_triggers() {
        log::warn!("rebuild macro triggers: {e}");
    }
    if let Err(e) = engine.rebuild_clicker_triggers() {
        log::warn!("rebuild clicker triggers: {e}");
    }
    }

#[tauri::command]
fn list_saved_macros(dir: State<'_, SettingsDir>) -> Result<Vec<String>, String> {
    list_macros(&dir.0).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_macro_library(dir: State<'_, SettingsDir>) -> Result<Vec<MacroSummary>, String> {
    enrich_macro_summaries_cmd(&dir.0)
}

#[tauri::command]
fn load_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<MacroDocument, String> {
    let doc = load_macro(&dir.0, &name).map_err(|e| e.to_string())?;
    engine.set_macro(doc.clone());
    Ok(doc)
}

#[tauri::command]
fn peek_saved_macro(
    dir: State<'_, SettingsDir>,
    name: String,
) -> Result<MacroDocument, String> {
    load_macro(&dir.0, &name).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_function_from_group(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
    actions: Vec<ActionNode>,
) -> Result<MacroDocument, String> {
    let reserved = reserved_vks(&engine);
    let mut doc = create_macro(&dir.0, Some(name.as_str())).map_err(|e| e.to_string())?;
    doc.kind = Some("function".into());
    doc.actions = actions;
    doc.schema_version = caster_engine::SCHEMA_VERSION_CURRENT;
    let saved =
        save_macro_checked(&dir.0, &doc.name, &doc, &reserved).map_err(|e| e.to_string())?;
    Ok(saved)
}

#[tauri::command]
fn save_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    id: String,
    doc: MacroDocument,
) -> Result<MacroDocument, String> {
    assert_not_locked(&dir.0, LibraryKind::Macro, &id).map_err(|e| e.to_string())?;
    let prev_trigger = engine
        .loaded_macro()
        .filter(|d| d.name == id || d.name == doc.name)
        .map(|d| d.trigger.clone());
    let _ = caster_engine::snapshot_before_save(&dir.0, LibraryKind::Macro, &id);
    let reserved = reserved_vks(&engine);
    let saved =
        save_macro_checked(&dir.0, &id, &doc, &reserved).map_err(|e| e.to_string())?;
    let trigger_changed = prev_trigger.as_ref() != Some(&saved.trigger);
    engine.set_macro(saved.clone());
    // Full disk scan only when the hotkey/schedule trigger actually changed.
    if trigger_changed || prev_trigger.is_none() {
        rebuild_triggers(&engine);
    }
    Ok(saved)
}

#[tauri::command]
fn create_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: Option<String>,
) -> Result<MacroDocument, String> {
    let doc = create_macro(&dir.0, name.as_deref()).map_err(|e| e.to_string())?;
    engine.set_macro(doc.clone());
    rebuild_triggers(&engine);
    Ok(doc)
}

#[tauri::command]
fn delete_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<Option<MacroDocument>, String> {
    assert_not_locked(&dir.0, LibraryKind::Macro, &name).map_err(|e| e.to_string())?;
    delete_macro(&dir.0, &name).map_err(|e| e.to_string())?;
    let _ = remove_library_entry(&dir.0, LibraryKind::Macro, &name);
    let active = engine.loaded_macro();
    let was_active = active.as_ref().is_some_and(|d| d.name == name);
    let result = if !was_active {
        None
    } else {
        let remaining = list_macros(&dir.0).map_err(|e| e.to_string())?;
        if let Some(next_name) = remaining.first() {
            let doc = load_macro(&dir.0, next_name).map_err(|e| e.to_string())?;
            engine.set_macro(doc.clone());
            Some(doc)
        } else {
            engine.clear_macro();
            None
        }
    };
    rebuild_triggers(&engine);
    Ok(result)
}

#[tauri::command]
fn duplicate_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    name: String,
) -> Result<MacroDocument, String> {
    let doc = duplicate_macro(&dir.0, &name).map_err(|e| e.to_string())?;
    engine.set_macro(doc.clone());
    rebuild_triggers(&engine);
    Ok(doc)
}

#[tauri::command]
fn rename_saved_macro(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    from: String,
    to: String,
) -> Result<MacroDocument, String> {
    assert_not_locked(&dir.0, LibraryKind::Macro, &from).map_err(|e| e.to_string())?;
    let doc = rename_macro(&dir.0, &from, &to).map_err(|e| e.to_string())?;
    rename_library_entry_key(&dir.0, LibraryKind::Macro, &from, &to)
        .map_err(|e| e.to_string())?;
    engine.set_macro(doc.clone());
    rebuild_triggers(&engine);
    Ok(doc)
}

#[tauri::command]
fn run_macro(engine: State<'_, AppState>) -> Result<EngineStatusPayload, String> {
    engine.start_macro()?;
    Ok(status_of(&engine, Some("macro running".into())))
}

#[tauri::command]
fn pause_macro(engine: State<'_, AppState>) -> Result<EngineStatusPayload, String> {
    engine.pause_macro()?;
    Ok(status_of(&engine, Some("paused".into())))
}

#[tauri::command]
fn resume_macro(engine: State<'_, AppState>) -> Result<EngineStatusPayload, String> {
    engine.resume_macro()?;
    Ok(status_of(&engine, Some("resumed".into())))
}

#[tauri::command]
fn macro_debug_step(engine: State<'_, AppState>) -> Result<EngineStatusPayload, String> {
    engine.macro_debug_step()?;
    Ok(status_of(&engine, Some("step".into())))
}

#[tauri::command]
fn macro_debug_run_until(
    engine: State<'_, AppState>,
    path: Vec<usize>,
) -> Result<EngineStatusPayload, String> {
    engine.macro_debug_run_until(path)?;
    Ok(status_of(&engine, Some("run until".into())))
}

#[tauri::command]
fn macro_debug_run_group(
    engine: State<'_, AppState>,
    path: Vec<usize>,
) -> Result<EngineStatusPayload, String> {
    engine.macro_debug_run_group(path)?;
    Ok(status_of(&engine, Some("run group".into())))
}

#[tauri::command]
fn macro_debug_skip_action(
    engine: State<'_, AppState>,
    id: String,
) -> Result<EngineStatusPayload, String> {
    engine.macro_debug_skip_action(id)?;
    Ok(status_of(&engine, Some("skip action".into())))
}

#[tauri::command]
fn pause_clicker(engine: State<'_, AppState>) -> Result<EngineStatusPayload, String> {
    engine.pause_clicker()?;
    Ok(status_of(&engine, Some("clicker paused".into())))
}

#[tauri::command]
fn resume_clicker(engine: State<'_, AppState>) -> Result<EngineStatusPayload, String> {
    engine.resume_clicker()?;
    Ok(status_of(&engine, Some("clicker resumed".into())))
}

#[tauri::command]
fn read_pixel(engine: State<'_, AppState>, x: i32, y: i32) -> Result<PixelSampleDto, String> {
    let (r, g, b) = engine
        .injector()
        .read_pixel(x, y)
        .map_err(|e| e.to_string())?;
    Ok(PixelSampleDto { x, y, r, g, b })
}

#[tauri::command]
fn import_macro_path(engine: State<'_, AppState>, path: String) -> Result<MacroDocument, String> {
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let doc = parse_macro_json(&raw).map_err(|e| e.to_string())?;
    engine.set_macro(doc.clone());
    Ok(doc)
}

#[tauri::command]
fn import_ahk_path(path: String) -> Result<caster_engine::AhkImportResult, String> {
    caster_engine::import_ahk_from_path(std::path::Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_macro_path(engine: State<'_, AppState>, path: String) -> Result<(), String> {
    let doc = engine
        .loaded_macro()
        .ok_or_else(|| "no macro loaded".to_string())?;
    let raw = macro_to_json(&doc).map_err(|e| e.to_string())?;
    std::fs::write(&path, raw).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_ahk_path(
    engine: State<'_, AppState>,
    path: String,
) -> Result<caster_engine::AhkExportResult, String> {
    let doc = engine
        .loaded_macro()
        .ok_or_else(|| "no macro loaded".to_string())?;
    caster_engine::export_ahk_to_path(&doc, std::path::Path::new(&path))
}

#[tauri::command]
fn import_clicker_preset_path(
    dir: State<'_, SettingsDir>,
    engine: State<'_, AppState>,
    path: String,
) -> Result<ClickerPreset, String> {
    let preset = import_preset_from_path(&dir.0, std::path::Path::new(&path))
        .map_err(|e| e.to_string())?;
    engine.set_active_clicker_preset(Some(preset.name.clone()));
    Ok(preset)
}

#[tauri::command]
fn export_clicker_preset_path(
    dir: State<'_, SettingsDir>,
    name: String,
    path: String,
) -> Result<(), String> {
    export_preset_to_path(&dir.0, &name, std::path::Path::new(&path)).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(path, contents).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct JournalLineDto {
    text: String,
    level: String,
}

fn journal_path(dir: &Path) -> PathBuf {
    dir.join("journal.jsonl")
}

fn stamp_journal_line(message: &str) -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Local wall-clock style via chrono is unavailable; keep HH:MM:SS from UTC offset approx.
    let h = (secs / 3600) % 24;
    let m = (secs / 60) % 60;
    let s = secs % 60;
    if message.starts_with('[') && message.len() > 10 && message.as_bytes().get(9) == Some(&b']') {
        message.to_string()
    } else {
        format!("[{h:02}:{m:02}:{s:02}] {message}")
    }
}

fn append_journal_line(dir: &Path, message: &str, level: LogLevel, max_lines: u32) {
    let path = journal_path(dir);
    let level_s = match level {
        LogLevel::Debug => "debug",
        LogLevel::Info => "info",
        LogLevel::Warn => "warn",
        LogLevel::Error => "error",
    };
    let line = JournalLineDto {
        text: stamp_journal_line(message),
        level: level_s.into(),
    };
    let Ok(serialized) = serde_json::to_string(&line) else {
        return;
    };
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(f, "{serialized}");
    }
    let cap = max_lines.clamp(40, 500) as usize;
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return;
    };
    let mut lines: Vec<&str> = raw.lines().filter(|l| !l.trim().is_empty()).collect();
    if lines.len() <= cap {
        return;
    }
    lines = lines.split_off(lines.len() - cap);
    let _ = std::fs::write(&path, format!("{}\n", lines.join("\n")));
}

#[tauri::command]
fn load_journal_log_cmd(dir: State<'_, SettingsDir>) -> Result<Vec<JournalLineDto>, String> {
    let path = journal_path(&dir.0);
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(dto) = serde_json::from_str::<JournalLineDto>(trimmed) {
            out.push(dto);
        }
    }
    Ok(out)
}

#[tauri::command]
fn clear_journal_log_cmd(dir: State<'_, SettingsDir>) -> Result<(), String> {
    let path = journal_path(&dir.0);
    if path.exists() {
        std::fs::write(&path, "").map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn load_preset_macro(engine: State<'_, AppState>, name: String) -> Result<MacroDocument, String> {
    let raw = match name.as_str() {
        "click-delay" => include_str!("../presets/click-delay.macro.json"),
        "process-echo" => include_str!("../presets/process-echo.macro.json"),
        _ => return Err(format!("unknown preset: {name}")),
    };
    let doc = parse_macro_json(raw).map_err(|e| e.to_string())?;
    engine.set_macro(doc.clone());
    Ok(doc)
}

fn ensure_overlay_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(win) = app.get_webview_window("overlay") {
        return Ok(win);
    }
    let win = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("index.html".into()))
        .title("Caster Overlay")
        .inner_size(340.0, 56.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .transparent(true)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_ignore_cursor_events(true);
    Ok(win)
}

fn ensure_picker_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(win) = app.get_webview_window("picker") {
        return Ok(win);
    }
    let win = WebviewWindowBuilder::new(app, "picker", WebviewUrl::App("index.html".into()))
        .title("Choisir un point")
        .inner_size(800.0, 600.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .visible(false)
        .transparent(true)
        .shadow(false)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_background_color(Some(Color(0, 0, 0, 0)));
    let _ = win.set_ignore_cursor_events(true);
    let _ = win.set_always_on_top(false);
    let _ = win.hide();
    Ok(win)
}

fn ensure_zones_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(win) = app.get_webview_window("zones") {
        return Ok(win);
    }
    let win = WebviewWindowBuilder::new(app, "zones", WebviewUrl::App("index.html".into()))
        .title("Zones de sécurité")
        .inner_size(800.0, 600.0)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .visible(false)
        .transparent(true)
        .shadow(false)
        .build()
        .map_err(|e| e.to_string())?;
    let _ = win.set_background_color(Some(Color(0, 0, 0, 0)));
    let _ = win.set_ignore_cursor_events(true);
    let _ = win.set_always_on_top(false);
    let _ = win.hide();
    Ok(win)
}

fn clicker_session_hud_active(engine: &AppState) -> bool {
    let (kind, _) = engine.session_kind_and_name();
    kind == Some("clicker")
        && matches!(
            engine.state(),
            EngineState::Running | EngineState::Paused
        )
}

/// Show the status HUD when prefs request it, or automatically during a
/// clicker Running/Paused session. Clickable so the pill can focus main.
fn refresh_status_overlay(app: &AppHandle) -> Result<(), String> {
    let prefs_on = app
        .try_state::<Mutex<UiPrefs>>()
        .and_then(|p| p.lock().ok().map(|g| g.overlay_visible))
        .unwrap_or(false);
    let session_on = app
        .try_state::<AppState>()
        .is_some_and(|e| clicker_session_hud_active(e.inner()));
    set_overlay_visible_inner(app, prefs_on || session_on)
}

fn set_overlay_visible_inner(app: &AppHandle, visible: bool) -> Result<(), String> {
    let win = ensure_overlay_window(app)?;
    if visible {
        let id = app
            .try_state::<AppState>()
            .and_then(|e| e.display_id());
        if let Ok(d) = resolve_display(app, id.as_deref()) {
            let _ = place_status_overlay(app, &d);
        }
        win.show().map_err(|e| e.to_string())?;
        // Interactive: click focuses the main window (see OverlayView).
        let _ = win.set_ignore_cursor_events(false);
        let opacity = app
            .try_state::<Mutex<UiPrefs>>()
            .and_then(|p| p.lock().ok().map(|g| g.overlay_opacity))
            .unwrap_or(1.0);
        apply_overlay_opacity(app, opacity);
    } else {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn collect_displays(app: &AppHandle) -> Result<Vec<DisplayDto>, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())?;
    let monitors = win.available_monitors().map_err(|e| e.to_string())?;
    let primary = win.primary_monitor().ok().flatten();
    let primary_name = primary
        .as_ref()
        .and_then(|m| m.name().map(|s| s.to_string()));
    let primary_pos = primary.as_ref().map(|m| {
        let p = m.position();
        (p.x, p.y)
    });

    let mut out = Vec::with_capacity(monitors.len());
    for (i, m) in monitors.into_iter().enumerate() {
        let pos = m.position();
        let size = m.size();
        let name = m.name().map(|s| s.to_string());
        let id = name.clone().unwrap_or_else(|| format!("display-{i}"));
        let is_primary = match (&primary_name, &name) {
            (Some(a), Some(b)) if a == b => true,
            _ => primary_pos == Some((pos.x, pos.y)),
        };
        let width = size.width as i32;
        let height = size.height as i32;
        // Keep label locale-neutral; UI adds “primary” badge via is_primary.
        let label = format!("Écran {}", i + 1);
        out.push(DisplayDto {
            id,
            label,
            x: pos.x,
            y: pos.y,
            width,
            height,
            scale_factor: m.scale_factor(),
            is_primary,
        });
    }
    Ok(out)
}

fn resolve_display(app: &AppHandle, id: Option<&str>) -> Result<DisplayDto, String> {
    let list = collect_displays(app)?;
    if let Some(want) = id {
        if let Some(d) = list.iter().find(|d| d.id == want) {
            return Ok(d.clone());
        }
    }
    if let Some(d) = list.iter().find(|d| d.is_primary) {
        return Ok(d.clone());
    }
    list.into_iter()
        .next()
        .ok_or_else(|| "aucun écran disponible".into())
}

fn apply_display(engine: &AppState, display: &DisplayDto) {
    engine.set_display_id(Some(display.id.clone()));
    engine.set_zone_screen(ScreenGeom {
        x: display.x,
        y: display.y,
        w: display.width,
        h: display.height,
    });
}

fn place_status_overlay(app: &AppHandle, display: &DisplayDto) -> Result<(), String> {
    let win = match ensure_overlay_window(app) {
        Ok(w) => w,
        Err(_) => return Ok(()),
    };
    const INSET: i32 = 16;
    let size = win
        .outer_size()
        .unwrap_or(tauri::PhysicalSize::new(340, 56));
    let x = display.x + display.width - size.width as i32 - INSET;
    let y = display.y + INSET;
    win.set_position(tauri::PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Physical geometry of a display; `scaleFactor` is informational for the UI.
fn geom_dto_of_display(d: &DisplayDto) -> ScreenGeomDto {
    ScreenGeomDto::from(ScreenGeom {
        x: d.x,
        y: d.y,
        w: d.width,
        h: d.height,
    })
    .with_scale_factor(d.scale_factor)
}

fn geom_of(app: &AppHandle, engine: &AppState) -> ScreenGeomDto {
    match resolve_display(app, engine.display_id().as_deref()) {
        Ok(d) => {
            engine.set_zone_screen(ScreenGeom {
                x: d.x,
                y: d.y,
                w: d.width,
                h: d.height,
            });
            geom_dto_of_display(&d)
        }
        Err(_) => ScreenGeomDto::from(engine.zone_screen()),
    }
}

fn apply_zone_window(
    app: &AppHandle,
    engine: &AppState,
    visible: bool,
    capture: bool,
) -> Result<(), String> {
    let win = ensure_zones_window(app)?;
    sync_native_overlay(app, visible, capture);
    if capture {
        let _ = win.set_background_color(Some(Color(0, 0, 0, 0)));
        let _ = win.set_resizable(true);
        let g = geom_of(app, engine);
        if let Err(e) = win.set_position(tauri::PhysicalPosition::new(g.x, g.y)) {
            log::warn!("zones set_position failed: {e}");
        }
        if let Err(e) = win.set_size(tauri::PhysicalSize::new(
            g.width.max(1) as u32,
            g.height.max(1) as u32,
        )) {
            log::warn!("zones set_size failed: {e}");
        }
        let _ = win.set_always_on_top(true);
        let _ = win.set_ignore_cursor_events(false);
        win.show().map_err(|e| e.to_string())?;
        let _ = win.set_focus();
        return Ok(());
    }
    let _ = win.set_ignore_cursor_events(true);
    win.hide().map_err(|e| e.to_string())?;
    Ok(())
}

fn sync_native_overlay(app: &AppHandle, _zone_visible: bool, capture: bool) {
    let Some(native) = app.try_state::<Arc<NativeZoneOverlay>>() else {
        return;
    };
    let native = native.inner().clone();
    // Hide while drawing zones or while the screen picker is up (avoids racing
    // a re-push of target/zone overlay over the picker webview).
    let picker_up = app
        .get_webview_window("picker")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if capture || picker_up {
        native.hide();
        return;
    }

    let zone = app
        .try_state::<Mutex<ZoneOverlaySnap>>()
        .and_then(|s| s.lock().ok().map(|g| g.clone()));
    let target = app
        .try_state::<Mutex<TargetOverlaySnap>>()
        .and_then(|s| s.lock().ok().map(|g| g.clone()));

    let show_zones = zone
        .as_ref()
        .map(|z| z.visible && !z.drawing)
        .unwrap_or(false);
    let show_targets = target.as_ref().map(|t| t.visible).unwrap_or(false);
    if !show_zones && !show_targets {
        native.hide();
        return;
    }

    let geom = if show_zones {
        ScreenGeom::from(zone.as_ref().unwrap().geom.clone())
    } else {
        ScreenGeom::from(target.as_ref().unwrap().geom.clone())
    };

    let bands = if show_zones {
        overlay_bands(&zone.as_ref().unwrap().zones, geom)
    } else {
        Vec::new()
    };
    let markers = if show_targets {
        markers_from_target(target.as_ref().unwrap())
    } else {
        Vec::new()
    };

    if bands.is_empty() && markers.is_empty() {
        native.hide();
        return;
    }
    if let Err(e) = native.sync(geom, &bands, &markers) {
        log::warn!("native zone/target overlay: {e}");
    }
}

fn markers_from_target(s: &TargetOverlaySnap) -> Vec<caster_engine::OverlayMarker> {
    match s.mode.as_str() {
        "fixed" => match &s.fixed {
            Some(f) => overlay_markers_fixed(f.x, f.y),
            None => Vec::new(),
        },
        "sequence" => {
            overlay_markers_points(s.points.iter().map(|p| (p.x, p.y, p.radius)))
        }
        _ => Vec::new(),
    }
}

#[tauri::command]
fn get_target_overlay_snapshot(
    snap: State<'_, Mutex<TargetOverlaySnap>>,
) -> TargetOverlaySnap {
    snap.lock()
        .map(|s| s.clone())
        .unwrap_or_else(|p| p.into_inner().clone())
}

#[tauri::command]
fn push_target_overlay_state(
    app: AppHandle,
    snap: State<'_, Mutex<TargetOverlaySnap>>,
    geom: ScreenGeomDto,
    mode: String,
    fixed: Option<TargetFixedDto>,
    points: Vec<ClickPoint>,
) -> Result<(), String> {
    let visible = {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.geom = geom;
        s.mode = mode;
        s.fixed = fixed;
        s.points = points;
        s.visible
    };
    if visible {
        sync_native_overlay(&app, false, false);
    }
    Ok(())
}

#[tauri::command]
fn set_target_overlay_visible(
    app: AppHandle,
    engine: State<'_, AppState>,
    snap: State<'_, Mutex<TargetOverlaySnap>>,
    visible: bool,
) -> Result<(), String> {
    {
        let mut s = snap.lock().map_err(|e| e.to_string())?;
        s.visible = visible;
        s.geom = geom_of(&app, &engine);
    }
    // Respect zone draw mode (capture) — hide native while drawing.
    let zone_drawing = app
        .try_state::<Mutex<ZoneOverlaySnap>>()
        .and_then(|z| z.lock().ok().map(|s| s.drawing))
        .unwrap_or(false);
    sync_native_overlay(&app, false, zone_drawing);
    Ok(())
}

fn park_zone_overlay(app: &AppHandle) {
    sync_native_overlay(app, false, true);
    if let Some(win) = app.get_webview_window("zones") {
        let _ = win.set_ignore_cursor_events(true);
        let _ = win.hide();
    }
}

fn restore_zone_overlay(app: &AppHandle, engine: &AppState) {
    let Some(snap) = app.try_state::<Mutex<ZoneOverlaySnap>>() else {
        // Still restore target-only native paint.
        sync_native_overlay(app, false, false);
        return;
    };
    let Ok(s) = snap.lock() else {
        return;
    };
    if s.visible || s.drawing {
        let _ = apply_zone_window(app, engine, s.visible, s.drawing);
    } else {
        sync_native_overlay(app, false, false);
    }
}

fn show_picker_inner(app: &AppHandle) -> Result<(), String> {
    let existed = app.get_webview_window("picker").is_some();

    // Cold-create only: wait for React handlers. Pre-created conf windows already
    // mounted at boot — waiting for a missed `picker://ready` costs ~3s for nothing.
    let (tx, rx) = mpsc::channel::<()>();
    let listen_id = if existed || PICKER_READY.load(Ordering::SeqCst) {
        None
    } else {
        Some(app.listen_any("picker://ready", move |_| {
            PICKER_READY.store(true, Ordering::SeqCst);
            let _ = tx.send(());
        }))
    };

    let win = ensure_picker_window(app)?;
    park_zone_overlay(app);
    // Alpha 0 is required on Windows 8+ so WebView2 clears instead of painting opaque.
    let _ = win.set_background_color(Some(Color(0, 0, 0, 0)));
    let id = app.try_state::<AppState>().and_then(|e| e.display_id());
    if let Ok(d) = resolve_display(app, id.as_deref()) {
        let _ = win.set_position(tauri::PhysicalPosition::new(d.x, d.y));
        let _ = win.set_size(tauri::PhysicalSize::new(
            d.width.max(1) as u32,
            d.height.max(1) as u32,
        ));
    } else if let Ok(Some(monitor)) = win.current_monitor() {
        let size = monitor.size();
        let pos = monitor.position();
        let _ = win.set_position(tauri::PhysicalPosition::new(pos.x, pos.y));
        let _ = win.set_size(tauri::PhysicalSize::new(size.width, size.height));
    }

    if !existed {
        // Nudge the webview to re-emit ready in case mount raced past our listener.
        let _ = win.emit("picker://prepare", ());
        if let Some(lid) = listen_id {
            if !PICKER_READY.load(Ordering::SeqCst) {
                let _ = rx.recv_timeout(Duration::from_millis(800));
            }
            app.unlisten(lid);
        }
    }

    let _ = win.set_always_on_top(true);
    let _ = win.set_ignore_cursor_events(false);
    win.show().map_err(|e| e.to_string())?;
    // Best-effort: focus failure must not abort the pick session.
    let _ = win.set_focus();
    Ok(())
}

fn hide_picker_inner(app: &AppHandle, engine: &AppState) -> Result<(), String> {
    engine.set_picking(false);
    let Some(win) = app.get_webview_window("picker") else {
        // No picker window — overlays restored by the main webview via
        // `dismiss_screen_picker` / `complete_screen_pick` after the pick settles.
        return Ok(());
    };
    // Release mouse capture so the desktop / main window stay usable.
    let _ = win.set_ignore_cursor_events(true);
    let _ = win.set_always_on_top(false);
    win.hide().map_err(|e| e.to_string())?;
    // Do NOT set_focus(main): WebView2 often deadlocks when focus flips
    // during picker teardown. Hide + ignore-cursor is enough.
    Ok(())
}

#[tauri::command]
fn restore_overlays_after_pick(
    app: AppHandle,
    engine: State<'_, AppState>,
) -> Result<(), String> {
    restore_zone_overlay(&app, &engine);
    Ok(())
}

/// Hide the picker and restore overlays. Must be invoked from the **main**
/// webview only — never from the picker (avoids hide-self deadlock).
#[tauri::command]
fn dismiss_screen_picker(app: AppHandle, engine: State<'_, AppState>) -> Result<(), String> {
    hide_picker_inner(&app, &engine)?;
    restore_zone_overlay(&app, &engine);
    Ok(())
}

/// If no active pick session, force-release any leftover capturing picker.
fn ensure_picker_released(app: &AppHandle, engine: &AppState) -> Result<(), String> {
    if engine.is_picking() {
        return Ok(());
    }
    let Some(win) = app.get_webview_window("picker") else {
        return Ok(());
    };
    let visible = win.is_visible().unwrap_or(false);
    if !visible {
        return Ok(());
    }
    log::warn!("picker failsafe: visible while not picking — forcing hide");
    hide_picker_inner(app, engine)
}

/// Cancel orphan zone-draw sessions and park a capturing zones webview when idle.
fn ensure_zone_draw_released(app: &AppHandle, engine: &AppState) {
    const ZONE_DRAW_FAILSAFE_MS: u64 = 35_000;

    let timed_out = app.try_state::<ZoneDrawWatch>().is_some_and(|w| {
        w.0.lock().ok().is_some_and(|g| {
            g.is_some_and(|started| started.elapsed() > Duration::from_millis(ZONE_DRAW_FAILSAFE_MS))
        })
    });

    if timed_out {
        log::warn!("zones failsafe: draw timed out — forcing cancel");
        if let Some(watch) = app.try_state::<ZoneDrawWatch>() {
            if let Ok(mut w) = watch.0.lock() {
                *w = None;
            }
        }
        if let Some(snap) = app.try_state::<Mutex<ZoneOverlaySnap>>() {
            if let Ok(mut s) = snap.lock() {
                s.drawing = false;
            }
        }
        park_zone_overlay(app);
        restore_zone_overlay(app, engine);
        let _ = app.emit("zones://draw-cancel", ());
        return;
    }

    let drawing = app
        .try_state::<Mutex<ZoneOverlaySnap>>()
        .and_then(|s| s.lock().ok().map(|g| g.drawing))
        .unwrap_or(false);
    if drawing {
        return;
    }

    if let Some(win) = app.get_webview_window("zones") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            log::warn!("zones failsafe: webview visible while not drawing — parking");
            park_zone_overlay(app);
            restore_zone_overlay(app, engine);
        } else {
            let _ = win.set_ignore_cursor_events(true);
        }
    }
}

fn wire_engine_events(handle: AppHandle, engine: &AppState) {
    let emit_handle = handle.clone();
    let engine_for_events = engine.clone();
    engine.event_bus().subscribe(move |event| {
        match event {
            EngineEvent::StateChanged { to, .. } => {
                let payload = status_of(&engine_for_events, None);
                let payload = EngineStatusPayload {
                    state: to,
                    ..payload
                };
                let _ = emit_handle.emit("engine://status", payload);
                if let Err(e) = refresh_status_overlay(&emit_handle) {
                    log::warn!("status overlay refresh failed: {e}");
                }
            }
            EngineEvent::Log { message, level } => {
                match level {
                    LogLevel::Error => log::error!("{message}"),
                    LogLevel::Warn => log::warn!("{message}"),
                    LogLevel::Debug => log::debug!("{message}"),
                    LogLevel::Info => log::info!("{message}"),
                }
                if let Some(dir) = emit_handle.try_state::<SettingsDir>() {
                    let max = emit_handle
                        .try_state::<Mutex<UiPrefs>>()
                        .and_then(|p| p.lock().ok().map(|g| g.shell.journal_max_lines))
                        .unwrap_or(80);
                    append_journal_line(&dir.0, &message, level, max);
                }
                let _ = emit_handle.emit(
                    "engine://log",
                    serde_json::json!({
                        "message": message,
                        "level": level,
                    }),
                );
            }
            EngineEvent::ActionStarted { index, path, repeat } => {
                log::info!("action start index={index} path={path:?} repeat={repeat}");
                let _ = emit_handle.emit(
                    "engine://action",
                    serde_json::json!({ "index": index, "path": path, "repeat": repeat }),
                );
            }
            EngineEvent::NeedSensitiveConfirm { name } => {
                let _ = emit_handle.emit(
                    "engine://need-sensitive-confirm",
                    serde_json::json!({ "name": name }),
                );
            }
            EngineEvent::ActionFailed {
                action_id,
                path,
                error_kind,
                message,
                timestamp_ms,
            } => {
                let _ = emit_handle.emit(
                    "engine://action-failed",
                    serde_json::json!({
                        "actionId": action_id,
                        "path": path,
                        "errorKind": error_kind,
                        "message": message,
                        "timestampMs": timestamp_ms,
                    }),
                );
            }
            EngineEvent::ActionFinished {
                index,
                path,
                repeat,
                ok,
                duration_ms,
                detail,
            } => {
                log::info!(
                    "action end index={index} path={path:?} repeat={repeat} ok={ok} ms={duration_ms}"
                );
                if let Some(detail) = detail.as_deref() {
                    let _ = emit_handle.emit(
                        "engine://log",
                        serde_json::json!({
                            "message": format!("étape · {detail} · {duration_ms} ms · {}", if ok { "ok" } else { "échec" }),
                            "level": if ok { "debug" } else { "warn" },
                        }),
                    );
                }
                let _ = emit_handle.emit(
                    "engine://action-finished",
                    serde_json::json!({
                        "index": index,
                        "path": path,
                        "repeat": repeat,
                        "ok": ok,
                        "durationMs": duration_ms,
                        "detail": detail,
                    }),
                );
            }
            EngineEvent::BreakpointHit { index, path } => {
                log::info!("breakpoint hit index={index} path={path:?}");
                let _ = engine_for_events.pause_macro();
                let _ = emit_handle.emit(
                    "engine://breakpoint",
                    serde_json::json!({ "index": index, "path": path }),
                );
            }
            EngineEvent::EnvSnapshot {
                vars,
                types,
                condition,
            } => {
                let map: serde_json::Map<String, serde_json::Value> = vars
                    .into_iter()
                    .map(|(k, v)| (k, serde_json::Value::String(v)))
                    .collect();
                let type_map: serde_json::Map<String, serde_json::Value> = types
                    .into_iter()
                    .map(|(k, v)| (k, serde_json::Value::String(v)))
                    .collect();
                let _ = emit_handle.emit(
                    "engine://env",
                    serde_json::json!({
                        "vars": map,
                        "types": type_map,
                        "condition": condition,
                    }),
                );
            }
            EngineEvent::RecordProgress { count } => {
                let _ = emit_handle.emit(
                    "engine://record",
                    serde_json::json!({ "count": count }),
                );
            }
                        EngineEvent::ZoneFeedback { kind } => {
                let _ = emit_handle.emit(
                    "engine://zone",
                    serde_json::json!({
                        "action": kind.action_label(),
                        "kind": kind.kind_label(),
                    }),
                );
            }
            EngineEvent::PixelFeedback { kind } => {
                let _ = emit_handle.emit(
                    "engine://pixel",
                    serde_json::json!({
                        "kind": kind.kind_label(),
                    }),
                );
            }
        }
    });
}

/// Same resolution as tray « Relancer »: last clicker preset when enabled, else live config.
fn resolve_start_zone_clicker_config(app: &AppHandle, engine: &AppState) -> ClickerConfig {
    let shell = app
        .try_state::<Mutex<UiPrefs>>()
        .and_then(|p| p.lock().ok().map(|g| g.shell.clone()));
    if let Some(shell) = shell.as_ref() {
        if shell.tray_relaunch_last {
            if let (Some(id), Some(dir)) = (
                shell.last_clicker_id.as_ref(),
                app.try_state::<SettingsDir>(),
            ) {
                match load_preset(&dir.0, id) {
                    Ok(preset) => {
                        engine.set_active_clicker_preset(Some(preset.name.clone()));
                        return preset.config;
                    }
                    Err(e) => {
                        log::warn!("start zone load preset failed: {e}");
                    }
                }
            }
        }
    }
    engine.clicker_config()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let engine = AppState::new();

    // Register single-instance first so a second launch focuses the existing window.
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }));
    }

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::Stdout),
                    Target::new(TargetKind::LogDir {
                        file_name: Some("caster".into()),
                    }),
                ])
                .build(),
        )
        .manage(engine.clone())
        .manage(Mutex::new(UiPrefs {
            advanced_ui: false,
            overlay_visible: false,
            overlay_opacity: 1.0,
            process_filter: ProcessFilter::default(),
            process_filter_presets: Vec::new(),
            theme: ThemeMode::Dark,
            display_id: None,
            sidebar_collapsed: false,
            journal_open: false,
            close_to_tray: false,
            minimize_hides_to_tray: false,
            start_with_windows: false,
            accueil: AccueilPrefs::default(),
            shell: ShellPrefs::default(),
            automation: AutomationPrefs::default(),
            confirmations: ConfirmationsPrefs::default(),
            appearance: AppearancePrefs::default(),
        }))
        .manage(Mutex::new(ZoneOverlaySnap::default()))
        .manage(Mutex::new(TargetOverlaySnap::default()))
        .manage(ZoneDrawWatch(Mutex::new(None)))
        .manage(Arc::new(NativeZoneOverlay::new()))
        .manage(BootStayHidden(Mutex::new(false)))
        .setup(move |app| {
            let _ = app.listen_any("picker://ready", |_| {
                PICKER_READY.store(true, Ordering::SeqCst);
            });
            let config_dir = app
                .path()
                .app_config_dir()
                .map_err(|e| format!("config dir: {e}"))?;
            std::fs::create_dir_all(&config_dir)?;
            // Manage before the webview can invoke: release assets load fast enough
            // to race setup, and a missing SettingsDir made the library look empty.
            app.manage(SettingsDir(config_dir.clone()));
            std::env::set_var("CASTER_CONFIG_DIR", &config_dir);
            engine.set_macros_config_dir(config_dir.clone());
            let settings = load_settings(&config_dir).unwrap_or_default();
            engine.set_clicker_config(settings.clicker.clone());
            engine.set_hotkey_bindings(settings.hotkeys.clone());
            engine.set_process_filter(settings.process_filter.clone());
            {
                let prefs = app.state::<Mutex<UiPrefs>>();
                let mut p = prefs.lock().expect("prefs");
                apply_prefs(&mut p, &settings);
                p.display_id = settings.display_id.clone();
            }
            if settings.start_with_windows {
                let _ = set_start_with_windows(true);
            }
            apply_main_window_shell(
                app.handle(),
                &settings.shell,
                is_autostart_launch(),
                true,
            );
            if let Ok(display) = resolve_display(app.handle(), settings.display_id.as_deref()) {
                apply_display(&engine, &display);
                let prefs = app.state::<Mutex<UiPrefs>>();
                prefs.lock().expect("prefs").display_id = Some(display.id.clone());
            }

            {
                let handle = app.handle().clone();
                let eng = engine.clone();
                engine.set_ui_release(Arc::new(move || {
                    let _ = hide_picker_inner(&handle, &eng);
                }));
            }

            {
                let handle = app.handle().clone();
                let eng = engine.clone();
                engine.set_start_zone_config_resolver(Arc::new(move || {
                    resolve_start_zone_clicker_config(&handle, &eng)
                }));
            }

            wire_engine_events(app.handle().clone(), &engine);

            if let Err(e) = engine.install_hotkeys() {
                log::error!("hotkeys unavailable: {e}");
            }

            // Status HUD: clickable pill (session auto-show + prefs).
            if app.get_webview_window("overlay").is_some() {
                apply_overlay_opacity(app.handle(), settings.overlay_opacity);
                if let Err(e) = refresh_status_overlay(app.handle()) {
                    log::warn!("overlay refresh at boot failed: {e}");
                }
            }
            if let Some(picker) = app.get_webview_window("picker") {
                let _ = picker.set_background_color(Some(Color(0, 0, 0, 0)));
                let _ = picker.set_ignore_cursor_events(true);
                let _ = picker.set_always_on_top(false);
                let _ = picker.hide();
            }
            if let Some(zones) = app.get_webview_window("zones") {
                let _ = zones.set_background_color(Some(Color(0, 0, 0, 0)));
                let _ = zones.set_ignore_cursor_events(true);
                let _ = zones.set_always_on_top(false);
                let _ = zones.hide();
            }
            // Boot hygiene: never resume a capturing zone-draw from a prior session.
            if let Some(snap) = app.try_state::<Mutex<ZoneOverlaySnap>>() {
                if let Ok(mut s) = snap.lock() {
                    s.drawing = false;
                }
            }
            if let Some(watch) = app.try_state::<ZoneDrawWatch>() {
                if let Ok(mut w) = watch.0.lock() {
                    *w = None;
                }
            }

            let tray_locale = resolve_ui_locale(settings.shell.ui_locale);
            let menu = build_tray_menu(app.handle(), tray_locale)?;
            let _tray = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .menu(&menu)
                // Left-click opens the app; right-click keeps the context menu.
                .show_menu_on_left_click(false)
                .tooltip(tray_tooltip(&engine, tray_locale))
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .on_menu_event(|app, event| {
                    let id = event.id.as_ref();
                    let Some(engine) = app.try_state::<AppState>() else {
                        return;
                    };
                    match id {
                        "quit" => {
                            request_app_exit(app, &engine);
                        }
                        "start" => {
                            let shell = app
                                .try_state::<Mutex<UiPrefs>>()
                                .and_then(|p| p.lock().ok().map(|g| g.shell.clone()));
                            let mut started = false;
                            if let Some(shell) = shell.as_ref() {
                                if shell.tray_relaunch_last {
                                    if let (Some(id), Some(dir)) = (
                                        shell.last_clicker_id.as_ref(),
                                        app.try_state::<SettingsDir>(),
                                    ) {
                                        match load_preset(&dir.0, id) {
                                            Ok(preset) => {
                                                engine.set_active_clicker_preset(Some(
                                                    preset.name.clone(),
                                                ));
                                                if let Err(e) = engine.start_clicker(preset.config)
                                                {
                                                    log::warn!("tray start preset failed: {e}");
                                                } else {
                                                    started = true;
                                                    persist(app, &engine);
                                                }
                                            }
                                            Err(e) => {
                                                log::warn!("tray load preset failed: {e}");
                                            }
                                        }
                                    }
                                }
                            }
                            if !started {
                                let cfg = engine.clicker_config();
                                if let Err(e) = engine.start_clicker(cfg) {
                                    log::warn!("tray start failed: {e}");
                                } else {
                                    persist(app, &engine);
                                }
                            }
                            update_tray_tooltip(app, &engine);
                        }
                        "start_macro" => {
                            let shell = app
                                .try_state::<Mutex<UiPrefs>>()
                                .and_then(|p| p.lock().ok().map(|g| g.shell.clone()));
                            let mut started = false;
                            if let Some(shell) = shell.as_ref() {
                                if shell.tray_relaunch_last {
                                    if let (Some(id), Some(dir)) = (
                                        shell.last_macro_id.as_ref(),
                                        app.try_state::<SettingsDir>(),
                                    ) {
                                        match engine.activate_macro_by_name(&dir.0, id) {
                                            Ok(_) => {
                                                started = true;
                                            }
                                            Err(e) => {
                                                log::warn!("tray macro relaunch failed: {e}");
                                            }
                                        }
                                    }
                                }
                            }
                            if !started {
                                if let Err(e) = engine.start_macro() {
                                    log::warn!("tray macro start failed: {e}");
                                }
                            }
                            update_tray_tooltip(app, &engine);
                        }
                                                "stop" => {
                            let _ = hide_picker_inner(app, &engine);
                            engine.stop_clicker();
                            persist(app, &engine);
                            update_tray_tooltip(app, &engine);
                        }
                        "show" => {
                            show_main_window(app);
                        }
                        "overlay" => {
                            if let Some(prefs) = app.try_state::<Mutex<UiPrefs>>() {
                                if let Ok(mut p) = prefs.lock() {
                                    p.overlay_visible = !p.overlay_visible;
                                }
                                let _ = refresh_status_overlay(app);
                                persist(app, &engine);
                            }
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let close_to_tray = window
                        .app_handle()
                        .try_state::<Mutex<UiPrefs>>()
                        .and_then(|p| p.lock().ok().map(|g| g.close_to_tray))
                        .unwrap_or(false);
                    if close_to_tray {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
                WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                    let app = window.app_handle();
                    let minimize_hides = app
                        .try_state::<Mutex<UiPrefs>>()
                        .and_then(|p| p.lock().ok().map(|g| g.minimize_hides_to_tray))
                        .unwrap_or(false);
                    if minimize_hides && window.is_minimized().unwrap_or(false) {
                        let _ = window.hide();
                        let _ = window.unminimize();
                    }
                    if let Some(engine) = app.try_state::<AppState>() {
                        persist_main_window_bounds(app, &engine);
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_engine_state,
            get_clicker_metrics,
            get_foreground_exe,
            get_settings,
            save_app_settings,
            confirm_app_exit,
            show_main_when_frontend_ready,
            get_paths,
            open_url,
            open_path,
            reveal_library_entry,
            export_app_settings,
            import_app_settings,
            export_library_backup,
            import_library_backup,
            export_profile_zip,
            peek_profile_zip,
            import_profile_zip,
            export_pack_zip,
            peek_pack_zip,
            import_pack_zip,
            list_item_revisions,
            read_item_revision,
            read_item_current,
            restore_item_revision,
            list_window_controls,
            uia_element_from_point,
            capture_template_png_at,
            capture_screen_region_png,
            request_cancel,
            start_clicker,
            pick_point,
            show_screen_picker,
            pick_screen_point_native,
            pick_pixel_color,
            get_cursor_position,
            start_pixel_color_capture,
            get_pixel_color_capture_state,
            stop_pixel_color_capture,
            confirm_screen_pick,
            cancel_screen_pick,
            complete_screen_pick,
            restore_overlays_after_pick,
            dismiss_screen_picker,
            start_zone_draw,
            get_screen_geom,
            list_displays,
            set_active_display,
            get_zone_overlay_snapshot,
            push_zone_overlay_state,
            set_zone_overlay_visible,
            begin_zone_overlay_draw,
            complete_zone_overlay_draw,
            get_target_overlay_snapshot,
            push_target_overlay_state,
            set_target_overlay_visible,
            start_clicker_point_capture,
            stop_clicker_point_capture,
            get_clicker_point_capture_state,
            list_clicker_presets,
            save_clicker_preset,
            load_clicker_preset,
            delete_clicker_preset,
            get_quick_access,
            get_automations_home_cmd,
            list_process_exes,
            list_process_exe_entries,
            set_quick_favorite,
            launch_clicker_preset,
            launch_saved_macro,
            set_confirm_sensitive_actions,
            set_active_clicker_preset,
            set_overlay_visible,
            focus_main_window,
            get_macro,
            set_macro,
            clear_macro,
            list_saved_macros,
            list_macro_library,
            load_saved_macro,
            peek_saved_macro,
            create_function_from_group,
            save_saved_macro,
            create_saved_macro,
            delete_saved_macro,
            duplicate_saved_macro,
            rename_saved_macro,
            get_library_index_cmd,
            list_library_items_cmd,
            create_library_folder_cmd,
            rename_library_folder_cmd,
            set_library_folder_linked_exe_cmd,
            delete_library_folder_cmd,
            reorder_library_folders_cmd,
            set_library_folder_parent_cmd,
            move_library_item_cmd,
            convert_library_item_cmd,
            migrate_clickers_to_macros_cmd,
            set_library_item_locked_cmd,
            set_library_item_enabled_cmd,
            set_library_item_icon_cmd,
            export_library_macro_path,
            import_library_macro_path,
            list_clicker_library,
            rename_clicker_preset,
            duplicate_clicker_preset,
            run_macro,
            pause_macro,
            resume_macro,
            macro_debug_step,
            macro_debug_run_until,
            macro_debug_run_group,
            macro_debug_skip_action,
            pause_clicker,
            resume_clicker,
            read_pixel,
            import_macro_path,
            import_ahk_path,
            export_macro_path,
            export_ahk_path,
            import_clicker_preset_path,
            export_clicker_preset_path,
            write_text_file,
            read_text_file,
            load_journal_log_cmd,
            clear_journal_log_cmd,
            load_preset_macro,
            start_record,
            pause_record,
            resume_record,
            stop_record,
            get_record_state,
            get_record_actions,
            emergency_stop,
            get_hotkey_bindings,
            set_hotkey_bindings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
