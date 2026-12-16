import { describe, expect, it } from "vitest";
import { buildExportPayload, parseProfileExport } from "./profileIo";
import type { AppProfile } from "./types";

const sample: AppProfile = {
  id: "p1",
  name: "Game",
  apps: ["game.exe"],
  macroIds: ["m1", "missing-m"],
  clickerPresetIds: ["c1"],
  initialVars: { mode: "fast" },
  enabled: true,
};

describe("profileIo", () => {
  it("buildExportPayload clears enabled", () => {
    const payload = buildExportPayload(sample);
    expect(payload.schemaVersion).toBe(1);
    expect(payload.profile.enabled).toBe(false);
    expect(payload.macroIds).toEqual(["m1", "missing-m"]);
  });

  it("parseProfileExport reports missing ids", () => {
    const payload = buildExportPayload(sample);
    const preview = parseProfileExport(
      payload,
      new Set(["other"]),
      new Set(["m1"]),
      new Set(["c1"]),
    );
    expect(preview).not.toBeNull();
    expect(preview!.missingMacros).toEqual(["missing-m"]);
    expect(preview!.missingClickers).toEqual([]);
    expect(preview!.replacesExisting).toBe(false);
  });

  it("detects replace by id", () => {
    const preview = parseProfileExport(
      buildExportPayload(sample),
      new Set(["p1"]),
      new Set(["m1", "missing-m"]),
      new Set(["c1"]),
    );
    expect(preview!.replacesExisting).toBe(true);
  });
});
