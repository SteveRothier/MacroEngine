import type { ScreenGeomDto } from "../../clicker/clickerTypes";
import type { LabTrainDrill } from "./labTrain";

export type LabSceneId = "blank" | "grid" | "mobileOrbit" | "waypoints";

export type LabSceneDef = {
  id: LabSceneId;
  /** Suggested drill when switching to this scene. */
  defaultDrill: LabTrainDrill;
  showGrid: boolean;
  showOrbitHint: boolean;
  waypointCount: number;
};

export const LAB_SCENE_IDS: LabSceneId[] = [
  "blank",
  "grid",
  "mobileOrbit",
  "waypoints",
];

export const LAB_SCENES: Record<LabSceneId, LabSceneDef> = {
  blank: {
    id: "blank",
    defaultDrill: "precision",
    showGrid: false,
    showOrbitHint: false,
    waypointCount: 0,
  },
  grid: {
    id: "grid",
    defaultDrill: "precision",
    showGrid: true,
    showOrbitHint: false,
    waypointCount: 0,
  },
  mobileOrbit: {
    id: "mobileOrbit",
    defaultDrill: "mobile",
    showGrid: false,
    showOrbitHint: true,
    waypointCount: 0,
  },
  waypoints: {
    id: "waypoints",
    defaultDrill: "tracking",
    showGrid: true,
    showOrbitHint: false,
    waypointCount: 4,
  },
};

export function isLabSceneId(v: unknown): v is LabSceneId {
  return (
    typeof v === "string" &&
    (LAB_SCENE_IDS as string[]).includes(v)
  );
}

/** Fixed training waypoints in screen coords (for waypoints scene). */
export function sceneWaypoints(
  geom: ScreenGeomDto,
  count = 4,
): { x: number; y: number }[] {
  const n = Math.max(0, Math.min(8, Math.floor(count)));
  if (n === 0) return [];
  const padX = Math.floor(geom.width * 0.18);
  const padY = Math.floor(geom.height * 0.2);
  const left = geom.x + padX;
  const right = geom.x + geom.width - padX;
  const top = geom.y + padY;
  const bottom = geom.y + geom.height - padY;
  const cx = geom.x + Math.floor(geom.width / 2);
  const cy = geom.y + Math.floor(geom.height / 2);
  const pts: { x: number; y: number }[] = [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
    { x: cx, y: top },
    { x: right, y: cy },
    { x: cx, y: bottom },
    { x: left, y: cy },
  ];
  return pts.slice(0, n);
}
