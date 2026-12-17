import { MAX_MOUNTED_DOCS } from "../app/workspaces";
import type { ActionPath, MacroDocument } from "./types";

/** Undo/redo entry shape mirrored from MacroEditorView. */
export type EditorHistoryEntry = {
  doc: MacroDocument;
  selectedPath: ActionPath | null;
};

export type EditorSessionSnapshot = {
  doc: MacroDocument;
  dirty: boolean;
  baseline: string;
  selectedPath: ActionPath | null;
  locked: boolean;
  listFilter: string;
  listScrollTop: number;
  stepMode: boolean;
  dryRun: boolean;
  past: EditorHistoryEntry[];
  future: EditorHistoryEntry[];
  loadFailed: boolean;
};

const order: string[] = [];
const map = new Map<string, EditorSessionSnapshot>();

export function stashEditorSession(
  id: string,
  snap: EditorSessionSnapshot,
): void {
  if (map.has(id)) {
    const i = order.indexOf(id);
    if (i >= 0) order.splice(i, 1);
  }
  order.push(id);
  map.set(id, snap);
  while (order.length > MAX_MOUNTED_DOCS) {
    const drop = order.shift();
    if (drop) map.delete(drop);
  }
}

export function peekEditorSession(
  id: string,
): EditorSessionSnapshot | undefined {
  return map.get(id);
}

/** Restore + bump MRU. */
export function takeEditorSession(
  id: string,
): EditorSessionSnapshot | undefined {
  const snap = map.get(id);
  if (!snap) return undefined;
  const i = order.indexOf(id);
  if (i >= 0) order.splice(i, 1);
  order.push(id);
  return snap;
}

export function dropEditorSession(id: string): void {
  map.delete(id);
  const i = order.indexOf(id);
  if (i >= 0) order.splice(i, 1);
}
