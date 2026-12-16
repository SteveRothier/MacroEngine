import { describe, expect, it } from "vitest";
import {
  mobileTargetAt,
  MOBILE_TARGET_PERIOD_MS,
  precisionScore,
  trainTargetFromPoints,
  trackingScoreFromCompare,
} from "./labTrain";

describe("labTrain", () => {
  it("precisionScore clamps distance", () => {
    expect(precisionScore(0)).toBe(100);
    expect(precisionScore(40)).toBe(60);
    expect(precisionScore(100)).toBe(0);
    expect(precisionScore(250)).toBe(0);
  });

  it("trainTargetFromPoints uses centroid then first then center", () => {
    const geom = { x: 0, y: 0, width: 100, height: 100, scaleFactor: 1 };
    expect(trainTargetFromPoints([], geom)).toEqual({ x: 50, y: 50 });
    expect(trainTargetFromPoints([{ x: 10, y: 20 }], geom)).toEqual({
      x: 10,
      y: 20,
    });
    expect(
      trainTargetFromPoints(
        [
          { x: 0, y: 0 },
          { x: 10, y: 20 },
        ],
        geom,
      ),
    ).toEqual({ x: 5, y: 10 });
  });

  it("trackingScoreFromCompare penalizes mean and duration", () => {
    expect(
      trackingScoreFromCompare({ meanPointToRefPx: 0, deltaDurationMs: 0 }),
    ).toBe(100);
    expect(
      trackingScoreFromCompare({ meanPointToRefPx: 20, deltaDurationMs: 0 }),
    ).toBe(80);
  });

  it("mobileTargetAt orbits around center", () => {
    const geom = { x: 0, y: 0, width: 800, height: 600, scaleFactor: 1 };
    const center = { x: 400, y: 300 };
    const a = mobileTargetAt(center, geom, 0);
    const b = mobileTargetAt(center, geom, MOBILE_TARGET_PERIOD_MS / 4);
    expect(a.x).not.toBe(b.x);
    expect(Math.hypot(a.x - center.x, a.y - center.y)).toBeGreaterThan(20);
    const back = mobileTargetAt(center, geom, MOBILE_TARGET_PERIOD_MS);
    expect(back).toEqual(a);
  });
});
