import type { MacroAction } from "./types";
import { actionListXy } from "./actionLabels";

export type ActionPreviewPoint = { x: number; y: number };

/** Screen point used by the floating action preview, if the action has one. */
export function actionPreviewPoint(
  action: MacroAction,
): ActionPreviewPoint | null {
  if (action.type === "click.loop") {
    const target = action.config.target;
    if (target.type === "fixed" || target.type === "circle") {
      return { x: target.x, y: target.y };
    }
    return null;
  }
  if (action.type === "mouse.drag") {
    return { x: action.x1, y: action.y1 };
  }
  if (action.type === "mouse.multiClick" && action.points[0]) {
    return { x: action.points[0].x, y: action.points[0].y };
  }
  if (action.type === "window.click") {
    return { x: action.x, y: action.y };
  }
  if (action.type === "click.zone") {
    const zone = action.zone;
    if (zone.type === "rect" || zone.type === "custom") {
      return {
        x: Math.round(zone.x + zone.width / 2),
        y: Math.round(zone.y + zone.height / 2),
      };
    }
    return null;
  }
  const xy = actionListXy(action);
  if (xy.x == null || xy.y == null) return null;
  return { x: xy.x, y: xy.y };
}
