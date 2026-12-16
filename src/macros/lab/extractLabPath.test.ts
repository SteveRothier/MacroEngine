import { describe, expect, it } from "vitest";
import { extractLabPath } from "./extractLabPath";
import type { MacroAction } from "../types";

describe("extractLabPath", () => {
  it("collects absolute moves and clicks in order", () => {
    const actions: MacroAction[] = [
      { id: "a1", type: "mouse.move", x: 10, y: 20 },
      { id: "a2", type: "delay", ms: 100 },
      { id: "a3", type: "mouse.click", button: "left", x: 30, y: 40 },
      { id: "a4", type: "mouse.move", x: 1, y: 2, relative: true },
    ];
    const points = extractLabPath(actions);
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ x: 10, y: 20, kind: "move", order: 1 });
    expect(points[1]).toMatchObject({ x: 30, y: 40, kind: "click", order: 2 });
  });

  it("walks into groups", () => {
    const actions: MacroAction[] = [
      {
        id: "g1",
        type: "meta.group",
        name: "G",
        actions: [{ id: "m1", type: "mouse.move", x: 5, y: 6 }],
      },
    ];
    const points = extractLabPath(actions);
    expect(points).toHaveLength(1);
    expect(points[0]?.path).toEqual([0, 0, 0]);
  });
});
