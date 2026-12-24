//! Caster core engine library.
//!
//! React must never own timing, hooks, input injection, or critical run state.
//! This crate holds those contracts; the Tauri shell only asks and observes.

pub mod actions;
pub mod app_state;
pub mod cancel;
pub mod clicker;
pub mod click_loop;
pub mod clicker_capture;
pub mod clicker_presets;
pub mod condition_probe;
pub mod convert;
pub mod migrate_clickers;
pub mod env;
pub mod event_bus;
pub mod event_sync;
pub mod hotkeys;
pub mod input;
pub mod json_path;
pub mod library_backup;
pub mod library_revisions;
pub mod pack_backup;
pub mod profile_backup;
pub mod library_index;
pub mod macro_catalog;
pub mod macro_library;
pub mod macro_vm;
pub mod metrics;
pub mod pause;
pub mod picker;
pub mod quick_access;
pub mod record;
pub mod scheduler;
pub mod schema;
pub mod screen_match;
pub mod ocr_ops;
pub mod ahk_export;
pub mod ahk_import;
pub mod uia_ops;
pub mod window_ops;
pub mod settings;
pub mod state;
pub mod stop_zones;
pub mod zone_native_overlay;

pub use actions::{
    ActionContext, ActionError, ActionHandler, ActionRegistry, LogHandler, NoopHandler,
};
pub use app_state::{AppState, MacroDebugLaunch};
pub use cancel::CancellationToken;
pub use clicker::{
    rate_to_per_second, ClickKind, ClickMode, ClickPoint, ClickTarget, ClickZoneOrder, ClickerConfig,
    ClickerError, ClickerSession, DutyMode, InputKind, LimitMode, RateUnit, TimingMode, CPS_SOFT_CAP,
};
pub use clicker_capture::{CaptureBuffer, ClickPointCapture, PixelColorCapture, PixelSample};
pub use clicker_presets::{
    delete_preset, duplicate_preset, export_preset_to_path, import_preset_from_path,
    list_preset_summaries, list_presets, load_preset, rename_preset, save_preset,
    save_preset_with_trigger, ClickerPreset, ClickerPresetSummary, PresetError,
};
pub use convert::{
    convert_library_item, ConvertError, ConvertMode, ConvertReport, ConvertResult,
};
pub use migrate_clickers::{
    migrate_clickers_to_macros, MigrateClickersReport, MigrateError,
};
pub use library_backup::{export_library_zip, import_library_zip, LibraryBackupError};
pub use library_revisions::{
    list_revisions, read_current, read_revision, restore_revision, snapshot_before_save,
    RevisionError, RevisionMeta,
};
pub use pack_backup::{
    export_pack_zip, import_pack_zip, peek_pack_zip, PackBackupError, PackManifest,
    PackZipImportResult, PackZipPeek,
};
pub use profile_backup::{
    export_profile_zip, import_profile_zip, peek_profile_zip, ProfileBackupError,
    ProfileZipImportResult, ProfileZipManifest, ProfileZipPeek,
};
pub use library_index::{
    assert_not_locked, create_library_folder, delete_library_folder, enrich_macro_summaries,
    get_library_index, is_locked, list_library_items, list_library_items_from_index, load_index,
    move_library_item, prepare_library_index, remove_library_entry,
    rename_library_entry_key,
    rename_library_folder, reorder_library_folders, set_library_folder_linked_exe,
    set_library_folder_parent, set_library_item_enabled, set_library_item_icon,
    set_library_item_locked, apply_linked_exe_profiles,
    LibraryFolder, LibraryIndex, LibraryIndexDto, LibraryIndexError, LibraryItemDto, LibraryKind,
    ListLibraryQuery,
};
pub use env::MacroEnv;
pub use event_bus::{EngineEvent, EventBus, LogLevel, PixelFeedbackKind, ZoneFeedbackKind};
pub use hotkeys::{default_bindings, HotkeyBindings, HotkeyCallbacks, HotkeyHook};
pub use input::{
    default_injector, list_visible_process_exe_entries, list_visible_process_exes, virtual_screen_geom,
    InputError, MouseButton, MouseInjector, Point, ProcessExeEntry, RecordingInjector,
};
#[cfg(windows)]
pub use input::SendInputInjector;
pub use macro_library::{
    create_macro, delete_macro, duplicate_macro, export_macro_to_path, import_macro_from_path,
    list_macro_summaries, list_macros, load_macro, rename_macro, save_macro, save_macro_checked,
    MacroLibraryError, MacroSummary,
};
pub use macro_vm::MacroVm;
pub use metrics::{ClickerMetrics, MetricsCollector};
pub use pause::PauseGate;
pub use picker::{
    draw_zone_rect, pick_after_delay, pick_now, pick_on_click, DrawnRect, PickedPoint, PickerError,
};
pub use quick_access::{
    finalize_recent, load_quick_access, prune_orphans, push_recent, save_quick_access, set_favorite,
    Favorites, QuickAccess, QuickAccessError, QuickKind, RecentEntry, RecentRunStatus, MAX_RECENT,
};
pub use record::{postprocess_actions, RecordOptions, RecordPostProcess, RecordSession};
pub use screen_match::{capture_screen_region_png, capture_template_png_at, ScreenMatchError};
pub use ocr_ops::{ocr_screen_region, OcrError};
pub use ahk_export::{export_ahk_document, export_ahk_to_path, AhkExportResult, AhkExportWarning};
pub use ahk_import::{
    import_ahk_from_path, import_ahk_source, AhkImportError, AhkImportResult, AhkImportWarning,
};
pub use uia_ops::{
    invoke_control, list_window_controls, set_control_value, uia_element_from_point,
    UiaElementInfo, WindowControlInfo,
};
pub use schema::{
    macro_to_json, macro_to_json_pretty, parse_macro_json, ActionNode, CompareOp, Condition, HttpHeader, KeyMods,
    MacroDocument, MacroProcessFilterMode, MacroValue, Operand, SchemaError, Trigger,
    SCHEMA_VERSION_CURRENT,
    SCHEMA_VERSION_V1, SCHEMA_VERSION_V4, SCHEMA_VERSION_V5, SCHEMA_VERSION_V10, SCHEMA_VERSION_V11,
};
pub use settings::{
    clamp_overlay_opacity, load_settings, normalize_app_settings, save_settings, settings_path,
    AccentTheme, AccueilFilter, AccueilPrefs, AccueilSortBy, AccueilSortDir, AppearancePrefs,
    AppSettings, AutomationPrefs, ConfirmationsPrefs, ProcessFilter,
    ProcessFilterMode, ProcessFilterPreset, SettingsError, ShellPrefs, StartupView,
    ThemeMode, UiDensity, UiLocale, WindowBounds,
};
pub use state::{EngineError, EngineState, StateTransitionError};
pub use stop_zones::{
    overlay_bands, overlay_markers_fixed, overlay_markers_points, ClickSampleMode, OverlayBand,
    OverlayMarker, ScreenCorner, ScreenEdge, ScreenGeom, ScreenGeomDto, StopZone, ZoneAction,
    ZoneKind,
};
pub use zone_native_overlay::NativeZoneOverlay;
