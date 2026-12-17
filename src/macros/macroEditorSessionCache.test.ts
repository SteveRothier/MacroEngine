import { describe, expect, it, beforeEach } from "vitest";
import { MAX_MOUNTED_DOCS } from "../app/workspaces";
import { emptyMacro } from "./types";
import {
  dropEditorSession,
  peekEditorSession,
  stashEditorSession,
  takeEditorSession,
  type EditorSessionSnapshot,
} from "./macroEditorSessionCache";

function snap(id: string, scroll = 0): EditorSessionSnapshot {
  const doc = emptyMacro(id);
  return {
    doc,
    dirty: false,
    baseline: "{}",
    selectedPath: null,
    locked: false,
    listFilter: "",
    listScrollTop: scroll,
    stepMode: false,
    dryRun: false,
    past: [],
    future: [],
    loadFailed: false,
  };
}

describe("macroEditorSessionCache", () => {
  beforeEach(() => {
    dropEditorSession("A");
    dropEditorSession("M-new");
    for (let i = 1; i <= MAX_MOUNTED_DOCS + 2; i++) {
      dropEditorSession(`M${i}`);
    }
  });

  it("stashes and restores a session including scroll", () => {
    stashEditorSession("A", snap("A", 120));
    expect(peekEditorSession("A")?.listScrollTop).toBe(120);
    const taken = takeEditorSession("A");
    expect(taken?.doc.name).toBe("A");
    expect(taken?.listScrollTop).toBe(120);
  });

  it("evicts oldest when over MAX_MOUNTED_DOCS", () => {
    for (let i = 1; i <= MAX_MOUNTED_DOCS; i++) {
      stashEditorSession(`M${i}`, snap(`M${i}`));
    }
    stashEditorSession("M-new", snap("M-new"));
    expect(peekEditorSession("M1")).toBeUndefined();
    expect(peekEditorSession("M-new")?.doc.name).toBe("M-new");
    expect(peekEditorSession("M2")?.doc.name).toBe("M2");
  });

  it("take bumps MRU so eviction prefers colder entries", () => {
    for (let i = 1; i <= MAX_MOUNTED_DOCS; i++) {
      stashEditorSession(`M${i}`, snap(`M${i}`));
    }
    takeEditorSession("M1");
    stashEditorSession("M-new", snap("M-new"));
    expect(peekEditorSession("M1")?.doc.name).toBe("M1");
    expect(peekEditorSession("M2")).toBeUndefined();
  });
});
