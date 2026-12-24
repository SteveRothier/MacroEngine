use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use crate::cancel::CancellationToken;
use crate::clicker::{ClickMode, ClickPoint, ClickerConfig, ClickerSession};
use crate::clicker_capture::{ClickPointCapture, PixelColorCapture, PixelSample};
use crate::event_bus::{EngineEvent, EventBus, LogLevel, ZoneFeedbackKind};
use crate::hotkeys::{
    default_bindings, update_live_bindings, update_live_clicker_mouse_triggers,
    update_live_clicker_triggers, update_live_macro_mouse_triggers, update_live_macro_triggers,
    HotkeyBindings, HotkeyCallbacks, HotkeyHook, MouseTriggerBinding, TriggerBinding,
};
use crate::input::{default_injector, foreground_window_title, local_clock, MouseInjector};
use crate::macro_vm::MacroVm;
use crate::metrics::{ClickerMetrics, MetricsCollector};
use crate::pause::PauseGate;
use crate::record::{postprocess_actions, RecordOptions, RecordSession};
use crate::schema::{
    ActionNode, ExeMatchMode, MacroDocument, Trigger, SCHEMA_VERSION_CURRENT,
};
use crate::settings::{normalize_exe_name, ProcessFilter};
use crate::state::{EngineState, StateTransitionError};
use crate::stop_zones::{zone_hit, ScreenGeom, ZoneAction};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ActiveKind {
    None,
    Clicker,
    Macro,
    Record,
}

/// Jobs from the LL keyboard hook — processed by a single worker thread.
#[derive(Debug)]
enum HotkeyCmd {
    Emergency,
    ActionDown,
    ActionUp,
    ToggleMacro,
    ToggleClickerPause,
    NamedMacro(String),
    NamedClicker(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ContextTarget {
    Macro,
    Clicker,
}

#[derive(Debug, Clone)]
enum ContextTrigger {
    Schedule {
        target: ContextTarget,
        name: String,
        hour: u8,
        minute: u8,
        weekdays: Option<u8>,
    },
    ForegroundProcess {
        target: ContextTarget,
        name: String,
        exe: String,
        match_mode: ExeMatchMode,
    },
    WindowTitle {
        target: ContextTarget,
        name: String,
        pattern: String,
        match_mode: ExeMatchMode,
        exe: Option<String>,
    },
    FileWatch {
        target: ContextTarget,
        name: String,
        path: String,
        mode: String,
    },
    Clipboard {
        target: ContextTarget,
        name: String,
        contains: Option<String>,
    },
    Idle {
        target: ContextTarget,
        name: String,
        idle_ms: u64,
    },
    Pixel {
        target: ContextTarget,
        name: String,
        x: i32,
        y: i32,
        color: String,
        tolerance: u8,
    },
    ProcessClose {
        target: ContextTarget,
        name: String,
        exe: String,
        match_mode: ExeMatchMode,
    },
    Image {
        target: ContextTarget,
        name: String,
        path: String,
        threshold: u8,
    },
    InternalEvent {
        target: ContextTarget,
        name: String,
        event: String,
    },
}

/// Thread-safe handle to engine run state + cancellation + workers.
#[derive(Clone)]
pub struct AppState {
    inner: Arc<Mutex<AppStateInner>>,
    cancel: CancellationToken,
    pause: PauseGate,
    bus: Arc<EventBus>,
    metrics: MetricsCollector,
    injector: Arc<dyn MouseInjector>,
    config: Arc<Mutex<ClickerConfig>>,
    loaded_macro: Arc<Mutex<Option<Arc<MacroDocument>>>>,
    active: Arc<Mutex<ActiveKind>>,
    worker: Arc<Mutex<Option<JoinHandle<()>>>>,
    /// Serializes start/stop so concurrent hotkey + UI calls share one join.
    lifecycle: Arc<Mutex<()>>,
    /// Single-worker queue for hotkey side-effects (avoids LL hook timeout + thread storms).
    hotkey_tx: Arc<Mutex<Option<Sender<HotkeyCmd>>>>,
    hotkey_stop: Arc<AtomicBool>,
    hotkey_thread: Arc<Mutex<Option<JoinHandle<()>>>>,
    bindings: Arc<Mutex<HotkeyBindings>>,
    record_stop: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    record_thread: Arc<Mutex<Option<JoinHandle<Vec<ActionNode>>>>>,
    /// When true, `stop_record` replaces `doc.actions` instead of appending.
    record_replace: Arc<AtomicBool>,
    /// Last start_record options (used for postprocess on stop).
    record_options: Arc<Mutex<RecordOptions>>,
    /// Config dir for macro library (set from Tauri setup).
    macros_config_dir: Arc<Mutex<Option<std::path::PathBuf>>>,
    /// Last loaded / saved clicker preset name (for Accueil récents).
    active_clicker_preset: Arc<Mutex<Option<String>>>,
    /// Clicker handoff after the current macro worker finishes (clicker.start / click.loop).
    pending_clicker_after_macro: Arc<Mutex<Option<crate::macro_vm::ClickerHandoff>>>,
    /// Live chord → macro name for per-macro triggers.
    macro_triggers: Arc<Mutex<std::collections::HashMap<TriggerBinding, String>>>,
    /// Live chord → clicker preset name for per-preset triggers.
    clicker_triggers: Arc<Mutex<std::collections::HashMap<TriggerBinding, String>>>,
    /// Live mouse button → macro name.
    macro_mouse_triggers: Arc<Mutex<std::collections::HashMap<MouseTriggerBinding, String>>>,
    /// Live mouse button → clicker preset name.
    clicker_mouse_triggers: Arc<Mutex<std::collections::HashMap<MouseTriggerBinding, String>>>,
    /// Schedule / FG / window-title triggers (macros, clickers).
    context_triggers: Arc<Mutex<Vec<ContextTrigger>>>,
    /// Optional UI teardown (e.g. hide fullscreen picker) on stop/emergency.
    ui_release: Arc<Mutex<Option<Arc<dyn Fn() + Send + Sync>>>>,
    /// Optional Start-zone cold-start config (tray last-preset parity).
    start_zone_config: Arc<Mutex<Option<Arc<dyn Fn() -> ClickerConfig + Send + Sync>>>>,
    /// True while the screen picker is actively capturing the cursor.
    picking: Arc<AtomicBool>,
    /// Selected physical display for zones / picker / HUD (not virtual desktop).
    display_id: Arc<Mutex<Option<String>>>,
    zone_screen: Arc<Mutex<ScreenGeom>>,
    process_filter: Arc<Mutex<ProcessFilter>>,
    /// Active « capturer des points » session for the clicker editor.
    point_capture: Arc<Mutex<Option<Arc<ClickPointCapture>>>>,
    /// Active one-shot « pick couleur » session for clicker limits.
    pixel_capture: Arc<Mutex<Option<Arc<PixelColorCapture>>>>,
    /// VM of the currently running macro (debugger step / until / group).
    active_vm: Arc<Mutex<Option<Arc<MacroVm>>>>,
    pending_debug: Arc<Mutex<MacroDebugLaunch>>,
    /// Seed vars injected at the next macro start (profile initialVars).
    pending_macro_seed: Arc<Mutex<Vec<(String, crate::schema::MacroValue)>>>,
    confirm_sensitive_actions: Arc<AtomicBool>,
    sensitive_bypass: Arc<AtomicBool>,
}

#[derive(Debug, Clone, Default)]
pub struct MacroDebugLaunch {
    pub step: bool,
    pub until: Option<Vec<usize>>,
    pub group: Option<Vec<usize>>,
}

struct AppStateInner {
    state: EngineState,
}

impl AppState {
    pub fn new() -> Self {
        let injector = default_injector().unwrap_or_else(|_| {
            Arc::new(crate::input::RecordingInjector::new())
        });
        Self::with_injector(injector)
    }

    pub fn with_injector(injector: Arc<dyn MouseInjector>) -> Self {
        let (tx, rx) = mpsc::channel::<HotkeyCmd>();
        let state = Self {
            inner: Arc::new(Mutex::new(AppStateInner {
                state: EngineState::Idle,
            })),
            cancel: CancellationToken::new(),
            pause: PauseGate::new(),
            bus: Arc::new(EventBus::new()),
            metrics: MetricsCollector::new(),
            injector,
            config: Arc::new(Mutex::new(ClickerConfig::default())),
            loaded_macro: Arc::new(Mutex::new(None)), // Option<Arc<MacroDocument>>
            active: Arc::new(Mutex::new(ActiveKind::None)),
            worker: Arc::new(Mutex::new(None)),
            lifecycle: Arc::new(Mutex::new(())),
            hotkey_tx: Arc::new(Mutex::new(Some(tx))),
            hotkey_stop: Arc::new(AtomicBool::new(false)),
            hotkey_thread: Arc::new(Mutex::new(None)),
            bindings: Arc::new(Mutex::new(default_bindings())),
            record_stop: Arc::new(Mutex::new(None)),
            record_thread: Arc::new(Mutex::new(None)),
            record_replace: Arc::new(AtomicBool::new(false)),
            record_options: Arc::new(Mutex::new(RecordOptions::default())),
            macros_config_dir: Arc::new(Mutex::new(None)),
            active_clicker_preset: Arc::new(Mutex::new(None)),
            pending_clicker_after_macro: Arc::new(Mutex::new(None)),
            macro_triggers: Arc::new(Mutex::new(std::collections::HashMap::new())),
            clicker_triggers: Arc::new(Mutex::new(std::collections::HashMap::new())),
            macro_mouse_triggers: Arc::new(Mutex::new(std::collections::HashMap::new())),
            clicker_mouse_triggers: Arc::new(Mutex::new(std::collections::HashMap::new())),
            context_triggers: Arc::new(Mutex::new(Vec::new())),
            ui_release: Arc::new(Mutex::new(None)),
            start_zone_config: Arc::new(Mutex::new(None)),
            picking: Arc::new(AtomicBool::new(false)),
            display_id: Arc::new(Mutex::new(None)),
            zone_screen: Arc::new(Mutex::new(ScreenGeom::from_size(1920, 1080))),
            process_filter: Arc::new(Mutex::new(ProcessFilter::default())),
            point_capture: Arc::new(Mutex::new(None)),
            pixel_capture: Arc::new(Mutex::new(None)),
            active_vm: Arc::new(Mutex::new(None)),
            pending_debug: Arc::new(Mutex::new(MacroDebugLaunch::default())),
            pending_macro_seed: Arc::new(Mutex::new(Vec::new())),
            confirm_sensitive_actions: Arc::new(AtomicBool::new(false)),
            sensitive_bypass: Arc::new(AtomicBool::new(false)),
        };
        let worker = state.clone();
        let _ = std::thread::Builder::new()
            .name("hotkey-worker".into())
            .spawn(move || {
                while let Ok(cmd) = rx.recv() {
                    worker.dispatch_hotkey(cmd);
                }
            });
        // Idle arm: entering a Start safety zone launches the clicker (edge-triggered).
        let arm = state.clone();
        let _ = std::thread::Builder::new()
            .name("start-zone-arm".into())
            .spawn(move || arm.run_start_zone_arm_loop());
        let ctx = state.clone();
        let _ = std::thread::Builder::new()
            .name("context-triggers".into())
            .spawn(move || ctx.run_context_trigger_loop());
        state
    }

    /// True when the cursor sits on a safety zone whose action is Start.
    fn cursor_in_start_zone(&self) -> bool {
        let cfg = self.clicker_config();
        if !cfg
            .stop_zones
            .iter()
            .any(|z| z.is_safety() && z.action() == ZoneAction::Start)
        {
            return false;
        }
        let Ok(pos) = self.injector.cursor_position() else {
            return false;
        };
        let geom = self.zone_screen();
        zone_hit(&cfg.stop_zones, pos, geom) == Some(ZoneAction::Start)
    }

    /// Polls the cursor while Idle; a rising edge into a Start zone starts the
    /// clicker with the Start-zone config resolver (tray last-preset when set).
    /// While non-Idle, tracks occupancy so a session that ends with the cursor
    /// still in Start does not auto-relaunch.
    fn run_start_zone_arm_loop(&self) {
        let mut was_in_start = false;
        let mut seeded = false;
        loop {
            std::thread::sleep(Duration::from_millis(15));
            if self.is_picking() {
                was_in_start = self.cursor_in_start_zone();
                seeded = true;
                continue;
            }
            let state = self.state();
            if state != EngineState::Idle {
                was_in_start = self.cursor_in_start_zone();
                seeded = true;
                continue;
            }
            if *self.active.lock().expect("active lock") != ActiveKind::None {
                continue;
            }
            let in_start = self.cursor_in_start_zone();
            if !seeded {
                was_in_start = in_start;
                seeded = true;
                continue;
            }
            if in_start && !was_in_start {
                let cfg = self.resolve_start_zone_config();
                self.bus.publish(EngineEvent::Log {
                    level: LogLevel::Info,
                    message: "Zone Start — session démarrée".into(),
                });
                self.bus.publish(EngineEvent::ZoneFeedback {
                    kind: ZoneFeedbackKind::StartLaunch,
                });
                if let Err(e) = self.start_clicker(cfg) {
                    self.bus.publish(EngineEvent::Log {
                        level: LogLevel::Warn,
                        message: format!("Zone Start — échec du démarrage : {e}"),
                    });
                }
            }
            was_in_start = in_start;
        }
    }

    pub fn set_start_zone_config_resolver(
        &self,
        cb: Arc<dyn Fn() -> ClickerConfig + Send + Sync>,
    ) {
        *self.start_zone_config.lock().expect("start_zone_config") = Some(cb);
    }

    fn resolve_start_zone_config(&self) -> ClickerConfig {
        if let Some(cb) = self
            .start_zone_config
            .lock()
            .expect("start_zone_config")
            .clone()
        {
            return cb();
        }
        self.clicker_config()
    }

    pub fn state(&self) -> EngineState {
        self.inner.lock().expect("app state lock").state
    }

    /// Register a callback invoked on stop/emergency (hide picker, etc.).
    pub fn set_ui_release(&self, cb: Arc<dyn Fn() + Send + Sync>) {
        *self.ui_release.lock().expect("ui_release") = Some(cb);
    }

    pub fn release_ui(&self) {
        if let Some(cb) = self.ui_release.lock().expect("ui_release").clone() {
            cb();
        }
    }

    pub fn set_picking(&self, active: bool) {
        self.picking.store(active, Ordering::SeqCst);
    }

    pub fn is_picking(&self) -> bool {
        self.picking.load(Ordering::SeqCst)
    }

    pub fn display_id(&self) -> Option<String> {
        self.display_id.lock().expect("display_id").clone()
    }

    pub fn set_display_id(&self, id: Option<String>) {
        *self.display_id.lock().expect("display_id") = id;
    }

    pub fn zone_screen(&self) -> ScreenGeom {
        *self.zone_screen.lock().expect("zone_screen")
    }

    pub fn set_zone_screen(&self, geom: ScreenGeom) {
        *self.zone_screen.lock().expect("zone_screen") = geom;
    }

    pub fn zone_screen_handle(&self) -> Arc<Mutex<ScreenGeom>> {
        Arc::clone(&self.zone_screen)
    }

    pub fn process_filter(&self) -> ProcessFilter {
        self.process_filter.lock().expect("process_filter").clone()
    }

    pub fn set_process_filter(&self, filter: ProcessFilter) {
        *self.process_filter.lock().expect("process_filter") = filter;
    }

    pub fn process_filter_handle(&self) -> Arc<Mutex<ProcessFilter>> {
        Arc::clone(&self.process_filter)
    }

    pub fn cancellation(&self) -> &CancellationToken {
        &self.cancel
    }

    pub fn pause_gate(&self) -> &PauseGate {
        &self.pause
    }

    pub fn event_bus(&self) -> &EventBus {
        &self.bus
    }

    pub fn metrics(&self) -> ClickerMetrics {
        self.metrics.snapshot()
    }

    pub fn clicker_config(&self) -> ClickerConfig {
        self.config.lock().expect("config lock").clone()
    }

    pub fn set_clicker_config(&self, config: ClickerConfig) {
        *self.config.lock().expect("config lock") = config;
    }

    pub fn loaded_macro_arc(&self) -> Option<Arc<MacroDocument>> {
        self.loaded_macro
            .lock()
            .expect("macro lock")
            .as_ref()
            .map(Arc::clone)
    }

    pub fn loaded_macro(&self) -> Option<MacroDocument> {
        self.loaded_macro_arc().map(|d| (*d).clone())
    }

    pub fn set_macro(&self, doc: MacroDocument) {
        *self.loaded_macro.lock().expect("macro lock") = Some(Arc::new(doc));
    }

    pub fn clear_macro(&self) {
        *self.loaded_macro.lock().expect("macro lock") = None;
    }

    pub fn hotkey_bindings(&self) -> HotkeyBindings {
        *self.bindings.lock().expect("bindings lock")
    }

    pub fn set_hotkey_bindings(&self, bindings: HotkeyBindings) {
        *self.bindings.lock().expect("bindings lock") = bindings;
        update_live_bindings(bindings);
    }

    pub fn is_recording(&self) -> bool {
        *self.active.lock().expect("active lock") == ActiveKind::Record
    }

    /// Live session for Accueil / dock (`clicker` | `macro` | `record`).
    pub fn session_kind_and_name(&self) -> (Option<&'static str>, Option<String>) {
        let kind = *self.active.lock().expect("active lock");
        match kind {
            ActiveKind::None => (None, None),
            ActiveKind::Clicker => (Some("clicker"), self.active_clicker_preset()),
            ActiveKind::Macro => (
                Some("macro"),
                self.loaded_macro().map(|d| d.name),
            ),
                        ActiveKind::Record => (
                Some("record"),
                self.loaded_macro().map(|d| d.name),
            ),
        }
    }

    fn session_label(&self) -> Option<String> {
        match self.session_kind_and_name() {
            (Some("clicker"), Some(name)) => Some(format!("Clicker « {name} »")),
            (Some("clicker"), None) => Some("Clicker".into()),
            (Some("macro"), Some(name)) => Some(format!("Macro « {name} »")),
            (Some("macro"), None) => Some("Macro".into()),
                        (Some("record"), Some(name)) => Some(format!("Enregistrement « {name} »")),
            (Some("record"), None) => Some("Enregistrement".into()),
            _ => None,
        }
    }

    fn log_stop(&self, reason: &str) {
        let message = match self.session_label() {
            Some(label) => format!("{reason} · {label}"),
            None => reason.to_string(),
        };
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Warn,
            message,
        });
    }

    pub fn request_cancel(&self) {
        self.pause.resume();
        self.cancel.cancel();
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: "Annulation demandée".into(),
        });
    }

    pub fn transition_to(&self, to: EngineState) -> Result<EngineState, StateTransitionError> {
        let mut guard = self.inner.lock().expect("app state lock");
        let from = guard.state;
        let next = from.transition(to)?;
        guard.state = next;
        drop(guard);
        self.bus.publish(EngineEvent::StateChanged { from, to: next });
        Ok(next)
    }

    pub fn begin_run(&self) -> Result<EngineState, StateTransitionError> {
        self.cancel.reset();
        self.pause.reset();
        self.transition_to(EngineState::Running)
    }

    fn ensure_idle_ready(&self) -> Result<(), String> {
        if self.is_recording() {
            return Err("record is active".into());
        }
        // If a previous async stop is finishing, wait briefly outside long critical work.
        self.wait_while_stopping(Duration::from_millis(1000));
        match self.state() {
            EngineState::Running | EngineState::Paused => {
                Err("engine already active".into())
            }
            EngineState::Error | EngineState::Stopping => {
                // Join any leftover handle (async stop may already have taken it).
                self.join_worker();
                *self.active.lock().expect("active lock") = ActiveKind::None;
                if self.state() != EngineState::Idle {
                    self.transition_to(EngineState::Idle)
                        .map_err(|e| e.to_string())?;
                }
                Ok(())
            }
            EngineState::Idle => {
                self.join_worker();
                *self.active.lock().expect("active lock") = ActiveKind::None;
                Ok(())
            }
        }
    }

    fn wait_while_stopping(&self, budget: Duration) {
        let start = std::time::Instant::now();
        while self.state() == EngineState::Stopping && start.elapsed() < budget {
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn join_worker(&self) {
        if let Some(handle) = self.worker.lock().expect("worker lock").take() {
            let _ = handle.join();
        }
    }

    /// Cancel run and take the worker handle. Caller joins outside `lifecycle`.
    fn stop_engine_begin_locked(&self) -> Option<JoinHandle<()>> {
        self.release_ui();
        if matches!(self.state(), EngineState::Running | EngineState::Paused) {
            let _ = self.transition_to(EngineState::Stopping);
        }
        self.request_cancel();
        self.worker.lock().expect("worker lock").take()
    }

    fn stop_engine_finish_locked(&self) {
        *self.active.lock().expect("active lock") = ActiveKind::None;
        if self.state() == EngineState::Stopping {
            let _ = self.transition_to(EngineState::Idle);
        }
    }

    /// Join worker off the lifecycle lock so concurrent start/stop are not stuck.
    fn detach_or_join_worker(&self, handle: Option<JoinHandle<()>>, block: bool) {
        match handle {
            Some(h) if block => {
                let _ = h.join();
                let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                self.stop_engine_finish_locked();
            }
            Some(h) => {
                let app = self.clone();
                let _ = std::thread::Builder::new()
                    .name("engine-join".into())
                    .spawn(move || {
                        let _ = h.join();
                        let _lifecycle = app.lifecycle.lock().expect("lifecycle");
                        app.stop_engine_finish_locked();
                    });
            }
            None => {
                let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                self.stop_engine_finish_locked();
            }
        }
    }

    pub fn start_clicker(&self, config: ClickerConfig) -> Result<EngineState, String> {
        self.wait_while_stopping(Duration::from_millis(1000));
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        self.start_clicker_inner(config)
    }

    fn start_clicker_inner(&self, config: ClickerConfig) -> Result<EngineState, String> {
        self.ensure_idle_ready()?;
        if config.cps <= 0.0 || !config.cps.is_finite() {
            return Err(format!("invalid CPS: {}", config.cps));
        }
        self.set_clicker_config(config.clone());
        *self.active.lock().expect("active lock") = ActiveKind::Clicker;
        if let Err(e) = self.begin_run() {
            *self.active.lock().expect("active lock") = ActiveKind::None;
            return Err(e.to_string());
        }
        let clicker_label = self
            .active_clicker_preset()
            .unwrap_or_else(|| "Config actuelle".into());
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: format!("Clicker « {clicker_label} » démarré"),
        });

        let cancel = self.cancel.clone();
        let pause = self.pause.clone();
        let injector = Arc::clone(&self.injector);
        let metrics = self.metrics.clone();
        let bus = Arc::clone(&self.bus);
        let zone_screen = self.zone_screen_handle();
        // inherit → global handle (live edits apply), off → none, local → preset snapshot.
        let process_filter =
            config.effective_process_filter(Some(self.process_filter_handle()));
        let app = self.clone();
        let on_complete = config.on_complete_macro.clone();
        let natural_complete = Arc::new(AtomicBool::new(false));
        let natural_flag = Arc::clone(&natural_complete);

        let handle = std::thread::spawn(move || {
            let started = Instant::now();
            let _ = ClickerSession::run_with_zone_screen(
                &config,
                &cancel,
                injector.as_ref(),
                &metrics,
                Some(&bus),
                Some(zone_screen),
                process_filter,
                Some(&pause),
                Some(natural_flag.as_ref()),
            );
            let natural = natural_complete.load(Ordering::SeqCst);
            let cancelled = cancel.is_cancelled();
            let status = if natural {
                crate::quick_access::RecentRunStatus::Ok
            } else if cancelled {
                crate::quick_access::RecentRunStatus::Cancelled
            } else {
                crate::quick_access::RecentRunStatus::Error
            };
            app.finalize_recent_clicker(
                status,
                started.elapsed().as_millis() as u64,
            );
            let _ = app.finish_run();
            if natural {
                if let Some(name) = on_complete.filter(|s| !s.trim().is_empty()) {
                    app.chain_macro_after_clicker(&name);
                }
            }
        });
        *self.worker.lock().expect("worker lock") = Some(handle);
        self.note_recent_clicker();
        Ok(self.state())
    }

    pub fn start_macro(&self) -> Result<EngineState, String> {
        self.start_macro_from("Jouer")
    }

    pub fn start_macro_from(&self, source: &str) -> Result<EngineState, String> {
        self.wait_while_stopping(Duration::from_millis(1000));
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        self.start_macro_inner(source, None, false)
    }

    pub fn start_macro_from_path(
        &self,
        source: &str,
        from_path: Vec<usize>,
    ) -> Result<EngineState, String> {
        self.wait_while_stopping(Duration::from_millis(1000));
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        self.start_macro_inner(source, Some(from_path), false)
    }

    fn start_macro_inner(
        &self,
        via: &str,
        from_path: Option<Vec<usize>>,
        dry_run: bool,
    ) -> Result<EngineState, String> {
        self.ensure_idle_ready()?;
        let doc = self
            .loaded_macro_arc()
            .ok_or_else(|| "no macro loaded".to_string())?;
        if doc.actions.is_empty() {
            return Err("macro has no actions".into());
        }
        if !dry_run
            && self.confirm_sensitive_actions.load(Ordering::SeqCst)
            && actions_have_sensitive(&doc.actions)
            && !self.sensitive_bypass.swap(false, Ordering::SeqCst)
        {
            self.bus.publish(EngineEvent::NeedSensitiveConfirm {
                name: doc.name.clone(),
            });
            return Err("confirmSensitiveRequired".into());
        }
        let start_line = if dry_run {
            format!("Dry-run « {} » · aucune injection", doc.name)
        } else if via == "Jouer" {
            format!("Macro \"{}\" par Jouer", doc.name)
        } else {
            format!("Macro \"{}\" par le raccourci \"{}\"", doc.name, via)
        };
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: start_line,
        });
        self.begin_run().map_err(|e| e.to_string())?;
        *self.active.lock().expect("active lock") = ActiveKind::Macro;

        let cancel = self.cancel.clone();
        let pause = self.pause.clone();
        let injector: Arc<dyn MouseInjector> = if dry_run {
            Arc::new(crate::input::RecordingInjector::new())
        } else {
            Arc::clone(&self.injector)
        };
        let bus = Arc::clone(&self.bus);
        let process_filter = self.process_filter_handle();
        let app = self.clone();
        let macro_name = doc.name.clone();
        let recent_name = macro_name.clone();

        *self
            .pending_clicker_after_macro
            .lock()
            .expect("pending clicker") = None;
        let pending = Arc::clone(&self.pending_clicker_after_macro);
        let cancel_for_cb = cancel.clone();
        let start_clicker: crate::macro_vm::StartClickerCallback =
            Arc::new(move |handoff: crate::macro_vm::ClickerHandoff| {
                *pending.lock().expect("pending clicker") = Some(handoff);
                cancel_for_cb.cancel();
                Ok(())
            });

        let debug = self
            .pending_debug
            .lock()
            .expect("pending debug")
            .clone();
        *self.pending_debug.lock().expect("pending debug") = MacroDebugLaunch::default();
        let vm = Arc::new(MacroVm::with_injector_and_clicker(
            injector,
            Some(start_clicker),
        ));
        if debug.step {
            vm.set_step_mode(true);
        }
        if let Some(path) = debug.until.clone() {
            vm.set_stop_after(Some(path));
        }
        if let Some(path) = debug.group.clone() {
            vm.set_group_only(Some(path));
        }
        vm.set_dry_run(dry_run);
        if let Ok(seed) = self.pending_macro_seed.lock() {
            vm.set_seed_vars(seed.clone());
        }
        *self.active_vm.lock().expect("active vm") = Some(Arc::clone(&vm));

        let handle = std::thread::spawn(move || {
            let started = Instant::now();
            let from = from_path.as_deref();
            let result = vm.run_from_path(
                &doc,
                &cancel,
                &pause,
                &bus,
                Some(process_filter),
                from,
            );
            let handoff = app
                .pending_clicker_after_macro
                .lock()
                .expect("pending clicker")
                .take();
            let status = match (&result, &handoff) {
                (_, Some(_)) => {
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Info,
                        message: format!(
                            "Fin « {} » · enchaînement clicker",
                            macro_name
                        ),
                    });
                    crate::quick_access::RecentRunStatus::Ok
                }
                (Ok(trace), None) => {
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Info,
                        message: format!(
                            "Fin « {} » · {} étapes",
                            macro_name,
                            trace.len()
                        ),
                    });
                    crate::quick_access::RecentRunStatus::Ok
                }
                (Err(e), None) => {
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Warn,
                        message: format!("Arrêt « {macro_name} » · {e}"),
                    });
                    if cancel.is_cancelled() {
                        crate::quick_access::RecentRunStatus::Cancelled
                    } else {
                        crate::quick_access::RecentRunStatus::Error
                    }
                }
            };
            app.finalize_recent_macro(
                &macro_name,
                status,
                started.elapsed().as_millis() as u64,
            );
            *app.active_vm.lock().expect("active vm") = None;
            let _ = app.finish_run();
            if let Some(h) = handoff {
                match h {
                    crate::macro_vm::ClickerHandoff::Preset(preset_id) => {
                        app.chain_clicker_after_macro(&preset_id);
                    }
                    crate::macro_vm::ClickerHandoff::Config(cfg) => {
                        app.chain_clicker_config_after_macro(cfg);
                    }
                }
            }
        });
        *self.worker.lock().expect("worker lock") = Some(handle);
        self.note_recent_macro(&recent_name);
        Ok(self.state())
    }

    fn finish_run(&self) -> Result<(), StateTransitionError> {
        *self.active.lock().expect("active lock") = ActiveKind::None;
        match self.state() {
            EngineState::Running | EngineState::Paused => {
                self.transition_to(EngineState::Stopping)?;
                self.transition_to(EngineState::Idle)?;
            }
            EngineState::Stopping => {
                self.transition_to(EngineState::Idle)?;
            }
            _ => {}
        }
        Ok(())
    }

    /// Soft stop for clicker or macro (returns quickly; join runs off-lock).
    pub fn stop_engine(&self) -> EngineState {
        let state = self.state();
        if !matches!(state, EngineState::Running | EngineState::Paused) {
            // Already idle: do not spam cancel logs / join a finished worker.
            if state == EngineState::Stopping {
                let handle = {
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.worker.lock().expect("worker lock").take()
                };
                self.detach_or_join_worker(handle, true);
            }
            return self.state();
        }
        self.log_stop("Arrêt demandé");
        let handle = {
            let _lifecycle = self.lifecycle.lock().expect("lifecycle");
            self.stop_engine_begin_locked()
        };
        // Block briefly so unit tests / callers see Idle soon, but never hold lifecycle.
        self.detach_or_join_worker(handle, true);
        self.state()
    }

    /// Alias kept for clicker IPC compatibility.
    pub fn stop_clicker(&self) -> EngineState {
        self.stop_engine()
    }

    pub fn pause_macro(&self) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") != ActiveKind::Macro {
            return Err("no macro running".into());
        }
        if self.state() != EngineState::Running {
            return Err("macro not running".into());
        }
        self.pause.pause();
        self.transition_to(EngineState::Paused)
            .map_err(|e| e.to_string())
    }

    pub fn resume_macro(&self) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") != ActiveKind::Macro {
            return Err("no macro paused".into());
        }
        if self.state() != EngineState::Paused {
            return Err("macro not paused".into());
        }
        if let Some(vm) = self.active_vm.lock().expect("active vm").clone() {
            vm.set_step_mode(false);
        }
        self.pause.resume();
        self.transition_to(EngineState::Running)
            .map_err(|e| e.to_string())
    }

    pub fn set_macro_debug_launch(&self, opts: MacroDebugLaunch) {
        *self.pending_debug.lock().expect("pending debug") = opts;
    }

    pub fn set_macro_seed(&self, seed: Vec<(String, crate::schema::MacroValue)>) {
        *self.pending_macro_seed.lock().expect("seed") = seed;
    }

    pub fn set_confirm_sensitive_actions(&self, on: bool) {
        self.confirm_sensitive_actions.store(on, Ordering::SeqCst);
    }

    pub fn confirm_sensitive_once(&self) {
        self.sensitive_bypass.store(true, Ordering::SeqCst);
    }

    pub fn macro_debug_step(&self) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") == ActiveKind::Macro
            && self.state() == EngineState::Paused
        {
            if let Some(vm) = self.active_vm.lock().expect("active vm").clone() {
                vm.set_step_mode(true);
            }
            self.pause.resume();
            return self
                .transition_to(EngineState::Running)
                .map_err(|e| e.to_string());
        }
        Err("macro not paused".into())
    }

    pub fn macro_debug_run_until(&self, path: Vec<usize>) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") == ActiveKind::Macro
            && matches!(self.state(), EngineState::Paused | EngineState::Running)
        {
            if let Some(vm) = self.active_vm.lock().expect("active vm").clone() {
                vm.set_step_mode(false);
                vm.set_stop_after(Some(path));
            }
            if self.state() == EngineState::Paused {
                self.pause.resume();
                return self
                    .transition_to(EngineState::Running)
                    .map_err(|e| e.to_string());
            }
            return Ok(self.state());
        }
        Err("macro not running".into())
    }

    pub fn macro_debug_run_group(&self, path: Vec<usize>) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") == ActiveKind::Macro
            && matches!(self.state(), EngineState::Paused | EngineState::Running)
        {
            if let Some(vm) = self.active_vm.lock().expect("active vm").clone() {
                vm.set_step_mode(false);
                vm.set_group_only(Some(path));
            }
            if self.state() == EngineState::Paused {
                self.pause.resume();
                return self
                    .transition_to(EngineState::Running)
                    .map_err(|e| e.to_string());
            }
            return Ok(self.state());
        }
        Err("macro not running".into())
    }

    pub fn macro_debug_skip_action(&self, id: String) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") == ActiveKind::Macro
            && matches!(self.state(), EngineState::Paused | EngineState::Running)
        {
            if let Some(vm) = self.active_vm.lock().expect("active vm").clone() {
                vm.skip_action_once(id);
            }
            return Ok(self.state());
        }
        Err("macro not running".into())
    }

    pub fn pause_clicker(&self) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") != ActiveKind::Clicker {
            return Err("no clicker running".into());
        }
        if self.state() != EngineState::Running {
            return Err("clicker not running".into());
        }
        self.pause.pause();
        self.transition_to(EngineState::Paused)
            .map_err(|e| e.to_string())
    }

    pub fn resume_clicker(&self) -> Result<EngineState, String> {
        if *self.active.lock().expect("active lock") != ActiveKind::Clicker {
            return Err("no clicker paused".into());
        }
        if self.state() != EngineState::Paused {
            return Err("clicker not paused".into());
        }
        self.pause.resume();
        self.transition_to(EngineState::Running)
            .map_err(|e| e.to_string())
    }

    /// Sync PauseGate → EngineState for clicker: pixel condition pause, or a
    /// Start zone resuming the session from inside the clicker loop.
    pub fn sync_pause_gate_state(&self) {
        let active = *self.active.lock().expect("active lock");
        if active != ActiveKind::Clicker {
            return;
        }
        match (self.pause.is_paused(), self.state()) {
            (true, EngineState::Running) => {
                let _ = self.transition_to(EngineState::Paused);
            }
            (false, EngineState::Paused) => {
                let _ = self.transition_to(EngineState::Running);
            }
            _ => {}
        }
    }

    pub fn toggle_clicker_pause(&self) -> Result<EngineState, String> {
        match self.state() {
            EngineState::Running => self.pause_clicker(),
            EngineState::Paused => self.resume_clicker(),
            _ => Err("clicker not active".into()),
        }
    }

    /// After a macro `click.loop`, start an inline clicker config.
    fn chain_clicker_config_after_macro(&self, cfg: ClickerConfig) {
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: "Enchaînement macro → click.loop".into(),
        });
        let _ = self.worker.lock().expect("worker lock").take();
        self.set_active_clicker_preset(None);
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        if let Err(e) = self.start_clicker_inner(cfg) {
            self.bus.publish(EngineEvent::Log {
                level: LogLevel::Warn,
                message: format!("échec démarrage click.loop: {e}"),
            });
        }
    }

    /// After a macro `clicker.start` action, load + start a clicker preset.
    fn chain_clicker_after_macro(&self, preset_id: &str) {
        use crate::clicker_presets::load_preset;
        let Some(dir) = self.macros_config_dir() else {
            self.bus.publish(EngineEvent::Log {
                level: LogLevel::Warn,
                message: format!(
                    "enchaînement macro → clicker « {preset_id} » ignoré (pas de dossier)"
                ),
            });
            return;
        };
        let preset = match load_preset(&dir, preset_id) {
            Ok(p) => p,
            Err(e) => {
                self.bus.publish(EngineEvent::Log {
                    level: LogLevel::Warn,
                    message: format!(
                        "enchaînement macro → clicker « {preset_id} » échoué: {e}"
                    ),
                });
                return;
            }
        };
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: format!("Enchaînement macro → clicker « {preset_id} »"),
        });
        let _ = self.worker.lock().expect("worker lock").take();
        self.set_active_clicker_preset(Some(preset.name.clone()));
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        if let Err(e) = self.start_clicker_inner(preset.config) {
            self.bus.publish(EngineEvent::Log {
                level: LogLevel::Warn,
                message: format!("échec démarrage clicker enchaîné: {e}"),
            });
        }
    }

    /// After a natural clicker end, load + start a macro (called from clicker worker).
    fn chain_macro_after_clicker(&self, name: &str) {
        use crate::macro_library::load_macro;
        let Some(dir) = self.macros_config_dir() else {
            self.bus.publish(EngineEvent::Log {
                level: LogLevel::Warn,
                message: format!(
                    "enchaînement clicker → macro « {name} » ignoré (pas de dossier macros)"
                ),
            });
            return;
        };
        let doc = match load_macro(&dir, name) {
            Ok(d) => d,
            Err(e) => {
                self.bus.publish(EngineEvent::Log {
                    level: LogLevel::Warn,
                    message: format!("enchaînement clicker → macro « {name} » échoué: {e}"),
                });
                return;
            }
        };
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: format!("Enchaînement clicker → macro « {name} »"),
        });
        // Detach this finishing clicker JoinHandle so we can spawn the macro worker.
        let _ = self.worker.lock().expect("worker lock").take();
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        self.set_macro(doc);
        if let Err(e) = self.start_macro_inner("Enchaînement clicker", None, false) {
            self.bus.publish(EngineEvent::Log {
                level: LogLevel::Warn,
                message: format!("échec démarrage macro enchaînée: {e}"),
            });
        }
    }

    pub fn emergency_stop(&self) {
        let capturing = self
            .point_capture
            .lock()
            .expect("point capture")
            .is_some();
        if capturing {
            let _ = self.stop_clicker_point_capture();
        }
        let pixel_capturing = self
            .pixel_capture
            .lock()
            .expect("pixel capture")
            .is_some();
        if pixel_capturing {
            let _ = self.stop_pixel_color_capture();
        }
        if matches!(
            self.state(),
            EngineState::Running | EngineState::Paused
        ) || self.is_recording()
        {
            self.log_stop("Arrêt d’urgence");
        }
        if let Some(vm) = self.active_vm.lock().expect("active vm").clone() {
            vm.release_held();
        }
        let handle = {
            let _lifecycle = self.lifecycle.lock().expect("lifecycle");
            if self.is_recording() {
                let _ = self.stop_record();
            }
            self.stop_engine_begin_locked()
        };
        // Async join so F8 / UI emergency never block the hotkey or IPC thread for long.
        self.detach_or_join_worker(handle, false);
    }

    pub fn toggle_clicker(&self) -> Result<EngineState, String> {
        self.wait_while_stopping(Duration::from_millis(1000));
        if matches!(
            self.state(),
            EngineState::Running | EngineState::Paused | EngineState::Stopping
        ) {
            let handle = {
                let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                self.stop_engine_begin_locked()
            };
            self.detach_or_join_worker(handle, true);
            return Ok(self.state());
        }
        let cfg = self.clicker_config();
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        self.start_clicker_inner(cfg)
    }

    pub fn toggle_macro(&self) -> Result<EngineState, String> {
        self.wait_while_stopping(Duration::from_millis(1000));
        let decision = {
            let active = *self.active.lock().expect("active lock");
            let state = self.state();
            (active, state)
        };
        match decision {
            (ActiveKind::Macro, EngineState::Running | EngineState::Paused)
            => {
                let handle = {
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.stop_engine_begin_locked()
                };
                self.detach_or_join_worker(handle, true);
                Ok(self.state())
            }
            (ActiveKind::Clicker, _) => Err("clicker is active".into()),
            (ActiveKind::Record, _) => {
                let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                let _ = self.stop_record()?;
                Ok(self.state())
            }
            _ => {
                let via = format_vk_label(self.hotkey_bindings().macro_vk);
                let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                self.start_macro_inner(&via, None, false)
            }
        }
    }

    fn log_hotkey_err(&self, context: &str, err: String) {
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Warn,
            message: format!("{context}: {err}"),
        });
    }

    fn enqueue_hotkey(&self, cmd: HotkeyCmd) {
        if let Ok(guard) = self.hotkey_tx.lock() {
            if let Some(tx) = guard.as_ref() {
                let _ = tx.send(cmd);
            }
        }
    }

    fn dispatch_hotkey(&self, cmd: HotkeyCmd) {
        match cmd {
            HotkeyCmd::Emergency => self.emergency_stop(),
            HotkeyCmd::ActionDown => {
                if self.is_recording() || self.is_picking() {
                    return;
                }
                self.on_action_key_down();
            }
            HotkeyCmd::ActionUp => {
                if self.is_recording() || self.is_picking() {
                    return;
                }
                self.on_action_key_up();
            }
            HotkeyCmd::ToggleMacro => {
                if self.is_recording() || self.is_picking() {
                    return;
                }
                self.on_macro_key_down();
            }
                        HotkeyCmd::ToggleClickerPause => {
                if self.is_recording() || self.is_picking() {
                    return;
                }
                if *self.active.lock().expect("active lock") != ActiveKind::Clicker {
                    return;
                }
                if let Err(e) = self.toggle_clicker_pause() {
                    self.bus.publish(EngineEvent::Log {
                        level: LogLevel::Warn,
                        message: format!("pause clicker: {e}"),
                    });
                }
            }
            HotkeyCmd::NamedMacro(name) => {
                if self.is_recording() || self.is_picking() {
                    return;
                }
                self.on_named_macro_key_down(name);
            }
            HotkeyCmd::NamedClicker(name) => {
                if self.is_recording() || self.is_picking() {
                    return;
                }
                self.on_named_clicker_key_down(name);
            }
                    }
    }

    pub fn record_action_count(&self) -> usize {
        if self.is_recording() {
            RecordSession::action_count()
        } else {
            0
        }
    }

    pub fn record_snapshot_actions(&self) -> Vec<crate::schema::ActionNode> {
        if self.is_recording() {
            RecordSession::snapshot_actions()
        } else {
            Vec::new()
        }
    }

    pub fn set_macros_config_dir(&self, dir: std::path::PathBuf) {
        *self.macros_config_dir.lock().expect("macros dir") = Some(dir);
    }

    pub fn macros_config_dir(&self) -> Option<std::path::PathBuf> {
        self.macros_config_dir.lock().expect("macros dir").clone()
    }

    pub fn set_active_clicker_preset(&self, name: Option<String>) {
        *self
            .active_clicker_preset
            .lock()
            .expect("active clicker preset") = name;
    }

    pub fn active_clicker_preset(&self) -> Option<String> {
        self.active_clicker_preset
            .lock()
            .expect("active clicker preset")
            .clone()
    }

    fn note_recent_clicker(&self) {
        let Some(dir) = self.macros_config_dir() else {
            return;
        };
        let id = self
            .active_clicker_preset()
            .unwrap_or_else(|| "Config actuelle".into());
        let _ = crate::quick_access::push_recent(&dir, crate::quick_access::QuickKind::Clicker, &id);
    }

    fn note_recent_macro(&self, name: &str) {
        let Some(dir) = self.macros_config_dir() else {
            return;
        };
        let _ = crate::quick_access::push_recent(&dir, crate::quick_access::QuickKind::Macro, name);
    }

    fn finalize_recent_clicker(
        &self,
        status: crate::quick_access::RecentRunStatus,
        duration_ms: u64,
    ) {
        let Some(dir) = self.macros_config_dir() else {
            return;
        };
        let id = self
            .active_clicker_preset()
            .unwrap_or_else(|| "Config actuelle".into());
        let _ = crate::quick_access::finalize_recent(
            &dir,
            crate::quick_access::QuickKind::Clicker,
            &id,
            status,
            duration_ms,
        );
    }

    fn finalize_recent_macro(
        &self,
        name: &str,
        status: crate::quick_access::RecentRunStatus,
        duration_ms: u64,
    ) {
        let Some(dir) = self.macros_config_dir() else {
            return;
        };
        let _ = crate::quick_access::finalize_recent(
            &dir,
            crate::quick_access::QuickKind::Macro,
            name,
            status,
            duration_ms,
        );
    }

    pub fn rebuild_macro_triggers(&self) -> Result<(), String> {
        use crate::macro_library::{list_macros, load_macro};
        let Some(dir) = self.macros_config_dir() else {
            *self.macro_triggers.lock().expect("triggers") = Default::default();
            *self.macro_mouse_triggers.lock().expect("mouse triggers") = Default::default();
            retain_context_except(self, ContextTarget::Macro);
            crate::hotkeys::update_live_macro_triggers(Default::default());
            crate::hotkeys::update_live_macro_mouse_triggers(Default::default());
            return Ok(());
        };
        let bindings = self.hotkey_bindings();
        let reserved = [
            bindings.action_vk,
            bindings.macro_vk,
            bindings.pause_vk,
            bindings.emergency_vk,
        ];
        let names = list_macros(&dir).map_err(|e| e.to_string())?;
        let index = crate::library_index::load_index(&dir).ok();
        let mut map = std::collections::HashMap::new();
        let mut mouse_map = std::collections::HashMap::new();
        let mut context = Vec::new();
        for name in names {
            if let Some(idx) = index.as_ref() {
                if !crate::library_index::entry_meta_for(
                        idx,
                        crate::library_index::LibraryKind::Macro,
                        &name,
                    )
                    .enabled
                {
                    continue;
                }
            }
            let doc = load_macro(&dir, &name).map_err(|e| e.to_string())?;
            match &doc.trigger {
                Trigger::Hotkey { key, mods } => {
                    if let Some(vk) =
                        parse_trigger_vk(key).map(|v| normalize_trigger_vk(v, *mods))
                    {
                        if reserved.contains(&vk) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "trigger VK 0x{vk:X} for « {name} » ignored (reserved hotkey)"
                                ),
                            });
                            continue;
                        }
                        let binding = TriggerBinding::from_mods(vk, *mods);
                        if let Some(prev) = map.insert(binding, name.clone()) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "trigger chord for « {name} » overrides « {prev} »"
                                ),
                            });
                        }
                    }
                }
                Trigger::Mouse { button, mods } => {
                    if let Some(binding) = MouseTriggerBinding::from_button(button, *mods) {
                        if let Some(prev) = mouse_map.insert(binding, name.clone()) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "mouse trigger for « {name} » overrides « {prev} »"
                                ),
                            });
                        }
                    } else {
                        self.bus.publish(EngineEvent::Log {
                            level: LogLevel::Warn,
                            message: format!(
                                "mouse trigger for « {name} » ignored (invalid button)"
                            ),
                        });
                    }
                }
                Trigger::Schedule {
                    hour,
                    minute,
                    weekdays,
                } => {
                    if *hour > 23 || *minute > 59 {
                        self.bus.publish(EngineEvent::Log {
                            level: LogLevel::Warn,
                            message: format!(
                                "schedule trigger for « {name} » ignored (invalid time)"
                            ),
                        });
                        continue;
                    }
                    context.push(ContextTrigger::Schedule {
                        target: ContextTarget::Macro,
                        name: name.clone(),
                        hour: *hour,
                        minute: *minute,
                        weekdays: *weekdays,
                    });
                }
                Trigger::ForegroundProcess { exe, match_mode } => {
                    if let Some(ct) = context_from_trigger(
                        ContextTarget::Macro,
                        &name,
                        &Trigger::ForegroundProcess {
                            exe: exe.clone(),
                            match_mode: *match_mode,
                        },
                    ) {
                        context.push(ct);
                    } else {
                        self.bus.publish(EngineEvent::Log {
                            level: LogLevel::Warn,
                            message: format!(
                                "foreground trigger for « {name} » ignored (empty exe)"
                            ),
                        });
                    }
                }
                Trigger::WindowTitle {
                    pattern,
                    match_mode,
                    exe,
                } => {
                    if let Some(ct) = context_from_trigger(
                        ContextTarget::Macro,
                        &name,
                        &Trigger::WindowTitle {
                            pattern: pattern.clone(),
                            match_mode: *match_mode,
                            exe: exe.clone(),
                        },
                    ) {
                        context.push(ct);
                    } else {
                        self.bus.publish(EngineEvent::Log {
                            level: LogLevel::Warn,
                            message: format!(
                                "window-title trigger for « {name} » ignored (empty pattern)"
                            ),
                        });
                    }
                }
                Trigger::FileWatch { .. }
                | Trigger::Clipboard { .. }
                | Trigger::Idle { .. }
                | Trigger::Pixel { .. }
                | Trigger::ProcessClose { .. }
                | Trigger::Image { .. }
                | Trigger::InternalEvent { .. } => {
                    if let Some(ct) =
                        context_from_trigger(ContextTarget::Macro, &name, &doc.trigger)
                    {
                        context.push(ct);
                    }
                }
                Trigger::Manual => {}
            }
        }
        // Preserve clicker context entries already registered.
        let mut merged = self
            .context_triggers
            .lock()
            .expect("context triggers")
            .clone();
        merged.retain(|e| context_target(e) != ContextTarget::Macro);
        merged.extend(context);
        update_live_macro_triggers(map.clone());
        update_live_macro_mouse_triggers(mouse_map.clone());
        *self.macro_triggers.lock().expect("triggers") = map;
        *self.macro_mouse_triggers.lock().expect("mouse triggers") = mouse_map;
        *self.context_triggers.lock().expect("context triggers") = merged;
        Ok(())
    }

    /// Poll schedule / FG / window-title triggers (outside the keyboard hook).
    fn run_context_trigger_loop(&self) {
        use std::collections::HashMap;
        let mut last_schedule_fire: HashMap<String, (u32, u32, u32, u32)> = HashMap::new();
        let mut last_edge: HashMap<String, bool> = HashMap::new();
        let mut last_file_sig: HashMap<String, Option<(u64, u64)>> = HashMap::new();
        let mut last_clip_seq: Option<u32> = None;
        let mut last_fg = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(400));
            let entries = self
                .context_triggers
                .lock()
                .expect("context triggers")
                .clone();
            if entries.is_empty() {
                continue;
            }
            let clock = local_clock();
            let fg_raw = self.injector.foreground_exe();
            let fg = fg_raw
                .as_deref()
                .map(normalize_exe_name)
                .unwrap_or_default();
            let title = foreground_window_title().unwrap_or_default();
            let clip_seq = clipboard_sequence();
            let fired_now = crate::event_sync::take_fired();

            // Only re-apply linked profiles when the foreground exe changes.
            if !fg.is_empty() && fg != last_fg {
                let dir = crate::macro_library::config_dir_default();
                let _ = crate::library_index::apply_linked_exe_profiles(&dir, &fg);
            }
            last_fg = fg.clone();

            for entry in entries {
                match entry {
                    ContextTrigger::Schedule {
                        target,
                        name,
                        hour,
                        minute,
                        weekdays,
                    } => {
                        if clock.hour != hour as u32 || clock.minute != minute as u32 {
                            continue;
                        }
                        if let Some(mask) = weekdays {
                            if mask != 0 && (mask & schedule_weekday_bit(clock.weekday)) == 0 {
                                continue;
                            }
                        }
                        let stamp =
                            (clock.year, clock.month, clock.day, clock.hour * 60 + clock.minute);
                        let key = format!("{:?}:{name}", target);
                        if last_schedule_fire.get(&key) == Some(&stamp) {
                            continue;
                        }
                        last_schedule_fire.insert(key, stamp);
                        self.fire_context_target(target, name);
                    }
                    ContextTrigger::ForegroundProcess {
                        target,
                        name,
                        exe,
                        match_mode,
                    } => {
                        let needle = normalize_exe_name(&exe);
                        let matched = if needle.is_empty() || fg.is_empty() {
                            false
                        } else {
                            match match_mode {
                                ExeMatchMode::Eq => fg == needle,
                                ExeMatchMode::Contains => fg.contains(&needle),
                            }
                        };
                        let key = format!("fg:{:?}:{name}", target);
                        let was = last_edge.get(&key).copied().unwrap_or(false);
                        last_edge.insert(key, matched);
                        if matched && !was {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::WindowTitle {
                        target,
                        name,
                        pattern,
                        match_mode,
                        exe,
                    } => {
                        let pat = pattern.trim();
                        let matched = if pat.is_empty() {
                            false
                        } else {
                            let title_ok = match match_mode {
                                ExeMatchMode::Eq => title.eq_ignore_ascii_case(pat),
                                ExeMatchMode::Contains => title
                                    .to_ascii_lowercase()
                                    .contains(&pat.to_ascii_lowercase()),
                            };
                            if !title_ok {
                                false
                            } else if let Some(exe_f) = exe.as_deref().map(str::trim).filter(|s| !s.is_empty())
                            {
                                let needle = normalize_exe_name(exe_f);
                                !needle.is_empty() && fg == needle
                            } else {
                                true
                            }
                        };
                        let key = format!("title:{:?}:{name}", target);
                        let was = last_edge.get(&key).copied().unwrap_or(false);
                        last_edge.insert(key, matched);
                        if matched && !was {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::FileWatch {
                        target,
                        name,
                        path,
                        mode,
                    } => {
                        let key = format!("file:{:?}:{name}", target);
                        let sig = file_watch_sig(&path);
                        let prev = last_file_sig.get(&key).cloned().unwrap_or(None);
                        let mode = mode.to_ascii_lowercase();
                        let fire = if mode == "exists" {
                            let now = sig.is_some();
                            let was = prev.is_some();
                            now && !was
                        } else {
                            match (&prev, &sig) {
                                (Some(a), Some(b)) => a != b,
                                (None, Some(_)) => true,
                                _ => false,
                            }
                        };
                        last_file_sig.insert(key, sig);
                        if fire {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::Clipboard {
                        target,
                        name,
                        contains,
                    } => {
                        let Some(seq) = clip_seq else { continue };
                        let changed = last_clip_seq.map(|p| p != seq).unwrap_or(false);
                        last_clip_seq = Some(seq);
                        if !changed {
                            continue;
                        }
                        let ok = if let Some(needle) = contains
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        {
                            clipboard_text(&self.injector)
                                .map(|t| t.to_ascii_lowercase().contains(&needle.to_ascii_lowercase()))
                                .unwrap_or(false)
                        } else {
                            true
                        };
                        if ok {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::Idle {
                        target,
                        name,
                        idle_ms,
                    } => {
                        let matched = user_idle_ms() >= idle_ms;
                        let key = format!("idle:{:?}:{name}", target);
                        let was = last_edge.get(&key).copied().unwrap_or(false);
                        last_edge.insert(key, matched);
                        if matched && !was {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::Pixel {
                        target,
                        name,
                        x,
                        y,
                        color,
                        tolerance,
                    } => {
                        let matched = pixel_matches(&self.injector, x, y, &color, tolerance);
                        let key = format!("pixel:{:?}:{name}", target);
                        let was = last_edge.get(&key).copied().unwrap_or(false);
                        last_edge.insert(key, matched);
                        if matched && !was {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::ProcessClose {
                        target,
                        name,
                        exe,
                        match_mode,
                    } => {
                        let running = process_matches(&exe, match_mode);
                        let key = format!("pclose:{:?}:{name}", target);
                        let was = last_edge.get(&key).copied().unwrap_or(false);
                        last_edge.insert(key, running);
                        if was && !running {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::Image {
                        target,
                        name,
                        path,
                        threshold,
                    } => {
                        let matched = image_matches(&path, threshold);
                        let key = format!("image:{:?}:{name}", target);
                        let was = last_edge.get(&key).copied().unwrap_or(false);
                        last_edge.insert(key, matched);
                        if matched && !was {
                            self.fire_context_target(target, name);
                        }
                    }
                    ContextTrigger::InternalEvent {
                        target,
                        name,
                        event,
                    } => {
                        if fired_now.iter().any(|n| n == &event) {
                            self.fire_context_target(target, name);
                        }
                    }
                }
            }
        }
    }

    fn fire_context_target(&self, target: ContextTarget, name: String) {
        match target {
            ContextTarget::Macro => self.enqueue_hotkey(HotkeyCmd::NamedMacro(name)),
            ContextTarget::Clicker => self.enqueue_hotkey(HotkeyCmd::NamedClicker(name)),
        }
    }

    pub fn rebuild_clicker_triggers(&self) -> Result<(), String> {
        use crate::clicker_presets::{list_presets, load_preset};
        let Some(dir) = self.macros_config_dir() else {
            *self.clicker_triggers.lock().expect("clicker triggers") = Default::default();
            *self
                .clicker_mouse_triggers
                .lock()
                .expect("clicker mouse triggers") = Default::default();
            retain_context_except(self, ContextTarget::Clicker);
            update_live_clicker_triggers(Default::default());
            update_live_clicker_mouse_triggers(Default::default());
            return Ok(());
        };
        let bindings = self.hotkey_bindings();
        let reserved = [
            bindings.action_vk,
            bindings.macro_vk,
            bindings.pause_vk,
            bindings.emergency_vk,
        ];
        let macro_map = self.macro_triggers.lock().expect("triggers").clone();
        let macro_mouse = self
            .macro_mouse_triggers
            .lock()
            .expect("mouse triggers")
            .clone();
        let names = list_presets(&dir).map_err(|e| e.to_string())?;
        // Post-fusion: most installs have zero clicker presets — skip the
        // full load/parse loop and clear live maps cheaply.
        if names.is_empty() {
            *self.clicker_triggers.lock().expect("clicker triggers") = Default::default();
            *self
                .clicker_mouse_triggers
                .lock()
                .expect("clicker mouse triggers") = Default::default();
            retain_context_except(self, ContextTarget::Clicker);
            update_live_clicker_triggers(Default::default());
            update_live_clicker_mouse_triggers(Default::default());
            return Ok(());
        }
        let index = crate::library_index::load_index(&dir).ok();
        let mut map = std::collections::HashMap::new();
        let mut mouse_map = std::collections::HashMap::new();
        let mut context = Vec::new();
        for name in names {
            if let Some(idx) = index.as_ref() {
                if !crate::library_index::entry_meta_for(
                    idx,
                    crate::library_index::LibraryKind::Clicker,
                    &name,
                )
                .enabled
                {
                    continue;
                }
            }
            let preset = match load_preset(&dir, &name) {
                Ok(p) => p,
                Err(_) => continue,
            };
            match &preset.trigger {
                Trigger::Hotkey { key, mods } => {
                    if let Some(vk) =
                        parse_trigger_vk(key).map(|v| normalize_trigger_vk(v, *mods))
                    {
                        if reserved.contains(&vk) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "clicker trigger VK 0x{vk:X} for « {name} » ignored (reserved hotkey)"
                                ),
                            });
                            continue;
                        }
                        let binding = TriggerBinding::from_mods(vk, *mods);
                        if macro_map.contains_key(&binding) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "clicker trigger for « {name} » ignored (conflicts with macro)"
                                ),
                            });
                            continue;
                        }
                        if let Some(prev) = map.insert(binding, name.clone()) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "clicker trigger for « {name} » overrides « {prev} »"
                                ),
                            });
                        }
                    }
                }
                Trigger::Mouse { button, mods } => {
                    if let Some(binding) = MouseTriggerBinding::from_button(button, *mods) {
                        if macro_mouse.contains_key(&binding) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "clicker mouse trigger for « {name} » ignored (conflicts with macro)"
                                ),
                            });
                            continue;
                        }
                        if let Some(prev) = mouse_map.insert(binding, name.clone()) {
                            self.bus.publish(EngineEvent::Log {
                                level: LogLevel::Warn,
                                message: format!(
                                    "clicker mouse trigger for « {name} » overrides « {prev} »"
                                ),
                            });
                        }
                    } else {
                        self.bus.publish(EngineEvent::Log {
                            level: LogLevel::Warn,
                            message: format!(
                                "clicker mouse trigger for « {name} » ignored (invalid button)"
                            ),
                        });
                    }
                }
                other => {
                    if let Some(ct) =
                        context_from_trigger(ContextTarget::Clicker, &name, other)
                    {
                        context.push(ct);
                    }
                }
            }
        }
        let mut merged = self
            .context_triggers
            .lock()
            .expect("context triggers")
            .clone();
        merged.retain(|e| context_target(e) != ContextTarget::Clicker);
        merged.extend(context);
        *self.context_triggers.lock().expect("context triggers") = merged;
        update_live_clicker_triggers(map.clone());
        update_live_clicker_mouse_triggers(mouse_map.clone());
        *self.clicker_triggers.lock().expect("clicker triggers") = map;
        *self
            .clicker_mouse_triggers
            .lock()
            .expect("clicker mouse triggers") = mouse_map;
        Ok(())
    }

    pub fn start_record(
        &self,
        replace: bool,
        options: RecordOptions,
    ) -> Result<(), String> {
        if matches!(self.state(), EngineState::Running | EngineState::Paused) {
            return Err("cannot record while engine is running".into());
        }
        if self.is_recording() {
            return Err("record already active".into());
        }
        self.join_worker();
        self.record_replace.store(replace, Ordering::SeqCst);
        *self.record_options.lock().expect("record options") = options;
        let bindings = self.hotkey_bindings();
        let skip_vks: Vec<u16> = self
            .macro_triggers
            .lock()
            .expect("triggers")
            .keys()
            .map(|b| b.vk)
            .collect();
        let bus = Arc::clone(&self.bus);
        let (stop, handle) = RecordSession::start(bindings, bus, skip_vks, options)?;
        *self.record_stop.lock().expect("record stop") = Some(stop);
        *self.record_thread.lock().expect("record thread") = Some(handle);
        *self.active.lock().expect("active lock") = ActiveKind::Record;
        Ok(())
    }

    pub fn stop_record(&self) -> Result<MacroDocument, String> {
        if !self.is_recording() {
            return Err("record not active".into());
        }
        if let Some(stop) = self.record_stop.lock().expect("record stop").take() {
            RecordSession::request_stop(&stop);
        }
        let handle = self
            .record_thread
            .lock()
            .expect("record thread")
            .take()
            .ok_or_else(|| "record thread missing".to_string())?;
        let recorded = handle
            .join()
            .map_err(|_| "record thread panicked".to_string())?;
        let post = self
            .record_options
            .lock()
            .map(|o| o.to_postprocess())
            .unwrap_or_default();
        let recorded = postprocess_actions(recorded, &post);
        let replace = self.record_replace.swap(false, Ordering::SeqCst);
        let mut guard = self.loaded_macro.lock().expect("macro lock");
        let mut doc = guard
            .take()
            .map(|a| (*a).clone())
            .unwrap_or_else(|| MacroDocument::new_empty("Recorded"));
        doc.schema_version = SCHEMA_VERSION_CURRENT;
        if let Ok(opts) = self.record_options.lock() {
            if opts.reference_relative {
                doc.coord_space = Some("reference".into());
                doc.ref_x = Some(opts.ref_x);
                doc.ref_y = Some(opts.ref_y);
                doc.window_relative = false;
            } else if opts.window_relative {
                doc.window_relative = true;
                doc.coord_space = Some("window".into());
            }
        }
        if replace {
            doc.actions = recorded;
        } else {
            doc.actions.extend(recorded);
        }
        *guard = Some(Arc::new(doc.clone()));
        *self.active.lock().expect("active lock") = ActiveKind::None;
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: format!("record stopped ({} actions total)", doc.actions.len()),
        });
        Ok(doc)
    }

    pub fn pause_record(&self) -> Result<(), String> {
        RecordSession::pause()
    }

    pub fn resume_record(&self) -> Result<(), String> {
        RecordSession::resume()
    }

    pub fn record_paused(&self) -> bool {
        self.is_recording() && RecordSession::is_paused()
    }

    pub fn on_action_key_down(&self) {
        let mode = self.clicker_config().mode;
        match mode {
            ClickMode::Hold => {
                if self.state() == EngineState::Idle {
                    let cfg = self.clicker_config();
                    if let Err(e) = self.start_clicker(cfg) {
                        self.log_hotkey_err("clicker hotkey", e);
                    }
                }
            }
            ClickMode::Toggle => {
                if let Err(e) = self.toggle_clicker() {
                    self.log_hotkey_err("clicker hotkey", e);
                }
            }
        }
    }

    pub fn on_action_key_up(&self) {
        if self.clicker_config().mode == ClickMode::Hold {
            if *self.active.lock().expect("active lock") == ActiveKind::Clicker {
                let _ = self.stop_engine();
            }
        }
    }

    pub fn on_macro_key_down(&self) {
        if let Err(e) = self.toggle_macro() {
            self.log_hotkey_err("macro hotkey", e);
        }
    }

    pub fn on_named_macro_key_down(&self, name: String) {
        let Some(dir) = self.macros_config_dir() else {
            self.log_hotkey_err("macro trigger", "macros config dir missing".into());
            return;
        };
        if let Err(e) = self.activate_macro_by_name(&dir, &name) {
            self.log_hotkey_err(&format!("macro trigger « {name} »"), e);
        }
    }

    pub fn on_named_clicker_key_down(&self, name: String) {
        if let Err(e) = self.activate_clicker_by_name(&name) {
            self.log_hotkey_err(&format!("clicker trigger « {name} »"), e);
        }
    }

    pub fn activate_clicker_by_name(&self, name: &str) -> Result<EngineState, String> {
        use crate::clicker_presets::load_preset;
        let Some(dir) = self.macros_config_dir() else {
            return Err("config dir missing".into());
        };
        self.wait_while_stopping(Duration::from_millis(1000));
        let decision = {
            let active = *self.active.lock().expect("active lock");
            let state = self.state();
            let preset = self.active_clicker_preset();
            (active, state, preset)
        };
        match decision {
            (
                ActiveKind::Clicker,
                EngineState::Running | EngineState::Paused,
                Some(ref current),
            ) if current == name => {
                let handle = {
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.stop_engine_begin_locked()
                };
                self.detach_or_join_worker(handle, true);
                return Ok(self.state());
            }
            (ActiveKind::Clicker, _, _)
            | (ActiveKind::Macro, EngineState::Running | EngineState::Paused, _) => {
                let handle = {
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.stop_engine_begin_locked()
                };
                self.detach_or_join_worker(handle, true);
            }
            (ActiveKind::Record, _, _) => {
                return Err("cannot start clicker while recording".into());
            }
            _ => {}
        }
        let preset = load_preset(&dir, name).map_err(|e| e.to_string())?;
        self.set_active_clicker_preset(Some(preset.name.clone()));
        let _lifecycle = self.lifecycle.lock().expect("lifecycle");
        self.start_clicker_inner(preset.config)
    }

    fn vk_for_macro_name(&self, name: &str) -> Option<u16> {
        self.macro_triggers
            .lock()
            .expect("triggers")
            .iter()
            .find(|(_, n)| n.as_str() == name)
            .map(|(binding, _)| binding.vk)
    }

    pub fn foreground_exe(&self) -> Option<String> {
        self.injector().foreground_exe()
    }

    fn start_via_for_named_macro(&self, name: &str) -> String {
        self.vk_for_macro_name(name)
            .map(format_vk_label)
            .unwrap_or_else(|| name.to_string())
    }

    pub fn activate_macro_by_name(
        &self,
        config_dir: &std::path::Path,
        name: &str,
    ) -> Result<EngineState, String> {
        self.activate_macro_by_name_opts(config_dir, name, false)
    }

    pub fn activate_macro_by_name_opts(
        &self,
        config_dir: &std::path::Path,
        name: &str,
        dry_run: bool,
    ) -> Result<EngineState, String> {
        use crate::macro_library::load_macro;
        self.wait_while_stopping(Duration::from_millis(1000));
        let loaded = self.loaded_macro();
        let same = loaded.as_ref().is_some_and(|d| d.name == name);
        let via = self.start_via_for_named_macro(name);
        let decision = {
            let active = *self.active.lock().expect("active lock");
            let state = self.state();
            (active, state)
        };
        match decision {
            (ActiveKind::Macro, EngineState::Running | EngineState::Paused) if same => {
                let handle = {
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.stop_engine_begin_locked()
                };
                self.detach_or_join_worker(handle, true);
                Ok(self.state())
            }
            (ActiveKind::Macro, EngineState::Running | EngineState::Paused)
            => {
                let handle = {
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.stop_engine_begin_locked()
                };
                self.detach_or_join_worker(handle, true);
                // Prefer in-memory doc when it is already the named macro (open
                // editor draft / pre-autosave), otherwise reload from disk.
                if self
                    .loaded_macro_arc()
                    .is_none_or(|d| d.name != name)
                {
                    let doc = load_macro(config_dir, name).map_err(|e| e.to_string())?;
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.set_macro(doc);
                }
                self.start_macro_inner(&via, None, dry_run)
            }
            (ActiveKind::Clicker, _) => Err("clicker is active".into()),
            (ActiveKind::Record, _) => Ok(self.state()),
            _ => {
                if self
                    .loaded_macro_arc()
                    .is_none_or(|d| d.name != name)
                {
                    let doc = load_macro(config_dir, name).map_err(|e| e.to_string())?;
                    let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                    self.set_macro(doc);
                }
                self.start_macro_inner(&via, None, dry_run)
            }
        }
    }

    /// Load + run a saved macro starting at `from_path` (UI action path).
    pub fn activate_macro_by_name_from_path(
        &self,
        config_dir: &std::path::Path,
        name: &str,
        from_path: Vec<usize>,
    ) -> Result<EngineState, String> {
        self.activate_macro_by_name_from_path_opts(config_dir, name, from_path, false)
    }

    pub fn activate_macro_by_name_from_path_opts(
        &self,
        config_dir: &std::path::Path,
        name: &str,
        from_path: Vec<usize>,
        dry_run: bool,
    ) -> Result<EngineState, String> {
        use crate::macro_library::load_macro;
        self.wait_while_stopping(Duration::from_millis(1000));
        if matches!(
            *self.active.lock().expect("active lock"),
            ActiveKind::Clicker
        ) {
            return Err("clicker is active".into());
        }
        if matches!(
            self.state(),
            EngineState::Running | EngineState::Paused
        ) {
            let handle = {
                let _lifecycle = self.lifecycle.lock().expect("lifecycle");
                self.stop_engine_begin_locked()
            };
            self.detach_or_join_worker(handle, true);
        }
        if self
            .loaded_macro_arc()
            .is_none_or(|d| d.name != name)
        {
            let doc = load_macro(config_dir, name).map_err(|e| e.to_string())?;
            let _lifecycle = self.lifecycle.lock().expect("lifecycle");
            self.set_macro(doc);
        }
        let via = format!("Tester depuis étape {}", from_path
            .iter()
            .map(|i| (i + 1).to_string())
            .collect::<Vec<_>>()
            .join("."));
        self.start_macro_inner(&via, Some(from_path), dry_run)
    }


    pub fn install_hotkeys(&self) -> Result<(), String> {
        {
            let guard = self.hotkey_thread.lock().expect("hotkey thread");
            if guard.is_some() {
                return Ok(());
            }
        }
        self.hotkey_stop.store(false, Ordering::SeqCst);
        let app_down = self.clone();
        let app_up = self.clone();
        let app_macro = self.clone();
        let app_named = self.clone();
        let app_named_clicker = self.clone();
        let app_pause = self.clone();
        let app_em = self.clone();
        let stop = Arc::clone(&self.hotkey_stop);
        let bindings = self.hotkey_bindings();
        let handle = HotkeyHook::start(
            bindings,
            HotkeyCallbacks {
                on_action_down: Box::new(move || {
                    app_down.enqueue_hotkey(HotkeyCmd::ActionDown);
                }),
                on_action_up: Box::new(move || {
                    app_up.enqueue_hotkey(HotkeyCmd::ActionUp);
                }),
                on_macro_down: Box::new(move || {
                    app_macro.enqueue_hotkey(HotkeyCmd::ToggleMacro);
                }),
                on_named_macro: Box::new(move |name| {
                    app_named.enqueue_hotkey(HotkeyCmd::NamedMacro(name));
                }),
                on_named_clicker: Box::new(move |name| {
                    app_named_clicker.enqueue_hotkey(HotkeyCmd::NamedClicker(name));
                }),
                on_clicker_pause: Box::new(move || {
                    app_pause.enqueue_hotkey(HotkeyCmd::ToggleClickerPause);
                }),
                on_emergency: Box::new(move || {
                    app_em.enqueue_hotkey(HotkeyCmd::Emergency);
                }),
            },
            stop,
        )?;
        *self.hotkey_thread.lock().expect("hotkey thread") = Some(handle);
        // Named triggers scan every JSON on disk — do it off the setup path.
        let rebuild = self.clone();
        std::thread::Builder::new()
            .name("hotkey-triggers".into())
            .spawn(move || {
                let _ = rebuild.rebuild_macro_triggers();
                let _ = rebuild.rebuild_clicker_triggers();
            })
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn shutdown_hotkeys(&self) {
        self.hotkey_stop.store(true, Ordering::SeqCst);
        if let Some(handle) = self.hotkey_thread.lock().expect("hotkey thread").take() {
            let _ = handle.join();
        }
        // Drop sender so the hotkey worker exits after draining.
        *self.hotkey_tx.lock().expect("hotkey tx") = None;
    }

    pub fn pick_point_after(&self, delay: Duration) -> Result<crate::picker::PickedPoint, String> {
        let token = CancellationToken::new();
        crate::picker::pick_after_delay(self.injector.as_ref(), &token, delay)
            .map_err(|e| e.to_string())
    }

    pub fn pick_point_now(&self) -> Result<crate::picker::PickedPoint, String> {
        crate::picker::pick_now(self.injector.as_ref()).map_err(|e| e.to_string())
    }

    /// Wait for the next left-click on screen (Esc / right-click cancel).
    pub fn pick_point_on_click(
        &self,
        timeout: Duration,
    ) -> Result<crate::picker::PickedPoint, String> {
        let token = CancellationToken::new();
        crate::picker::pick_on_click(self.injector.as_ref(), &token, timeout)
            .map_err(|e| e.to_string())
    }

    /// Drag LMB to define a custom zone rectangle (up to `timeout`).
    pub fn draw_zone_rect(
        &self,
        timeout: Duration,
    ) -> Result<crate::picker::DrawnRect, String> {
        let token = CancellationToken::new();
        crate::picker::draw_zone_rect(self.injector.as_ref(), &token, timeout)
            .map_err(|e| e.to_string())
    }

    /// Start collecting left-click positions as clicker points
    /// (Esc cancels · right-click stops and keeps points).
    pub fn start_clicker_point_capture(&self) -> Result<(), String> {
        if matches!(self.state(), EngineState::Running | EngineState::Paused) {
            return Err("cannot capture points while a session is running".into());
        }
        if self.is_recording() {
            return Err("record is active".into());
        }
        {
            let pixel = self.pixel_capture.lock().expect("pixel capture");
            if pixel.as_ref().is_some_and(|c| c.is_running()) {
                return Err("pixel color capture is active".into());
            }
        }
        let mut guard = self.point_capture.lock().expect("point capture");
        if guard.as_ref().is_some_and(|c| c.is_running()) {
            return Err("point capture already active".into());
        }
        if let Some(previous) = guard.take() {
            let _ = previous.finish();
        }
        *guard = Some(Arc::new(ClickPointCapture::start(self.injector())));
        drop(guard);
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message:
                "capture de points clicker démarrée (Échap = annuler · clic droit = arrêter)"
                    .into(),
        });
        Ok(())
    }

    /// `(active, count, cancelled, points)` for the capture progress UI / overlay.
    pub fn clicker_point_capture_state(&self) -> (bool, usize, bool, Vec<ClickPoint>) {
        let guard = self.point_capture.lock().expect("point capture");
        match guard.as_ref() {
            Some(capture) => (
                capture.is_running(),
                capture.count(),
                capture.was_cancelled(),
                capture.snapshot_points(),
            ),
            None => (false, 0, false, Vec::new()),
        }
    }

    /// Stop the capture and return the collected points (empty when cancelled).
    pub fn stop_clicker_point_capture(&self) -> Result<Vec<ClickPoint>, String> {
        let capture = self
            .point_capture
            .lock()
            .expect("point capture")
            .take()
            .ok_or_else(|| "point capture not active".to_string())?;
        let cancelled = capture.was_cancelled();
        let points = capture.finish();
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: if cancelled {
                "capture de points clicker annulée".into()
            } else {
                format!("capture de points clicker · {} point(s)", points.len())
            },
        });
        Ok(points)
    }

    /// Start one-shot pixel color capture (Esc / right-click cancels).
    pub fn start_pixel_color_capture(&self) -> Result<(), String> {
        if matches!(self.state(), EngineState::Running | EngineState::Paused) {
            return Err("cannot sample color while a session is running".into());
        }
        if self.is_recording() {
            return Err("record is active".into());
        }
        {
            let points = self.point_capture.lock().expect("point capture");
            if points.as_ref().is_some_and(|c| c.is_running()) {
                return Err("point capture is active".into());
            }
        }
        let mut guard = self.pixel_capture.lock().expect("pixel capture");
        if guard.as_ref().is_some_and(|c| c.is_running()) {
            return Err("pixel color capture already active".into());
        }
        if let Some(previous) = guard.take() {
            let _ = previous.finish();
        }
        *guard = Some(Arc::new(PixelColorCapture::start(self.injector())));
        drop(guard);
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message:
                "échantillon couleur démarré (clic gauche · Échap = annuler · clic droit = arrêter)"
                    .into(),
        });
        Ok(())
    }

    /// `(active, cancelled, sample)` for the pick-color UI poll.
    pub fn pixel_color_capture_state(&self) -> (bool, bool, Option<PixelSample>) {
        let guard = self.pixel_capture.lock().expect("pixel capture");
        match guard.as_ref() {
            Some(capture) => (
                capture.is_running(),
                capture.was_cancelled(),
                capture.sample(),
            ),
            None => (false, false, None),
        }
    }

    /// Stop pixel capture and return the sample if one was taken.
    pub fn stop_pixel_color_capture(&self) -> Result<Option<PixelSample>, String> {
        let capture = self
            .pixel_capture
            .lock()
            .expect("pixel capture")
            .take()
            .ok_or_else(|| "pixel color capture not active".to_string())?;
        let cancelled = capture.was_cancelled();
        let sample = capture.finish();
        self.bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: if cancelled {
                "échantillon couleur annulé".into()
            } else if let Some(s) = &sample {
                format!(
                    "échantillon couleur · rgb({},{},{}) @ ({},{})",
                    s.r, s.g, s.b, s.x, s.y
                )
            } else {
                "échantillon couleur terminé sans sample".into()
            },
        });
        Ok(sample)
    }

    pub fn injector(&self) -> Arc<dyn MouseInjector> {
        Arc::clone(&self.injector)
    }

    #[cfg(test)]
    pub fn join_worker_for_test(&self) {
        self.join_worker();
        if self.state() == EngineState::Stopping {
            let _ = self.transition_to(EngineState::Idle);
        }
        if self.state() == EngineState::Running {
            std::thread::sleep(Duration::from_millis(50));
            self.join_worker();
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

fn context_target(entry: &ContextTrigger) -> ContextTarget {
    match entry {
        ContextTrigger::Schedule { target, .. }
        | ContextTrigger::ForegroundProcess { target, .. }
        | ContextTrigger::WindowTitle { target, .. }
        | ContextTrigger::FileWatch { target, .. }
        | ContextTrigger::Clipboard { target, .. }
        | ContextTrigger::Idle { target, .. }
        | ContextTrigger::Pixel { target, .. }
        | ContextTrigger::ProcessClose { target, .. }
        | ContextTrigger::Image { target, .. }
        | ContextTrigger::InternalEvent { target, .. } => *target,
    }
}

fn retain_context_except(app: &AppState, drop: ContextTarget) {
    let mut guard = app.context_triggers.lock().expect("context triggers");
    guard.retain(|e| context_target(e) != drop);
}

fn context_from_trigger(
    target: ContextTarget,
    name: &str,
    trigger: &Trigger,
) -> Option<ContextTrigger> {
    match trigger {
        Trigger::Schedule {
            hour,
            minute,
            weekdays,
        } => {
            if *hour > 23 || *minute > 59 {
                return None;
            }
            Some(ContextTrigger::Schedule {
                target,
                name: name.to_string(),
                hour: *hour,
                minute: *minute,
                weekdays: *weekdays,
            })
        }
        Trigger::ForegroundProcess { exe, match_mode } => {
            let exe = exe.trim().to_string();
            if exe.is_empty() {
                return None;
            }
            Some(ContextTrigger::ForegroundProcess {
                target,
                name: name.to_string(),
                exe,
                match_mode: *match_mode,
            })
        }
        Trigger::WindowTitle {
            pattern,
            match_mode,
            exe,
        } => {
            let pattern = pattern.trim().to_string();
            if pattern.is_empty() {
                return None;
            }
            Some(ContextTrigger::WindowTitle {
                target,
                name: name.to_string(),
                pattern,
                match_mode: *match_mode,
                exe: exe.clone(),
            })
        }
        Trigger::FileWatch { path, mode } => {
            let path = path.trim().to_string();
            if path.is_empty() {
                return None;
            }
            Some(ContextTrigger::FileWatch {
                target,
                name: name.to_string(),
                path,
                mode: mode.clone(),
            })
        }
        Trigger::Clipboard { contains } => Some(ContextTrigger::Clipboard {
            target,
            name: name.to_string(),
            contains: contains.clone(),
        }),
        Trigger::Idle { idle_ms } => Some(ContextTrigger::Idle {
            target,
            name: name.to_string(),
            idle_ms: (*idle_ms).max(500),
        }),
        Trigger::Pixel {
            x,
            y,
            color,
            tolerance,
        } => {
            let color = color.trim().to_string();
            if color.is_empty() {
                return None;
            }
            Some(ContextTrigger::Pixel {
                target,
                name: name.to_string(),
                x: *x,
                y: *y,
                color,
                tolerance: *tolerance,
            })
        }
        Trigger::ProcessClose { exe, match_mode } => {
            let exe = exe.trim().to_string();
            if exe.is_empty() {
                return None;
            }
            Some(ContextTrigger::ProcessClose {
                target,
                name: name.to_string(),
                exe,
                match_mode: *match_mode,
            })
        }
        Trigger::Image { path, threshold } => {
            let path = path.trim().to_string();
            if path.is_empty() {
                return None;
            }
            Some(ContextTrigger::Image {
                target,
                name: name.to_string(),
                path,
                threshold: *threshold,
            })
        }
        Trigger::InternalEvent { name: event } => {
            let event = event.trim().to_string();
            if event.is_empty() {
                return None;
            }
            Some(ContextTrigger::InternalEvent {
                target,
                name: name.to_string(),
                event,
            })
        }
        Trigger::Hotkey { .. } | Trigger::Mouse { .. } | Trigger::Manual => None,
    }
}

/// `LocalClock.weekday` is 0=Sunday…6=Saturday; schedule mask uses Mon=bit0…Sun=bit6.
fn schedule_weekday_bit(clock_weekday: u32) -> u8 {
    let plan_idx = if clock_weekday == 0 {
        6
    } else {
        clock_weekday.saturating_sub(1).min(6)
    };
    1u8 << plan_idx
}

fn file_watch_sig(path: &str) -> Option<(u64, u64)> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta
        .modified()
        .ok()?
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_secs();
    Some((modified, meta.len()))
}

fn clipboard_sequence() -> Option<u32> {
    #[cfg(windows)]
    {
        use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
        unsafe { Some(GetClipboardSequenceNumber()) }
    }
    #[cfg(not(windows))]
    {
        None
    }
}

fn clipboard_text(injector: &std::sync::Arc<dyn crate::input::MouseInjector>) -> Option<String> {
    injector.clipboard_get().ok()
}

fn user_idle_ms() -> u64 {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::GetTickCount;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
        unsafe {
            let mut info = LASTINPUTINFO {
                cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
                dwTime: 0,
            };
            if GetLastInputInfo(&mut info).as_bool() {
                let now = GetTickCount();
                return u64::from(now.wrapping_sub(info.dwTime));
            }
        }
        0
    }
    #[cfg(not(windows))]
    {
        0
    }
}

fn process_matches(exe: &str, match_mode: ExeMatchMode) -> bool {
    let needle = normalize_exe_name(exe);
    if needle.is_empty() {
        return false;
    }
    match match_mode {
        ExeMatchMode::Eq => crate::input::is_process_running(&needle),
        ExeMatchMode::Contains => crate::input::list_visible_process_exes()
            .iter()
            .any(|name| normalize_exe_name(name).contains(&needle)),
    }
}

fn image_matches(path: &str, threshold: u8) -> bool {
    let geom = crate::input::virtual_screen_geom();
    crate::screen_match::find_template_in_region(
        std::path::Path::new(path),
        geom.x,
        geom.y,
        geom.x + geom.w,
        geom.y + geom.h,
        threshold,
        4,
    )
    .ok()
    .flatten()
    .is_some()
}

fn pixel_matches(
    injector: &std::sync::Arc<dyn crate::input::MouseInjector>,
    x: i32,
    y: i32,
    color: &str,
    tolerance: u8,
) -> bool {
    let Ok((tr, tg, tb)) = parse_hex_rgb(color) else {
        return false;
    };
    let Ok((r, g, b)) = injector.read_pixel(x, y) else {
        return false;
    };
    let tol = tolerance as i32;
    (r as i32 - tr).abs() <= tol && (g as i32 - tg).abs() <= tol && (b as i32 - tb).abs() <= tol
}

fn parse_hex_rgb(color: &str) -> Result<(i32, i32, i32), ()> {
    let s = color.trim().trim_start_matches('#');
    if s.len() != 6 {
        return Err(());
    }
    let r = i32::from_str_radix(&s[0..2], 16).map_err(|_| ())?;
    let g = i32::from_str_radix(&s[2..4], 16).map_err(|_| ())?;
    let b = i32::from_str_radix(&s[4..6], 16).map_err(|_| ())?;
    Ok((r, g, b))
}

/// Parse trigger key stored as decimal (`"120"`) or hex (`"0x78"`).
pub fn parse_trigger_vk(key: &str) -> Option<u16> {
    let t = key.trim();
    if t.is_empty() {
        return None;
    }
    if let Some(hex) = t
        .strip_prefix("0x")
        .or_else(|| t.strip_prefix("0X"))
    {
        return u16::from_str_radix(hex, 16).ok();
    }
    t.parse::<u16>().ok()
}

/// WebView Ctrl+letter capture sometimes stores ASCII control codes (1–26).
pub fn normalize_trigger_vk(vk: u16, mods: crate::schema::KeyMods) -> u16 {
    if (1..=26).contains(&vk) && (mods.ctrl || mods.alt) {
        0x40 + vk
    } else {
        vk
    }
}

pub fn format_trigger_vk(vk: u16) -> String {
    format_vk_label(vk)
}

/// Human-readable label for common VKs (F-keys, letters, digits, navigation).
pub fn format_vk_label(vk: u16) -> String {
    match vk {
        0x70..=0x7B => format!("F{}", vk - 0x6F), // F1–F12
        0x30..=0x39 => format!("{}", (vk - 0x30) as u8), // 0–9
        0x41..=0x5A => format!("{}", char::from_u32(vk as u32).unwrap_or('?')),
        0x60..=0x69 => format!("Pavé {}", vk - 0x60),
        0x08 => "Retour".into(),
        0x09 => "Tab".into(),
        0x0D => "Entrée".into(),
        0x10 => "Shift".into(),
        0x11 => "Ctrl".into(),
        0x12 => "Alt".into(),
        0x13 => "Pause".into(),
        0x14 => "Verr Maj".into(),
        0x1B => "Échap".into(),
        0x20 => "Espace".into(),
        0x21 => "PgHaut".into(),
        0x22 => "PgBas".into(),
        0x23 => "Fin".into(),
        0x24 => "Début".into(),
        0x25 => "←".into(),
        0x26 => "↑".into(),
        0x27 => "→".into(),
        0x28 => "↓".into(),
        0x2D => "Inser".into(),
        0x2E => "Suppr".into(),
        0x5B | 0x5C => "Win".into(),
        0x5D => "Menu".into(),
        0x6A => "*".into(),
        0x6B => "+".into(),
        0x6C => "Sépar.".into(),
        0x6D => "-".into(),
        0x6E => ".".into(),
        0x6F => "/".into(),
        0x90 => "Verr Num".into(),
        0x91 => "Arrêt défil.".into(),
        _ => format!("0x{vk:X}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::input::{MouseButton, Point, RecordingInjector};
    use crate::schema::{ActionNode, MacroProcessFilterMode, Trigger, SCHEMA_VERSION_CURRENT};
    use crate::settings::ProcessFilter;
    use crate::stop_zones::{ClickSampleMode, StopZone, ZoneAction, ZoneKind};
    use std::sync::{Arc, Mutex};

    #[test]
    fn format_vk_label_common_keys() {
        assert_eq!(format_vk_label(0x13), "Pause");
        assert_eq!(format_vk_label(0x70), "F1");
        assert_eq!(format_vk_label(0x20), "Espace");
        assert_eq!(format_vk_label(0x0D), "Entrée");
        assert_eq!(format_vk_label(0xE8), "0xE8");
    }

    #[test]
    fn begin_run_emits_state_changed() {
        let app = AppState::with_injector(Arc::new(RecordingInjector::new()));
        let events = Arc::new(Mutex::new(Vec::new()));
        let events_clone = Arc::clone(&events);
        app.event_bus().subscribe(move |e| {
            events_clone.lock().unwrap().push(e);
        });

        app.begin_run().unwrap();
        assert_eq!(app.state(), EngineState::Running);

        let list = events.lock().unwrap();
        assert!(matches!(
            list.first(),
            Some(EngineEvent::StateChanged {
                from: EngineState::Idle,
                to: EngineState::Running
            })
        ));
    }

    #[test]
    fn clicker_point_capture_start_stop_is_guarded() {
        let app = AppState::with_injector(Arc::new(RecordingInjector::new()));
        assert!(app.stop_clicker_point_capture().is_err());
        app.start_clicker_point_capture().unwrap();
        assert!(
            app.start_clicker_point_capture().is_err(),
            "a second capture must be refused"
        );
        let (active, count, cancelled, points) = app.clicker_point_capture_state();
        assert!(active);
        assert_eq!(count, 0);
        assert!(!cancelled);
        assert!(points.is_empty());
        assert!(app.stop_clicker_point_capture().unwrap().is_empty());
        let (active2, count2, cancelled2, points2) = app.clicker_point_capture_state();
        assert!(!active2);
        assert_eq!(count2, 0);
        assert!(!cancelled2);
        assert!(points2.is_empty());
    }

    #[test]
    fn clicker_point_capture_refused_while_running() {
        let app = AppState::with_injector(Arc::new(RecordingInjector::new()));
        app.start_clicker(ClickerConfig {
            cps: 60.0,
            ..Default::default()
        })
        .unwrap();
        assert!(app.start_clicker_point_capture().is_err());
        app.stop_clicker();
    }

    #[test]
    fn request_cancel_sets_token() {
        let app = AppState::with_injector(Arc::new(RecordingInjector::new()));
        app.begin_run().unwrap();
        app.request_cancel();
        assert!(app.cancellation().is_cancelled());
    }

    #[test]
    fn start_clicker_emits_clicks_and_returns_idle() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cfg = ClickerConfig {
            button: MouseButton::Left,
            cps: 80.0,
            mode: ClickMode::Toggle,
            ..Default::default()
        };
        app.start_clicker(cfg).unwrap();
        assert_eq!(app.state(), EngineState::Running);

        std::thread::sleep(Duration::from_millis(80));
        app.stop_clicker();
        assert_eq!(app.state(), EngineState::Idle);
        assert!(inj.len() > 0);
        assert!(app.metrics().clicks_emitted > 0);
    }

    #[test]
    fn emergency_stop_returns_idle_quickly() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.start_clicker(ClickerConfig {
            button: MouseButton::Left,
            cps: 100.0,
            mode: ClickMode::Toggle,
            ..Default::default()
        })
        .unwrap();
        let t0 = std::time::Instant::now();
        app.emergency_stop();
        let elapsed = t0.elapsed();
        assert!(
            elapsed < Duration::from_millis(200),
            "emergency stop call took {elapsed:?}"
        );
        let deadline = std::time::Instant::now() + Duration::from_millis(500);
        while app.state() != EngineState::Idle && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(app.state(), EngineState::Idle);
    }

    #[test]
    fn respects_max_clicks_from_config() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let mut cfg = ClickerConfig {
            cps: 120.0,
            ..Default::default()
        };
        // Limits must be enabled, otherwise the session runs until cancelled.
        cfg.limits_enabled = true;
        cfg.limit_mode = crate::clicker::LimitMode::Clicks;
        cfg.max_clicks = Some(5);
        app.start_clicker(cfg).unwrap();
        std::thread::sleep(Duration::from_millis(200));
        app.join_worker_for_test();
        assert_eq!(app.state(), EngineState::Idle);
        assert_eq!(inj.len(), 5);
    }

    #[test]
    fn start_macro_runs_and_excludes_clicker() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_macro(MacroDocument {
            schema_version: SCHEMA_VERSION_CURRENT,
            name: "t".into(),
            description: String::new(),
            trigger: Trigger::Manual,
            repeat_count: 1,
            process_filter: MacroProcessFilterMode::default(),
            local_process_filter: ProcessFilter::default(),
            allow_network: false,
            allow_process: false,
            delay_scale: 1.0,
            on_error: Default::default(),
            tags: Vec::new(),
            kind: None,
            params: Vec::new(),
            retry_delay_ms: 250,
            on_error_goto: None,
            max_retries: 3,
            max_repeat_iterations: 10_000,
            param_defaults: Default::default(),
            return_vars: Vec::new(),
            coord_space: None,
            ref_x: None,
            ref_y: None,
            breakpoint_when: Default::default(),
            action_on_error: Default::default(),
            action_retry_delay_ms: Default::default(),
            action_on_error_goto: Default::default(),
            action_max_retries: Default::default(),
            window_relative: false,
            actions: vec![
                ActionNode::Delay {
                    id: "d0".into(),
                    ms: 500, enabled: None, repeat: None, note: None, breakpoint: None},
                ActionNode::MouseClick {
                    id: "a1".into(),
                    button: "left".into(),
                    x: None,
                    y: None, enabled: None, repeat: None, note: None, breakpoint: None, post_delay_ms: None, jitter_px: None, return_to_position: None, count: 1, repeat_mode: None, cps: None, initial_delay_ms: None, jitter_ms: None, hold_ms: None},
            ],
        });
        app.start_macro().unwrap();
        assert_eq!(app.state(), EngineState::Running);
        assert!(app
            .start_clicker(ClickerConfig::default())
            .unwrap_err()
            .contains("active"));
        std::thread::sleep(Duration::from_millis(600));
        app.join_worker_for_test();
        assert_eq!(app.state(), EngineState::Idle);
        assert_eq!(inj.len(), 1);
    }

    #[test]
    fn dry_run_never_uses_live_injector() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_macro(MacroDocument {
            schema_version: SCHEMA_VERSION_CURRENT,
            name: "t".into(),
            description: String::new(),
            trigger: Trigger::Manual,
            repeat_count: 1,
            process_filter: MacroProcessFilterMode::default(),
            local_process_filter: ProcessFilter::default(),
            allow_network: false,
            allow_process: false,
            delay_scale: 1.0,
            on_error: Default::default(),
            tags: Vec::new(),
            kind: None,
            params: Vec::new(),
            retry_delay_ms: 250,
            on_error_goto: None,
            max_retries: 3,
            max_repeat_iterations: 10_000,
            param_defaults: Default::default(),
            return_vars: Vec::new(),
            coord_space: None,
            ref_x: None,
            ref_y: None,
            breakpoint_when: Default::default(),
            action_on_error: Default::default(),
            action_retry_delay_ms: Default::default(),
            action_on_error_goto: Default::default(),
            action_max_retries: Default::default(),
            window_relative: false,
            actions: vec![ActionNode::MouseClick {
                id: "a1".into(),
                button: "left".into(),
                x: None,
                y: None,
                enabled: None,
                repeat: None,
                note: None,
                breakpoint: None,
                post_delay_ms: None,
                jitter_px: None,
                return_to_position: None,
                count: 1,
                repeat_mode: None,
                cps: None,
                initial_delay_ms: None,
                jitter_ms: None,
                hold_ms: None,
            }],
        });
        app.start_macro_inner("dry", None, true).unwrap();
        app.join_worker_for_test();
        assert_eq!(app.state(), EngineState::Idle);
        assert_eq!(inj.len(), 0);
    }

    #[test]
    fn pause_and_resume_macro() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_macro(MacroDocument {
            schema_version: SCHEMA_VERSION_CURRENT,
            name: "t".into(),
            description: String::new(),
            trigger: Trigger::Manual,
            repeat_count: 1,
            process_filter: MacroProcessFilterMode::default(),
            local_process_filter: ProcessFilter::default(),
            allow_network: false,
            allow_process: false,
            delay_scale: 1.0,
            on_error: Default::default(),
            tags: Vec::new(),
            kind: None,
            params: Vec::new(),
            retry_delay_ms: 250,
            on_error_goto: None,
            max_retries: 3,
            max_repeat_iterations: 10_000,
            param_defaults: Default::default(),
            return_vars: Vec::new(),
            coord_space: None,
            ref_x: None,
            ref_y: None,
            breakpoint_when: Default::default(),
            action_on_error: Default::default(),
            action_retry_delay_ms: Default::default(),
            action_on_error_goto: Default::default(),
            action_max_retries: Default::default(),
            window_relative: false,
            actions: vec![
                ActionNode::Delay {
                    id: "d0".into(),
                    ms: 30, enabled: None, repeat: None, note: None, breakpoint: None},
                ActionNode::MouseClick {
                    id: "a1".into(),
                    button: "left".into(),
                    x: None,
                    y: None, enabled: None, repeat: None, note: None, breakpoint: None, post_delay_ms: None, jitter_px: None, return_to_position: None, count: 1, repeat_mode: None, cps: None, initial_delay_ms: None, jitter_ms: None, hold_ms: None},
                ActionNode::Delay {
                    id: "d1".into(),
                    ms: 200, enabled: None, repeat: None, note: None, breakpoint: None},
                ActionNode::MouseClick {
                    id: "a2".into(),
                    button: "left".into(),
                    x: None,
                    y: None, enabled: None, repeat: None, note: None, breakpoint: None, post_delay_ms: None, jitter_px: None, return_to_position: None, count: 1, repeat_mode: None, cps: None, initial_delay_ms: None, jitter_ms: None, hold_ms: None},
            ],
        });
        app.start_macro().unwrap();
        std::thread::sleep(Duration::from_millis(50));
        app.pause_macro().unwrap();
        assert_eq!(app.state(), EngineState::Paused);
        let mid = inj.len();
        std::thread::sleep(Duration::from_millis(80));
        assert_eq!(inj.len(), mid);
        app.resume_macro().unwrap();
        std::thread::sleep(Duration::from_millis(250));
        app.join_worker_for_test();
        assert_eq!(app.state(), EngineState::Idle);
        assert_eq!(inj.len(), 2);
    }

    #[test]
    fn record_refused_while_running() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_macro(MacroDocument {
            schema_version: SCHEMA_VERSION_CURRENT,
            name: "t".into(),
            description: String::new(),
            trigger: Trigger::Manual,
            repeat_count: 1,
            process_filter: MacroProcessFilterMode::default(),
            local_process_filter: ProcessFilter::default(),
            allow_network: false,
            allow_process: false,
            delay_scale: 1.0,
            on_error: Default::default(),
            tags: Vec::new(),
            kind: None,
            params: Vec::new(),
            retry_delay_ms: 250,
            on_error_goto: None,
            max_retries: 3,
            max_repeat_iterations: 10_000,
            param_defaults: Default::default(),
            return_vars: Vec::new(),
            coord_space: None,
            ref_x: None,
            ref_y: None,
            breakpoint_when: Default::default(),
            action_on_error: Default::default(),
            action_retry_delay_ms: Default::default(),
            action_on_error_goto: Default::default(),
            action_max_retries: Default::default(),
            window_relative: false,
            actions: vec![ActionNode::Delay {
                id: "d0".into(),
                ms: 500, enabled: None, repeat: None, note: None, breakpoint: None}],
        });
        app.start_macro().unwrap();
        let err = app.start_record(false, RecordOptions::default()).unwrap_err();
        assert!(err.contains("running"));
        app.stop_engine();
    }

    #[test]
    fn play_refused_while_recording_flag() {
        let inj = Arc::new(RecordingInjector::new());
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        // Simulate ActiveKind::Record without installing OS hooks (non-portable).
        // start_record will fail on non-Windows; on Windows we only check gate after force.
        // Gate via ensure_idle_ready: mark recording by calling start_record if possible.
        match app.start_record(false, RecordOptions::default()) {
            Ok(()) => {
                let err = app.start_macro().unwrap_err();
                assert!(err.contains("record"));
                let _ = app.stop_record();
            }
            Err(_) => {
                // Platform without hooks — still assert default macro hotkey is F9.
                assert_eq!(app.hotkey_bindings().macro_vk, 0x78);
            }
        }
    }


    fn start_zone_cfg() -> ClickerConfig {
        let mut cfg = ClickerConfig {
            cps: 80.0,
            mode: ClickMode::Toggle,
            stop_zones: vec![StopZone::Custom {
                id: "start".into(),
                x: 0,
                y: 0,
                width: 80,
                height: 80,
                action: ZoneAction::Start,
                kind: ZoneKind::Safety,
                color: String::new(),
                click_mode: ClickSampleMode::Random,
            }],
            ..Default::default()
        };
        cfg.limits_enabled = true;
        cfg.limit_mode = crate::clicker::LimitMode::Clicks;
        cfg.max_clicks = Some(3);
        cfg
    }

    #[test]
    fn start_zone_launches_idle_session_on_enter() {
        let inj = Arc::new(RecordingInjector::new());
        // Seed outside the Start zone so the first Idle poll does not fire.
        inj.set_cursor(Point { x: 400, y: 400 });
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_zone_screen(ScreenGeom::from_size(1920, 1080));
        app.set_clicker_config(start_zone_cfg());

        // Let the arm thread seed occupancy (outside → was_in_start=false).
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(app.state(), EngineState::Idle);

        inj.set_cursor(Point { x: 20, y: 20 });
        let deadline = Instant::now() + Duration::from_millis(800);
        while app.state() != EngineState::Running && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(
            app.state(),
            EngineState::Running,
            "entering Start zone should launch clicker"
        );
        app.stop_clicker();
        assert_eq!(app.state(), EngineState::Idle);
    }

    #[test]
    fn start_zone_no_relaunch_while_cursor_stays() {
        let inj = Arc::new(RecordingInjector::new());
        inj.set_cursor(Point { x: 400, y: 400 });
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_zone_screen(ScreenGeom::from_size(1920, 1080));
        app.set_clicker_config(start_zone_cfg());
        std::thread::sleep(Duration::from_millis(50));

        inj.set_cursor(Point { x: 20, y: 20 });
        let deadline = Instant::now() + Duration::from_millis(800);
        while app.state() != EngineState::Running && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(app.state(), EngineState::Running);
        app.stop_clicker();
        assert_eq!(app.state(), EngineState::Idle);

        // Cursor still in Start — must not relaunch without leave+re-enter.
        std::thread::sleep(Duration::from_millis(120));
        assert_eq!(
            app.state(),
            EngineState::Idle,
            "staying in Start after stop must not relaunch"
        );

        inj.set_cursor(Point { x: 400, y: 400 });
        std::thread::sleep(Duration::from_millis(50));
        inj.set_cursor(Point { x: 20, y: 20 });
        let deadline2 = Instant::now() + Duration::from_millis(800);
        while app.state() != EngineState::Running && Instant::now() < deadline2 {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(
            app.state(),
            EngineState::Running,
            "leave then re-enter Start should launch again"
        );
        app.stop_clicker();
    }

    #[test]
    fn start_zone_uses_config_resolver() {
        let inj = Arc::new(RecordingInjector::new());
        inj.set_cursor(Point { x: 400, y: 400 });
        let app = AppState::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        app.set_zone_screen(ScreenGeom::from_size(1920, 1080));

        // Live config (Idle hit-test) allows 3 clicks; resolver launches with 1.
        let mut live = start_zone_cfg();
        live.max_clicks = Some(3);
        app.set_clicker_config(live);

        let mut launch = start_zone_cfg();
        launch.max_clicks = Some(1);
        let launch = Arc::new(Mutex::new(launch));
        {
            let launch = Arc::clone(&launch);
            app.set_start_zone_config_resolver(Arc::new(move || {
                launch.lock().expect("launch cfg").clone()
            }));
        }

        std::thread::sleep(Duration::from_millis(50));
        inj.set_cursor(Point { x: 20, y: 20 });
        let deadline = Instant::now() + Duration::from_millis(800);
        while app.state() != EngineState::Running && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(app.state(), EngineState::Running);

        let done = Instant::now() + Duration::from_millis(500);
        while app.state() == EngineState::Running && Instant::now() < done {
            std::thread::sleep(Duration::from_millis(10));
        }
        app.join_worker_for_test();
        assert_eq!(
            app.metrics().clicks_emitted,
            1,
            "resolver config max_clicks=1 should apply"
        );
        assert_eq!(app.state(), EngineState::Idle);
    }
}

fn actions_have_sensitive(actions: &[ActionNode]) -> bool {
    for a in actions {
        match a {
            ActionNode::SystemShutdown { .. }
            | ActionNode::SystemSleep { .. }
            | ActionNode::FileDelete { .. }
            | ActionNode::FolderDelete { .. } => return true,
            ActionNode::ControlIf {
                then, else_branch, ..
            } => {
                if actions_have_sensitive(then) || actions_have_sensitive(else_branch) {
                    return true;
                }
            }
            ActionNode::ControlWhile { body, .. } | ActionNode::MetaGroup { actions: body, .. } => {
                if actions_have_sensitive(body) {
                    return true;
                }
            }
            ActionNode::ClickLoop { actions: body, .. } => {
                if actions_have_sensitive(body) {
                    return true;
                }
            }
            _ => {}
        }
    }
    false
}
