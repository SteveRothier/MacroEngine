//! In-process event bus for `event.emit` / `event.wait` during macro runs.

use std::collections::{HashMap, VecDeque};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

fn bus() -> &'static (Mutex<HashMap<String, VecDeque<Option<String>>>>, Condvar) {
    static BUS: OnceLock<(Mutex<HashMap<String, VecDeque<Option<String>>>>, Condvar)> =
        OnceLock::new();
    BUS.get_or_init(|| (Mutex::new(HashMap::new()), Condvar::new()))
}

fn fired() -> &'static Mutex<Vec<String>> {
    static FIRED: OnceLock<Mutex<Vec<String>>> = OnceLock::new();
    FIRED.get_or_init(|| Mutex::new(Vec::new()))
}

/// Drain names emitted since the last take (macro triggers).
pub fn take_fired() -> Vec<String> {
    let mut guard = fired().lock().expect("event fired lock");
    std::mem::take(&mut *guard)
}

/// Push an event (optional string payload).
pub fn emit(name: &str, payload: Option<String>) {
    let key = name.trim();
    if key.is_empty() {
        return;
    }
    fired()
        .lock()
        .expect("event fired lock")
        .push(key.to_string());
    let (lock, cv) = bus();
    let mut guard = lock.lock().expect("event bus lock");
    guard
        .entry(key.to_string())
        .or_default()
        .push_back(payload);
    cv.notify_all();
}

/// Wait until an event with `name` is available or `timeout_ms` elapses.
pub fn wait(name: &str, timeout_ms: u64) -> Result<Option<String>, String> {
    let key = name.trim();
    if key.is_empty() {
        return Err("event.wait: name manquant".into());
    }
    let (lock, cv) = bus();
    let deadline = Instant::now() + Duration::from_millis(timeout_ms.max(1));
    let mut guard = lock.lock().expect("event bus lock");
    loop {
        if let Some(queue) = guard.get_mut(key) {
            if let Some(payload) = queue.pop_front() {
                return Ok(payload);
            }
        }
        let now = Instant::now();
        if now >= deadline {
            return Err(format!("event.wait: timeout « {key} »"));
        }
        let wait_for = deadline.saturating_duration_since(now);
        let (g, timeout) = cv
            .wait_timeout(guard, wait_for)
            .map_err(|_| "event.wait: lock".to_string())?;
        guard = g;
        if timeout.timed_out() {
            if let Some(queue) = guard.get_mut(key) {
                if let Some(payload) = queue.pop_front() {
                    return Ok(payload);
                }
            }
            return Err(format!("event.wait: timeout « {key} »"));
        }
    }
}

/// Clear all pending events (tests).
#[cfg(test)]
pub fn clear() {
    let (lock, _) = bus();
    lock.lock().expect("event bus lock").clear();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn emit_then_wait() {
        clear();
        emit("ping", Some("1".into()));
        let v = wait("ping", 500).expect("wait");
        assert_eq!(v.as_deref(), Some("1"));
    }

    #[test]
    fn wait_blocks_until_emit() {
        clear();
        let h = thread::spawn(|| {
            thread::sleep(Duration::from_millis(30));
            emit("later", None);
        });
        wait("later", 1000).expect("wait");
        h.join().unwrap();
    }
}
