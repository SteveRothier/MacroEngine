import { describe, expect, it } from "vitest";
import { journalLineMatches, splitJournalStamp } from "./journalParse";

describe("splitJournalStamp", () => {
  it("splits a stamped line", () => {
    expect(splitJournalStamp("[20:12:35] Dry-run · aucune injection")).toEqual({
      time: "20:12:35",
      body: "Dry-run · aucune injection",
    });
  });

  it("keeps unstamped text", () => {
    expect(splitJournalStamp("plain")).toEqual({ time: null, body: "plain" });
  });
});

describe("journalLineMatches", () => {
  it("matches case-insensitively", () => {
    expect(journalLineMatches("Dry-run Macro", "dry-run")).toBe(true);
    expect(journalLineMatches("Dry-run Macro", "clicker")).toBe(false);
  });
});
