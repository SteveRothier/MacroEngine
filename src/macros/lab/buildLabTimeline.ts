import type { ActionPath, KeyMods, MacroAction } from "../types";
import { flattenTree, formatKeyChord } from "../types";

export type LabTimelineEvent = {
  /** Start time in ms from timeline origin. */
  t0: number;
  /** End time in ms (exclusive of next gap). */
  t1: number;
  path: ActionPath;
  pathKey: string;
  x?: number;
  y?: number;
  kind: "move" | "click" | "down" | "up" | "delay" | "key" | "other";
  label: string;
  /** Keyboard chord label when kind === "key". */
  keyLabel?: string;
  /** tap | down | up | hold (synthetic span for unpaired down→up). */
  keyPhase?: "tap" | "down" | "up" | "hold";
  mods?: KeyMods | null;
  curve?: { c1x: number; c1y: number; c2x: number; c2y: number };
};

function cubic(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  u: number,
): number {
  const v = 1 - u;
  return v * v * v * p0 + 3 * v * v * u * p1 + 3 * v * u * u * p2 + u * u * u * p3;
}

export type LabActiveKey = {
  keyLabel: string;
  path: ActionPath;
  pathKey: string;
  phase: "tap" | "down" | "up" | "hold";
  held: boolean;
};

function pathKeyOf(path: ActionPath): string {
  return path.join(".");
}

function stepDurationMs(action: MacroAction): number {
  if (action.type === "delay") return Math.max(0, action.ms);
  if (action.type === "mouse.move") {
    return Math.max(0, action.durationMs ?? 0);
  }
  if (action.type === "mouse.click") {
    return Math.max(0, action.postDelayMs ?? 0);
  }
  if (action.type === "key.tap") return 50;
  if (action.type === "key.down" || action.type === "key.up") return 16;
  if (action.type === "text.type") return Math.max(50, action.text.length * 20);
  if (action.type === "input.until") return Math.max(16, action.timeoutMs ?? 200);
  // Instant for most mouse points; small pad so scrub hits the marker.
  if (
    action.type === "mouse.down" ||
    action.type === "mouse.up" ||
    action.type === "mouse.wheel" ||
    action.type === "mouse.drag"
  ) {
    return 16;
  }
  return 0;
}

function pointOf(action: MacroAction): {
  x?: number;
  y?: number;
  kind: LabTimelineEvent["kind"];
} {
  if (action.type === "mouse.move" && !action.relative) {
    return { x: action.x, y: action.y, kind: "move" };
  }
  if (action.type === "mouse.click") {
    return {
      x: typeof action.x === "number" ? action.x : undefined,
      y: typeof action.y === "number" ? action.y : undefined,
      kind: "click",
    };
  }
  if (action.type === "mouse.down") {
    return {
      x: typeof action.x === "number" ? action.x : undefined,
      y: typeof action.y === "number" ? action.y : undefined,
      kind: "down",
    };
  }
  if (action.type === "mouse.up") {
    return {
      x: typeof action.x === "number" ? action.x : undefined,
      y: typeof action.y === "number" ? action.y : undefined,
      kind: "up",
    };
  }
  if (action.type === "delay") return { kind: "delay" };
  if (
    action.type === "key.tap" ||
    action.type === "key.down" ||
    action.type === "key.up" ||
    action.type === "text.type" ||
    action.type === "input.until"
  ) {
    return { kind: "key" };
  }
  return { kind: "other" };
}

function keyLabelOf(action: MacroAction): string | undefined {
  if (
    action.type === "key.tap" ||
    action.type === "key.down" ||
    action.type === "key.up"
  ) {
    return formatKeyChord(action.key, action.mods);
  }
  if (action.type === "text.type") return action.text.slice(0, 24) || "texte";
  if (action.type === "input.until") {
    return action.kind === "mouse"
      ? `souris ${action.button ?? "left"}`
      : formatKeyChord(action.key ?? "?");
  }
  return undefined;
}

/** Build a linear timeline of scrubbable events from the action tree. */
export function buildLabTimeline(actions: MacroAction[]): {
  events: LabTimelineEvent[];
  durationMs: number;
} {
  const rows = flattenTree(actions);
  const events: LabTimelineEvent[] = [];
  let t = 0;
  let order = 0;

  // Pair key.down → next matching key.up for hold spans (same key string).
  const pendingDown = new Map<
    string,
    { path: ActionPath; pathKey: string; t0: number; label: string; mods?: KeyMods | null }
  >();

  for (const row of rows) {
    const a = row.action;
    if (a.type === "meta.group" || a.type === "control.if" || a.type === "control.while") {
      continue;
    }
    if (a.type === "mouse.drag") {
      const d = stepDurationMs(a) / 2;
      order += 1;
      events.push({
        t0: t,
        t1: t + d,
        path: row.path,
        pathKey: pathKeyOf(row.path) + ".a",
        x: a.x1,
        y: a.y1,
        kind: "down",
        label: String(order),
      });
      t += d;
      order += 1;
      events.push({
        t0: t,
        t1: t + d,
        path: row.path,
        pathKey: pathKeyOf(row.path) + ".b",
        x: a.x2,
        y: a.y2,
        kind: "up",
        label: String(order),
      });
      t += d;
      continue;
    }

    if (a.type === "key.tap") {
      const dur = stepDurationMs(a);
      order += 1;
      const label = keyLabelOf(a) ?? a.key;
      events.push({
        t0: t,
        t1: t + dur,
        path: row.path,
        pathKey: pathKeyOf(row.path),
        kind: "key",
        label: String(order),
        keyLabel: label,
        keyPhase: "tap",
        mods: a.mods,
      });
      t += dur;
      continue;
    }

    if (a.type === "key.down") {
      const chord = keyLabelOf(a) ?? a.key;
      const pk = pathKeyOf(row.path);
      order += 1;
      const t0 = t;
      // Instant marker; hold span filled when matching up arrives.
      events.push({
        t0,
        t1: t0 + 16,
        path: row.path,
        pathKey: pk,
        kind: "key",
        label: String(order),
        keyLabel: chord,
        keyPhase: "down",
        mods: a.mods,
      });
      pendingDown.set(a.key, {
        path: row.path,
        pathKey: pk,
        t0,
        label: chord,
        mods: a.mods,
      });
      t += 16;
      continue;
    }

    if (a.type === "key.up") {
      const chord = keyLabelOf(a) ?? a.key;
      const pk = pathKeyOf(row.path);
      const pending = pendingDown.get(a.key);
      order += 1;
      if (pending) {
        // Extend a hold event covering down→up (for keysAt held detection).
        events.push({
          t0: pending.t0,
          t1: Math.max(pending.t0 + 16, t + 16),
          path: pending.path,
          pathKey: pending.pathKey + ".hold",
          kind: "key",
          label: pending.label,
          keyLabel: pending.label,
          keyPhase: "hold",
          mods: pending.mods,
        });
        pendingDown.delete(a.key);
      }
      events.push({
        t0: t,
        t1: t + 16,
        path: row.path,
        pathKey: pk,
        kind: "key",
        label: String(order),
        keyLabel: chord,
        keyPhase: "up",
        mods: a.mods,
      });
      t += 16;
      continue;
    }

    const dur = stepDurationMs(a);
    const pt = pointOf(a);
    if (pt.kind === "other" && dur === 0) continue;
    order += 1;
    const hold = Math.max(dur, pt.x != null ? 1 : 0);
    events.push({
      t0: t,
      t1: t + hold,
      path: row.path,
      pathKey: pathKeyOf(row.path),
      x: pt.x,
      y: pt.y,
      kind: pt.kind,
      label: String(order),
      keyLabel: pt.kind === "key" ? keyLabelOf(a) : undefined,
      keyPhase: pt.kind === "key" ? "tap" : undefined,
      curve:
        a.type === "mouse.move" && a.curve
          ? a.curve
          : undefined,
    });
    t += hold;
  }

  // Unpaired downs: keep open until end of timeline.
  for (const [, pending] of pendingDown) {
    events.push({
      t0: pending.t0,
      t1: Math.max(pending.t0 + 16, t),
      path: pending.path,
      pathKey: pending.pathKey + ".hold",
      kind: "key",
      label: pending.label,
      keyLabel: pending.label,
      keyPhase: "hold",
      mods: pending.mods,
    });
  }

  events.sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
  const durationMs = events.reduce((m, e) => Math.max(m, e.t1), t);
  return { events, durationMs };
}

/** Keys active / highlighted at scrub time `ms`. */
export function keysAt(events: LabTimelineEvent[], ms: number): LabActiveKey[] {
  const t = Math.max(0, ms);
  const out: LabActiveKey[] = [];
  const seen = new Set<string>();
  for (const ev of events) {
    if (ev.kind !== "key" || !ev.keyLabel) continue;
    if (t < ev.t0 || t >= ev.t1) continue;
    if (ev.keyPhase === "hold") {
      const id = `hold:${ev.keyLabel}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        keyLabel: ev.keyLabel,
        path: ev.path,
        pathKey: ev.pathKey.replace(/\.hold$/, ""),
        phase: "hold",
        held: true,
      });
      continue;
    }
    if (ev.keyPhase === "tap" || ev.keyPhase === "down" || ev.keyPhase === "up") {
      const id = `${ev.keyPhase}:${ev.pathKey}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        keyLabel: ev.keyLabel,
        path: ev.path,
        pathKey: ev.pathKey,
        phase: ev.keyPhase,
        held: ev.keyPhase === "down",
      });
    }
  }
  return out;
}

/** Interpolate ghost position at time `ms` (linear between events with coords). */
export function scrubAt(
  events: LabTimelineEvent[],
  ms: number,
): { ghost: { x: number; y: number } | null; pathKey: string | null; path: ActionPath | null } {
  if (events.length === 0) return { ghost: null, pathKey: null, path: null };
  const t = Math.max(0, ms);
  let lastWithPos: LabTimelineEvent | null = null;
  let current: LabTimelineEvent | null = null;
  for (const ev of events) {
    // Prefer non-hold markers for path highlight.
    if (ev.keyPhase === "hold") continue;
    if (t >= ev.t0) {
      current = ev;
      if (ev.x != null && ev.y != null) lastWithPos = ev;
    }
    if (t < ev.t1 && t >= ev.t0) break;
  }
  if (!current) {
    const first = events.find((e) => e.keyPhase !== "hold") ?? events[0]!;
    return {
      ghost:
        first.x != null && first.y != null
          ? { x: first.x, y: first.y }
          : null,
      pathKey: first.pathKey,
      path: first.path,
    };
  }
  // During a move, lerp from previous position to this event's end.
  if (
    current.kind === "move" &&
    current.x != null &&
    current.y != null &&
    current.t1 > current.t0
  ) {
    const prev = [...events]
      .reverse()
      .find(
        (e) =>
          e.t1 <= current!.t0 && e.x != null && e.y != null && e !== current,
      );
    const from = prev
      ? { x: prev.x!, y: prev.y! }
      : { x: current.x, y: current.y };
    const u = (t - current.t0) / (current.t1 - current.t0);
    const clamped = Math.min(1, Math.max(0, u));
    if (current.curve) {
      return {
        ghost: {
          x: Math.round(
            cubic(from.x, current.curve.c1x, current.curve.c2x, current.x, clamped),
          ),
          y: Math.round(
            cubic(from.y, current.curve.c1y, current.curve.c2y, current.y, clamped),
          ),
        },
        pathKey: current.pathKey,
        path: current.path,
      };
    }
    return {
      ghost: {
        x: Math.round(from.x + (current.x - from.x) * clamped),
        y: Math.round(from.y + (current.y - from.y) * clamped),
      },
      pathKey: current.pathKey,
      path: current.path,
    };
  }
  return {
    ghost:
      lastWithPos && lastWithPos.x != null && lastWithPos.y != null
        ? { x: lastWithPos.x, y: lastWithPos.y }
        : null,
    pathKey: current.pathKey,
    path: current.path,
  };
}
