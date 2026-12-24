import { describe, expect, it } from "vitest";
import { hasBlockingIssues, validateMacroActions } from "./validateMacroActions";
import type { MacroAction } from "./types";

describe("validateMacroActions", () => {
  it("flags offscreen clicks and negative delays", () => {
    const actions: MacroAction[] = [
      { id: "c", type: "mouse.click", button: "left", x: 5000, y: 10 },
      { id: "d", type: "delay", ms: -4 },
    ];
    const issues = validateMacroActions(actions, {
      screen: { x: 0, y: 0, width: 1920, height: 1080 },
    });
    expect(issues.some((i) => i.code === "offscreen")).toBe(true);
    expect(issues.some((i) => i.code === "negative_delay")).toBe(true);
    expect(hasBlockingIssues(issues)).toBe(true);
  });

  it("requires two points for multi-click and a window title", () => {
    const actions: MacroAction[] = [
      {
        id: "m",
        type: "mouse.multiClick",
        points: [{ x: 10, y: 10 }],
      },
      { id: "w", type: "window.click", title: "", x: 4, y: 4 },
    ];
    const issues = validateMacroActions(actions);
    expect(issues.some((i) => i.code === "multi_click_points")).toBe(true);
    expect(issues.some((i) => i.code === "empty_required")).toBe(true);
  });

  it("accepts a CPS click without coordinates", () => {
    const actions: MacroAction[] = [
      {
        id: "c",
        type: "mouse.click",
        button: "left",
        repeatMode: "cps",
        cps: 12,
        count: 4,
      },
    ];
    expect(validateMacroActions(actions)).toEqual([]);
  });
});
