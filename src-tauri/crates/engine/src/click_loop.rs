//! Compile `click.loop` nest → [`ClickerConfig`] for the dedicated clicker session.

use crate::clicker::{
    ClickPoint, ClickTarget, ClickerConfig, PixelCondition, PixelConditionAction,
};
use crate::schema::ActionNode;
use crate::stop_zones::StopZone;

/// Merge parent `config` with child point/zone/pixelGate nodes.
pub fn compile_click_loop(base: &ClickerConfig, children: &[ActionNode]) -> ClickerConfig {
    let mut cfg = base.clone();
    let mut points: Vec<ClickPoint> = Vec::new();
    let mut stop_zones: Vec<StopZone> = Vec::new();
    let mut pixel: Option<PixelCondition> = None;

    for child in children {
        if !child.is_enabled() {
            continue;
        }
        match child {
            ActionNode::ClickPoint {
                x,
                y,
                clicks,
                radius,
                pause_after_ms,
                ..
            } => {
                points.push(ClickPoint {
                    x: *x,
                    y: *y,
                    clicks: *clicks,
                    radius: *radius,
                    pause_after_ms: *pause_after_ms,
                });
            }
            ActionNode::ClickZone { zone, .. } => {
                stop_zones.push(zone.clone());
            }
            ActionNode::ClickPixelGate {
                x,
                y,
                r,
                g,
                b,
                tolerance,
                action,
                gate_enabled,
                ..
            } => {
                pixel = Some(PixelCondition {
                    enabled: gate_enabled.unwrap_or(true),
                    x: *x,
                    y: *y,
                    r: *r,
                    g: *g,
                    b: *b,
                    tolerance: *tolerance,
                    action: *action,
                });
            }
            _ => {}
        }
    }

    let points_enabled = !points.is_empty();
    if points_enabled {
        cfg.target = ClickTarget::CurrentCursor;
    }
    cfg.points_enabled = points_enabled;
    cfg.points = points;
    cfg.stop_zones = stop_zones;
    cfg.pixel_condition = pixel;
    cfg.on_complete_macro = None;
    cfg
}

pub fn default_pixel_gate_action() -> PixelConditionAction {
    PixelConditionAction::Stop
}
