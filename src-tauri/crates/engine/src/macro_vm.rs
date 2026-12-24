use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::actions::registry::{ActionContext, ActionError, ActionHandler, ActionRegistry};
use crate::actions::stub::NoopHandler;
use crate::cancel::CancellationToken;
use crate::env::MacroEnv;
use crate::event_bus::{EngineEvent, EventBus, LogLevel};
use crate::input::{MouseButton, MouseInjector, Point, RecordingInjector, TrackingInjector};
use crate::pause::PauseGate;
use crate::scheduler::wait_until;
use crate::schema::{
    ActionNode, Condition, MacroDocument, MacroOnError, MacroProcessFilterMode, MacroValue,
};
use std::collections::{HashMap, HashSet};
use crate::settings::ProcessFilter;
use std::sync::Mutex;

/// xorshift64* — deterministic-enough jitter RNG (no Instant elapsed).
struct JitterRng {
    state: u64,
}

impl JitterRng {
    fn new() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9E37_79B9_7F4A_7C15);
        Self {
            state: nanos | 1,
        }
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.state = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }

    fn signed(&mut self, mag: u32) -> i32 {
        if mag == 0 {
            return 0;
        }
        let span = 2 * u64::from(mag) + 1;
        (self.next_u64() % span) as i32 - mag as i32
    }

    fn signed_u64(&mut self, mag: u64) -> i64 {
        if mag == 0 {
            return 0;
        }
        let span = 2 * mag + 1;
        (self.next_u64() % span) as i64 - mag as i64
    }
}

fn scaled_delay_ms(ms: u64, delay_scale: f64) -> u64 {
    ((ms as f64) * delay_scale).round().max(0.0) as u64
}

fn parse_structured_value(raw: &str) -> MacroValue {
    let trimmed = raw.trim();
    if (trimmed.starts_with('[') && trimmed.ends_with(']'))
        || (trimmed.starts_with('{') && trimmed.ends_with('}'))
    {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
            return crate::json_path::json_to_macro_value(&v);
        }
    }
    MacroValue::String(raw.to_string())
}

fn apply_delay_jitter(ms: u64, jitter_ms: u64, rng: &mut JitterRng) -> u64 {
    if ms == 0 && jitter_ms == 0 {
        return 0;
    }
    let jittered = ms as i64 + rng.signed_u64(jitter_ms);
    jittered.max(0) as u64
}

fn path_to_key(path: &[usize]) -> String {
    path.iter()
        .map(|i| i.to_string())
        .collect::<Vec<_>>()
        .join(".")
}

fn parse_path_key(s: &str) -> Option<Vec<usize>> {
    if s.trim().is_empty() {
        return None;
    }
    let mut out = Vec::new();
    for part in s.split('.') {
        out.push(part.parse().ok()?);
    }
    Some(out)
}

/// Slice the action tree so execution starts at `path` (inclusive) within its sibling list.
pub fn actions_from_path(actions: &[ActionNode], path: &[usize]) -> Result<Vec<ActionNode>, String> {
    if path.is_empty() {
        return Ok(actions.to_vec());
    }
    let mut list = actions;
    let mut depth = 0;
    while depth < path.len() {
        let idx = path[depth];
        if depth + 1 == path.len() {
            if idx >= list.len() {
                return Err(format!("from_path index {idx} hors limites"));
            }
            return Ok(list[idx..].to_vec());
        }
        let node = list
            .get(idx)
            .ok_or_else(|| format!("from_path index {idx} hors limites"))?;
        match node {
            ActionNode::ControlIf {
                then,
                else_branch,
                ..
            } => {
                let branch = *path
                    .get(depth + 1)
                    .ok_or_else(|| "from_path branche manquante".to_string())?;
                let branch_list: &[ActionNode] = if branch == 0 {
                    then.as_slice()
                } else {
                    else_branch.as_slice()
                };
                if depth + 2 == path.len() {
                    // Path points at the branch itself → run whole branch.
                    return Ok(branch_list.to_vec());
                }
                list = branch_list;
                depth += 2;
            }
            ActionNode::ControlWhile { body, .. }
            | ActionNode::MetaGroup { actions: body, .. }
            | ActionNode::ClickLoop { actions: body, .. } => {
                let branch = *path
                    .get(depth + 1)
                    .ok_or_else(|| "from_path branche manquante".to_string())?;
                if branch != 0 {
                    return Err("from_path: branche invalide pour while/groupe/click.loop".into());
                }
                if depth + 2 == path.len() {
                    return Ok(body.clone());
                }
                list = body.as_slice();
                depth += 2;
            }
            _ => {
                return Err(
                    "from_path ne peut naviguer que dans if / while / groupe".into(),
                );
            }
        }
    }
    Ok(list.to_vec())
}

/// Handoff from macro VM → dedicated clicker session.
#[derive(Debug, Clone)]
pub enum ClickerHandoff {
    Preset(String),
    Config(crate::clicker::ClickerConfig),
}

/// Callback to hand off from a running macro to a clicker session (AppState).
pub type StartClickerCallback =
    Arc<dyn Fn(ClickerHandoff) -> Result<(), ActionError> + Send + Sync>;

/// Executes parsed macros via ActionRegistry (real injection when configured).
pub struct MacroVm {
    registry: ActionRegistry,
    injector: Arc<dyn MouseInjector>,
    start_clicker: Option<StartClickerCallback>,
    skip_until: Mutex<Option<Vec<usize>>>,
    /// Debug step: pause after each completed action when armed.
    step_once: Mutex<bool>,
    /// Run only until this path (inclusive), then stop the slice.
    stop_after: Mutex<Option<Vec<usize>>>,
    /// When set, only this group path is executed.
    group_only: Mutex<Option<Vec<usize>>>,
    /// Pause after each completed action (debugger step).
    step_mode: Mutex<bool>,
    /// Halt the rest of the run after a debug stop-after / group.
    debug_halt: Mutex<bool>,
    retry_delay_ms: Mutex<u64>,
    breakpoint_when: Mutex<HashMap<String, Condition>>,
    last_condition: Mutex<Option<String>>,
    action_on_error: Mutex<HashMap<String, MacroOnError>>,
    action_retry_delay_ms: Mutex<HashMap<String, u64>>,
    action_on_error_goto: Mutex<HashMap<String, String>>,
    action_max_retries: Mutex<HashMap<String, u32>>,
    on_error_goto: Mutex<Option<String>>,
    max_retries: Mutex<u32>,
    max_repeat_iterations: Mutex<u32>,
    goto_hops: Mutex<u32>,
    dry_run: Mutex<bool>,
    seed_vars: Mutex<Vec<(String, MacroValue)>>,
    session_skip: Mutex<HashSet<String>>,
    window_relative: Mutex<bool>,
    coord_space: Mutex<Option<String>>,
    ref_xy: Mutex<(i32, i32)>,
}

impl MacroVm {
    /// Production VM with the given injector.
    pub fn with_injector(injector: Arc<dyn MouseInjector>) -> Self {
        Self::with_injector_and_clicker(injector, None)
    }

    /// Production VM with optional clicker handoff callback.
    pub fn with_injector_and_clicker(
        injector: Arc<dyn MouseInjector>,
        start_clicker: Option<StartClickerCallback>,
    ) -> Self {
        let injector: Arc<dyn MouseInjector> =
            Arc::new(TrackingInjector::new(injector));
        let mut registry = ActionRegistry::new();
        registry.register(
            "mouse.click",
            Arc::new(MouseClickHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register(
            "mouse.move",
            Arc::new(MouseMoveHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register(
            "mouse.down",
            Arc::new(MouseDownHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register(
            "mouse.up",
            Arc::new(MouseUpHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register(
            "mouse.wheel",
            Arc::new(MouseWheelHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register("delay", Arc::new(DelayHandler));
        registry.register("process.run", Arc::new(ProcessRunHandler));
        registry.register("http.request", Arc::new(HttpRequestHandler));
        registry.register(
            "key.tap",
            Arc::new(KeyTapHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register(
            "key.down",
            Arc::new(KeyDownHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register(
            "key.up",
            Arc::new(KeyUpHandler {
                injector: Arc::clone(&injector),
            }),
        );
        registry.register("noop", Arc::new(NoopHandler));
        Self {
            registry,
            injector,
            start_clicker,
            skip_until: Mutex::new(None),
            step_once: Mutex::new(false),
            stop_after: Mutex::new(None),
            group_only: Mutex::new(None),
            step_mode: Mutex::new(false),
            debug_halt: Mutex::new(false),
            retry_delay_ms: Mutex::new(250),
            breakpoint_when: Mutex::new(HashMap::new()),
            last_condition: Mutex::new(None),
            action_on_error: Mutex::new(HashMap::new()),
            action_retry_delay_ms: Mutex::new(HashMap::new()),
            action_on_error_goto: Mutex::new(HashMap::new()),
            action_max_retries: Mutex::new(HashMap::new()),
            on_error_goto: Mutex::new(None),
            max_retries: Mutex::new(3),
            max_repeat_iterations: Mutex::new(10_000),
            goto_hops: Mutex::new(0),
            dry_run: Mutex::new(false),
            seed_vars: Mutex::new(Vec::new()),
            session_skip: Mutex::new(HashSet::new()),
            window_relative: Mutex::new(false),
            coord_space: Mutex::new(None),
            ref_xy: Mutex::new((0, 0)),
        }
    }

    fn map_window_xy(&self, x: i32, y: i32) -> (i32, i32) {
        let space = self
            .coord_space
            .lock()
            .expect("coord space")
            .clone()
            .unwrap_or_else(|| {
                if *self.window_relative.lock().expect("window rel") {
                    "window".into()
                } else {
                    "absolute".into()
                }
            });
        match space.as_str() {
            "reference" => {
                let (ox, oy) = *self.ref_xy.lock().expect("ref xy");
                (x + ox, y + oy)
            }
            "window" => match crate::input::foreground_window_origin() {
                Some((ox, oy)) => (x + ox, y + oy),
                None => (x, y),
            },
            _ => (x, y),
        }
    }

    pub fn set_dry_run(&self, on: bool) {
        *self.dry_run.lock().expect("dry run") = on;
    }

    pub fn set_seed_vars(&self, seed: Vec<(String, MacroValue)>) {
        *self.seed_vars.lock().expect("seed") = seed;
    }

    fn is_dry_run(&self) -> bool {
        *self.dry_run.lock().expect("dry run")
    }

    pub fn release_held(&self) {
        let _ = self.injector.release_held_inputs();
    }

    pub fn arm_step_once(&self) {
        *self.step_once.lock().expect("step lock") = true;
    }

    pub fn set_step_mode(&self, on: bool) {
        *self.step_mode.lock().expect("step mode lock") = on;
        if on {
            *self.step_once.lock().expect("step lock") = true;
        }
    }

    pub fn set_stop_after(&self, path: Option<Vec<usize>>) {
        *self.stop_after.lock().expect("stop lock") = path;
    }

    pub fn set_group_only(&self, path: Option<Vec<usize>>) {
        *self.group_only.lock().expect("group lock") = path;
    }

    pub fn skip_action_once(&self, id: String) {
        self.session_skip.lock().expect("skip ids").insert(id);
    }

    fn halted(&self) -> bool {
        *self.debug_halt.lock().expect("halt lock")
    }

    fn configure_from_doc(&self, doc: &MacroDocument) {
        *self.retry_delay_ms.lock().expect("retry lock") = doc.retry_delay_ms;
        *self.breakpoint_when.lock().expect("bp lock") = doc.breakpoint_when.clone();
        *self.action_on_error.lock().expect("on error lock") = doc.action_on_error.clone();
        *self.action_retry_delay_ms.lock().expect("retry map lock") =
            doc.action_retry_delay_ms.clone();
        *self.action_on_error_goto.lock().expect("goto map") = doc.action_on_error_goto.clone();
        *self.action_max_retries.lock().expect("max retries map") = doc.action_max_retries.clone();
        *self.on_error_goto.lock().expect("goto label") = doc.on_error_goto.clone();
        *self.max_retries.lock().expect("max retries") = doc.max_retries.max(0);
        *self.max_repeat_iterations.lock().expect("max repeat") =
            if doc.max_repeat_iterations == 0 {
                10_000
            } else {
                doc.max_repeat_iterations
            };
        *self.goto_hops.lock().expect("goto hops") = 0;
        *self.debug_halt.lock().expect("halt lock") = false;
        *self.last_condition.lock().expect("cond lock") = None;
        *self.skip_until.lock().expect("skip lock") = None;
        self.session_skip.lock().expect("skip ids").clear();
        *self.window_relative.lock().expect("window rel") = doc.window_relative;
        *self.coord_space.lock().expect("coord space") = doc.coord_space.clone();
        *self.ref_xy.lock().expect("ref xy") = (doc.ref_x.unwrap_or(0), doc.ref_y.unwrap_or(0));
    }

    fn publish_action_failed(
        &self,
        bus: &EventBus,
        action: &ActionNode,
        path: &[usize],
        err: &ActionError,
    ) {
        let kind = match err {
            ActionError::Cancelled => "cancelled",
            ActionError::FlowBreak
            | ActionError::FlowContinue
            | ActionError::FlowGoto(_)
            | ActionError::FlowCheckpoint(_) => "flow",
            ActionError::Message(_) => "message",
            ActionError::UnknownType(_) => "unknownType",
        };
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        bus.publish(EngineEvent::ActionFailed {
            action_id: action.id().to_string(),
            path: path.to_vec(),
            error_kind: kind.into(),
            message: err.to_string(),
            timestamp_ms: ts,
        });
    }

    fn publish_env(&self, env: &MacroEnv, bus: &EventBus, force: bool) {
        use std::sync::atomic::{AtomicU64, Ordering};
        static LAST_ENV_SNAP_MS: AtomicU64 = AtomicU64::new(0);
        let wall = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let prev = LAST_ENV_SNAP_MS.load(Ordering::Relaxed);
        if !force && wall.saturating_sub(prev) < 120 && prev != 0 {
            return;
        }
        LAST_ENV_SNAP_MS.store(wall, Ordering::Relaxed);
        let snap = env.snapshot();
        let vars: Vec<(String, String)> = snap
            .iter()
            .map(|(k, v)| (k.clone(), crate::env::value_to_string_pub(v)))
            .collect();
        let types: Vec<(String, String)> = snap
            .iter()
            .map(|(k, v)| {
                let ty = match v {
                    MacroValue::Bool(_) => "bool",
                    MacroValue::Number(_) => "number",
                    MacroValue::String(_) => "string",
                    MacroValue::List(_) => "list",
                    MacroValue::Object(_) => "object",
                };
                (k.clone(), ty.to_string())
            })
            .collect();
        let condition = self.last_condition.lock().expect("cond lock").clone();
        bus.publish(EngineEvent::EnvSnapshot {
            vars,
            types,
            condition,
        });
    }

    fn pause_for_debug(
        &self,
        pause: &PauseGate,
        cancel: &CancellationToken,
        bus: &EventBus,
        env: &MacroEnv,
        top_index: usize,
        path: &[usize],
        macro_name: &str,
        display_path: &str,
    ) -> Result<(), ActionError> {
        self.publish_env(env, bus, true);
        bus.publish(EngineEvent::BreakpointHit {
            index: top_index,
            path: path.to_vec(),
        });
        bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: format!("« {macro_name} » · pause debug · étape {display_path}"),
        });
        pause.pause();
        if !pause.wait_while_paused(|| cancel.is_cancelled()) {
            return Err(ActionError::Cancelled);
        }
        Ok(())
    }

    fn wait_retry_delay(
        &self,
        delay_ms: u64,
        cancel: &CancellationToken,
        pause: &PauseGate,
    ) -> Result<(), ActionError> {
        let deadline = Instant::now() + Duration::from_millis(delay_ms);
        while Instant::now() < deadline {
            if cancel.is_cancelled() {
                return Err(ActionError::Cancelled);
            }
            if !pause.wait_while_paused(|| cancel.is_cancelled()) {
                return Err(ActionError::Cancelled);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }

    /// Test-friendly defaults (recording injector, no OS clicks).
    pub fn with_defaults() -> Self {
        Self::with_injector(Arc::new(RecordingInjector::new()))
    }

    pub fn run(
        &self,
        doc: &MacroDocument,
        cancel: &CancellationToken,
        pause: &PauseGate,
        bus: &EventBus,
    ) -> Result<Vec<String>, ActionError> {
        self.run_with_process_filter(doc, cancel, pause, bus, None)
    }

    /// Nested run: seed child env from parent args, return final env for returns mapping.
    pub fn run_seeded(
        &self,
        doc: &MacroDocument,
        cancel: &CancellationToken,
        pause: &PauseGate,
        bus: &EventBus,
        seed: &[(String, MacroValue)],
    ) -> Result<MacroEnv, ActionError> {
        self.configure_from_doc(doc);
        let mut trace = Vec::new();
        let mut env = MacroEnv::new();
        env.set_probe(Some(Arc::new(
            crate::condition_probe::InjectorConditionProbe::new(Arc::clone(&self.injector)),
        )));
        for (name, value) in seed {
            env.set(name.clone(), value.clone());
        }
        for (name, value) in &doc.param_defaults {
            if env.get(name).is_none() {
                env.set(name.clone(), value.clone());
            }
        }
        let effective_filter = effective_process_filter(doc, None);
        let mut iteration = 0u32;
        let max_inf = *self.max_repeat_iterations.lock().expect("max repeat");
        loop {
            if doc.repeat_count > 0 && iteration >= doc.repeat_count {
                break;
            }
            if doc.repeat_count == 0 && iteration >= max_inf {
                return Err(ActionError::Message(format!(
                    "repeatCount infini : plafond {max_inf} atteint"
                )));
            }
            if cancel.is_cancelled() {
                let _ = self.injector.release_held_inputs();
                return Err(ActionError::Cancelled);
            }
            if !pause.wait_while_paused(|| cancel.is_cancelled()) {
                let _ = self.injector.release_held_inputs();
                return Err(ActionError::Cancelled);
            }

            if let Err(e) = self.execute_root(
                &doc.actions,
                &mut env,
                cancel,
                pause,
                bus,
                iteration,
                &mut trace,
                &doc.name,
                effective_filter.as_ref(),
                doc.allow_network,
                doc.allow_process,
                doc.delay_scale,
                doc.on_error,
            ) {
                let _ = self.injector.release_held_inputs();
                return Err(e);
            }

            iteration = iteration.saturating_add(1);
            if doc.repeat_count == 0 {
                continue;
            }
            if iteration >= doc.repeat_count {
                break;
            }
        }
        let _ = trace;
        let _ = self.injector.release_held_inputs();
        Ok(env)
    }

    pub fn run_with_process_filter(
        &self,
        doc: &MacroDocument,
        cancel: &CancellationToken,
        pause: &PauseGate,
        bus: &EventBus,
        process_filter: Option<Arc<Mutex<ProcessFilter>>>,
    ) -> Result<Vec<String>, ActionError> {
        self.run_from_path(doc, cancel, pause, bus, process_filter, None)
    }

    /// Run the macro starting at `from_path` (same encoding as the UI action tree).
    /// When `from_path` is set, only that action and its following siblings in the
    /// same list are executed (parent control.if wrappers are not re-run).
    pub fn run_from_path(
        &self,
        doc: &MacroDocument,
        cancel: &CancellationToken,
        pause: &PauseGate,
        bus: &EventBus,
        process_filter: Option<Arc<Mutex<ProcessFilter>>>,
        from_path: Option<&[usize]>,
    ) -> Result<Vec<String>, ActionError> {
        let sliced = match from_path {
            None | Some([]) => None,
            Some(path) => Some(actions_from_path(&doc.actions, path).map_err(ActionError::Message)?),
        };
        // Avoid cloning the whole document when running from the start.
        let owned;
        let run_doc: &MacroDocument = match sliced {
            Some(actions) => {
                owned = {
                    let mut d = doc.clone();
                    d.actions = actions;
                    d
                };
                &owned
            }
            None => doc,
        };
        self.configure_from_doc(doc);
        let mut trace = Vec::new();
        let mut env = MacroEnv::new();
        env.set_probe(Some(Arc::new(
            crate::condition_probe::InjectorConditionProbe::new(Arc::clone(&self.injector)),
        )));
        for (name, value) in self.seed_vars.lock().expect("seed").clone() {
            env.set(name, value);
        }
        let effective_filter = effective_process_filter(run_doc, process_filter);
        let mut iteration = 0u32;
        let max_inf = *self.max_repeat_iterations.lock().expect("max repeat");
        loop {
            if run_doc.repeat_count > 0 && iteration >= run_doc.repeat_count {
                break;
            }
            if run_doc.repeat_count == 0 && iteration >= max_inf {
                return Err(ActionError::Message(format!(
                    "repeatCount infini : plafond {max_inf} atteint"
                )));
            }
            if cancel.is_cancelled() {
                let _ = self.injector.release_held_inputs();
                return Err(ActionError::Cancelled);
            }
            if !pause.wait_while_paused(|| cancel.is_cancelled()) {
                let _ = self.injector.release_held_inputs();
                return Err(ActionError::Cancelled);
            }

            if let Err(e) = self.execute_root(
                &run_doc.actions,
                &mut env,
                cancel,
                pause,
                bus,
                iteration,
                &mut trace,
                &run_doc.name,
                effective_filter.as_ref(),
                run_doc.allow_network,
                run_doc.allow_process,
                run_doc.delay_scale,
                run_doc.on_error,
            ) {
                let _ = self.injector.release_held_inputs();
                return Err(e);
            }

            iteration = iteration.saturating_add(1);
            if run_doc.repeat_count == 0 {
                continue;
            }
            if iteration >= run_doc.repeat_count {
                break;
            }
        }
        let _ = self.injector.release_held_inputs();
        Ok(trace)
    }

    /// Wait while the process filter blocks. Prefer target-window exe for background actions.
    fn wait_while_process_blocked(
        &self,
        process_filter: Option<&Arc<Mutex<ProcessFilter>>>,
        cancel: &CancellationToken,
        target_exe: Option<&str>,
        bus: &EventBus,
        macro_name: &str,
    ) -> Result<(), ActionError> {
        let Some(shared) = process_filter else {
            return Ok(());
        };
        if self.is_dry_run() {
            return Ok(());
        }
        let mut logged = false;
        loop {
            if cancel.is_cancelled() {
                return Err(ActionError::Cancelled);
            }
            let (allowed, current) = {
                let Ok(filter) = shared.lock() else {
                    return Ok(());
                };
                if !filter.enabled {
                    return Ok(());
                }
                let exe = target_exe
                    .map(|s| s.to_string())
                    .or_else(|| self.injector.foreground_exe());
                (filter.allows(exe.as_deref()), exe)
            };
            if allowed {
                return Ok(());
            }
            if !logged {
                let exe = current.unwrap_or_else(|| "?".into());
                bus.publish(EngineEvent::Log {
                    level: LogLevel::Info,
                    message: format!(
                        "« {macro_name} » · filtre processus · en attente ({exe})"
                    ),
                });
                logged = true;
            }
            std::thread::sleep(Duration::from_millis(40));
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn execute_root(
        &self,
        actions: &[ActionNode],
        env: &mut MacroEnv,
        cancel: &CancellationToken,
        pause: &PauseGate,
        bus: &EventBus,
        repeat: u32,
        trace: &mut Vec<String>,
        macro_name: &str,
        process_filter: Option<&Arc<Mutex<ProcessFilter>>>,
        allow_network: bool,
        allow_process: bool,
        delay_scale: f64,
        on_error: MacroOnError,
    ) -> Result<(), ActionError> {
        let mut hops = 0u32;
        loop {
            match self.execute_actions(
                actions,
                env,
                cancel,
                pause,
                bus,
                repeat,
                &[],
                trace,
                macro_name,
                process_filter,
                allow_network,
                allow_process,
                delay_scale,
                on_error,
            ) {
                Ok(()) => {
                    if self.skip_until.lock().expect("skip lock").is_some() {
                        return Err(ActionError::Message(
                            "checkpoint.resume: cible introuvable".into(),
                        ));
                    }
                    return Ok(());
                }
                Err(ActionError::FlowCheckpoint(path)) => {
                    hops = hops.saturating_add(1);
                    if hops > 10_000 {
                        return Err(ActionError::Message(
                            "checkpoint.resume: trop de sauts".into(),
                        ));
                    }
                    *self.skip_until.lock().expect("skip lock") = Some(path);
                }
                Err(e) => return Err(e),
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn execute_actions(
        &self,
        actions: &[ActionNode],
        env: &mut MacroEnv,
        cancel: &CancellationToken,
        pause: &PauseGate,
        bus: &EventBus,
        repeat: u32,
        path_prefix: &[usize],
        trace: &mut Vec<String>,
        macro_name: &str,
        process_filter: Option<&Arc<Mutex<ProcessFilter>>>,
        allow_network: bool,
        allow_process: bool,
        delay_scale: f64,
        on_error: MacroOnError,
    ) -> Result<(), ActionError> {
        let delay_scale = if delay_scale.is_finite() && delay_scale > 0.0 {
            delay_scale.clamp(0.05, 20.0)
        } else {
            1.0
        };
        let mut index = 0usize;
        while index < actions.len() {
            let action = &actions[index];
            if cancel.is_cancelled() {
                return Err(ActionError::Cancelled);
            }
            if *self.debug_halt.lock().expect("halt lock") {
                return Ok(());
            }
            if !pause.wait_while_paused(|| cancel.is_cancelled()) {
                return Err(ActionError::Cancelled);
            }
            let target_exe = process_filter_exe_for_action(action);
            self.wait_while_process_blocked(
                process_filter,
                cancel,
                target_exe.as_deref(),
                bus,
                macro_name,
            )?;

            env.set_foreground_exe(self.injector.foreground_exe());

            let mut path = path_prefix.to_vec();
            path.push(index);
            let top_index = path.first().copied().unwrap_or(index);
            let skip_target = self.skip_until.lock().expect("skip lock").clone();
            if let Some(target) = skip_target {
                if path == target {
                    *self.skip_until.lock().expect("skip lock") = None;
                } else if !(target.len() > path.len() && target.starts_with(&path)) {
                    index += 1;
                    continue;
                }
            }
            if let Some(group) = self.group_only.lock().expect("group lock").clone() {
                let inside = path.starts_with(&group) || group.starts_with(&path);
                if !inside {
                    index += 1;
                    continue;
                }
            }

            // Display 1-based repeat / path to users (internal loop stays 0-based).
            let display_repeat = repeat.saturating_add(1);
            let display_path = path
                .iter()
                .map(|i| (i + 1).to_string())
                .collect::<Vec<_>>()
                .join(".");

            if !action.is_enabled() {
                bus.publish(EngineEvent::Log {
                    level: LogLevel::Info,
                    message: format!(
                        "« {macro_name} » · passe {display_repeat} · étape {display_path} · skip (désactivée)"
                    ),
                });
                index += 1;
                continue;
            }
            if self
                .session_skip
                .lock()
                .expect("skip ids")
                .remove(action.id())
            {
                bus.publish(EngineEvent::Log {
                    level: LogLevel::Info,
                    message: format!(
                        "« {macro_name} » · passe {display_repeat} · étape {display_path} · skip (session)"
                    ),
                });
                index += 1;
                continue;
            }
            let on_error = self
                .action_on_error
                .lock()
                .expect("on error lock")
                .get(action.id())
                .copied()
                .unwrap_or(on_error);
            if let Some(delay) = self
                .action_retry_delay_ms
                .lock()
                .expect("retry map lock")
                .get(action.id())
                .copied()
            {
                *self.retry_delay_ms.lock().expect("retry lock") = delay;
            }

            let saved_retry = *self.retry_delay_ms.lock().expect("retry lock");
            let step_times = action.step_repeat();
            let mut goto_index: Option<usize> = None;
            for step_i in 0..step_times {
            if cancel.is_cancelled() {
                return Err(ActionError::Cancelled);
            }
            bus.publish(EngineEvent::ActionStarted {
                index: top_index,
                path: path.clone(),
                repeat: display_repeat,
            });
            self.publish_env(env, bus, false);
            bus.publish(EngineEvent::Log {
                level: LogLevel::Info,
                message: format!(
                    "« {macro_name} » · passe {display_repeat} · étape {display_path}{} · {}",
                    if step_times > 1 {
                        format!(" · ×{}/{}", step_i + 1, step_times)
                    } else {
                        String::new()
                    },
                    action_kind_label(action)
                ),
            });

            let breakpoint_cond_ok = if action.has_breakpoint() {
                let map = self.breakpoint_when.lock().expect("bp lock").clone();
                match map.get(action.id()) {
                    Some(c) => env.eval_condition(c).unwrap_or(false),
                    None => action
                        .breakpoint_condition()
                        .map(|c| env.eval_condition(c).unwrap_or(false))
                        .unwrap_or(true),
                }
            } else {
                false
            };
            if action.has_breakpoint() && breakpoint_cond_ok {
                self.pause_for_debug(
                    pause,
                    cancel,
                    bus,
                    env,
                    top_index,
                    &path,
                    macro_name,
                    &display_path,
                )?;
            }

            let step_started = Instant::now();
            let mut attempts = 0u32;
            let step_result: Result<(), ActionError> = loop {
            let attempt: Result<(), ActionError> = (|| {
            match action {
                ActionNode::MouseClick {
                    id,
                    button,
                    x,
                    y,
                    count,
                    post_delay_ms,
                    jitter_px,
                    return_to_position,
                    repeat_mode,
                    cps,
                    initial_delay_ms,
                    jitter_ms,
                    hold_ms,
                    ..
                } => {
                    let mut rng = JitterRng::new();
                    let return_pos = if return_to_position.unwrap_or(false) {
                        Some(
                            self.injector
                                .cursor_position()
                                .unwrap_or(Point { x: 0, y: 0 }),
                        )
                    } else {
                        None
                    };

                    let wait_scaled = |vm: &Self, ms: u64| -> Result<(), ActionError> {
                        if ms == 0 {
                            return Ok(());
                        }
                        let delay_params = serde_json::json!({ "ms": ms, "id": id });
                        let delay_ctx = ActionContext {
                            parameters: &delay_params,
                            cancel,
                            bus,
                        };
                        vm.registry.dispatch("delay", &delay_ctx)
                    };

                    let initial = initial_delay_ms.unwrap_or(0);
                    if initial > 0 {
                        let jittered = apply_delay_jitter(initial, jitter_ms.unwrap_or(0), &mut rng);
                        wait_scaled(self, scaled_delay_ms(jittered, delay_scale))?;
                    }

                    let jitter = jitter_px.unwrap_or(0);
                    let hold = hold_ms.unwrap_or(0);
                    let click_once = |vm: &Self, rng: &mut JitterRng| -> Result<(), ActionError> {
                        let mut params = serde_json::json!({ "button": button, "id": id });
                        let (jx, jy) = if jitter > 0 {
                            (rng.signed(jitter), rng.signed(jitter))
                        } else {
                            (0, 0)
                        };
                        if let Some(x) = x {
                            let (mx, _) = vm.map_window_xy(*x, 0);
                            params["x"] = serde_json::json!(mx + jx);
                        }
                        if let Some(y) = y {
                            let (_, my) = vm.map_window_xy(0, *y);
                            params["y"] = serde_json::json!(my + jy);
                        }
                        if hold > 0 {
                            let ctx = ActionContext {
                                parameters: &params,
                                cancel,
                                bus,
                            };
                            vm.registry.dispatch("mouse.down", &ctx)?;
                            wait_scaled(vm, scaled_delay_ms(hold, delay_scale))?;
                            vm.registry.dispatch("mouse.up", &ctx)?;
                            return Ok(());
                        }
                        let ctx = ActionContext {
                            parameters: &params,
                            cancel,
                            bus,
                        };
                        vm.registry.dispatch("mouse.click", &ctx)
                    };

                    let clicks = (*count).max(1);
                    let cps_mode = repeat_mode
                        .as_deref()
                        .map(|s| s.eq_ignore_ascii_case("cps"))
                        .unwrap_or(false);
                    let interval_ms = if cps_mode {
                        let rate = cps.unwrap_or(10.0).clamp(0.1, 100.0);
                        (1000.0 / rate).round().max(1.0) as u64
                    } else {
                        0
                    };
                    for i in 0..clicks {
                        click_once(self, &mut rng)?;
                        if cps_mode && i + 1 < clicks {
                            let jittered =
                                apply_delay_jitter(interval_ms, jitter_ms.unwrap_or(0), &mut rng);
                            wait_scaled(self, scaled_delay_ms(jittered, delay_scale))?;
                        }
                    }

                    let after_ms = if cps_mode {
                        // After the burst, keep CPS rhythm unless an explicit post delay is set.
                        post_delay_ms.unwrap_or(interval_ms)
                    } else {
                        post_delay_ms.unwrap_or(0)
                    };
                    if after_ms > 0 {
                        let jittered =
                            apply_delay_jitter(after_ms, jitter_ms.unwrap_or(0), &mut rng);
                        wait_scaled(self, scaled_delay_ms(jittered, delay_scale))?;
                    }
                    if let Some(p) = return_pos {
                        self.injector
                            .move_to(p)
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                    }
                    trace.push(format!("click:{id}:{button}"));
                }
                ActionNode::MouseMove {
                    id,
                    x,
                    y,
                    relative,
                    duration_ms,
                    curve,
                    ..
                } => {
                    let start = self
                        .injector
                        .cursor_position()
                        .unwrap_or(Point { x: 0, y: 0 });
                    let end = if *relative {
                        Point {
                            x: start.x + *x,
                            y: start.y + *y,
                        }
                    } else {
                        let (mx, my) = self.map_window_xy(*x, *y);
                        Point { x: mx, y: my }
                    };
                    let dur = duration_ms.unwrap_or(0);
                    if dur == 0 {
                        self.injector
                            .move_to(end)
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                    } else {
                        let (c1, c2) = match curve {
                            Some(c) => (
                                Point { x: c.c1x, y: c.c1y },
                                Point { x: c.c2x, y: c.c2y },
                            ),
                            None => (
                                Point {
                                    x: start.x + (end.x - start.x) / 3,
                                    y: start.y + (end.y - start.y) / 3,
                                },
                                Point {
                                    x: start.x + 2 * (end.x - start.x) / 3,
                                    y: start.y + 2 * (end.y - start.y) / 3,
                                },
                            ),
                        };
                        let steps = ((dur / 8).clamp(2, 250)) as usize;
                        let scaled = ((dur as f64) * delay_scale).round().max(1.0) as u64;
                        let step_ms = (scaled / steps as u64).max(1);
                        for i in 1..=steps {
                            if cancel.is_cancelled() {
                                return Err(ActionError::Cancelled);
                            }
                            if !pause.wait_while_paused(|| cancel.is_cancelled()) {
                                return Err(ActionError::Cancelled);
                            }
                            let t = i as f64 / steps as f64;
                            let p = cubic_bezier(start, c1, c2, end, t);
                            self.injector
                                .move_to(p)
                                .map_err(|e| ActionError::Message(e.to_string()))?;
                            if i < steps {
                                std::thread::sleep(Duration::from_millis(step_ms));
                            }
                        }
                    }
                    if *relative {
                        trace.push(format!("move.rel:{id}:{x},{y}"));
                    } else {
                        trace.push(format!("move:{id}:{x},{y}"));
                    }
                }
                ActionNode::MouseDown { id, button, x, y, ..} => {
                    let mut params = serde_json::json!({ "button": button, "id": id });
                    if let (Some(x), Some(y)) = (x, y) {
                        let (mx, my) = self.map_window_xy(*x, *y);
                        params["x"] = serde_json::json!(mx);
                        params["y"] = serde_json::json!(my);
                    } else {
                    if let Some(x) = x {
                        params["x"] = serde_json::json!(x);
                    }
                    if let Some(y) = y {
                        params["y"] = serde_json::json!(y);
                    }
                    }
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    self.registry.dispatch("mouse.down", &ctx)?;
                    trace.push(format!("down:{id}:{button}"));
                }
                ActionNode::MouseUp { id, button, x, y, ..} => {
                    let mut params = serde_json::json!({ "button": button, "id": id });
                    if let (Some(x), Some(y)) = (x, y) {
                        let (mx, my) = self.map_window_xy(*x, *y);
                        params["x"] = serde_json::json!(mx);
                        params["y"] = serde_json::json!(my);
                    } else {
                    if let Some(x) = x {
                        params["x"] = serde_json::json!(x);
                    }
                    if let Some(y) = y {
                        params["y"] = serde_json::json!(y);
                    }
                    }
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    self.registry.dispatch("mouse.up", &ctx)?;
                    trace.push(format!("up:{id}:{button}"));
                }
                ActionNode::Delay { id, ms, ..} => {
                    let scaled = ((*ms as f64) * delay_scale).round().max(0.0) as u64;
                    let params = serde_json::json!({ "ms": scaled, "id": id });
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    self.registry.dispatch("delay", &ctx)?;
                    trace.push(format!("delay:{id}:{scaled}"));
                }
                ActionNode::ProcessRun {
                    id,
                    command,
                    args,
                    wait,
                    timeout_ms, ..} => {
                    let command = env.interpolate(command);
                    let args: Vec<String> = args.iter().map(|a| env.interpolate(a)).collect();
                    let params = serde_json::json!({
                        "id": id,
                        "command": command,
                        "args": args,
                        "wait": wait,
                        "timeoutMs": timeout_ms,
                    });
                    if self.is_dry_run() {
                        bus.publish(EngineEvent::Log {
                            level: LogLevel::Info,
                            message: format!("dry-run skip process.run « {command} »"),
                        });
                        trace.push(format!("process-dry:{id}:{command}"));
                    } else {
                        if !allow_process {
                            return Err(ActionError::Message(
                                "process.run disabled (process permission required)".into(),
                            ));
                        }
                        let ctx = ActionContext {
                            parameters: &params,
                            cancel,
                            bus,
                        };
                        self.registry.dispatch("process.run", &ctx)?;
                        trace.push(format!("process:{id}:{command}"));
                    }
                }
                ActionNode::HttpRequest {
                    id,
                    method,
                    url,
                    body,
                    timeout_ms,
                    headers,
                    status_var,
                    body_var,
                    fail_on_status, ..} => {
                    if !allow_network {
                        return Err(ActionError::Message(
                            "http.request disabled (network permission required)".into(),
                        ));
                    }
                    if self.is_dry_run() {
                        let url = env.interpolate(url);
                        bus.publish(EngineEvent::Log {
                            level: LogLevel::Info,
                            message: format!("dry-run skip http.request {url}"),
                        });
                        if let Some(name) = status_var.as_ref().filter(|s| !s.is_empty()) {
                            env.set(name.clone(), MacroValue::Number(0.0));
                        }
                        if let Some(name) = body_var.as_ref().filter(|s| !s.is_empty()) {
                            env.set(name.clone(), MacroValue::String(String::new()));
                        }
                        trace.push(format!("http-dry:{id}:{method}"));
                    } else {
                        let url = env.interpolate(url);
                        let body = body.as_ref().map(|b| env.interpolate(b));
                        let headers: Vec<(String, String)> = headers
                            .iter()
                            .map(|h| (env.interpolate(&h.name), env.interpolate(&h.value)))
                            .collect();
                        let params = serde_json::json!({
                            "id": id,
                            "method": method,
                            "url": url,
                            "body": body,
                            "timeoutMs": timeout_ms,
                            "headers": headers.iter().map(|(n, v)| serde_json::json!({"name": n, "value": v})).collect::<Vec<_>>(),
                        });
                        let ctx = ActionContext {
                            parameters: &params,
                            cancel,
                            bus,
                        };
                        let (status, resp_body) = perform_http(&ctx)?;
                        if *fail_on_status && status >= 400 {
                            return Err(ActionError::Message(format!(
                                "http.request failed with status {status}"
                            )));
                        }
                        if let Some(name) = status_var.as_ref().filter(|s| !s.is_empty()) {
                            env.set(name.clone(), MacroValue::Number(status as f64));
                        }
                        if let Some(name) = body_var.as_ref().filter(|s| !s.is_empty()) {
                            env.set(name.clone(), MacroValue::String(resp_body));
                        }
                        trace.push(format!("http:{id}:{method}"));
                    }
                }
                ActionNode::JsonPath {
                    id,
                    source_var,
                    path,
                    dest_var, ..} => {
                    let source = env
                        .get(source_var)
                        .ok_or_else(|| {
                            ActionError::Message(format!(
                                "json.path: undefined variable '{source_var}'"
                            ))
                        })?;
                    let raw = match source {
                        MacroValue::String(s) => s.clone(),
                        other => crate::env::value_to_string_pub(other),
                    };
                    let path = env.interpolate(path);
                    let extracted = crate::json_path::extract_path_from_string(&raw, &path)?;
                    env.set(dest_var.clone(), extracted);
                    trace.push(format!("json.path:{id}:{path}"));
                }
                ActionNode::MacroRun {
                    id,
                    macro_id,
                    args,
                    returns,
                    ..
                } => {
                    let mid = env.interpolate(macro_id);
                    if mid.trim().is_empty() {
                        return Err(ActionError::Message(
                            "macro.run: macroId manquant".into(),
                        ));
                    }
                    nest_run_macro(
                        &mid,
                        &self.injector,
                        cancel,
                        pause,
                        bus,
                        env,
                        args,
                        returns,
                        false,
                        self.is_dry_run(),
                    )?;
                    trace.push(format!("macro.run:{id}:{mid}"));
                }
                ActionNode::FunctionCall {
                    id,
                    function_id,
                    args,
                    returns,
                    ..
                } => {
                    let fid = env.interpolate(function_id);
                    if fid.trim().is_empty() {
                        return Err(ActionError::Message(
                            "function.call: functionId manquant".into(),
                        ));
                    }
                    nest_run_macro(
                        &fid,
                        &self.injector,
                        cancel,
                        pause,
                        bus,
                        env,
                        args,
                        returns,
                        true,
                        self.is_dry_run(),
                    )?;
                    trace.push(format!("function.call:{id}:{fid}"));
                }
                ActionNode::EventEmit {
                    id,
                    name,
                    payload,
                    ..
                } => {
                    let name = env.interpolate(name);
                    let payload = payload
                        .as_ref()
                        .map(|p| env.interpolate(p))
                        .filter(|s| !s.is_empty());
                    crate::event_sync::emit(&name, payload);
                    trace.push(format!("event.emit:{id}:{name}"));
                }
                ActionNode::EventWait {
                    id,
                    name,
                    timeout_ms,
                    dest_var,
                    ..
                } => {
                    let name = env.interpolate(name);
                    let payload = crate::event_sync::wait(&name, *timeout_ms)
                        .map_err(ActionError::Message)?;
                    if let Some(dest) = dest_var {
                        let dest = dest.trim();
                        if !dest.is_empty() {
                            env.set(
                                dest.to_string(),
                                MacroValue::String(payload.unwrap_or_default()),
                            );
                        }
                    }
                    trace.push(format!("event.wait:{id}:{name}"));
                }
                ActionNode::ClickerStart { id, preset_id, ..} => {
                    let pid = env.interpolate(preset_id);
                    if pid.trim().is_empty() {
                        return Err(ActionError::Message(
                            "clicker.start: presetId manquant".into(),
                        ));
                    }
                    let Some(cb) = self.start_clicker.as_ref() else {
                        return Err(ActionError::Message(
                            "clicker.start: non disponible dans ce contexte".into(),
                        ));
                    };
                    cb(ClickerHandoff::Preset(pid.clone()))?;
                    trace.push(format!("clicker.start:{id}:{pid}"));
                }
                ActionNode::ClickLoop {
                    id,
                    config,
                    actions,
                    ..
                } => {
                    let Some(cb) = self.start_clicker.as_ref() else {
                        return Err(ActionError::Message(
                            "click.loop: non disponible dans ce contexte".into(),
                        ));
                    };
                    let compiled = crate::click_loop::compile_click_loop(config, actions);
                    cb(ClickerHandoff::Config(compiled))?;
                    trace.push(format!("click.loop:{id}"));
                }
                ActionNode::ClickPoint { id, .. }
                | ActionNode::ClickZone { id, .. }
                | ActionNode::ClickPixelGate { id, .. } => {
                    // Structural children of click.loop — no-op if reached alone.
                    trace.push(format!("click.child-skip:{id}"));
                }
                ActionNode::KeyTap { id, key, mods, hold_ms, ..} => {
                    let key = env.interpolate(key);
                    let params = serde_json::json!({
                        "id": id,
                        "key": key,
                        "mods": { "ctrl": mods.ctrl, "alt": mods.alt, "shift": mods.shift, "win": mods.win },
                    });
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    let hold = hold_ms.unwrap_or(0);
                    if hold > 0 {
                        self.registry.dispatch("key.down", &ctx)?;
                        let delay_params = serde_json::json!({ "ms": hold, "id": id });
                        let delay_ctx = ActionContext {
                            parameters: &delay_params,
                            cancel,
                            bus,
                        };
                        self.registry.dispatch("delay", &delay_ctx)?;
                        self.registry.dispatch("key.up", &ctx)?;
                    } else {
                        self.registry.dispatch("key.tap", &ctx)?;
                    }
                    trace.push(format!("key:{id}:{key}"));
                }
                ActionNode::KeyDown { id, key, mods, ..} => {
                    let key = env.interpolate(key);
                    let params = serde_json::json!({
                        "id": id,
                        "key": key,
                        "mods": { "ctrl": mods.ctrl, "alt": mods.alt, "shift": mods.shift, "win": mods.win },
                    });
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    self.registry.dispatch("key.down", &ctx)?;
                    trace.push(format!("keydown:{id}:{key}"));
                }
                ActionNode::KeyUp { id, key, mods, ..} => {
                    let key = env.interpolate(key);
                    let params = serde_json::json!({
                        "id": id,
                        "key": key,
                        "mods": { "ctrl": mods.ctrl, "alt": mods.alt, "shift": mods.shift, "win": mods.win },
                    });
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    self.registry.dispatch("key.up", &ctx)?;
                    trace.push(format!("keyup:{id}:{key}"));
                }
                ActionNode::MouseWheel { id, delta, x, y, axis, ..} => {
                    let mapped = match (x, y) {
                        (Some(px), Some(py)) => {
                            let (mx, my) = self.map_window_xy(*px, *py);
                            (Some(mx), Some(my))
                        }
                        _ => (*x, *y),
                    };
                    let params = serde_json::json!({
                        "id": id,
                        "delta": delta,
                        "x": mapped.0,
                        "y": mapped.1,
                        "axis": axis,
                    });
                    let ctx = ActionContext {
                        parameters: &params,
                        cancel,
                        bus,
                    };
                    self.registry.dispatch("mouse.wheel", &ctx)?;
                    trace.push(format!("wheel:{id}:{delta}"));
                }
                ActionNode::ClipboardSet { id, text, ..} => {
                    let text = env.interpolate(text);
                    self.injector
                        .clipboard_set(&text)
                        .map_err(|e| ActionError::Message(e.to_string()))?;
                    trace.push(format!("clipset:{id}"));
                }
                ActionNode::ClipboardGet { id, name, ..} => {
                    let text = self
                        .injector
                        .clipboard_get()
                        .map_err(|e| ActionError::Message(e.to_string()))?;
                    env.set(name.clone(), MacroValue::String(text));
                    trace.push(format!("clipget:{id}:{name}"));
                }
                ActionNode::VarSet { id, name, value, ..} => {
                    let value = match value {
                        MacroValue::String(s) => {
                            let interpolated = env.interpolate(s);
                            parse_structured_value(&interpolated)
                        }
                        other => other.clone(),
                    };
                    env.set(name.clone(), value.clone());
                    trace.push(format!("var:{id}:{name}"));
                }
                ActionNode::WindowFocus { id, title, ..} => {
                    let title = env.interpolate(title);
                    if self.is_dry_run() {
                        bus.publish(EngineEvent::Log {
                            level: LogLevel::Info,
                            message: format!("dry-run skip window.focus « {title} »"),
                        });
                        trace.push(format!("winfocus-dry:{id}"));
                    } else {
                        let ok = crate::input::focus_window_by_title(&title);
                        bus.publish(EngineEvent::Log {
                            level: if ok { LogLevel::Info } else { LogLevel::Warn },
                            message: format!(
                                "window.focus « {title} » {}",
                                if ok { "ok" } else { "introuvable" }
                            ),
                        });
                        if !ok {
                            return Err(ActionError::Message(format!(
                                "window.focus: aucune fenêtre « {title} »"
                            )));
                        }
                        trace.push(format!("winfocus:{id}"));
                    }
                }
                ActionNode::AppNotify { id, title, body, ..} => {
                    let title = env.interpolate(title);
                    let body = env.interpolate(body);
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Info,
                        message: format!("notify: {title} — {body}"),
                    });
                    trace.push(format!("notify:{id}"));
                }
                ActionNode::ScreenImage {
                    id,
                    path: img_path,
                    x,
                    y,
                    x2,
                    y2,
                    threshold,
                    timeout_ms,
                    dest_x,
                    dest_y,
                    move_cursor,
                    ..
                } => {
                    let img_path = env.interpolate(img_path);
                    let threshold = (*threshold).clamp(1, 100);
                    let deadline = if *timeout_ms == 0 {
                        None
                    } else {
                        Some(Instant::now() + Duration::from_millis(*timeout_ms))
                    };
                    let region = match (x2, y2) {
                        (Some(x2), Some(y2)) if *x2 != *x || *y2 != *y => Some((*x, *y, *x2, *y2)),
                        _ => None,
                    };
                    let hit = loop {
                        if cancel.is_cancelled() {
                            return Err(ActionError::Cancelled);
                        }
                        let found = if let Some((x1, y1, rx2, ry2)) = region {
                            crate::screen_match::find_template_in_region(
                                std::path::Path::new(&img_path),
                                x1,
                                y1,
                                rx2,
                                ry2,
                                threshold,
                                4,
                            )
                            .map(|o| o.map(|(fx, fy)| (fx, fy)))
                        } else {
                            crate::screen_match::template_matches(
                                std::path::Path::new(&img_path),
                                *x,
                                *y,
                                threshold,
                            )
                            .map(|ok| if ok { Some((*x, *y)) } else { None })
                        };
                        match found {
                            Ok(Some(p)) => break p,
                            Ok(None) => {
                                if deadline.map(|d| Instant::now() >= d).unwrap_or(true) {
                                    return Err(ActionError::Message(format!(
                                        "screen.image: pas de match « {img_path} » (seuil {threshold}%)"
                                    )));
                                }
                                if !wait_until(
                                    Instant::now() + Duration::from_millis(100),
                                    cancel,
                                ) {
                                    return Err(ActionError::Cancelled);
                                }
                            }
                            Err(e) => return Err(ActionError::Message(e.to_string())),
                        }
                    };
                    if let Some(v) = dest_x {
                        if !v.trim().is_empty() {
                            env.set(v.clone(), MacroValue::Number(hit.0 as f64));
                        }
                    }
                    if let Some(v) = dest_y {
                        if !v.trim().is_empty() {
                            env.set(v.clone(), MacroValue::Number(hit.1 as f64));
                        }
                    }
                    if *move_cursor {
                        self.injector
                            .move_to(Point { x: hit.0, y: hit.1 })
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                    }
                    trace.push(format!("screenimg:{id}"));
                }
                ActionNode::FileCopy { id, from, to, ..} => {
                    if !allow_process {
                        return Err(ActionError::Message(
                            "file.copy blocked (allowProcess=false)".into(),
                        ));
                    }
                    if self.is_dry_run() {
                        bus.publish(EngineEvent::Log {
                            level: LogLevel::Info,
                            message: "dry-run skip file.copy".into(),
                        });
                        trace.push(format!("filecopy-dry:{id}"));
                    } else {
                        let from = env.interpolate(from);
                        let to = env.interpolate(to);
                        std::fs::copy(&from, &to).map_err(|e| {
                            ActionError::Message(format!("file.copy {from} → {to}: {e}"))
                        })?;
                        trace.push(format!("filecopy:{id}"));
                    }
                }
                ActionNode::CheckpointSave { id, name, ..} => {
                    let name = env.interpolate(name);
                    env.set(
                        format!("__checkpoint_{name}"),
                        MacroValue::String("1".into()),
                    );
                    env.set(
                        format!("__checkpoint_path_{name}"),
                        MacroValue::String(path_to_key(&path)),
                    );
                    trace.push(format!("cpsave:{id}:{name}"));
                }
                ActionNode::CheckpointResume { id, name, ..} => {
                    let name = env.interpolate(name);
                    let key = format!("__checkpoint_path_{name}");
                    let Some(MacroValue::String(saved)) = env.get(&key).cloned() else {
                        return Err(ActionError::Message(format!(
                            "checkpoint.resume: « {name} » introuvable"
                        )));
                    };
                    let Some(target) = parse_path_key(&saved) else {
                        return Err(ActionError::Message(format!(
                            "checkpoint.resume: chemin invalide pour « {name} »"
                        )));
                    };
                    env.set(
                        "__checkpoint_resume",
                        MacroValue::String(name.clone()),
                    );
                    trace.push(format!("cpresume:{id}:{name}"));
                    return Err(ActionError::FlowCheckpoint(target));
                }
                ActionNode::ControlIf {
                    id,
                    condition,
                    then,
                    else_branch, ..} => {
                    let take_then = env.eval_condition(condition)?;
                    *self.last_condition.lock().expect("cond lock") = Some(format!(
                        "if:{id}={}",
                        if take_then { "then" } else { "else" }
                    ));
                    self.publish_env(env, bus, true);
                    trace.push(format!("if:{id}:{}", if take_then { "then" } else { "else" }));
                    let branch = if take_then { then } else { else_branch };
                    let mut branch_prefix = path.clone();
                    // 0 = then, 1 = else for path segment after the if node
                    branch_prefix.push(if take_then { 0 } else { 1 });
                    self.execute_actions(
                        branch,
                        env,
                        cancel,
                        pause,
                        bus,
                        repeat,
                        &branch_prefix,
                        trace,
                        macro_name,
                        process_filter,
                        allow_network,
                        allow_process,
                        delay_scale,
                        on_error,
                    )?;
                    if self.halted() {
                        return Ok(());
                    }
                }
                ActionNode::ControlWhile {
                    id,
                    condition,
                    body,
                    max_iterations, ..} => {
                    let mut loops = 0u32;
                    while {
                        let ok = env.eval_condition(condition)?;
                        *self.last_condition.lock().expect("cond lock") =
                            Some(format!("while:{id}={ok}"));
                        ok
                    } {
                        if cancel.is_cancelled() {
                            return Err(ActionError::Cancelled);
                        }
                        if loops >= *max_iterations {
                            return Err(ActionError::Message(format!(
                                "control.while {id} exceeded maxIterations ({max_iterations})"
                            )));
                        }
                        let mut body_prefix = path.clone();
                        body_prefix.push(0);
                        match self.execute_actions(
                            body,
                            env,
                            cancel,
                            pause,
                            bus,
                            repeat,
                            &body_prefix,
                            trace,
                            macro_name,
                            process_filter,
                            allow_network,
                            allow_process,
                            delay_scale,
                            on_error,
                        ) {
                            Err(ActionError::FlowBreak) => break,
                            Err(ActionError::FlowContinue) => {
                                loops = loops.saturating_add(1);
                                continue;
                            }
                            Err(e) => return Err(e),
                            Ok(()) => {
                                if self.halted() {
                                    return Ok(());
                                }
                            }
                        }
                        loops = loops.saturating_add(1);
                    }
                    trace.push(format!("while:{id}:{loops}"));
                }
                ActionNode::TextType { id, text, interval_ms, jitter_ms, .. } => {
                    let text = env.interpolate(text);
                    let interval = interval_ms.unwrap_or(0);
                    if interval == 0 {
                        let previous = self.injector.clipboard_get().unwrap_or_default();
                        self.injector
                            .clipboard_set(&text)
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                        self.injector
                            .key_chord_tap("V", true, false, false)
                            .map_err(|e| ActionError::Message(e.to_string()))?;
                        let _ = self.injector.clipboard_set(&previous);
                    } else {
                        let mut rng = JitterRng::new();
                        for ch in text.chars() {
                            if cancel.is_cancelled() {
                                return Err(ActionError::Cancelled);
                            }
                            let piece = ch.to_string();
                            let previous = self.injector.clipboard_get().unwrap_or_default();
                            self.injector
                                .clipboard_set(&piece)
                                .map_err(|e| ActionError::Message(e.to_string()))?;
                            self.injector
                                .key_chord_tap("V", true, false, false)
                                .map_err(|e| ActionError::Message(e.to_string()))?;
                            let _ = self.injector.clipboard_set(&previous);
                            let wait = apply_delay_jitter(interval, jitter_ms.unwrap_or(0), &mut rng);
                            if wait > 0 {
                                let delay_params = serde_json::json!({ "ms": wait, "id": id });
                                let delay_ctx = ActionContext {
                                    parameters: &delay_params,
                                    cancel,
                                    bus,
                                };
                                self.registry.dispatch("delay", &delay_ctx)?;
                            }
                        }
                    }
                    trace.push(format!("text.type:{id}"));
                }
                ActionNode::MetaComment { id, text, .. } => {
                    // No-op separator / comment row.
                    let _ = (id, text);
                    trace.push(format!("meta.comment:{id}"));
                }
                ActionNode::MetaGroup { id, actions, .. } => {
                    let mut body_prefix = path.clone();
                    body_prefix.push(0);
                    self.execute_actions(
                        actions,
                        env,
                        cancel,
                        pause,
                        bus,
                        repeat,
                        &body_prefix,
                        trace,
                        macro_name,
                        process_filter,
                        allow_network,
                        allow_process,
                        delay_scale,
                        on_error,
                    )?;
                    if self.halted() {
                        return Ok(());
                    }
                    trace.push(format!("meta.group:{id}"));
                }
                other => {
                    crate::macro_catalog::execute_catalog_action(
                        other,
                        env,
                        self.injector.as_ref(),
                        cancel,
                        allow_process,
                        allow_network,
                        delay_scale,
                        bus,
                        trace,
                        self.is_dry_run(),
                    )?;
                }
            }
            Ok(())
            })();
            let max_retries = self
                .action_max_retries
                .lock()
                .expect("max retries map")
                .get(action.id())
                .copied()
                .unwrap_or(*self.max_retries.lock().expect("max retries"));
            match attempt {
                Err(e)
                    if attempts < max_retries
                        && matches!(
                            on_error,
                            MacroOnError::Retry | MacroOnError::RetryDelay
                        )
                        && !matches!(
                            e,
                            ActionError::Cancelled
                                | ActionError::FlowBreak
                                | ActionError::FlowContinue
                                | ActionError::FlowGoto(_)
                                | ActionError::FlowCheckpoint(_)
                        ) =>
                {
                    attempts = attempts.saturating_add(1);
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Warn,
                        message: format!(
                            "onError=retry · tentative {attempts}/{max_retries} · {e}"
                        ),
                    });
                    if matches!(on_error, MacroOnError::RetryDelay) {
                        let delay = *self.retry_delay_ms.lock().expect("retry lock");
                        self.wait_retry_delay(delay, cancel, pause)?;
                    }
                    continue;
                }
                other => break other,
            }
            };

            let duration_ms = step_started.elapsed().as_millis() as u64;
            self.publish_env(env, bus, true);
            match step_result {
                Ok(()) => {
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: true,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Debug,
                        message: format!(
                            "« {macro_name} » · fin étape {display_path} · ok · {duration_ms} ms"
                        ),
                    });
                    let step_now = {
                        let once = *self.step_once.lock().expect("step lock");
                        let mode = *self.step_mode.lock().expect("step mode lock");
                        once || mode
                    };
                    if step_now {
                        *self.step_once.lock().expect("step lock") =
                            *self.step_mode.lock().expect("step mode lock");
                        self.pause_for_debug(
                            pause,
                            cancel,
                            bus,
                            env,
                            top_index,
                            &path,
                            macro_name,
                            &display_path,
                        )?;
                    }
                    if let Some(stop) = self.stop_after.lock().expect("stop lock").clone() {
                        if path == stop {
                            *self.debug_halt.lock().expect("halt lock") = true;
                        }
                    }
                    if let Some(group) = self.group_only.lock().expect("group lock").clone() {
                        if path == group {
                            *self.debug_halt.lock().expect("halt lock") = true;
                        }
                    }
                }
                Err(ActionError::Cancelled) => return Err(ActionError::Cancelled),
                Err(ActionError::FlowBreak) | Err(ActionError::FlowContinue) => {
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: true,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    return step_result;
                }
                Err(ActionError::FlowCheckpoint(target)) => {
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: true,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    return Err(ActionError::FlowCheckpoint(target));
                }
                Err(ActionError::FlowGoto(label)) => {
                    {
                        let mut hops = self.goto_hops.lock().expect("goto hops");
                        *hops = hops.saturating_add(1);
                        if *hops > 10_000 {
                            return Err(ActionError::Message(
                                "control.goto: plafond de sauts (10000) atteint".into(),
                            ));
                        }
                    }
                    let target = actions.iter().position(|a| {
                        matches!(a, ActionNode::ControlLabel { name, .. } if name == &label)
                    });
                    let Some(ti) = target else {
                        return Err(ActionError::Message(format!(
                            "control.goto: label « {label} » introuvable"
                        )));
                    };
                    goto_index = Some(ti);
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: true,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    break;
                }
                Err(e) if matches!(on_error, MacroOnError::Continue) => {
                    self.publish_action_failed(bus, action, &path, &e);
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: false,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Warn,
                        message: format!("onError=continue · {e}"),
                    });
                    let step_now = {
                        let once = *self.step_once.lock().expect("step lock");
                        let mode = *self.step_mode.lock().expect("step mode lock");
                        once || mode
                    };
                    if step_now {
                        *self.step_once.lock().expect("step lock") =
                            *self.step_mode.lock().expect("step mode lock");
                        self.pause_for_debug(
                            pause,
                            cancel,
                            bus,
                            env,
                            top_index,
                            &path,
                            macro_name,
                            &display_path,
                        )?;
                    }
                }
                Err(e) if matches!(on_error, MacroOnError::Goto) => {
                    self.publish_action_failed(bus, action, &path, &e);
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: false,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    let label = self
                        .action_on_error_goto
                        .lock()
                        .expect("goto map")
                        .get(action.id())
                        .cloned()
                        .or_else(|| self.on_error_goto.lock().expect("goto label").clone())
                        .unwrap_or_default();
                    if label.trim().is_empty() {
                        return Err(ActionError::Message(
                            "onError=goto : label manquant".into(),
                        ));
                    }
                    {
                        let mut hops = self.goto_hops.lock().expect("goto hops");
                        *hops = hops.saturating_add(1);
                        if *hops > 10_000 {
                            return Err(ActionError::Message(
                                "onError=goto: plafond de sauts (10000) atteint".into(),
                            ));
                        }
                    }
                    let target = actions.iter().position(|a| {
                        matches!(a, ActionNode::ControlLabel { name, .. } if name == &label)
                    });
                    let Some(ti) = target else {
                        return Err(ActionError::Message(format!(
                            "onError=goto: label « {label} » introuvable"
                        )));
                    };
                    bus.publish(EngineEvent::Log {
                        level: LogLevel::Warn,
                        message: format!("onError=goto · {label} · {e}"),
                    });
                    goto_index = Some(ti);
                    break;
                }
                Err(e) => {
                    self.publish_action_failed(bus, action, &path, &e);
                    bus.publish(EngineEvent::ActionFinished {
                        index: top_index,
                        path: path.clone(),
                        repeat: display_repeat,
                        ok: false,
                        duration_ms,
                        detail: Some(self.finish_detail(action, env)),
                    });
                    return Err(e);
                }
            }
            } // step_times
            *self.retry_delay_ms.lock().expect("retry lock") = saved_retry;
            if let Some(ti) = goto_index {
                index = ti;
                continue;
            }
            index += 1;
        }
        Ok(())
    }
}

pub(crate) fn nest_run_macro(
    macro_id: &str,
    injector: &Arc<dyn MouseInjector>,
    cancel: &CancellationToken,
    pause: &PauseGate,
    bus: &EventBus,
    parent_env: &mut MacroEnv,
    args: &[crate::schema::MacroRunArg],
    returns: &[crate::schema::MacroRunReturn],
    require_function: bool,
    dry_run: bool,
) -> Result<(), ActionError> {
    thread_local! {
        static DEPTH: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
    }
    let depth = DEPTH.with(|d| d.get());
    if depth >= 3 {
        return Err(ActionError::Message(
            "caster.runMacro: profondeur max (3) atteinte".into(),
        ));
    }
    let dir = crate::macro_library::config_dir_default();
    let doc = crate::macro_library::load_macro(&dir, macro_id)
        .map_err(|e| ActionError::Message(format!("runMacro: {e}")))?;
    if require_function && doc.kind.as_deref() != Some("function") {
        return Err(ActionError::Message(format!(
            "function.call: « {macro_id} » n’est pas une fonction"
        )));
    }

    let mut seed: Vec<(String, MacroValue)> = Vec::new();
    for arg in args {
        let name = arg.name.trim();
        if name.is_empty() {
            continue;
        }
        let value = match &arg.value {
            MacroValue::String(s) => parse_structured_value(&parent_env.interpolate(s)),
            other => other.clone(),
        };
        seed.push((name.to_string(), value));
    }
    for param in &doc.params {
        if seed.iter().any(|(n, _)| n == param) {
            continue;
        }
        if let Some(v) = doc.param_defaults.get(param) {
            seed.push((param.clone(), v.clone()));
        }
    }

    DEPTH.with(|d| d.set(depth + 1));
    let result = (|| {
        let vm = MacroVm::with_injector(Arc::clone(injector));
        vm.set_dry_run(dry_run);
        vm.run_seeded(&doc, cancel, pause, bus, &seed)
    })();
    DEPTH.with(|d| d.set(depth));
    let child_env = result?;
    let mut mapped = returns.to_vec();
    if mapped.is_empty() {
        for name in &doc.return_vars {
            mapped.push(crate::schema::MacroRunReturn {
                from: name.clone(),
                to: name.clone(),
            });
        }
    }
    for ret in &mapped {
        let from = ret.from.trim();
        let to = ret.to.trim();
        if from.is_empty() || to.is_empty() {
            continue;
        }
        if let Some(v) = child_env.get(from) {
            parent_env.set(to.to_string(), v.clone());
        }
    }
    Ok(())
}

fn effective_process_filter(
    doc: &MacroDocument,
    global: Option<Arc<Mutex<ProcessFilter>>>,
) -> Option<Arc<Mutex<ProcessFilter>>> {
    match doc.process_filter {
        MacroProcessFilterMode::Inherit => global,
        MacroProcessFilterMode::Off => None,
        MacroProcessFilterMode::Local => Some(Arc::new(Mutex::new(
            doc.local_process_filter.clone(),
        ))),
    }
}

fn cubic_bezier(p0: Point, p1: Point, p2: Point, p3: Point, t: f64) -> Point {
    let u = 1.0 - t;
    let tt = t * t;
    let uu = u * u;
    let uuu = uu * u;
    let ttt = tt * t;
    let x = uuu * p0.x as f64
        + 3.0 * uu * t * p1.x as f64
        + 3.0 * u * tt * p2.x as f64
        + ttt * p3.x as f64;
    let y = uuu * p0.y as f64
        + 3.0 * uu * t * p1.y as f64
        + 3.0 * u * tt * p2.y as f64
        + ttt * p3.y as f64;
    Point {
        x: x.round() as i32,
        y: y.round() as i32,
    }
}

impl MacroVm {
    fn finish_detail(&self, action: &ActionNode, env: &MacroEnv) -> String {
        let mut detail = action_kind_label(action);
        if let Some(cond) = self.last_condition.lock().expect("cond lock").clone() {
            if !cond.is_empty() {
                detail.push_str(" · ");
                detail.push_str(&cond);
            }
        }
        let snap = env.snapshot();
        if !snap.is_empty() {
            let vars: Vec<String> = snap
                .iter()
                .take(8)
                .map(|(k, v)| format!("{k}={}", crate::env::value_to_string_pub(v)))
                .collect();
            detail.push_str(" · ");
            detail.push_str(&vars.join(", "));
        }
        detail
    }
}

fn action_kind_label(action: &ActionNode) -> String {
    match action {
        ActionNode::MouseClick { button, x, y, .. } => match (x, y) {
            (Some(x), Some(y)) => format!("mouse.click {button} @ ({x},{y})"),
            _ => format!("mouse.click {button}"),
        },
        ActionNode::MouseMove { x, y, .. } => format!("mouse.move ({x},{y})"),
        ActionNode::MouseDown { button, x, y, .. } => match (x, y) {
            (Some(x), Some(y)) => format!("mouse.down {button} @ ({x},{y})"),
            _ => format!("mouse.down {button}"),
        },
        ActionNode::MouseUp { button, x, y, .. } => match (x, y) {
            (Some(x), Some(y)) => format!("mouse.up {button} @ ({x},{y})"),
            _ => format!("mouse.up {button}"),
        },
        ActionNode::Delay { ms, .. } => format!("delay {ms}ms"),
        ActionNode::ProcessRun { command, .. } => format!("process.run {command}"),
        ActionNode::HttpRequest { method, url, .. } => format!("http.request {method} {url}"),
        ActionNode::JsonPath { path, dest_var, .. } => {
            format!("json.path {path} → {dest_var}")
        }
        ActionNode::MacroRun { macro_id, .. } => format!("macro.run {macro_id}"),
        ActionNode::FunctionCall { function_id, .. } => {
            format!("function.call {function_id}")
        }
        ActionNode::EventEmit { name, .. } => format!("event.emit {name}"),
        ActionNode::EventWait { name, .. } => format!("event.wait {name}"),
        ActionNode::ClickerStart { preset_id, .. } => {
            format!("clicker.start {preset_id}")
        }
        ActionNode::ClickLoop { .. } => "click.loop".into(),
        ActionNode::ClickPoint { x, y, .. } => format!("click.point ({x},{y})"),
        ActionNode::ClickZone { .. } => "click.zone".into(),
        ActionNode::ClickPixelGate { x, y, .. } => format!("click.pixelGate ({x},{y})"),
        ActionNode::KeyTap { key, .. } => format!("key.tap {key}"),
        ActionNode::KeyDown { key, .. } => format!("key.down {key}"),
        ActionNode::KeyUp { key, .. } => format!("key.up {key}"),
        ActionNode::MouseWheel { delta, .. } => format!("mouse.wheel {delta}"),
        ActionNode::ClipboardSet { .. } => "clipboard.set".into(),
        ActionNode::ClipboardGet { name, .. } => format!("clipboard.get {name}"),
        ActionNode::VarSet { name, .. } => format!("var.set {name}"),
        ActionNode::ControlIf { .. } => "control.if".into(),
        ActionNode::ControlWhile { .. } => "control.while".into(),
        ActionNode::WindowFocus { title, .. } => format!("window.focus {title}"),
        ActionNode::WindowClick { title, x, y, .. } => {
            format!("window.click « {title} » @ {x},{y}")
        }
        ActionNode::WindowKey { title, key, .. } => format!("window.key « {title} » {key}"),
        ActionNode::MouseMultiClick { points, .. } => {
            format!("mouse.multiClick {} pts", points.len())
        }
        ActionNode::AppNotify { title, .. } => format!("app.notify {title}"),
        ActionNode::FileCopy { from, to, .. } => format!("file.copy {from} → {to}"),
        ActionNode::CheckpointSave { name, .. } => format!("checkpoint.save {name}"),
        ActionNode::CheckpointResume { name, .. } => format!("checkpoint.resume {name}"),
        ActionNode::ScreenImage { path, x, y, .. } => {
            format!("screen.image {path} @ {x},{y}")
        }
        ActionNode::TextType { text, .. } => {
            let preview: String = text.chars().take(24).collect();
            format!("text.type {preview}")
        }
        ActionNode::MetaComment { text, .. } => {
            let preview: String = text.chars().take(24).collect();
            format!("meta.comment {preview}")
        }
        ActionNode::MetaGroup { name, .. } => format!("meta.group {name}"),
        other => format!("{:?}", std::mem::discriminant(other)),
    }
}

fn parse_button(s: &str) -> MouseButton {
    match s {
        "right" => MouseButton::Right,
        "middle" => MouseButton::Middle,
        _ => MouseButton::Left,
    }
}

/// Exe basename for background window actions (process filter against target HWND).
fn process_filter_exe_for_action(action: &ActionNode) -> Option<String> {
    match action {
        ActionNode::WindowClick { title, .. }
        | ActionNode::WindowKey { title, .. } => {
            let t = title.trim();
            if t.is_empty() {
                return None;
            }
            crate::window_ops::exe_basename_for_title(t)
        }
        ActionNode::MouseMultiClick {
            title: Some(title), ..
        } => {
            let t = title.trim();
            if t.is_empty() {
                return None;
            }
            crate::window_ops::exe_basename_for_title(t)
        }
        _ => None,
    }
}

fn maybe_move(injector: &dyn MouseInjector, params: &serde_json::Value) -> Result<(), ActionError> {
    let x = params.get("x").and_then(|v| v.as_i64()).map(|v| v as i32);
    let y = params.get("y").and_then(|v| v.as_i64()).map(|v| v as i32);
    if let (Some(x), Some(y)) = (x, y) {
        injector
            .move_to(Point { x, y })
            .map_err(|e| ActionError::Message(e.to_string()))?;
    }
    Ok(())
}

struct MouseClickHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for MouseClickHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let button_str = ctx
            .parameters
            .get("button")
            .and_then(|v| v.as_str())
            .unwrap_or("left");
        maybe_move(self.injector.as_ref(), ctx.parameters)?;
        self.injector
            .click(parse_button(button_str))
            .map_err(|e| ActionError::Message(e.to_string()))?;
        Ok(())
    }
}

struct MouseMoveHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for MouseMoveHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let x = ctx
            .parameters
            .get("x")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| ActionError::Message("mouse.move missing x".into()))? as i32;
        let y = ctx
            .parameters
            .get("y")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| ActionError::Message("mouse.move missing y".into()))? as i32;
        self.injector
            .move_to(Point { x, y })
            .map_err(|e| ActionError::Message(e.to_string()))
    }
}

struct MouseDownHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for MouseDownHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let button_str = ctx
            .parameters
            .get("button")
            .and_then(|v| v.as_str())
            .unwrap_or("left");
        maybe_move(self.injector.as_ref(), ctx.parameters)?;
        self.injector
            .mouse_down(parse_button(button_str))
            .map_err(|e| ActionError::Message(e.to_string()))
    }
}

struct MouseUpHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for MouseUpHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let button_str = ctx
            .parameters
            .get("button")
            .and_then(|v| v.as_str())
            .unwrap_or("left");
        maybe_move(self.injector.as_ref(), ctx.parameters)?;
        self.injector
            .mouse_up(parse_button(button_str))
            .map_err(|e| ActionError::Message(e.to_string()))
    }
}

struct DelayHandler;

impl ActionHandler for DelayHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let ms = ctx
            .parameters
            .get("ms")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let deadline = Instant::now() + Duration::from_millis(ms);
        if !wait_until(deadline, ctx.cancel) {
            return Err(ActionError::Cancelled);
        }
        Ok(())
    }
}

struct ProcessRunHandler;

impl ActionHandler for ProcessRunHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        if ctx.cancel.is_cancelled() {
            return Err(ActionError::Cancelled);
        }
        let command = ctx
            .parameters
            .get("command")
            .and_then(|v| v.as_str())
            .ok_or_else(|| ActionError::Message("process.run missing command".into()))?;
        if command.is_empty() {
            return Err(ActionError::Message("process.run empty command".into()));
        }
        let args: Vec<String> = ctx
            .parameters
            .get("args")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        let mut child = Command::new(command)
            .args(&args)
            .spawn()
            .map_err(|e| ActionError::Message(format!("spawn failed: {e}")))?;

        let wait = ctx
            .parameters
            .get("wait")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);
        if !wait {
            ctx.bus.publish(EngineEvent::Log {
                level: LogLevel::Info,
                message: format!("process spawned (no wait): {command}"),
            });
            return Ok(());
        }

        let timeout_ms = ctx.parameters.get("timeoutMs").and_then(|v| v.as_u64());
        let deadline = timeout_ms.map(|ms| Instant::now() + Duration::from_millis(ms));

        loop {
            if ctx.cancel.is_cancelled() {
                let _ = child.kill();
                return Err(ActionError::Cancelled);
            }
            if let Some(deadline) = deadline {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    return Err(ActionError::Message(format!(
                        "process.run timeout after {} ms",
                        timeout_ms.unwrap_or(0)
                    )));
                }
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    if !status.success() {
                        ctx.bus.publish(EngineEvent::Log {
                            level: LogLevel::Warn,
                            message: format!("process exited: {status}"),
                        });
                    }
                    return Ok(());
                }
                Ok(None) => {
                    std::thread::sleep(Duration::from_millis(20));
                }
                Err(e) => return Err(ActionError::Message(format!("wait failed: {e}"))),
            }
        }
    }
}

struct HttpRequestHandler;

impl ActionHandler for HttpRequestHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let _ = perform_http(ctx)?;
        Ok(())
    }
}

fn header_list(params: &serde_json::Value) -> Vec<(String, String)> {
    params
        .get("headers")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|h| {
                    let name = h.get("name")?.as_str()?.to_string();
                    let value = h.get("value")?.as_str()?.to_string();
                    Some((name, value))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn apply_http_headers(mut req: ureq::Request, headers: &[(String, String)]) -> ureq::Request {
    for (name, value) in headers {
        req = req.set(name, value);
    }
    req
}

fn perform_http(ctx: &ActionContext<'_>) -> Result<(u16, String), ActionError> {
    if ctx.cancel.is_cancelled() {
        return Err(ActionError::Cancelled);
    }
    let method = ctx
        .parameters
        .get("method")
        .and_then(|v| v.as_str())
        .unwrap_or("GET");
    let url = ctx
        .parameters
        .get("url")
        .and_then(|v| v.as_str())
        .ok_or_else(|| ActionError::Message("http.request missing url".into()))?;
    let timeout_ms = ctx
        .parameters
        .get("timeoutMs")
        .and_then(|v| v.as_u64())
        .unwrap_or(10_000);
    let body = ctx
        .parameters
        .get("body")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let headers = header_list(ctx.parameters);

    let agent = ureq::AgentBuilder::new()
        .timeout(Duration::from_millis(timeout_ms))
        .build();

    let result = match method.to_ascii_uppercase().as_str() {
        "GET" => apply_http_headers(agent.get(url), &headers).call(),
        "POST" => {
            let req = apply_http_headers(agent.post(url), &headers);
            if let Some(b) = body.as_deref() {
                req.send_string(b)
            } else {
                req.call()
            }
        }
        "PUT" => {
            let req = apply_http_headers(agent.put(url), &headers);
            if let Some(b) = body.as_deref() {
                req.send_string(b)
            } else {
                req.call()
            }
        }
        "DELETE" => apply_http_headers(agent.delete(url), &headers).call(),
        other => {
            return Err(ActionError::Message(format!(
                "unsupported http method: {other}"
            )));
        }
    };

    let (status, body_text) = match result {
        Ok(resp) => {
            let status = resp.status();
            let body_text = resp.into_string().unwrap_or_default();
            (status, body_text)
        }
        Err(ureq::Error::Status(code, resp)) => {
            let body_text = resp.into_string().unwrap_or_default();
            (code, body_text)
        }
        Err(e) => {
            if ctx.cancel.is_cancelled() {
                return Err(ActionError::Cancelled);
            }
            return Err(ActionError::Message(format!("http failed: {e}")));
        }
    };

    ctx.bus.publish(EngineEvent::Log {
        level: LogLevel::Info,
        message: format!("http {} → {}", method, status),
    });
    Ok((status, body_text))
}

fn chord_from_params(params: &serde_json::Value) -> (bool, bool, bool, bool) {
    let mods = params.get("mods");
    (
        mods.and_then(|m| m.get("ctrl"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        mods.and_then(|m| m.get("alt"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        mods.and_then(|m| m.get("shift"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        mods.and_then(|m| m.get("win"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
    )
}

struct KeyTapHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for KeyTapHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let key = ctx
            .parameters
            .get("key")
            .and_then(|v| v.as_str())
            .ok_or_else(|| ActionError::Message("key.tap missing key".into()))?;
        let (ctrl, alt, shift, win) = chord_from_params(ctx.parameters);
        self.injector
            .key_chord_tap_win(key, ctrl, alt, shift, win)
            .map_err(|e| ActionError::Message(e.to_string()))
    }
}

struct KeyDownHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for KeyDownHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let key = ctx
            .parameters
            .get("key")
            .and_then(|v| v.as_str())
            .ok_or_else(|| ActionError::Message("key.down missing key".into()))?;
        let (ctrl, alt, shift, win) = chord_from_params(ctx.parameters);
        self.injector
            .key_chord_down_win(key, ctrl, alt, shift, win)
            .map_err(|e| ActionError::Message(e.to_string()))
    }
}

struct KeyUpHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for KeyUpHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        let key = ctx
            .parameters
            .get("key")
            .and_then(|v| v.as_str())
            .ok_or_else(|| ActionError::Message("key.up missing key".into()))?;
        let (ctrl, alt, shift, win) = chord_from_params(ctx.parameters);
        self.injector
            .key_chord_up_win(key, ctrl, alt, shift, win)
            .map_err(|e| ActionError::Message(e.to_string()))
    }
}

struct MouseWheelHandler {
    injector: Arc<dyn MouseInjector>,
}

impl ActionHandler for MouseWheelHandler {
    fn execute(&self, ctx: &ActionContext<'_>) -> Result<(), ActionError> {
        maybe_move(self.injector.as_ref(), ctx.parameters)?;
        let delta = ctx
            .parameters
            .get("delta")
            .and_then(|v| v.as_i64())
            .unwrap_or(0) as i32;
        let horizontal = ctx
            .parameters
            .get("axis")
            .and_then(|v| v.as_str())
            .map(|s| s.eq_ignore_ascii_case("horizontal"))
            .unwrap_or(false);
        if horizontal {
            self.injector
                .mouse_wheel_h(delta)
                .map_err(|e| ActionError::Message(e.to_string()))
        } else {
            self.injector
                .mouse_wheel(delta)
                .map_err(|e| ActionError::Message(e.to_string()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema::{parse_macro_json, MacroValue, Trigger};
    use std::sync::Mutex;

    #[test]
    fn runs_click_delay_click_trace() {
        let json = r#"{
          "schemaVersion": 1,
          "name": "seq",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "a1", "type": "mouse.click", "button": "left" },
            { "id": "a2", "type": "delay", "ms": 30 },
            { "id": "a3", "type": "mouse.click", "button": "left" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert!(matches!(doc.trigger, Trigger::Manual));

        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let start = Instant::now();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        let elapsed = start.elapsed();

        assert_eq!(
            trace,
            vec![
                "click:a1:left".to_string(),
                "delay:a2:30".to_string(),
                "click:a3:left".to_string()
            ]
        );
        assert_eq!(inj.len(), 2);
        assert!(elapsed >= Duration::from_millis(25));
    }

    #[test]
    fn process_filter_waits_then_runs() {
        use crate::settings::{ProcessFilter, ProcessFilterMode};

        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 1,
          "name": "pf",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "a1", "type": "mouse.click", "button": "left" }
          ]
        }"#,
        )
        .unwrap();

        let inj = Arc::new(RecordingInjector::new());
        inj.set_foreground_exe(Some("chrome.exe"));
        let filter = Arc::new(Mutex::new(ProcessFilter {
            enabled: true,
            mode: ProcessFilterMode::Allow,
            names: vec!["notepad.exe".into()],
        }));
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let inj_flip = Arc::clone(&inj);

        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(60));
            inj_flip.set_foreground_exe(Some("notepad.exe"));
        });

        let start = Instant::now();
        let trace = vm
            .run_with_process_filter(&doc, &cancel, &pause, &bus, Some(filter))
            .unwrap();
        assert_eq!(trace, vec!["click:a1:left".to_string()]);
        assert_eq!(inj.len(), 1);
        assert!(start.elapsed() >= Duration::from_millis(50));
    }

    #[test]
    fn cancel_aborts_long_delay() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 1,
          "name": "long",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "d1", "type": "delay", "ms": 5000 }
          ]
        }"#,
        )
        .unwrap();
        let vm = MacroVm::with_defaults();
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let cancel_flag = cancel.clone();
        let started = Arc::new(Mutex::new(false));
        let started_flag = Arc::clone(&started);

        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(20));
            *started_flag.lock().unwrap() = true;
            cancel_flag.cancel();
        });

        let err = vm.run(&doc, &cancel, &pause, &bus).unwrap_err();
        assert!(matches!(err, ActionError::Cancelled));
        assert!(*started.lock().unwrap());
    }

    #[test]
    fn repeat_count_runs_twice() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 2,
          "name": "rep",
          "trigger": { "type": "manual" },
          "repeatCount": 2,
          "actions": [
            { "id": "a1", "type": "mouse.click", "button": "left" }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(trace.len(), 2);
        assert_eq!(inj.len(), 2);
    }

    #[test]
    fn process_run_echo() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 2,
          "name": "proc",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "p1", "type": "process.run", "command": "cmd", "args": ["/C", "echo", "ok"] }
          ]
        }"#,
        )
        .unwrap();
        let vm = MacroVm::with_defaults();
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(trace, vec!["process:p1:cmd".to_string()]);
    }

    #[test]
    fn pause_blocks_until_resume() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 2,
          "name": "p",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "a1", "type": "mouse.click", "button": "left" },
            { "id": "a2", "type": "mouse.click", "button": "left" }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let pause_c = pause.clone();
        let bus = EventBus::new();

        pause.pause();
        let handle = std::thread::spawn(move || vm.run(&doc, &cancel, &pause, &bus));
        std::thread::sleep(Duration::from_millis(40));
        assert_eq!(inj.len(), 0);
        pause_c.resume();
        handle.join().unwrap().unwrap();
        assert_eq!(inj.len(), 2);
    }

    #[test]
    fn key_tap_records() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 3,
          "name": "k",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "k1", "type": "key.tap", "key": "A" }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(trace, vec!["key:k1:A".to_string()]);
        assert_eq!(inj.keys(), vec!["A".to_string()]);
    }

    #[test]
    fn var_if_takes_then_branch() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 4,
          "name": "if",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "v1", "type": "var.set", "name": "n", "value": 2 },
            {
              "id": "i1",
              "type": "control.if",
              "condition": { "left": { "var": "n" }, "op": "gt", "right": 1 },
              "then": [ { "id": "k1", "type": "key.tap", "key": "A" } ],
              "else": [ { "id": "k2", "type": "key.tap", "key": "B" } ]
            }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(
            trace,
            vec![
                "var:v1:n".to_string(),
                "if:i1:then".to_string(),
                "key:k1:A".to_string()
            ]
        );
        assert_eq!(inj.keys(), vec!["A".to_string()]);
    }

    #[test]
    fn var_if_takes_else_branch() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 4,
          "name": "if",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "v1", "type": "var.set", "name": "n", "value": 0 },
            {
              "id": "i1",
              "type": "control.if",
              "condition": { "left": { "var": "n" }, "op": "gt", "right": 1 },
              "then": [ { "id": "k1", "type": "key.tap", "key": "A" } ],
              "else": [ { "id": "k2", "type": "key.tap", "key": "B" } ]
            }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert!(trace.iter().any(|t| t == "if:i1:else"));
        assert_eq!(inj.keys(), vec!["B".to_string()]);
    }

    #[test]
    fn interpolate_key_from_var() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 4,
          "name": "interp",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "v1", "type": "var.set", "name": "k", "value": "Z" },
            { "id": "k1", "type": "key.tap", "key": "{{k}}" }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(trace.last().unwrap(), "key:k1:Z");
        assert_eq!(inj.keys(), vec!["Z".to_string()]);
    }

    #[test]
    fn mouse_gesture_v5_records_down_move_up() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 5,
          "name": "drag",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "d", "type": "mouse.down", "button": "left", "x": 10, "y": 20 },
            { "id": "m", "type": "mouse.move", "x": 40, "y": 80 },
            { "id": "u", "type": "mouse.up", "button": "left", "x": 40, "y": 80 }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(
            trace,
            vec![
                "down:d:left".to_string(),
                "move:m:40,80".to_string(),
                "up:u:left".to_string()
            ]
        );
        assert_eq!(inj.downs().len(), 1);
        assert_eq!(inj.ups().len(), 1);
        assert_eq!(
            inj.moves(),
            vec![
                Point { x: 10, y: 20 },
                Point { x: 40, y: 80 },
                Point { x: 40, y: 80 }
            ]
        );
    }

    #[test]
    fn key_chord_wheel_clipboard() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 6,
          "name": "v6",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "k", "type": "key.tap", "key": "C", "mods": { "ctrl": true } },
            { "id": "d", "type": "key.down", "key": "A" },
            { "id": "u", "type": "key.up", "key": "A" },
            { "id": "w", "type": "mouse.wheel", "delta": -120 },
            { "id": "s", "type": "clipboard.set", "text": "hello {{x}}" },
            { "id": "v", "type": "var.set", "name": "x", "value": "world" },
            { "id": "s2", "type": "clipboard.set", "text": "hello {{x}}" },
            { "id": "g", "type": "clipboard.get", "name": "clip" }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(
            trace,
            vec![
                "key:k:C".to_string(),
                "keydown:d:A".to_string(),
                "keyup:u:A".to_string(),
                "wheel:w:-120".to_string(),
                "clipset:s".to_string(),
                "var:v:x".to_string(),
                "clipset:s2".to_string(),
                "clipget:g:clip".to_string(),
            ]
        );
        assert_eq!(inj.keys(), vec!["Ctrl+C".to_string(), "down:A".to_string(), "up:A".to_string()]);
        assert_eq!(inj.wheels(), vec![-120]);
        assert_eq!(inj.clipboard_text(), "hello world");
    }

    #[test]
    fn while_loop_runs_until_condition_false() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 7,
          "name": "while",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "v1", "type": "var.set", "name": "n", "value": 3 },
            {
              "id": "w1",
              "type": "control.while",
              "condition": { "left": { "var": "n" }, "op": "gt", "right": 0 },
              "body": [
                { "id": "d1", "type": "var.set", "name": "n", "value": 0 },
                { "id": "k1", "type": "key.tap", "key": "A" }
              ],
              "maxIterations": 10
            }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert!(trace.iter().any(|t| t.starts_with("while:w1:")));
        assert_eq!(inj.keys().len(), 1);
    }

    #[test]
    fn macro_local_process_filter_blocks() {
        use crate::schema::MacroProcessFilterMode;
        use crate::settings::{ProcessFilter, ProcessFilterMode};

        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 7,
          "name": "localpf",
          "trigger": { "type": "manual" },
          "processFilter": "local",
          "localProcessFilter": {
            "enabled": true,
            "mode": "allow",
            "names": ["notepad.exe"]
          },
          "actions": [
            { "id": "a1", "type": "mouse.click", "button": "left" }
          ]
        }"#,
        )
        .unwrap();
        assert_eq!(doc.process_filter, MacroProcessFilterMode::Local);

        let inj = Arc::new(RecordingInjector::new());
        inj.set_foreground_exe(Some("chrome.exe".into()));
        let global = Arc::new(Mutex::new(ProcessFilter {
            enabled: false,
            mode: ProcessFilterMode::Deny,
            names: vec![],
        }));
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let inj_flip = Arc::clone(&inj);

        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(60));
            inj_flip.set_foreground_exe(Some("notepad.exe".into()));
        });

        let trace = vm
            .run_with_process_filter(&doc, &cancel, &pause, &bus, Some(global))
            .unwrap();
        assert_eq!(trace, vec!["click:a1:left".to_string()]);
    }

    #[test]
    fn process_condition_in_if() {
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 7,
          "name": "procif",
          "trigger": { "type": "manual" },
          "actions": [
            {
              "id": "i1",
              "type": "control.if",
              "condition": { "predicate": "process.eq", "value": "game.exe" },
              "then": [ { "id": "k1", "type": "key.tap", "key": "A" } ],
              "else": [ { "id": "k2", "type": "key.tap", "key": "B" } ]
            }
          ]
        }"#,
        )
        .unwrap();
        let inj = Arc::new(RecordingInjector::new());
        inj.set_foreground_exe(Some("game.exe".into()));
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert!(trace.iter().any(|t| t == "key:k1:A"));
    }

    fn run_json(json: &str) -> (Arc<RecordingInjector>, Vec<String>) {
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        (inj, trace)
    }

    #[test]
    fn click_repeat_and_count() {
        let (inj, _) = run_json(
            r#"{
          "schemaVersion": 11,
          "name": "rep",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c1", "type": "mouse.click", "button": "left", "count": 2, "repeat": 3 }
          ]
        }"#,
        );
        assert_eq!(inj.len(), 6);
    }

    #[test]
    fn click_cps_spaces_clicks() {
        let started = Instant::now();
        let (inj, _) = run_json(
            r#"{
          "schemaVersion": 11,
          "name": "cps",
          "trigger": { "type": "manual" },
          "actions": [
            {
              "id": "c1",
              "type": "mouse.click",
              "button": "left",
              "count": 3,
              "repeatMode": "cps",
              "cps": 20
            }
          ]
        }"#,
        );
        assert_eq!(inj.len(), 3);
        // 2 intervals of 50ms + trailing CPS wait ≈ 150ms
        assert!(started.elapsed() >= Duration::from_millis(90));
    }

    #[test]
    fn click_initial_delay_and_post_delay() {
        let started = Instant::now();
        let (inj, _) = run_json(
            r#"{
          "schemaVersion": 11,
          "name": "delays",
          "trigger": { "type": "manual" },
          "delayScale": 1,
          "actions": [
            {
              "id": "c1",
              "type": "mouse.click",
              "button": "right",
              "initialDelayMs": 40,
              "postDelayMs": 40
            }
          ]
        }"#,
        );
        assert_eq!(inj.len(), 1);
        assert!(started.elapsed() >= Duration::from_millis(70));
    }

    #[test]
    fn click_jitter_and_return_to_position() {
        let inj = Arc::new(RecordingInjector::new());
        inj.set_cursor(Point { x: 10, y: 20 });
        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 11,
          "name": "jit",
          "trigger": { "type": "manual" },
          "actions": [
            {
              "id": "c1",
              "type": "mouse.click",
              "button": "left",
              "x": 100,
              "y": 200,
              "jitterPx": 3,
              "returnToPosition": true
            }
          ]
        }"#,
        )
        .unwrap();
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(inj.len(), 1);
        let moves = inj.moves();
        assert!(moves.iter().any(|p| (p.x - 100).abs() <= 3 && (p.y - 200).abs() <= 3));
        assert_eq!(moves.last().copied(), Some(Point { x: 10, y: 20 }));
    }

    #[test]
    fn checkpoint_resume_jumps_to_save() {
        let (inj, trace) = run_json(
            r#"{
          "schemaVersion": 11,
          "name": "cp",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "v0", "type": "var.set", "name": "n", "value": 0 },
            { "id": "s1", "type": "checkpoint.save", "name": "loop" },
            { "id": "c1", "type": "mouse.click", "button": "left" },
            { "id": "m1", "type": "var.math", "name": "n", "op": "add", "value": 1 },
            {
              "id": "i1",
              "type": "control.if",
              "condition": { "left": { "var": "n" }, "op": "lt", "right": 2 },
              "then": [ { "id": "r1", "type": "checkpoint.resume", "name": "loop" } ],
              "else": []
            }
          ]
        }"#,
        );
        assert_eq!(inj.len(), 2);
        assert!(trace.iter().any(|t| t.contains("cpresume")));
    }

    #[test]
    fn retry_on_error_attempts_then_stops() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "retry",
          "trigger": { "type": "manual" },
          "onError": "retry",
          "allowProcess": false,
          "actions": [
            { "id": "p1", "type": "process.run", "command": "echo", "args": [] }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let retries = Arc::new(Mutex::new(0u32));
        let retries_c = Arc::clone(&retries);
        bus.subscribe(move |ev| {
            if let EngineEvent::Log { message, .. } = ev {
                if message.contains("onError=retry") {
                    *retries_c.lock().unwrap() += 1;
                }
            }
        });
        let err = vm.run(&doc, &cancel, &pause, &bus).unwrap_err();
        assert!(matches!(err, ActionError::Message(_)));
        assert_eq!(*retries.lock().unwrap(), 3);
    }

    #[test]
    fn stop_after_skips_later_actions() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "until",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c1", "type": "mouse.click", "button": "left" },
            { "id": "c2", "type": "mouse.click", "button": "left" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_stop_after(Some(vec![0]));
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(inj.len(), 1);
    }

    #[test]
    fn group_only_runs_group_children() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "grp",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c0", "type": "mouse.click", "button": "left" },
            {
              "id": "g1",
              "type": "meta.group",
              "actions": [
                { "id": "c1", "type": "mouse.click", "button": "right" }
              ]
            },
            { "id": "c2", "type": "mouse.click", "button": "left" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_group_only(Some(vec![1]));
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(inj.len(), 1);
    }

    #[test]
    fn conditional_breakpoint_false_does_not_pause() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "bp",
          "trigger": { "type": "manual" },
          "breakpointWhen": {
            "c1": { "left": 0, "op": "eq", "right": 1 }
          },
          "actions": [
            { "id": "c1", "type": "mouse.click", "button": "left", "breakpoint": true },
            { "id": "c2", "type": "mouse.click", "button": "left" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(inj.len(), 2);
        assert!(!pause.is_paused());
    }

    #[test]
    fn step_mode_pauses_after_action_until_resume() {
        let json = r#"{
          "schemaVersion": 11,
          "name": "step",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c1", "type": "mouse.click", "button": "left" },
            { "id": "c2", "type": "mouse.click", "button": "left" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = Arc::new(MacroVm::with_injector(
            Arc::clone(&inj) as Arc<dyn MouseInjector>,
        ));
        vm.set_step_mode(true);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let pause_c = pause.clone();
        bus.subscribe(move |ev| {
            if matches!(ev, EngineEvent::BreakpointHit { .. }) {
                let p = pause_c.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(20));
                    p.resume();
                });
            }
        });
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert_eq!(inj.len(), 2);
    }

    #[test]
    fn click_hold_uses_down_then_up() {
        let (inj, downs, ups) = {
            let json = r#"{
              "schemaVersion": 12,
              "name": "hold",
              "trigger": { "type": "manual" },
              "actions": [
                { "id": "c1", "type": "mouse.click", "button": "left", "holdMs": 20 }
              ]
            }"#;
            let doc = parse_macro_json(json).unwrap();
            let inj = Arc::new(RecordingInjector::new());
            let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
            vm.run(
                &doc,
                &CancellationToken::new(),
                &PauseGate::new(),
                &EventBus::new(),
            )
            .unwrap();
            (inj.clicks(), inj.downs(), inj.ups())
        };
        assert!(inj.is_empty());
        assert_eq!(downs, vec![MouseButton::Left]);
        assert_eq!(ups, vec![MouseButton::Left]);
    }

    #[test]
    fn key_tap_win_and_hold() {
        let json = r#"{
          "schemaVersion": 12,
          "name": "win",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "k1", "type": "key.tap", "key": "R", "mods": { "win": true }, "holdMs": 15 }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.run(
            &doc,
            &CancellationToken::new(),
            &PauseGate::new(),
            &EventBus::new(),
        )
        .unwrap();
        let keys = inj.keys();
        assert!(keys.iter().any(|k| k == "down:Win+R"), "{keys:?}");
        assert!(keys.iter().any(|k| k == "up:Win+R"), "{keys:?}");
    }

    #[test]
    fn cancel_releases_held_key() {
        let json = r#"{
          "schemaVersion": 12,
          "name": "held",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "k1", "type": "key.down", "key": "A" },
            { "id": "d1", "type": "delay", "ms": 400 }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = Arc::new(MacroVm::with_injector(
            Arc::clone(&inj) as Arc<dyn MouseInjector>,
        ));
        let cancel = CancellationToken::new();
        let cancel_c = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(30));
            cancel_c.cancel();
        });
        let _ = vm.run(&doc, &cancel, &PauseGate::new(), &EventBus::new());
        let keys = inj.keys();
        assert!(
            keys.iter().any(|k| k.starts_with("up:") && k.contains('A')),
            "held key should be released: {keys:?}"
        );
    }

    #[test]
    fn text_type_interval_pastes_each_char() {
        let json = r#"{
          "schemaVersion": 12,
          "name": "type",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "t1", "type": "text.type", "text": "ab", "intervalMs": 1 }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.run(
            &doc,
            &CancellationToken::new(),
            &PauseGate::new(),
            &EventBus::new(),
        )
        .unwrap();
        let keys = inj.keys();
        let pastes = keys.iter().filter(|k| *k == "Ctrl+V").count();
        assert_eq!(pastes, 2, "{keys:?}");
    }

    #[test]
    fn on_error_goto_jumps_to_label() {
        let json = r#"{
          "schemaVersion": 12,
          "name": "goto-err",
          "trigger": { "type": "manual" },
          "onError": "goto",
          "onErrorGoto": "recover",
          "allowProcess": false,
          "actions": [
            { "id": "p1", "type": "process.run", "command": "echo", "args": [] },
            { "id": "bad", "type": "delay", "ms": 1 },
            { "id": "lb", "type": "control.label", "name": "recover" },
            { "id": "ok", "type": "var.set", "name": "recovered", "value": true }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
    }

    #[test]
    fn var_copy_convert_append() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "vars",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "s", "type": "var.set", "name": "n", "value": 2 },
            { "id": "c", "type": "var.copy", "from": "n", "to": "m" },
            { "id": "v", "type": "var.convert", "name": "m", "toType": "string" },
            { "id": "a", "type": "var.append", "name": "m", "value": "x" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let env = vm
            .run_seeded(&doc, &cancel, &pause, &bus, &[])
            .unwrap();
        assert_eq!(
            env.get("m"),
            Some(&MacroValue::String("2x".into()))
        );
    }

    #[test]
    fn seed_vars_visible_in_run() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "seed",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c", "type": "var.copy", "from": "seeded", "to": "out" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_seed_vars(vec![("seeded".into(), MacroValue::Number(7.0))]);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
    }

    #[test]
    fn function_param_defaults_seed_env() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "fn",
          "kind": "function",
          "params": ["n"],
          "paramDefaults": { "n": 4 },
          "returnVars": ["n"],
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "c", "type": "var.copy", "from": "n", "to": "out" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        assert_eq!(doc.kind.as_deref(), Some("function"));
        assert_eq!(doc.return_vars, vec!["n".to_string()]);
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let env = vm
            .run_seeded(&doc, &cancel, &pause, &bus, &[])
            .unwrap();
        assert_eq!(env.get("n"), Some(&MacroValue::Number(4.0)));
        assert_eq!(env.get("out"), Some(&MacroValue::Number(4.0)));
    }

    #[test]
    fn dry_run_skips_shutdown() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "dry-host",
          "trigger": { "type": "manual" },
          "allowProcess": true,
          "actions": [
            { "id": "sd", "type": "system.shutdown" }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_dry_run(true);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        vm.run(&doc, &cancel, &pause, &bus).unwrap();
    }

    #[test]
    fn dry_run_skips_process_filter_wait() {
        use crate::schema::MacroProcessFilterMode;
        use crate::settings::{ProcessFilter, ProcessFilterMode};

        let doc = parse_macro_json(
            r#"{
          "schemaVersion": 13,
          "name": "dry-pf",
          "trigger": { "type": "manual" },
          "processFilter": "local",
          "localProcessFilter": {
            "enabled": true,
            "mode": "allow",
            "names": ["notepad.exe"]
          },
          "actions": [
            { "id": "a1", "type": "mouse.click", "button": "left" }
          ]
        }"#,
        )
        .unwrap();
        assert_eq!(doc.process_filter, MacroProcessFilterMode::Local);

        let inj = Arc::new(RecordingInjector::new());
        inj.set_foreground_exe(Some("chrome.exe"));
        let global = Arc::new(Mutex::new(ProcessFilter {
            enabled: false,
            mode: ProcessFilterMode::Deny,
            names: vec![],
        }));
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_dry_run(true);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let start = Instant::now();
        let trace = vm
            .run_with_process_filter(&doc, &cancel, &pause, &bus, Some(global))
            .unwrap();
        assert_eq!(trace, vec!["click:a1:left".to_string()]);
        assert_eq!(inj.len(), 1);
        assert!(start.elapsed() < Duration::from_millis(400));
    }

    #[test]
    fn dry_run_skips_http_request() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "dry-http",
          "trigger": { "type": "manual" },
          "allowNetwork": true,
          "actions": [
            {
              "id": "h1",
              "type": "http.request",
              "method": "GET",
              "url": "https://example.invalid/",
              "statusVar": "st",
              "bodyVar": "body"
            }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_dry_run(true);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let env = vm.run_seeded(&doc, &cancel, &pause, &bus, &[]).unwrap();
        assert_eq!(env.get("st"), Some(&MacroValue::Number(0.0)));
        assert_eq!(env.get("body"), Some(&MacroValue::String(String::new())));
    }

    #[test]
    fn dry_run_skips_beep_and_multiclick() {
        let json = r#"{
          "schemaVersion": 13,
          "name": "dry-host2",
          "trigger": { "type": "manual" },
          "actions": [
            { "id": "b1", "type": "app.beep" },
            {
              "id": "m1",
              "type": "mouse.multiClick",
              "points": [{ "x": 10, "y": 20, "button": "left" }]
            }
          ]
        }"#;
        let doc = parse_macro_json(json).unwrap();
        let inj = Arc::new(RecordingInjector::new());
        let vm = MacroVm::with_injector(Arc::clone(&inj) as Arc<dyn MouseInjector>);
        vm.set_dry_run(true);
        let cancel = CancellationToken::new();
        let pause = PauseGate::new();
        let bus = EventBus::new();
        let trace = vm.run(&doc, &cancel, &pause, &bus).unwrap();
        assert!(trace.iter().any(|t| t.contains("app.beep-dry")));
        assert!(trace.iter().any(|t| t.contains("mouse.multiClick-dry")));
    }
}
