export type RunStepRecord = {
  path: number[];
  pathLabel: string;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  ok?: boolean;
  detail?: string;
  condition?: string;
  errorKind?: string;
  errorMessage?: string;
  failedAt?: number;
  actionId?: string;
};

export type RunFailureRecord = {
  actionId: string;
  path: number[];
  errorKind: string;
  message: string;
  timestampMs: number;
};

export type MacroRunSummary = {
  id: string;
  macroId: string;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  dryRun: boolean;
  stepsOk: number;
  stepsFail: number;
  stepsTotal: number;
  steps: RunStepRecord[];
  logs?: string[];
  failures?: RunFailureRecord[];
};

const STORAGE_KEY = "caster.macro.runHistory";
const MAX_RUNS = 20;

function loadAll(): MacroRunSummary[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MacroRunSummary[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX_RUNS) : [];
  } catch {
    return [];
  }
}

function saveAll(runs: MacroRunSummary[]) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(runs.slice(0, MAX_RUNS)),
    );
  } catch {
    /* ignore quota */
  }
}

export function listRunHistory(macroId?: string): MacroRunSummary[] {
  const all = loadAll();
  if (!macroId) return all;
  return all.filter((r) => r.macroId === macroId);
}

export function getRunById(id: string): MacroRunSummary | null {
  return loadAll().find((r) => r.id === id) ?? null;
}

export function startRunRecord(
  macroId: string,
  dryRun: boolean,
): MacroRunSummary {
  const run: MacroRunSummary = {
    id: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    macroId,
    startedAt: Date.now(),
    dryRun,
    stepsOk: 0,
    stepsFail: 0,
    stepsTotal: 0,
    steps: [],
  };
  const all = [run, ...loadAll()].slice(0, MAX_RUNS);
  saveAll(all);
  return run;
}

export function noteStepStart(
  runId: string,
  path: number[],
): MacroRunSummary | null {
  const all = loadAll();
  const idx = all.findIndex((r) => r.id === runId);
  if (idx < 0) return null;
  const run = { ...all[idx]! };
  const pathLabel = path.map((n) => n + 1).join(".");
  run.steps = [
    ...run.steps,
    {
      path,
      pathLabel,
      startedAt: Date.now(),
    },
  ];
  run.stepsTotal = run.steps.length;
  all[idx] = run;
  saveAll(all);
  return run;
}

export function noteStepEnd(
  runId: string,
  path: number[],
  ok: boolean,
  durationMs?: number,
  detail?: string,
  condition?: string,
): MacroRunSummary | null {
  const all = loadAll();
  const idx = all.findIndex((r) => r.id === runId);
  if (idx < 0) return null;
  const run = { ...all[idx]! };
  const key = path.join(".");
  const steps = run.steps.slice();
  for (let i = steps.length - 1; i >= 0; i--) {
    const s = steps[i]!;
    if (s.path.join(".") === key && s.endedAt == null) {
      const endedAt = Date.now();
      steps[i] = {
        ...s,
        endedAt,
        durationMs:
          durationMs ??
          (s.startedAt ? Math.max(0, endedAt - s.startedAt) : undefined),
        ok,
        detail: detail ?? s.detail,
        condition: condition ?? s.condition,
      };
      break;
    }
  }
  run.steps = steps;
  run.stepsOk = steps.filter((s) => s.ok === true).length;
  run.stepsFail = steps.filter((s) => s.ok === false).length;
  run.stepsTotal = steps.length;
  all[idx] = run;
  saveAll(all);
  return run;
}

export function noteActionFailed(
  runId: string,
  failure: RunFailureRecord,
): MacroRunSummary | null {
  const all = loadAll();
  const idx = all.findIndex((r) => r.id === runId);
  if (idx < 0) return null;
  const run = { ...all[idx]! };
  run.failures = [...(run.failures ?? []), failure];
  const key = failure.path.join(".");
  run.steps = run.steps.map((s) =>
    s.path.join(".") === key
      ? {
          ...s,
          errorKind: failure.errorKind,
          errorMessage: failure.message,
          failedAt: failure.timestampMs,
          actionId: failure.actionId,
        }
      : s,
  );
  all[idx] = run;
  saveAll(all);
  return run;
}

export function finishRunRecord(
  runId: string,
  logs?: string[],
): MacroRunSummary | null {
  const all = loadAll();
  const idx = all.findIndex((r) => r.id === runId);
  if (idx < 0) return null;
  const run = { ...all[idx]! };
  const endedAt = Date.now();
  run.endedAt = endedAt;
  run.durationMs = Math.max(0, endedAt - run.startedAt);
  if (logs && logs.length > 0) {
    run.logs = logs.slice(-200);
  }
  all[idx] = run;
  saveAll(all);
  return run;
}
