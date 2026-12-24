import { describe, expect, it } from "vitest";
import { buildLabTimeline, keysAt, scrubAt } from "./buildLabTimeline";
import type { MacroAction } from "../types";

describe("buildLabTimeline", () => {
  it("accumulates delay and move duration", () => {
    const actions: MacroAction[] = [
      { id: "a", type: "mouse.move", x: 0, y: 0, durationMs: 100 },
      { id: "b", type: "delay", ms: 50 },
      { id: "c", type: "mouse.click", x: 10, y: 20 },
    ];
    const { events, durationMs } = buildLabTimeline(actions);
    expect(durationMs).toBeGreaterThanOrEqual(150);
    expect(events.some((e) => e.kind === "move")).toBe(true);
    expect(events.some((e) => e.kind === "delay")).toBe(true);
  });

  it("scrubAt returns ghost on move", () => {
    const actions: MacroAction[] = [
      { id: "a", type: "mouse.move", x: 0, y: 0 },
      { id: "b", type: "mouse.move", x: 100, y: 0, durationMs: 100 },
    ];
    const { events } = buildLabTimeline(actions);
    const mid = scrubAt(events, events[1]!.t0 + 50);
    expect(mid.ghost).not.toBeNull();
    expect(mid.ghost!.x).toBeGreaterThan(0);
    expect(mid.ghost!.x).toBeLessThan(100);
  });

  it("scrubAt follows a Bézier curve instead of a straight lerp", () => {
    const actions: MacroAction[] = [
      { id: "a", type: "mouse.move", x: 0, y: 0 },
      {
        id: "b",
        type: "mouse.move",
        x: 100,
        y: 0,
        durationMs: 100,
        curve: { c1x: 0, c1y: 80, c2x: 100, c2y: 80 },
      },
    ];
    const { events } = buildLabTimeline(actions);
    const mid = scrubAt(events, events[1]!.t0 + 50);
    expect(mid.ghost).not.toBeNull();
    expect(mid.ghost!.y).toBeGreaterThan(20);
    expect(mid.ghost!.x).toBeGreaterThan(0);
    expect(mid.ghost!.x).toBeLessThan(100);
  });

  it("includes key.tap events", () => {
    const actions: MacroAction[] = [
      { id: "a", type: "key.tap", key: "A", mods: { ctrl: true } },
    ];
    const { events, durationMs } = buildLabTimeline(actions);
    expect(durationMs).toBe(50);
    expect(events.some((e) => e.kind === "key" && e.keyLabel === "Ctrl+A")).toBe(
      true,
    );
  });

  it("keysAt reports held key between down and up", () => {
    const actions: MacroAction[] = [
      { id: "d", type: "key.down", key: "Shift" },
      { id: "w", type: "delay", ms: 100 },
      { id: "u", type: "key.up", key: "Shift" },
    ];
    const { events } = buildLabTimeline(actions);
    const mid = keysAt(events, 50);
    expect(mid.some((k) => k.keyLabel === "Shift" && k.held)).toBe(true);
  });

  it("includes text.type as a key event", () => {
    const actions: MacroAction[] = [
      { id: "t", type: "text.type", text: "Hi" },
    ];
    const { events } = buildLabTimeline(actions);
    expect(events.some((e) => e.kind === "key" && e.keyLabel === "Hi")).toBe(
      true,
    );
  });
});
