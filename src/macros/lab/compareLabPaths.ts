import type { LabPathAnalysis } from "./analyzeLabPath";
import { analyzeLabPath } from "./analyzeLabPath";
import type { LabPathPoint } from "./extractLabPath";

export type LabPathRefPoint = {
  x: number;
  y: number;
  pathKey?: string;
};

export type LabPathReference = {
  points: LabPathRefPoint[];
  analysis: LabPathAnalysis;
  savedAt: number;
};

export type LabPathCompare = {
  deltaDistancePx: number;
  deltaDurationMs: number;
  deltaSpeedPxPerSec: number;
  /** Mean distance from each current point to the reference polyline. */
  meanPointToRefPx: number;
  current: LabPathAnalysis;
  reference: LabPathAnalysis;
};

function distPoint(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

/** Distance from point to segment AB. */
function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-9) return distPoint(px, py, ax, ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return distPoint(px, py, ax + t * dx, ay + t * dy);
}

function meanPointToPolyline(
  points: { x: number; y: number }[],
  ref: { x: number; y: number }[],
): number {
  if (points.length === 0 || ref.length === 0) return 0;
  if (ref.length === 1) {
    const r = ref[0]!;
    const sum = points.reduce((s, p) => s + distPoint(p.x, p.y, r.x, r.y), 0);
    return sum / points.length;
  }
  let sum = 0;
  for (const p of points) {
    let best = Infinity;
    for (let i = 0; i < ref.length - 1; i++) {
      const a = ref[i]!;
      const b = ref[i + 1]!;
      best = Math.min(best, distToSegment(p.x, p.y, a.x, a.y, b.x, b.y));
    }
    sum += best;
  }
  return sum / points.length;
}

export function snapshotLabReference(
  points: LabPathPoint[],
  segmentDurationsMs?: number[],
): LabPathReference {
  const analysis = analyzeLabPath(points, segmentDurationsMs);
  return {
    points: points.map((p) => ({ x: p.x, y: p.y, pathKey: p.pathKey })),
    analysis,
    savedAt: Date.now(),
  };
}

export function compareLabPaths(
  currentPoints: LabPathPoint[],
  reference: LabPathReference,
  segmentDurationsMs?: number[],
): LabPathCompare {
  const current = analyzeLabPath(currentPoints, segmentDurationsMs);
  const ref = reference.analysis;
  return {
    deltaDistancePx: Math.round((current.distancePx - ref.distancePx) * 10) / 10,
    deltaDurationMs: current.durationMs - ref.durationMs,
    deltaSpeedPxPerSec: current.speedPxPerSec - ref.speedPxPerSec,
    meanPointToRefPx:
      Math.round(
        meanPointToPolyline(currentPoints, reference.points) * 10,
      ) / 10,
    current,
    reference: ref,
  };
}

const STORAGE_PREFIX = "caster.lab.pathRef.";

export function loadLabReference(macroId: string): LabPathReference | null {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + macroId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LabPathReference;
    if (!parsed?.points || !Array.isArray(parsed.points)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLabReference(macroId: string, ref: LabPathReference) {
  try {
    localStorage.setItem(STORAGE_PREFIX + macroId, JSON.stringify(ref));
  } catch {
    /* ignore */
  }
}

export function clearLabReference(macroId: string) {
  try {
    localStorage.removeItem(STORAGE_PREFIX + macroId);
  } catch {
    /* ignore */
  }
}
