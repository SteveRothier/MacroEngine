import type { MacroRunSummary, RunStepRecord } from "./runHistory";

export type RunStepDiff = {
  pathLabel: string;
  path: number[];
  durationA?: number;
  durationB?: number;
  deltaMs?: number;
  okA?: boolean;
  okB?: boolean;
  detailA?: string;
  detailB?: string;
  conditionA?: string;
  conditionB?: string;
  /** True when duration, status, values, condition or step missing on one side. */
  divergent: boolean;
  onlyIn?: "a" | "b";
};

export type RunCompareResult = {
  summary: {
    durationA?: number;
    durationB?: number;
    deltaDurationMs?: number;
    stepsA: number;
    stepsB: number;
    failsA: number;
    failsB: number;
    divergentCount: number;
  };
  rows: RunStepDiff[];
};

function lastByLabel(steps: RunStepRecord[]): Map<string, RunStepRecord> {
  const map = new Map<string, RunStepRecord>();
  for (const s of steps) {
    map.set(s.pathLabel, s);
  }
  return map;
}

/** Align two runs by step pathLabel and highlight divergences. */
export function diffRuns(
  a: MacroRunSummary,
  b: MacroRunSummary,
): RunCompareResult {
  const mapA = lastByLabel(a.steps);
  const mapB = lastByLabel(b.steps);
  const labels = new Set<string>([...mapA.keys(), ...mapB.keys()]);
  const ordered = [...labels].sort((x, y) => {
    const pa = mapA.get(x)?.path ?? mapB.get(x)?.path ?? [];
    const pb = mapA.get(y)?.path ?? mapB.get(y)?.path ?? [];
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
      const da = pa[i] ?? -1;
      const db = pb[i] ?? -1;
      if (da !== db) return da - db;
    }
    return x.localeCompare(y);
  });

  const rows: RunStepDiff[] = ordered.map((pathLabel) => {
    const sa = mapA.get(pathLabel);
    const sb = mapB.get(pathLabel);
    const durationA = sa?.durationMs;
    const durationB = sb?.durationMs;
    const okA = sa?.ok;
    const okB = sb?.ok;
    const detailA = sa?.detail;
    const detailB = sb?.detail;
    const conditionA = sa?.condition;
    const conditionB = sb?.condition;
    let onlyIn: "a" | "b" | undefined;
    if (sa && !sb) onlyIn = "a";
    if (!sa && sb) onlyIn = "b";
    const deltaMs =
      durationA != null && durationB != null
        ? durationB - durationA
        : undefined;
    const divergent =
      !!onlyIn ||
      okA !== okB ||
      (deltaMs != null && Math.abs(deltaMs) >= 1) ||
      (detailA != null && detailB != null && detailA !== detailB) ||
      (conditionA != null && conditionB != null && conditionA !== conditionB);
    return {
      pathLabel,
      path: sa?.path ?? sb?.path ?? [],
      durationA,
      durationB,
      deltaMs,
      okA,
      okB,
      detailA,
      detailB,
      conditionA,
      conditionB,
      divergent,
      onlyIn,
    };
  });

  const divergentCount = rows.filter((r) => r.divergent).length;
  const deltaDurationMs =
    a.durationMs != null && b.durationMs != null
      ? b.durationMs - a.durationMs
      : undefined;

  return {
    summary: {
      durationA: a.durationMs,
      durationB: b.durationMs,
      deltaDurationMs,
      stepsA: a.stepsTotal,
      stepsB: b.stepsTotal,
      failsA: a.stepsFail,
      failsB: b.stepsFail,
      divergentCount,
    },
    rows,
  };
}
