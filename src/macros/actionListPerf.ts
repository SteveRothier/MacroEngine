import type { TFunction } from "../i18n";
import { actionDetail, actionTitle } from "./actionLabels";
import { pathKey, type FlatRow, type MacroAction } from "./types";

/** Indexed filter string for one action (lowercased). */
export function actionFilterHaystack(
  action: MacroAction,
  t: TFunction,
): string {
  return [action.type, action.note ?? "", actionDetail(action, t), actionTitle(action.type, t)]
    .join(" ")
    .toLowerCase();
}

/** Build path → haystack once per flatten pass (avoids re-stringifying on each keystroke). */
export function buildActionFilterIndex(
  rows: FlatRow[],
  t: TFunction,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(pathKey(row.path), actionFilterHaystack(row.action, t));
  }
  return map;
}
