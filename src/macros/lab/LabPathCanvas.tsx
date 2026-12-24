import {
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { ScreenGeomDto } from "../../clicker/clickerTypes";
import { FALLBACK_SCREEN_GEOM } from "../../clicker/clickerTypes";
import type { LabPathPoint } from "./extractLabPath";

type Curve = { c1x: number; c1y: number; c2x: number; c2y: number };

type Props = {
  geom: ScreenGeomDto;
  points: LabPathPoint[];
  /** Reference trail (comparison) drawn under the current path. */
  referencePoints?: { x: number; y: number }[];
  activePathKey?: string | null;
  ghost?: { x: number; y: number } | null;
  /** Curve for the selected move segment (end point = selected move). */
  editCurve?: Curve | null;
  editFrom?: { x: number; y: number } | null;
  editTo?: { x: number; y: number } | null;
  onCurveChange?: (curve: Curve) => void;
  onMarkerClick?: (pathKey: string) => void;
  /** Static training target (circle + point). */
  trainTarget?: { x: number; y: number } | null;
  /** Optional drill reference polyline (under path). */
  drillPoints?: { x: number; y: number }[];
  /** Scene backdrop: grid lines in viewBox %. */
  showGrid?: boolean;
  /** Ellipse hint around train center (mobileOrbit scene). */
  orbitHint?: { cx: number; cy: number; rx: number; ry: number } | null;
  /** Scene waypoint markers (screen coords). */
  waypoints?: { x: number; y: number }[];
  liveCursor?: { x: number; y: number } | null;
  detectZones?: { x: number; y: number; w: number; h: number }[];
};

const KIND_COLOR: Record<LabPathPoint["kind"], string> = {
  move: "#64748b",
  click: "#3b82f6",
  down: "#22c55e",
  up: "#f59e0b",
};

function toView(
  x: number,
  y: number,
  g: ScreenGeomDto,
): { nx: number; ny: number } {
  return {
    nx: ((x - g.x) / Math.max(1, g.width)) * 100,
    ny: ((y - g.y) / Math.max(1, g.height)) * 100,
  };
}

function fromClient(
  clientX: number,
  clientY: number,
  el: HTMLElement,
  g: ScreenGeomDto,
): { x: number; y: number } {
  const rect = el.getBoundingClientRect();
  const nx = (clientX - rect.left) / Math.max(1, rect.width);
  const ny = (clientY - rect.top) / Math.max(1, rect.height);
  return {
    x: Math.round(g.x + nx * g.width),
    y: Math.round(g.y + ny * g.height),
  };
}

export function LabPathCanvas({
  geom,
  points,
  referencePoints = [],
  activePathKey = null,
  ghost = null,
  editCurve = null,
  editFrom = null,
  editTo = null,
  onCurveChange,
  onMarkerClick,
  trainTarget = null,
  drillPoints = [],
  showGrid = false,
  orbitHint = null,
  waypoints = [],
  liveCursor = null,
  detectZones = [],
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const g =
    geom.width > 0 && geom.height > 0 ? geom : FALLBACK_SCREEN_GEOM;
  const aspectStyle = {
    "--preview-w": g.width,
    "--preview-h": g.height,
  } as CSSProperties;

  const toPct = (x: number, y: number) => ({
    left: `${((x - g.x) / Math.max(1, g.width)) * 100}%`,
    top: `${((y - g.y) / Math.max(1, g.height)) * 100}%`,
  });

  const polyPoints = points
    .map((p) => {
      const { nx, ny } = toView(p.x, p.y, g);
      return `${nx},${ny}`;
    })
    .join(" ");

  const refPolyPoints = referencePoints
    .map((p) => {
      const { nx, ny } = toView(p.x, p.y, g);
      return `${nx},${ny}`;
    })
    .join(" ");

  const drillPolyPoints = drillPoints
    .map((p) => {
      const { nx, ny } = toView(p.x, p.y, g);
      return `${nx},${ny}`;
    })
    .join(" ");

  const targetView = trainTarget ? toView(trainTarget.x, trainTarget.y, g) : null;

  let curvePath: string | null = null;
  if (editFrom && editTo && editCurve) {
    const p0 = toView(editFrom.x, editFrom.y, g);
    const p1 = toView(editCurve.c1x, editCurve.c1y, g);
    const p2 = toView(editCurve.c2x, editCurve.c2y, g);
    const p3 = toView(editTo.x, editTo.y, g);
    curvePath = `M ${p0.nx} ${p0.ny} C ${p1.nx} ${p1.ny}, ${p2.nx} ${p2.ny}, ${p3.nx} ${p3.ny}`;
  }

  const dragHandle = (which: "c1" | "c2") => (e: ReactPointerEvent) => {
    if (!onCurveChange || !editCurve || !rootRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const el = rootRef.current;
    const pointerId = e.pointerId;
    el.setPointerCapture(pointerId);
    const onMove = (ev: PointerEvent) => {
      const pt = fromClient(ev.clientX, ev.clientY, el, g);
      if (which === "c1") {
        onCurveChange({ ...editCurve, c1x: pt.x, c1y: pt.y });
      } else {
        onCurveChange({ ...editCurve, c2x: pt.x, c2y: pt.y });
      }
    };
    const onUp = () => {
      el.releasePointerCapture(pointerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div ref={rootRef} className="macro-lab-canvas" style={aspectStyle}>
      <svg
        className="macro-lab-canvas-svg"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        {showGrid
          ? Array.from({ length: 9 }, (_, i) => {
              const v = (i + 1) * 10;
              return (
                <g key={`grid-${i}`} className="macro-lab-scene-grid">
                  <line
                    x1={v}
                    y1={0}
                    x2={v}
                    y2={100}
                    stroke="currentColor"
                    strokeOpacity={0.12}
                    strokeWidth={0.35}
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={0}
                    y1={v}
                    x2={100}
                    y2={v}
                    stroke="currentColor"
                    strokeOpacity={0.12}
                    strokeWidth={0.35}
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })
          : null}
        {orbitHint ? (
          <ellipse
            className="macro-lab-scene-orbit"
            cx={orbitHint.cx}
            cy={orbitHint.cy}
            rx={orbitHint.rx}
            ry={orbitHint.ry}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.35}
            strokeDasharray="2 2"
            strokeWidth={0.45}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {waypoints.map((wp, i) => {
          const { nx, ny } = toView(wp.x, wp.y, g);
          return (
            <g key={`wp-${i}`} className="macro-lab-scene-waypoint">
              <circle
                cx={nx}
                cy={ny}
                r={2.2}
                fill="none"
                stroke="currentColor"
                strokeOpacity={0.55}
                strokeWidth={0.45}
                vectorEffect="non-scaling-stroke"
              />
              <text
                x={nx}
                y={ny - 3}
                textAnchor="middle"
                fontSize={3}
                fill="currentColor"
                fillOpacity={0.7}
              >
                {i + 1}
              </text>
            </g>
          );
        })}
        {drillPoints.length >= 2 ? (
          <polyline
            className="macro-lab-path-line macro-lab-path-line--drill"
            points={drillPolyPoints}
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {referencePoints.length >= 2 ? (
          <polyline
            className="macro-lab-path-line macro-lab-path-line--ref"
            points={refPolyPoints}
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {targetView ? (
          <g className="macro-lab-train-target" aria-hidden>
            <circle
              cx={targetView.nx}
              cy={targetView.ny}
              r={4.5}
              fill="none"
              stroke="currentColor"
              strokeWidth={0.6}
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={targetView.nx}
              cy={targetView.ny}
              r={1.1}
              fill="currentColor"
            />
          </g>
        ) : null}
        {points.length >= 2 && !curvePath ? (
          <polyline
            className="macro-lab-path-line"
            points={polyPoints}
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
        {curvePath ? (
          <>
            <path
              className="macro-lab-path-curve"
              d={curvePath}
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
            {editFrom && editCurve ? (
              <line
                className="macro-lab-curve-arm"
                x1={toView(editFrom.x, editFrom.y, g).nx}
                y1={toView(editFrom.x, editFrom.y, g).ny}
                x2={toView(editCurve.c1x, editCurve.c1y, g).nx}
                y2={toView(editCurve.c1x, editCurve.c1y, g).ny}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {editTo && editCurve ? (
              <line
                className="macro-lab-curve-arm"
                x1={toView(editTo.x, editTo.y, g).nx}
                y1={toView(editTo.x, editTo.y, g).ny}
                x2={toView(editCurve.c2x, editCurve.c2y, g).nx}
                y2={toView(editCurve.c2x, editCurve.c2y, g).ny}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </>
        ) : null}
      </svg>
      {points.map((p) => {
        const pos = toPct(p.x, p.y);
        const active = activePathKey === p.pathKey;
        return (
          <button
            type="button"
            key={p.pathKey}
            className={[
              "macro-lab-marker",
              active ? "is-active" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            style={
              {
                ...pos,
                "--lab-marker-color": KIND_COLOR[p.kind],
              } as CSSProperties
            }
            title={`${p.label} · ${p.kind} (${p.x}, ${p.y})`}
            onClick={() => onMarkerClick?.(p.pathKey)}
          >
            <span>{p.label}</span>
          </button>
        );
      })}
      {editCurve && onCurveChange ? (
        <>
          <button
            type="button"
            className="macro-lab-handle"
            style={toPct(editCurve.c1x, editCurve.c1y)}
            aria-label="C1"
            onPointerDown={dragHandle("c1")}
          />
          <button
            type="button"
            className="macro-lab-handle is-c2"
            style={toPct(editCurve.c2x, editCurve.c2y)}
            aria-label="C2"
            onPointerDown={dragHandle("c2")}
          />
        </>
      ) : null}
      {detectZones.map((z, i) => {
        const a = toPct(z.x, z.y);
        const b = toPct(z.x + z.w, z.y + z.h);
        return (
          <div
            key={`zone-${i}`}
            className="macro-lab-detect-zone"
            style={{
              left: a.left,
              top: a.top,
              width: `calc(${b.left} - ${a.left})`,
              height: `calc(${b.top} - ${a.top})`,
            }}
            aria-hidden
          />
        );
      })}
      {liveCursor ? (
        <div
          className="macro-lab-live-cursor"
          style={toPct(liveCursor.x, liveCursor.y)}
          aria-hidden
        />
      ) : null}
      {ghost ? (
        <div
          className="macro-lab-ghost"
          style={toPct(ghost.x, ghost.y)}
          aria-hidden
        />
      ) : null}
      {trainTarget ? (
        <div
          className="macro-lab-train-target-dot"
          style={toPct(trainTarget.x, trainTarget.y)}
          aria-hidden
        />
      ) : null}
    </div>
  );
}
