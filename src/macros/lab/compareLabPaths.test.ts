import { describe, expect, it } from "vitest";
import {
  compareLabPaths,
  snapshotLabReference,
} from "./compareLabPaths";
import type { LabPathPoint } from "./extractLabPath";

function pt(id: string, x: number, y: number, order: number): LabPathPoint {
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

describe("compareLabPaths", () => {
  it("reports zero delta for identical paths", () => {
    const points = [pt("a", 0, 0, 1), pt("b", 100, 0, 2)];
    const ref = snapshotLabReference(points, [100]);
    const cmp = compareLabPaths(points, ref, [100]);
    expect(cmp.deltaDistancePx).toBe(0);
    expect(cmp.deltaDurationMs).toBe(0);
    expect(cmp.meanPointToRefPx).toBe(0);
  });

  it("detects distance and mean offset", () => {
    const refPts = [pt("a", 0, 0, 1), pt("b", 100, 0, 2)];
    const curPts = [pt("a", 0, 10, 1), pt("b", 100, 10, 2)];
    const ref = snapshotLabReference(refPts, [100]);
    const cmp = compareLabPaths(curPts, ref, [100]);
    expect(cmp.deltaDistancePx).toBe(0);
    expect(cmp.meanPointToRefPx).toBe(10);
  });
});
