import type { LabPathPoint } from "./extractLabPath";

export type LabPathSegment = {
  fromIndex: number;
  toIndex: number;
  fromKey: string;
  toKey: string;
  distancePx: number;
  /** Estimated duration for this hop (from optional per-point durations). */
  durationMs: number;
  speedPxPerSec: number;
  accelPxPerSec2: number;
};

export type LabPathAnalysis = {
  pointCount: number;
  distancePx: number;
  durationMs: number;
  speedPxPerSec: number;
  segments: LabPathSegment[];
};

function dist(a: LabPathPoint, b: LabPathPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

/**
 * Metrics for the Lab mouse path.
 * `segmentDurationsMs[i]` is the duration of the hop from point i → i+1 when known
 * (e.g. mouse.move.durationMs of the destination). Missing → 0.
 */
export function analyzeLabPath(
  points: LabPathPoint[],
  segmentDurationsMs?: number[],
): LabPathAnalysis {
  if (points.length === 0) {
    return {
      pointCount: 0,
      distancePx: 0,
      durationMs: 0,
      speedPxPerSec: 0,
      segments: [],
    };
  }
  const segments: LabPathSegment[] = [];
  let distancePx = 0;
  let durationMs = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i]!;
    const to = points[i + 1]!;
    const d = dist(from, to);
    const dur = Math.max(0, segmentDurationsMs?.[i] ?? 0);
    distancePx += d;
    durationMs += dur;
    const speedPxPerSec = dur > 0 ? Math.round((d / dur) * 1000) : 0;
    const prev = segments[i - 1];
    const dtSec =
      prev && (prev.durationMs + dur) > 0
        ? (prev.durationMs + dur) / 2000
        : dur > 0
          ? dur / 1000
          : 0;
    const accelPxPerSec2 =
      prev && dtSec > 0
        ? Math.round(((speedPxPerSec - prev.speedPxPerSec) / dtSec) * 10) / 10
        : 0;
    segments.push({
      fromIndex: i,
      toIndex: i + 1,
      fromKey: from.pathKey,
      toKey: to.pathKey,
      distancePx: Math.round(d * 10) / 10,
      durationMs: dur,
      speedPxPerSec,
      accelPxPerSec2,
    });
  }
  return {
    pointCount: points.length,
    distancePx: Math.round(distancePx * 10) / 10,
    durationMs,
    speedPxPerSec:
      durationMs > 0 ? Math.round((distancePx / durationMs) * 1000) : 0,
    segments,
  };
}

/** Prefer mouse.move durationMs on the destination point's action when available. */
export function segmentDurationsFromPoints(
  points: LabPathPoint[],
  durationForPathKey: (pathKey: string) => number | undefined,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const to = points[i + 1]!;
    out.push(Math.max(0, durationForPathKey(to.pathKey) ?? 0));
  }
  return out;
}
