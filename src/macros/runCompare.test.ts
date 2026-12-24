import { describe, expect, it } from "vitest";
import { diffRuns } from "./runCompare";
import type { MacroRunSummary } from "./runHistory";

function run(
  id: string,
  steps: MacroRunSummary["steps"],
  extra?: Partial<MacroRunSummary>,
): MacroRunSummary {
  return {
    id,
    macroId: "m",
    startedAt: 1000,
    durationMs: extra?.durationMs ?? 100,
    dryRun: false,
    stepsOk: steps.filter((s) => s.ok).length,
    stepsFail: steps.filter((s) => s.ok === false).length,
    stepsTotal: steps.length,
    steps,
    ...extra,
  };
}

describe("diffRuns", () => {
  it("flags duration and status divergences", () => {
    const a = run("a", [
      {
        path: [0],
        pathLabel: "1",
        startedAt: 1,
        durationMs: 10,
        ok: true,
      },
      {
        path: [1],
        pathLabel: "2",
        startedAt: 2,
        durationMs: 20,
        ok: true,
      },
    ]);
    const b = run("b", [
      {
        path: [0],
        pathLabel: "1",
        startedAt: 1,
        durationMs: 50,
        ok: true,
      },
      {
        path: [1],
        pathLabel: "2",
        startedAt: 2,
        durationMs: 20,
        ok: false,
      },
    ]);
    const diff = diffRuns(a, b);
    expect(diff.rows).toHaveLength(2);
    expect(diff.rows[0]?.divergent).toBe(true);
    expect(diff.rows[0]?.deltaMs).toBe(40);
    expect(diff.rows[1]?.divergent).toBe(true);
    expect(diff.summary.divergentCount).toBe(2);
  });

  it("marks steps only present on one side", () => {
    const a = run("a", [
      { path: [0], pathLabel: "1", startedAt: 1, durationMs: 5, ok: true },
    ]);
    const b = run("b", [
      { path: [0], pathLabel: "1", startedAt: 1, durationMs: 5, ok: true },
      { path: [1], pathLabel: "2", startedAt: 2, durationMs: 8, ok: true },
    ]);
    const diff = diffRuns(a, b);
    const onlyB = diff.rows.find((r) => r.pathLabel === "2");
    expect(onlyB?.onlyIn).toBe("b");
    expect(onlyB?.divergent).toBe(true);
  });

  it("flags condition divergences", () => {
    const a = run("a", [
      {
        path: [0],
        pathLabel: "1",
        startedAt: 1,
        durationMs: 5,
        ok: true,
        condition: "n == 1",
      },
    ]);
    const b = run("b", [
      {
        path: [0],
        pathLabel: "1",
        startedAt: 1,
        durationMs: 5,
        ok: true,
        condition: "n == 2",
      },
    ]);
    const diff = diffRuns(a, b);
    expect(diff.rows[0]?.divergent).toBe(true);
    expect(diff.rows[0]?.conditionA).toBe("n == 1");
    expect(diff.rows[0]?.conditionB).toBe("n == 2");
  });
});
