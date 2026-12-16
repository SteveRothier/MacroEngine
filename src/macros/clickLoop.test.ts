import { describe, expect, it } from "vitest";
import { DEFAULT_CLICKER } from "../clicker/clickerTypes";
import {
  clickerConfigToLoop,
  compileClickLoop,
  createClickLoopAction,
  createClickPixelGateAction,
  createClickPointAction,
  createClickZoneAction,
  summarizeClickLoop,
} from "./clickLoop";

describe("clickLoop", () => {
  it("compiles nest points/zones/pixel into ClickerConfig", () => {
    const loop = createClickLoopAction({ cps: 25, button: "right" });
    loop.actions = [
      createClickPointAction({ x: 10, y: 20, clicks: 2 }),
      createClickZoneAction({
        type: "custom",
        id: "z1",
        x: 0,
        y: 0,
        width: 50,
        height: 50,
        action: "stop",
        kind: "safety",
        color: "#c45c4a",
        clickMode: "random",
      }),
      createClickPixelGateAction({
        enabled: true,
        x: 1,
        y: 2,
        r: 3,
        g: 4,
        b: 5,
        tolerance: 8,
        action: "pause",
      }),
    ];
    const cfg = compileClickLoop(loop);
    expect(cfg.cps).toBe(25);
    expect(cfg.button).toBe("right");
    expect(cfg.pointsEnabled).toBe(true);
    expect(cfg.points).toHaveLength(1);
    expect(cfg.points[0]).toMatchObject({ x: 10, y: 20, clicks: 2 });
    expect(cfg.stopZones).toHaveLength(1);
    expect(cfg.pixelCondition?.action).toBe("pause");
    expect(cfg.onCompleteMacro).toBeNull();
  });

  it("round-trips a full ClickerConfig via clickerConfigToLoop", () => {
    const src = {
      ...DEFAULT_CLICKER,
      cps: 12,
      pointsEnabled: true,
      points: [{ x: 5, y: 6, clicks: 1, radius: 0, pauseAfterMs: 10 }],
      stopZones: [
        {
          type: "custom" as const,
          id: "a",
          x: 1,
          y: 2,
          width: 3,
          height: 4,
          action: "pause" as const,
          kind: "click" as const,
          color: "#fff",
          clickMode: "center" as const,
        },
      ],
      pixelCondition: {
        enabled: true,
        x: 9,
        y: 8,
        r: 7,
        g: 6,
        b: 5,
        tolerance: 4,
        action: "stop" as const,
      },
    };
    const loop = clickerConfigToLoop(src);
    const back = compileClickLoop(loop);
    expect(back.cps).toBe(12);
    expect(back.points).toEqual(src.points);
    expect(back.stopZones).toEqual(src.stopZones);
    expect(back.pixelCondition).toEqual(src.pixelCondition);
  });

  it("summarizes rate and target", () => {
    const loop = createClickLoopAction({ cps: 10 });
    expect(summarizeClickLoop(loop)).toContain("10");
    expect(summarizeClickLoop(loop)).toContain("curseur");
    loop.actions.push(createClickPointAction({ x: 0, y: 0 }));
    expect(summarizeClickLoop(loop)).toContain("seq 1");
  });
});
