import { describe, expect, it } from "vitest";
import { tStatic } from "../i18n";
import {
  actionListValueLabel,
  actionTitleInList,
  actionTone,
  dragGestureEndIndex,
} from "./actionLabels";
import type { MacroAction } from "./types";

const tFr = (key: string, vars?: Record<string, string | number>) =>
  tStatic("fr", key, vars);
const tEn = (key: string, vars?: Record<string, string | number>) =>
  tStatic("en", key, vars);

function down(id: string): MacroAction {
  return { type: "mouse.down", id, button: "left", x: 0, y: 0 };
}
function move(id: string, x: number, y: number): MacroAction {
  return { type: "mouse.move", id, x, y };
}
function up(id: string): MacroAction {
  return { type: "mouse.up", id, button: "left", x: 40, y: 0 };
}

describe("drag gesture labels", () => {
  it("detects down→moves→up span (fr)", () => {
    const list = [down("a"), move("b", 20, 0), move("c", 40, 0), up("d")];
    expect(dragGestureEndIndex(list, 0)).toBe(3);
    expect(actionTitleInList(list, 0, tFr)).toBe("Glisser");
    expect(actionTitleInList(list, 1, tFr)).toBe("Trajectoire");
    expect(actionTitleInList(list, 3, tFr)).toBe("Fin glisser");
  });

  it("detects down→moves→up span (en)", () => {
    const list = [down("a"), move("b", 20, 0), move("c", 40, 0), up("d")];
    expect(actionTitleInList(list, 0, tEn)).toBe("Drag");
    expect(actionTitleInList(list, 1, tEn)).toBe("Path");
    expect(actionTitleInList(list, 3, tEn)).toBe("End drag");
  });

  it("ignores click without moves", () => {
    const list = [down("a"), up("b")];
    expect(dragGestureEndIndex(list, 0)).toBeNull();
  });
});

describe("actionListValueLabel", () => {
  it("packs mouse button + coords (fr)", () => {
    const click: MacroAction = {
      type: "mouse.click",
      id: "c1",
      button: "right",
      x: 1667,
      y: 244,
    };
    expect(actionListValueLabel(click, tFr)).toBe("Droit · (1667, 244)");
  });

  it("describes move, delay and repeat from properties", () => {
    const move: MacroAction = { type: "mouse.move", id: "m1", x: 900, y: 450 };
    const delay: MacroAction = { type: "delay", id: "d1", ms: 150, repeat: 50 };
    expect(actionListValueLabel(move, tFr)).toBe("À la position (900, 450)");
    expect(actionListValueLabel(delay, tFr)).toBe("150 ms · 50 fois");
  });

  it("packs var name = value", () => {
    const v: MacroAction = {
      type: "var.set",
      id: "v1",
      name: "n",
      value: 1,
    };
    expect(actionListValueLabel(v, tFr)).toBe("n = 1");
  });
});

describe("actionTone", () => {
  it("maps input and control families", () => {
    expect(actionTone("mouse.click")).toBe("mouse");
    expect(actionTone("key.tap")).toBe("key");
    expect(actionTone("control.if")).toBe("logic");
    expect(actionTone("control.while")).toBe("logic");
    expect(actionTone("delay")).toBe("wait");
  });

  it("maps data / env / system families", () => {
    expect(actionTone("var.set")).toBe("data");
    expect(actionTone("clipboard.set")).toBe("data");
    expect(actionTone("window.focus")).toBe("env");
    expect(actionTone("screen.capture")).toBe("env");
    expect(actionTone("file.copy")).toBe("env");
    expect(actionTone("macro.run")).toBe("system");
    expect(actionTone("clicker.start")).toBe("system");
    expect(actionTone("http.request")).toBe("system");
    expect(actionTone("json.path")).toBe("system");
    expect(actionTone("process.run")).toBe("system");
  });
});
