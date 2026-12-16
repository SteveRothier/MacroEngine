/**
 * click.loop — Clicker absorbed into the macro spreadsheet.
 * Parent holds cadence/config; children are point / zone / pixelGate rows.
 * Runtime compiles nest → ClickerConfig and runs ClickerSession.
 */
import {
  DEFAULT_CLICKER,
  DEFAULT_PIXEL_CONDITION,
  type ClickerConfigPayload,
  type ClickPoint,
  type ClickTarget,
  type PixelCondition,
  type StopZone,
} from "../clicker/clickerTypes";
import { newActionId, type MacroAction } from "./types";

export type ClickLoopFields = Omit<
  ClickerConfigPayload,
  "points" | "pointsEnabled" | "stopZones" | "pixelCondition" | "onCompleteMacro"
>;

export type ClickPointAction = {
  id: string;
  type: "click.point";
  x: number;
  y: number;
  clicks?: number;
  radius?: number;
  pauseAfterMs?: number;
  enabled?: boolean;
  note?: string;
};

export type ClickZoneAction = {
  id: string;
  type: "click.zone";
  zone: StopZone;
  enabled?: boolean;
  note?: string;
};

export type ClickPixelGateAction = {
  id: string;
  type: "click.pixelGate";
  enabled?: boolean;
  note?: string;
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  tolerance?: number;
  action?: "stop" | "pause";
  gateEnabled?: boolean;
};

export type ClickLoopAction = {
  id: string;
  type: "click.loop";
  enabled?: boolean;
  note?: string;
  breakpoint?: boolean;
  /** Cadence / entry / limits (points & zones come from `actions`). */
  config: ClickLoopFields;
  actions: MacroAction[];
};

export function defaultClickLoopFields(): ClickLoopFields {
  const {
    points: _p,
    pointsEnabled: _pe,
    stopZones: _z,
    pixelCondition: _pc,
    onCompleteMacro: _oc,
    ...rest
  } = DEFAULT_CLICKER;
  return { ...rest };
}

export function isClickLoopChild(
  a: MacroAction,
): a is ClickPointAction | ClickZoneAction | ClickPixelGateAction {
  return (
    a.type === "click.point" ||
    a.type === "click.zone" ||
    a.type === "click.pixelGate"
  );
}

export function createClickLoopAction(
  partial?: Partial<ClickLoopFields>,
): ClickLoopAction {
  return {
    id: newActionId(),
    type: "click.loop",
    config: { ...defaultClickLoopFields(), ...partial },
    actions: [],
  };
}

export function createClickPointAction(
  p?: Partial<ClickPoint>,
): ClickPointAction {
  return {
    id: newActionId(),
    type: "click.point",
    x: p?.x ?? 0,
    y: p?.y ?? 0,
    clicks: p?.clicks ?? 1,
    radius: p?.radius ?? 0,
    pauseAfterMs: p?.pauseAfterMs ?? 0,
  };
}

export function createClickZoneAction(zone: StopZone): ClickZoneAction {
  return {
    id: newActionId(),
    type: "click.zone",
    zone,
  };
}

export function createClickPixelGateAction(
  partial?: Partial<PixelCondition>,
): ClickPixelGateAction {
  const base = { ...DEFAULT_PIXEL_CONDITION, ...partial };
  return {
    id: newActionId(),
    type: "click.pixelGate",
    x: base.x,
    y: base.y,
    r: base.r,
    g: base.g,
    b: base.b,
    tolerance: base.tolerance,
    action: base.action,
    gateEnabled: base.enabled,
  };
}

/** Build a full ClickerConfigPayload from a click.loop row + children. */
export function compileClickLoop(
  loop: ClickLoopAction,
): ClickerConfigPayload {
  const points: ClickPoint[] = [];
  const stopZones: StopZone[] = [];
  let pixelCondition: PixelCondition | null = null;

  for (const child of loop.actions) {
    if (child.enabled === false) continue;
    if (child.type === "click.point") {
      points.push({
        x: child.x,
        y: child.y,
        clicks: child.clicks ?? 1,
        radius: child.radius ?? 0,
        pauseAfterMs: child.pauseAfterMs ?? 0,
      });
    } else if (child.type === "click.zone") {
      stopZones.push(child.zone);
    } else if (child.type === "click.pixelGate") {
      pixelCondition = {
        enabled: child.gateEnabled !== false,
        x: child.x,
        y: child.y,
        r: child.r,
        g: child.g,
        b: child.b,
        tolerance: child.tolerance ?? 12,
        action: child.action ?? "stop",
      };
    }
  }

  let target: ClickTarget = loop.config.target;
  const pointsEnabled = points.length > 0;
  if (pointsEnabled) {
    // Sequence mode wins over fixed/circle target for the engine.
    target = { type: "currentCursor" };
  }

  return {
    ...loop.config,
    target,
    pointsEnabled,
    points,
    stopZones,
    pixelCondition,
    onCompleteMacro: null,
  };
}

/** Expand a legacy ClickerConfigPayload into a click.loop nest. */
export function clickerConfigToLoop(
  config: ClickerConfigPayload,
): ClickLoopAction {
  const {
    points,
    pointsEnabled,
    stopZones,
    pixelCondition,
    onCompleteMacro: _oc,
    ...fields
  } = config;
  const actions: MacroAction[] = [];
  if (pointsEnabled && points.length > 0) {
    for (const p of points) {
      actions.push(createClickPointAction(p));
    }
  }
  for (const z of stopZones) {
    actions.push(createClickZoneAction(z));
  }
  if (pixelCondition?.enabled) {
    actions.push(createClickPixelGateAction(pixelCondition));
  }
  return {
    id: newActionId(),
    type: "click.loop",
    config: fields,
    actions,
  };
}

export function summarizeClickLoop(loop: ClickLoopAction): string {
  const c = loop.config;
  const rate =
    c.timingMode === "interval"
      ? `${Math.round(c.intervalMs)}ms`
      : `${c.cps}/${c.rateUnit === "perSecond" ? "s" : c.rateUnit}`;
  const pts = loop.actions.filter((a) => a.type === "click.point").length;
  const zones = loop.actions.filter((a) => a.type === "click.zone").length;
  const parts = [rate, c.button];
  if (pts > 0) parts.push(`seq ${pts}`);
  else if (c.target.type === "fixed") parts.push("fixe");
  else if (c.target.type === "circle") parts.push("cercle");
  else parts.push("curseur");
  if (zones > 0) parts.push(`zones ${zones}`);
  return parts.join(" · ");
}
