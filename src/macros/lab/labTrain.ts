import type { ScreenGeomDto } from "../../clicker/clickerTypes";
import {
  compareLabPaths,
  snapshotLabReference,
  type LabPathReference,
} from "./compareLabPaths";
import type { LabPathPoint } from "./extractLabPath";
import { isLabSceneId, type LabSceneId } from "./labScenes";

export type LabTrainDrill = "precision" | "tracking" | "mobile";

export type LabTrainResult = {
  drill: LabTrainDrill;
  score: number;
  at: number;
  distPx?: number;
  meanPointToRefPx?: number;
  deltaDurationMs?: number;
  sceneId?: LabSceneId;
};

export type LabSceneBest = {
  bestPrecision?: LabTrainResult;
  bestTracking?: LabTrainResult;
  bestMobile?: LabTrainResult;
};

export type LabTrainStore = {
  sceneId?: LabSceneId;
  bestPrecision?: LabTrainResult;
  bestTracking?: LabTrainResult;
  bestMobile?: LabTrainResult;
  bestByScene?: Partial<Record<LabSceneId, LabSceneBest>>;
  last?: LabTrainResult;
};

const STORAGE_PREFIX = "caster.lab.train.";

/** Static target: geometric centroid, else first path point, else screen center. */
export function trainTargetFromPoints(
  points: { x: number; y: number }[],
  geom: ScreenGeomDto,
): { x: number; y: number } {
  if (points.length >= 2) {
    let sx = 0;
    let sy = 0;
    for (const p of points) {
      sx += p.x;
      sy += p.y;
    }
    return {
      x: Math.round(sx / points.length),
      y: Math.round(sy / points.length),
    };
  }
  if (points.length === 1) {
    return { x: points[0]!.x, y: points[0]!.y };
  }
  return {
    x: geom.x + Math.floor(geom.width / 2),
    y: geom.y + Math.floor(geom.height / 2),
  };
}

/** Score = 100 − clamp(dist, 0..100). */
export function precisionScore(distPx: number): number {
  const d = Number.isFinite(distPx) ? Math.max(0, distPx) : 0;
  return Math.max(0, Math.min(100, Math.round(100 - Math.min(100, d))));
}

/**
 * Tracking score from path compare: penalize mean point error + duration drift.
 */
export function trackingScoreFromCompare(opts: {
  meanPointToRefPx: number;
  deltaDurationMs: number;
}): number {
  const mean = Math.max(0, opts.meanPointToRefPx);
  const durPen = Math.min(40, Math.abs(opts.deltaDurationMs) / 25);
  return Math.max(
    0,
    Math.min(100, Math.round(100 - mean - durPen)),
  );
}

export function scorePrecisionDrill(
  ghost: { x: number; y: number } | null,
  target: { x: number; y: number },
  drill: LabTrainDrill = "precision",
): LabTrainResult | null {
  if (!ghost) return null;
  const distPx =
    Math.round(Math.hypot(ghost.x - target.x, ghost.y - target.y) * 10) / 10;
  return {
    drill: drill === "mobile" ? "mobile" : "precision",
    score: precisionScore(distPx),
    at: Date.now(),
    distPx,
  };
}

/** Orbit period (ms) for the mobile training target. */
export const MOBILE_TARGET_PERIOD_MS = 4000;

/**
 * Moving target on an ellipse around the static train center.
 * `elapsedMs` drives continuous orbit (independent of scrub playhead).
 */
export function mobileTargetAt(
  center: { x: number; y: number },
  geom: ScreenGeomDto,
  elapsedMs: number,
): { x: number; y: number } {
  const rx = Math.min(
    140,
    Math.max(40, Math.floor(geom.width * 0.18)),
  );
  const ry = Math.min(
    100,
    Math.max(30, Math.floor(geom.height * 0.14)),
  );
  const t =
    ((elapsedMs % MOBILE_TARGET_PERIOD_MS) / MOBILE_TARGET_PERIOD_MS) *
    Math.PI *
    2;
  return {
    x: Math.round(center.x + Math.cos(t) * rx),
    y: Math.round(center.y + Math.sin(t) * ry),
  };
}

export function scoreTrackingDrill(
  points: LabPathPoint[],
  reference: LabPathReference,
  segmentDurationsMs?: number[],
): LabTrainResult | null {
  if (points.length < 2 || reference.points.length < 1) return null;
  const cmp = compareLabPaths(points, reference, segmentDurationsMs);
  return {
    drill: "tracking",
    score: trackingScoreFromCompare({
      meanPointToRefPx: cmp.meanPointToRefPx,
      deltaDurationMs: cmp.deltaDurationMs,
    }),
    at: Date.now(),
    meanPointToRefPx: cmp.meanPointToRefPx,
    deltaDurationMs: cmp.deltaDurationMs,
  };
}

/** Drill polyline when no frozen ref: snapshot current path, else a simple L in geom. */
export function buildDrillReference(
  points: LabPathPoint[],
  geom: ScreenGeomDto,
  segmentDurationsMs?: number[],
): LabPathReference {
  if (points.length >= 2) {
    return snapshotLabReference(points, segmentDurationsMs);
  }
  const cx = geom.x + Math.floor(geom.width / 2);
  const cy = geom.y + Math.floor(geom.height / 2);
  const span = Math.min(120, Math.floor(Math.min(geom.width, geom.height) / 4));
  const synthetic: LabPathPoint[] = [
    {
      x: cx - span,
      y: cy - span,
      pathKey: "drill.0",
      path: [],
      label: "A",
      kind: "move",
      order: 0,
    },
    {
      x: cx + span,
      y: cy - span,
      pathKey: "drill.1",
      path: [],
      label: "B",
      kind: "move",
      order: 1,
    },
    {
      x: cx + span,
      y: cy + span,
      pathKey: "drill.2",
      path: [],
      label: "C",
      kind: "click",
      order: 2,
    },
  ];
  return snapshotLabReference(synthetic, [300, 300]);
}

export function loadLabTrainStore(macroId: string): LabTrainStore | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + macroId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LabTrainStore;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.sceneId != null && !isLabSceneId(parsed.sceneId)) {
      parsed.sceneId = "blank";
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveLabTrainScene(
  macroId: string,
  sceneId: LabSceneId,
): LabTrainStore {
  const prev = loadLabTrainStore(macroId) ?? {};
  const next: LabTrainStore = { ...prev, sceneId };
  try {
    localStorage.setItem(STORAGE_PREFIX + macroId, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

function applyBest(
  slot: LabSceneBest | undefined,
  result: LabTrainResult,
): LabSceneBest {
  const next: LabSceneBest = { ...slot };
  if (result.drill === "precision") {
    if (!slot?.bestPrecision || result.score >= slot.bestPrecision.score) {
      next.bestPrecision = result;
    }
  } else if (result.drill === "tracking") {
    if (!slot?.bestTracking || result.score >= slot.bestTracking.score) {
      next.bestTracking = result;
    }
  } else if (!slot?.bestMobile || result.score >= slot.bestMobile.score) {
    next.bestMobile = result;
  }
  return next;
}

export function saveLabTrainResult(
  macroId: string,
  result: LabTrainResult,
): LabTrainStore {
  const prev = loadLabTrainStore(macroId) ?? {};
  const next: LabTrainStore = { ...prev, last: result };
  if (result.drill === "precision") {
    if (!prev.bestPrecision || result.score >= prev.bestPrecision.score) {
      next.bestPrecision = result;
    }
  } else if (result.drill === "tracking") {
    if (!prev.bestTracking || result.score >= prev.bestTracking.score) {
      next.bestTracking = result;
    }
  } else if (!prev.bestMobile || result.score >= prev.bestMobile.score) {
    next.bestMobile = result;
  }
  const sceneId = result.sceneId ?? prev.sceneId ?? "blank";
  const byScene = { ...(prev.bestByScene ?? {}) };
  byScene[sceneId] = applyBest(byScene[sceneId], result);
  next.bestByScene = byScene;
  try {
    localStorage.setItem(STORAGE_PREFIX + macroId, JSON.stringify(next));
  } catch {
    /* ignore quota */
  }
  return next;
}
