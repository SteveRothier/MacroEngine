import { describe, expect, it } from "vitest";
import { analyzeLabPath } from "./analyzeLabPath";
import type { LabPathPoint } from "./extractLabPath";

function pt(
  id: string,
  x: number,
  y: number,
  order: number,
): LabPathPoint {
  return {
    path: [order],
    pathKey: id,
    x,
    y,
    kind: "move",
    order,
    label: String(order),
  };
}

describe("analyzeLabPath", () => {
  it("returns zeros for empty path", () => {
    const a = analyzeLabPath([]);
    expect(a.distancePx).toBe(0);
    expect(a.segments).toHaveLength(0);
  });

  it("computes distance and speed", () => {
    const points = [pt("a", 0, 0, 1), pt("b", 300, 0, 2), pt("c", 300, 400, 3)];
    const a = analyzeLabPath(points, [100, 200]);
    expect(a.distancePx).toBe(700);
    expect(a.durationMs).toBe(300);
    expect(a.speedPxPerSec).toBeCloseTo(2333, -1);
    expect(a.segments).toHaveLength(2);
    expect(a.segments[0]!.distancePx).toBe(300);
    expect(a.segments[1]!.distancePx).toBe(400);
  });

  it("computes acceleration between segments", () => {
    const points = [pt("a", 0, 0, 1), pt("b", 100, 0, 2), pt("c", 300, 0, 3)];
    const a = analyzeLabPath(points, [100, 100]);
    expect(a.segments[0]!.speedPxPerSec).toBe(1000);
    expect(a.segments[1]!.speedPxPerSec).toBe(2000);
    expect(a.segments[1]!.accelPxPerSec2).toBeGreaterThan(0);
  });
});
