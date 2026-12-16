import { describe, expect, it } from "vitest";
import { diffLibraryJson } from "./diffLibraryJson";

describe("diffLibraryJson", () => {
  it("detects macro action add/remove/change", () => {
    const before = {
      name: "a",
      actions: [
        { id: "1", type: "delay", ms: 100 },
        { id: "2", type: "mouse.click", x: 1, y: 2 },
      ],
    };
    const after = {
      name: "a",
      actions: [
        { id: "1", type: "delay", ms: 200 },
        { id: "3", type: "key.tap", key: "a" },
      ],
    };
    const lines = diffLibraryJson(before, after, "macro");
    expect(lines.some((l) => l.path === "actions[1]" && l.kind === "changed")).toBe(
      true,
    );
    expect(lines.some((l) => l.path === "actions[2]" && l.kind === "removed")).toBe(
      true,
    );
    expect(lines.some((l) => l.path === "actions[3]" && l.kind === "added")).toBe(
      true,
    );
  });

  it("detects clicker config field changes", () => {
    const before = {
      name: "c",
      config: { rate: 10, button: "left" },
    };
    const after = {
      name: "c",
      config: { rate: 20, button: "left" },
    };
    const lines = diffLibraryJson(before, after, "clicker");
    expect(lines.some((l) => l.path === "config.rate" && l.kind === "changed")).toBe(
      true,
    );
  });
});
