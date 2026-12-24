import { describe, expect, it } from "vitest";
import { emptyProfile, sanitizeProfile } from "./types";

describe("sanitizeProfile", () => {
  it("accepts a valid profile", () => {
    const p = sanitizeProfile({
      id: "a",
      name: " Game ",
      apps: ["chrome.exe", ""],
      macroIds: ["m1"],
      clickerPresetIds: ["c1"],
      initialVars: { mode: "prod", bad: 1 },
      enabled: true,
    });
    expect(p).toEqual({
      id: "a",
      name: "Game",
      apps: ["chrome.exe"],
      macroIds: ["m1"],
      clickerPresetIds: ["c1"],
      initialVars: { mode: "prod" },
      enabled: true,
      autoActivate: false,
    });
  });

  it("rejects missing id", () => {
    expect(sanitizeProfile({ name: "x" })).toBeNull();
  });

  it("emptyProfile has unique id", () => {
    const a = emptyProfile();
    const b = emptyProfile();
    expect(a.id).not.toBe(b.id);
    expect(a.enabled).toBe(false);
  });
});
