import { describe, expect, it } from "vitest";
import {
  actionFilterHaystack,
  buildActionFilterIndex,
} from "./actionListPerf";
import { flattenTree, type MacroAction } from "./types";

const t = ((key: string) => key) as import("../i18n").TFunction;

function click(id: string, note?: string): MacroAction {
  return {
    id,
    type: "mouse.click",
    button: "left",
    x: 1,
    y: 2,
    note,
  };
}

describe("actionListPerf filter index", () => {
  it("indexes haystacks once per path", () => {
    const actions = [click("a", "alpha"), click("b", "beta")];
    const rows = flattenTree(actions);
    const index = buildActionFilterIndex(rows, t);
    expect(index.size).toBe(2);
    expect(index.get("0") ?? "").toContain("alpha");
    expect(index.get("1") ?? "").toContain("beta");
  });

  it("updateDoc-sized reindex stays cheap for 500 actions", () => {
    const actions = Array.from({ length: 500 }, (_, i) =>
      click(`c${i}`, `note-${i}`),
    );
    const rows = flattenTree(actions);
    const t0 = performance.now();
    for (let n = 0; n < 20; n++) {
      buildActionFilterIndex(rows, t);
    }
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(250);
    const hay = actionFilterHaystack(actions[0]!, t);
    expect(hay.includes("mouse.click")).toBe(true);
  });
});
