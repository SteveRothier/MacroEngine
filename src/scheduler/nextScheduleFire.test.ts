import { describe, expect, it } from "vitest";
import { nextScheduleFire } from "./nextScheduleFire";

describe("nextScheduleFire", () => {
  it("returns later today when time is ahead", () => {
    const from = new Date(2026, 0, 5, 8, 0, 0); // Mon
    const next = nextScheduleFire(9, 30, null, from);
    expect(next.getFullYear()).toBe(2026);
    expect(next.getMonth()).toBe(0);
    expect(next.getDate()).toBe(5);
    expect(next.getHours()).toBe(9);
    expect(next.getMinutes()).toBe(30);
  });

  it("skips to next allowed weekday", () => {
    // Mon=bit0 → only Wednesday (bit2)
    const from = new Date(2026, 0, 5, 10, 0, 0); // Mon
    const next = nextScheduleFire(9, 0, 1 << 2, from);
    expect(next.getDay()).toBe(3); // Wed
    expect(next.getHours()).toBe(9);
  });

  it("rolls to tomorrow when today's time passed", () => {
    const from = new Date(2026, 0, 5, 18, 0, 0);
    const next = nextScheduleFire(9, 0, null, from);
    expect(next.getDate()).toBe(6);
    expect(next.getHours()).toBe(9);
  });
});
