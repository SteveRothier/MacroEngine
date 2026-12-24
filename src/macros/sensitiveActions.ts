import type { MacroAction } from "./types";

const SENSITIVE = new Set([
  "system.shutdown",
  "system.sleep",
  "file.delete",
  "folder.delete",
]);

export function macroHasSensitiveActions(actions: MacroAction[]): boolean {
  for (const a of actions) {
    if (SENSITIVE.has(a.type)) return true;
    if (a.type === "control.if") {
      if (macroHasSensitiveActions(a.then ?? [])) return true;
      if (macroHasSensitiveActions(a.else ?? [])) return true;
    }
    if (a.type === "control.while" && macroHasSensitiveActions(a.body ?? [])) {
      return true;
    }
    if (a.type === "meta.group" && macroHasSensitiveActions(a.actions ?? [])) {
      return true;
    }
    if (a.type === "click.loop" && macroHasSensitiveActions(a.actions ?? [])) {
      return true;
    }
  }
  return false;
}
