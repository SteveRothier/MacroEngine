import { flattenTree, type MacroAction } from "../types";

export type LabDetectZone = {
  x: number;
  y: number;
  w: number;
  h: number;
  source: string;
};

function rect(
  x: number,
  y: number,
  x2: number,
  y2: number,
  source: string,
): LabDetectZone {
  return {
    x: Math.min(x, x2),
    y: Math.min(y, y2),
    w: Math.max(1, Math.abs(x2 - x)),
    h: Math.max(1, Math.abs(y2 - y)),
    source,
  };
}

function around(x: number, y: number, source: string): LabDetectZone {
  return { x: x - 8, y: y - 8, w: 16, h: 16, source };
}

/** Detection rectangles derived from pixel / image / OCR actions. */
export function zonesFromMacroActions(actions: MacroAction[]): LabDetectZone[] {
  const out: LabDetectZone[] = [];
  for (const row of flattenTree(actions)) {
    const a = row.action;
    if (a.type === "wait.pixel" || a.type === "screen.pixel") {
      out.push(around(a.x, a.y, a.type));
    } else if (a.type === "screen.findPixel") {
      const x1 = a.x1 ?? 0;
      const y1 = a.y1 ?? 0;
      const x2 = a.x2 ?? x1 + 40;
      const y2 = a.y2 ?? y1 + 40;
      out.push(rect(x1, y1, x2, y2, a.type));
    } else if (a.type === "wait.image" || a.type === "screen.image") {
      const x2 = "x2" in a && typeof a.x2 === "number" ? a.x2 : a.x + 40;
      const y2 = "y2" in a && typeof a.y2 === "number" ? a.y2 : a.y + 40;
      if (x2 !== a.x || y2 !== a.y) out.push(rect(a.x, a.y, x2, y2, a.type));
      else out.push(around(a.x, a.y, a.type));
    } else if (a.type === "screen.ocr" || a.type === "wait.ocr") {
      out.push(rect(a.x, a.y, a.x2, a.y2, a.type));
    }
  }
  return out;
}
