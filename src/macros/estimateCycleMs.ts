import { flattenTree, type MacroAction } from "./types";

/** Lightweight one-cycle duration estimate for the meta strip. */
export function estimateCycleMs(actions: MacroAction[]): number {
  let ms = 0;
  for (const row of flattenTree(actions)) {
    const a = row.action;
    switch (a.type) {
      case "delay":
        ms += Math.max(0, a.ms);
        break;
      case "mouse.click":
        ms += 25 + Math.max(0, a.postDelayMs ?? 0) * Math.max(1, a.count ?? 1);
        break;
      case "mouse.move":
      case "mouse.down":
      case "mouse.up":
      case "mouse.wheel":
        ms += 20;
        break;
      case "key.tap":
      case "key.down":
      case "key.up":
      case "text.type":
        ms += 30;
        break;
      default:
        ms += 15;
        break;
    }
  }
  return ms;
}
