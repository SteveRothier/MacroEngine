use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::state::EngineState;

/// Why a safety zone produced user-visible feedback.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ZoneFeedbackKind {
    StopHit,
    PauseEnter,
    StartResume,
    StartLaunch,
}

impl ZoneFeedbackKind {
    pub fn action_label(self) -> &'static str {
        match self {
            ZoneFeedbackKind::StopHit => "stop",
            ZoneFeedbackKind::PauseEnter => "pause",
            ZoneFeedbackKind::StartResume | ZoneFeedbackKind::StartLaunch => "start",
        }
    }

    pub fn kind_label(self) -> &'static str {
        match self {
            ZoneFeedbackKind::StopHit => "stopHit",
            ZoneFeedbackKind::PauseEnter => "pauseEnter",
            ZoneFeedbackKind::StartResume => "startResume",
            ZoneFeedbackKind::StartLaunch => "startLaunch",
        }
    }
}

/// Pixel-condition guard feedback (out of tolerance).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PixelFeedbackKind {
    Stop,
    Pause,
}

impl PixelFeedbackKind {
    pub fn kind_label(self) -> &'static str {
        match self {
            PixelFeedbackKind::Stop => "stop",
            PixelFeedbackKind::Pause => "pause",
        }
    }
}

/// Events emitted by the engine toward observers (Tauri shell, tests).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EngineEvent {
    StateChanged {
        from: EngineState,
        to: EngineState,
    },
    Log {
        level: LogLevel,
        message: String,
    },
    ActionStarted {
        index: usize,
        /// Path from root actions; for nested if: [ifIndex, 0|1, childIndex, ...]
        path: Vec<usize>,
        repeat: u32,
    },
    ActionFinished {
        index: usize,
        path: Vec<usize>,
        repeat: u32,
        ok: bool,
        duration_ms: u64,
        /// Values used + result summary for the debugger journal.
        detail: Option<String>,
    },
    /// UI must confirm sensitive host actions before start.
    NeedSensitiveConfirm {
        name: String,
    },
    /// Structured action failure (before onError policy).
    ActionFailed {
        action_id: String,
        path: Vec<usize>,
        error_kind: String,
        message: String,
        timestamp_ms: u64,
    },
    /// Native breakpoint: VM already paused the gate; shell should transition to Paused.
    BreakpointHit {
        index: usize,
        path: Vec<usize>,
    },
    /// Runtime variable snapshot (name → display string) during macro playback.
    EnvSnapshot {
        vars: Vec<(String, String)>,
        types: Vec<(String, String)>,
        condition: Option<String>,
    },
    RecordProgress {
        count: usize,
    },
    ZoneFeedback {
        kind: ZoneFeedbackKind,
    },
    PixelFeedback {
        kind: PixelFeedbackKind,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LogLevel {
    Debug,
    Info,
    Warn,
    Error,
}

type Listener = Arc<dyn Fn(EngineEvent) + Send + Sync>;

/// Synchronous in-process event bus.
#[derive(Default)]
pub struct EventBus {
    listeners: Mutex<Vec<Listener>>,
}

impl EventBus {
    pub fn new() -> Self {
        Self {
            listeners: Mutex::new(Vec::new()),
        }
    }

    pub fn subscribe<F>(&self, listener: F)
    where
        F: Fn(EngineEvent) + Send + Sync + 'static,
    {
        self.listeners
            .lock()
            .expect("event bus lock")
            .push(Arc::new(listener));
    }

    pub fn publish(&self, event: EngineEvent) {
        let listeners = self.listeners.lock().expect("event bus lock").clone();
        for listener in listeners {
            listener(event.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn publishes_to_subscribers() {
        let bus = EventBus::new();
        let count = Arc::new(AtomicUsize::new(0));
        let count_clone = Arc::clone(&count);
        bus.subscribe(move |_| {
            count_clone.fetch_add(1, Ordering::SeqCst);
        });
        bus.publish(EngineEvent::Log {
            level: LogLevel::Info,
            message: "hello".into(),
        });
        assert_eq!(count.load(Ordering::SeqCst), 1);
    }
}
