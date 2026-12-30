import { describe, expect, it } from "vitest";
import {
  journalLineIsClicker,
  journalLineIsMacro,
  journalLineMatches,
  splitJournalStamp,
} from "./journalParse";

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

describe("journalLineIsMacro", () => {
  it("keeps current run lines that omit the word macro", () => {
    expect(
      journalLineIsMacro(
        "[18:22:41] « Albion Market » · passe 20 · étape 1 · mouse.click left @ (1173,463)",
      ),
    ).toBe(true);
    expect(
      journalLineIsMacro("[18:22:40] Dry-run « Albion Market » · aucune injection"),
    ).toBe(true);
    expect(journalLineIsMacro("[18:22:50] Fin « Albion Market » · 12 étapes")).toBe(
      true,
    );
    expect(
      journalLineIsMacro('[18:22:40] Macro "Albion Market" par Jouer'),
    ).toBe(true);
  });

  it("does not treat clicker or system lines as macros", () => {
    expect(
      journalLineIsMacro("[18:22:40] Clicker « Impulsion » démarré"),
    ).toBe(false);
    expect(journalLineIsMacro("[18:22:40] Annulation demandée")).toBe(false);
    expect(
      journalLineIsMacro("[18:22:40] window.focus « Inventaire »"),
    ).toBe(false);
  });
});

describe("journalLineIsClicker", () => {
  it("matches clicker session and zone lines", () => {
    expect(
      journalLineIsClicker("[18:22:40] Clicker « Impulsion » démarré"),
    ).toBe(true);
    expect(
      journalLineIsClicker("[18:22:41] clicker start kind=Mouse timing=Rate mode=Toggle"),
    ).toBe(true);
    expect(journalLineIsClicker("[18:22:42] Zone Start — session reprise")).toBe(
      true,
    );
    expect(
      journalLineIsClicker(
        "[18:22:43] Condition pixel — session arrêtée (hors tolérance)",
      ),
    ).toBe(true);
  });

  it("does not treat macro run lines as clicker", () => {
    expect(
      journalLineIsClicker(
        "[18:22:41] « Albion Market » · passe 20 · étape 1 · mouse.click left @ (1173,463)",
      ),
    ).toBe(false);
  });
});
