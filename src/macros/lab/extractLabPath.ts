import type { ActionPath, MacroAction } from "../types";
import { flattenTree } from "../types";

export type LabPointKind = "move" | "click" | "down" | "up";

export type LabPathPoint = {
  path: ActionPath;
  pathKey: string;
  x: number;
  y: number;
  kind: LabPointKind;
  order: number;
  label: string;
};

function pathKeyOf(path: ActionPath): string {
  return path.join(".");
}

/** Collect absolute mouse positions from the macro tree (moves / clicks with XY). */
export function extractLabPath(actions: MacroAction[]): LabPathPoint[] {
  const rows = flattenTree(actions);
  const out: LabPathPoint[] = [];
  let order = 0;
  for (const row of rows) {
    const a = row.action;
    let x: number | null | undefined;
    let y: number | null | undefined;
    let kind: LabPointKind | null = null;

    if (a.type === "mouse.move" && !a.relative) {
      x = a.x;
      y = a.y;
      kind = "move";
    } else if (a.type === "mouse.click") {
      x = a.x;
      y = a.y;
      kind = "click";
    } else if (a.type === "mouse.down") {
      x = a.x;
      y = a.y;
      kind = "down";
    } else if (a.type === "mouse.up") {
      x = a.x;
      y = a.y;
      kind = "up";
    } else if (a.type === "mouse.wheel") {
      x = a.x;
      y = a.y;
      kind = "click";
    } else if (a.type === "mouse.drag") {
      order += 1;
      out.push({
        path: row.path,
        pathKey: pathKeyOf(row.path) + ".a",
        x: a.x1,
        y: a.y1,
        kind: "down",
        order,
        label: String(order),
      });
      order += 1;
      out.push({
        path: row.path,
        pathKey: pathKeyOf(row.path) + ".b",
        x: a.x2,
        y: a.y2,
        kind: "up",
        order,
        label: String(order),
      });
      continue;
    }

    if (
      kind &&
      typeof x === "number" &&
      Number.isFinite(x) &&
      typeof y === "number" &&
      Number.isFinite(y)
    ) {
      order += 1;
      out.push({
        path: row.path,
        pathKey: pathKeyOf(row.path),
        x,
        y,
        kind,
        order,
        label: String(order),
      });
    }
  }
  return out;
}

export function labPointAtPath(
  points: LabPathPoint[],
  path: ActionPath | null,
): LabPathPoint | null {
  if (!path) return null;
  const key = pathKeyOf(path);
  return points.find((p) => p.pathKey === key) ?? null;
}
