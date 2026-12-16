import {
  pushTargetOverlayState,
  setTargetOverlayVisible,
  type TargetOverlayState,
} from "../../clicker/targetOverlay";
import type { ScreenGeomDto } from "../../clicker/clickerTypes";
import type { LabPathPoint } from "./extractLabPath";

const GHOST_RADIUS = 18;
const ACTIVE_RADIUS = 14;
const POINT_RADIUS = 8;
const REF_RADIUS = 6;

const TARGET_RADIUS = 22;

export type LabOverlayFrame = {
  geom: ScreenGeomDto;
  points: LabPathPoint[];
  /** Attenuated reference trail (Phase S). */
  referencePoints?: { x: number; y: number }[];
  ghost?: { x: number; y: number } | null;
  activePathKey?: string | null;
  /** Training target pill (Phase U). */
  trainTarget?: { x: number; y: number } | null;
};

/** Preview-only Lab scrub overlay (reuses target IPC — not for macro pick). */
export async function setLabOverlayVisible(visible: boolean) {
  await setTargetOverlayVisible(visible);
}

export async function pushLabOverlayFrame(frame: LabOverlayFrame) {
  const points: TargetOverlayState["points"] = [];

  for (const p of frame.referencePoints ?? []) {
    points.push({
      x: Math.round(p.x),
      y: Math.round(p.y),
      clicks: 1,
      radius: REF_RADIUS,
      pauseAfterMs: 0,
    });
  }

  for (const p of frame.points) {
    const active = frame.activePathKey != null && p.pathKey === frame.activePathKey;
    points.push({
      x: Math.round(p.x),
      y: Math.round(p.y),
      clicks: 1,
      radius: active ? ACTIVE_RADIUS : POINT_RADIUS,
      pauseAfterMs: 0,
    });
  }

  if (frame.ghost) {
    points.push({
      x: Math.round(frame.ghost.x),
      y: Math.round(frame.ghost.y),
      clicks: 1,
      radius: GHOST_RADIUS,
      pauseAfterMs: 0,
    });
  }

  if (frame.trainTarget) {
    points.push({
      x: Math.round(frame.trainTarget.x),
      y: Math.round(frame.trainTarget.y),
      clicks: 1,
      radius: TARGET_RADIUS,
      pauseAfterMs: 0,
    });
  }

  await pushTargetOverlayState({
    geom: frame.geom,
    mode: "sequence",
    points,
  });
}

export async function clearLabOverlay() {
  await pushTargetOverlayState({
    geom: { x: 0, y: 0, width: 0, height: 0, scaleFactor: 1 },
    mode: "cursor",
    points: [],
  });
  await setLabOverlayVisible(false);
}
