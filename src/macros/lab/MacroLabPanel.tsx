import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Crosshair,
  FlaskConical,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { useT } from "../../i18n";
import { pickScreenPointDetailed } from "../../pick";
import type { ScreenGeomDto } from "../../clicker/clickerTypes";
import type { ActionPath, MacroAction } from "../types";
import { getAtPath } from "../types";
import {
  analyzeLabPath,
  segmentDurationsFromPoints,
} from "./analyzeLabPath";
import {
  clearLabReference,
  compareLabPaths,
  loadLabReference,
  saveLabReference,
  snapshotLabReference,
  type LabPathReference,
} from "./compareLabPaths";
import { extractLabPath, labPointAtPath } from "./extractLabPath";
import { zonesFromMacroActions } from "./labDetectZones";
import { buildLabTimeline, keysAt, scrubAt } from "./buildLabTimeline";
import { clearLabOverlay, pushLabOverlayFrame, setLabOverlayVisible } from "./labOverlay";
import { LabPathCanvas } from "./LabPathCanvas";
import {
  buildDrillReference,
  loadLabTrainStore,
  mobileTargetAt,
  saveLabTrainResult,
  saveLabTrainScene,
  scorePrecisionDrill,
  scoreTrackingDrill,
  trainTargetFromPoints,
  type LabTrainDrill,
  type LabTrainResult,
  type LabTrainStore,
} from "./labTrain";
import {
  LAB_SCENE_IDS,
  LAB_SCENES,
  sceneWaypoints,
  type LabSceneId,
} from "./labScenes";

type Props = {
  actions: MacroAction[];
  geom: ScreenGeomDto;
  /** Used to persist Lab path reference snapshots. */
  macroId?: string;
  activePath: ActionPath | null;
  selectedPath?: ActionPath | null;
  running?: boolean;
  dryRun?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChangeAction?: (path: ActionPath, next: MacroAction) => void;
  onSelectPath?: (path: ActionPath) => void;
  onRunSelected?: () => void;
};

type LabMode = "logic" | "visual" | "real";

type Speed = 0.25 | 1 | 2;

function coordsFromAction(
  action: MacroAction | null,
): { x: number; y: number } | null {
  if (!action) return null;
  if (
    action.type === "mouse.move" ||
    action.type === "mouse.click" ||
    action.type === "mouse.down" ||
    action.type === "mouse.up" ||
    action.type === "mouse.wheel"
  ) {
    const x = "x" in action ? action.x : undefined;
    const y = "y" in action ? action.y : undefined;
    if (
      typeof x === "number" &&
      Number.isFinite(x) &&
      typeof y === "number" &&
      Number.isFinite(y)
    ) {
      return { x, y };
    }
  }
  return null;
}

function defaultCurve(
  from: { x: number; y: number },
  to: { x: number; y: number },
) {
  return {
    c1x: Math.round(from.x + (to.x - from.x) / 3),
    c1y: Math.round(from.y + (to.y - from.y) / 3),
    c2x: Math.round(from.x + (2 * (to.x - from.x)) / 3),
    c2y: Math.round(from.y + (2 * (to.y - from.y)) / 3),
  };
}

export function MacroLabPanel({
  actions,
  geom,
  macroId,
  activePath,
  selectedPath = null,
  running = false,
  dryRun = false,
  open,
  onOpenChange,
  onChangeAction,
  onSelectPath,
  onRunSelected,
}: Props) {
  const t = useT();
  const points = useMemo(() => extractLabPath(actions), [actions]);
  const timeline = useMemo(() => buildLabTimeline(actions), [actions]);
  const [labMode, setLabMode] = useState<LabMode>("logic");
  const [playheadMs, setPlayheadMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [overlayOn, setOverlayOn] = useState(false);
  const [pathRef, setPathRef] = useState<LabPathReference | null>(null);
  const [trainOn, setTrainOn] = useState(false);
  const [trainFullscreen, setTrainFullscreen] = useState(false);
  const [trainDrill, setTrainDrill] = useState<LabTrainDrill>("precision");
  const [labScene, setLabScene] = useState<LabSceneId>("blank");
  const [trainStore, setTrainStore] = useState<LabTrainStore | null>(null);
  const [liveResult, setLiveResult] = useState<LabTrainResult | null>(null);
  const [drillRef, setDrillRef] = useState<LabPathReference | null>(null);
  const [mobileElapsedMs, setMobileElapsedMs] = useState(0);
  const [liveCursor, setLiveCursor] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [detectZones, setDetectZones] = useState<
    { x: number; y: number; w: number; h: number }[]
  >([]);
  const playheadRef = useRef(0);
  playheadRef.current = playheadMs;
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const mobileRafRef = useRef<number | null>(null);
  const mobileLastTsRef = useRef<number | null>(null);

  const scrubbing = !running && (playing || playheadMs > 0);
  const scrubState = useMemo(
    () => scrubAt(timeline.events, playheadMs),
    [timeline.events, playheadMs],
  );
  const activeKeys = useMemo(() => {
    if (!running) return keysAt(timeline.events, playheadMs);
    if (!activePath) return [];
    const key = activePath.join(".");
    return timeline.events
      .filter(
        (e) =>
          e.kind === "key" &&
          e.keyLabel &&
          (e.pathKey === key || e.pathKey.startsWith(`${key}.`)),
      )
      .map((e) => ({
        keyLabel: e.keyLabel!,
        path: e.path,
        pathKey: e.pathKey.replace(/\.hold$/, ""),
        phase: e.keyPhase ?? "tap",
        held: e.keyPhase === "hold" || e.keyPhase === "down",
      }));
  }, [running, activePath, timeline.events, playheadMs]);
  const hasKeyEvents = useMemo(
    () => timeline.events.some((e) => e.kind === "key"),
    [timeline.events],
  );
  const [segIndex, setSegIndex] = useState<number | null>(null);
  const segmentDurs = useMemo(
    () =>
      segmentDurationsFromPoints(points, (pathKey) => {
        const pt = points.find((p) => p.pathKey === pathKey);
        if (!pt) return undefined;
        const action = getAtPath(actions, pt.path);
        if (action?.type === "mouse.move") return action.durationMs ?? 0;
        return 0;
      }),
    [points, actions],
  );
  const pathAnalysis = useMemo(
    () => analyzeLabPath(points, segmentDurs),
    [points, segmentDurs],
  );
  const activeSeg =
    segIndex != null ? pathAnalysis.segments[segIndex] ?? null : null;
  const pathCompare = useMemo(
    () =>
      pathRef && points.length >= 2
        ? compareLabPaths(points, pathRef, segmentDurs)
        : null,
    [pathRef, points, segmentDurs],
  );

  useEffect(() => {
    if (!macroId) {
      setPathRef(null);
      setTrainStore(null);
      return;
    }
    setPathRef(loadLabReference(macroId));
    const store = loadLabTrainStore(macroId);
    setTrainStore(store);
    if (store?.sceneId) {
      setLabScene(store.sceneId);
      setTrainDrill(LAB_SCENES[store.sceneId].defaultDrill);
    }
  }, [macroId]);

  const sceneDef = LAB_SCENES[labScene];
  const waypoints = useMemo(
    () =>
      trainOn && sceneDef.waypointCount > 0
        ? sceneWaypoints(geom, sceneDef.waypointCount)
        : [],
    [trainOn, sceneDef.waypointCount, geom],
  );

  const staticTrainCenter = useMemo(
    () =>
      trainOn ? trainTargetFromPoints(points, geom) : null,
    [trainOn, points, geom],
  );

  const trainTarget = useMemo(() => {
    if (!trainOn || !staticTrainCenter) return null;
    if (trainDrill === "mobile") {
      return mobileTargetAt(staticTrainCenter, geom, mobileElapsedMs);
    }
    if (trainDrill === "precision") {
      if (waypoints.length > 0) {
        const idx =
          Math.floor(mobileElapsedMs / 2000) % waypoints.length;
        return waypoints[idx] ?? staticTrainCenter;
      }
      return staticTrainCenter;
    }
    return null;
  }, [
    trainOn,
    trainDrill,
    staticTrainCenter,
    geom,
    mobileElapsedMs,
    waypoints,
  ]);

  const orbitHint = useMemo(() => {
    if (!trainOn || !sceneDef.showOrbitHint || !staticTrainCenter) return null;
    const rx = Math.min(140, Math.max(40, Math.floor(geom.width * 0.18)));
    const ry = Math.min(100, Math.max(30, Math.floor(geom.height * 0.14)));
    const { nx, ny } = {
      nx:
        ((staticTrainCenter.x - geom.x) / Math.max(1, geom.width)) * 100,
      ny:
        ((staticTrainCenter.y - geom.y) / Math.max(1, geom.height)) * 100,
    };
    return {
      cx: nx,
      cy: ny,
      rx: (rx / Math.max(1, geom.width)) * 100,
      ry: (ry / Math.max(1, geom.height)) * 100,
    };
  }, [trainOn, sceneDef.showOrbitHint, staticTrainCenter, geom]);

  useEffect(() => {
    const needClock =
      trainOn &&
      (trainDrill === "mobile" ||
        (trainDrill === "precision" && waypoints.length > 0));
    if (!needClock) {
      if (mobileRafRef.current != null) {
        cancelAnimationFrame(mobileRafRef.current);
        mobileRafRef.current = null;
      }
      mobileLastTsRef.current = null;
      if (!trainOn) setMobileElapsedMs(0);
      return;
    }
    const tick = (ts: number) => {
      if (mobileLastTsRef.current == null) mobileLastTsRef.current = ts;
      const dt = ts - mobileLastTsRef.current;
      mobileLastTsRef.current = ts;
      setMobileElapsedMs((v) => v + dt);
      mobileRafRef.current = requestAnimationFrame(tick);
    };
    mobileRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (mobileRafRef.current != null) {
        cancelAnimationFrame(mobileRafRef.current);
        mobileRafRef.current = null;
      }
      mobileLastTsRef.current = null;
    };
  }, [trainOn, trainDrill, waypoints.length]);

  useEffect(() => {
    if (!trainOn) {
      setDrillRef(null);
      setLiveResult(null);
      return;
    }
    if (trainDrill !== "tracking") {
      setDrillRef(null);
      return;
    }
    // Prefer frozen path ref; otherwise keep / build a drill polyline once.
    setDrillRef((prev) =>
      pathRef ?? prev ?? buildDrillReference(points, geom, segmentDurs),
    );
  }, [trainOn, trainDrill, pathRef, points, geom, segmentDurs]);

  const engineGhost = useMemo(() => {
    if (!running) return null;
    const hit = labPointAtPath(points, activePath);
    if (hit) return { x: hit.x, y: hit.y };
    const action = activePath ? getAtPath(actions, activePath) : null;
    return coordsFromAction(action);
  }, [running, activePath, points, actions]);

  const ghost = running ? engineGhost : scrubState.ghost;
  const highlightKey = running
    ? activePath
      ? activePath.join(".")
      : null
    : scrubState.pathKey;

  useEffect(() => {
    if (!trainOn) return;
    if (trainDrill === "precision" || trainDrill === "mobile") {
      if (!trainTarget) {
        setLiveResult(null);
        return;
      }
      setLiveResult(scorePrecisionDrill(ghost, trainTarget, trainDrill));
      return;
    }
    if (drillRef) {
      setLiveResult(scoreTrackingDrill(points, drillRef, segmentDurs));
    }
  }, [
    trainOn,
    trainDrill,
    trainTarget,
    ghost,
    points,
    drillRef,
    segmentDurs,
  ]);

  const stopRaf = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTsRef.current = null;
  }, []);

  useEffect(() => {
    if (!playing) {
      stopRaf();
      return;
    }
    const tick = (ts: number) => {
      if (lastTsRef.current == null) lastTsRef.current = ts;
      const dt = (ts - lastTsRef.current) * speed;
      lastTsRef.current = ts;
      let next = playheadRef.current + dt;
      if (next >= timeline.durationMs) {
        next = timeline.durationMs;
        setPlayheadMs(next);
        setPlaying(false);
        return;
      }
      setPlayheadMs(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return stopRaf;
  }, [playing, speed, timeline.durationMs, stopRaf]);

  useEffect(() => {
    if (running) {
      setPlaying(false);
      setPlayheadMs(0);
    }
  }, [running]);

  useEffect(() => {
    if (!open || !trainOn) setTrainFullscreen(false);
  }, [open, trainOn]);

  useEffect(() => {
    if (!trainFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setTrainFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [trainFullscreen]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const p = await invoke<{ x: number; y: number }>("get_cursor_position");
        if (!cancelled) setLiveCursor(p);
      } catch {
        if (!cancelled) setLiveCursor(null);
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 80);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [open]);

  const labOverlayOwned = useRef(false);

  useEffect(() => {
    if (!open && overlayOn) {
      setOverlayOn(false);
      return;
    }
    if (!overlayOn) {
      if (labOverlayOwned.current) {
        labOverlayOwned.current = false;
        void clearLabOverlay();
      }
      return;
    }
    let cancelled = false;
    labOverlayOwned.current = true;
    void (async () => {
      await setLabOverlayVisible(true);
      if (cancelled) return;
      await pushLabOverlayFrame({
        geom,
        points,
        referencePoints: pathRef?.points ?? drillRef?.points,
        ghost,
        activePathKey: highlightKey,
        trainTarget,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [
    overlayOn,
    open,
    running,
    geom,
    points,
    pathRef,
    drillRef,
    ghost,
    highlightKey,
    trainTarget,
  ]);

  useEffect(() => {
    if (!overlayOn) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOverlayOn(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlayOn]);

  useEffect(() => {
    return () => {
      if (labOverlayOwned.current) {
        labOverlayOwned.current = false;
        void clearLabOverlay();
      }
    };
  }, []);

  const seekToKey = useCallback(
    (pathKey: string) => {
      const ev = timeline.events.find((e) => e.pathKey === pathKey);
      if (!ev) return;
      setPlaying(false);
      setPlayheadMs(ev.t0);
      onSelectPath?.(ev.path);
    },
    [timeline.events, onSelectPath],
  );

  const editPath = selectedPath ?? activePath;
  const editAction = editPath ? getAtPath(actions, editPath) : null;
  const editMove =
    editAction?.type === "mouse.move" && !editAction.relative
      ? editAction
      : null;

  const editTo = editMove ? { x: editMove.x, y: editMove.y } : null;
  const editFrom = useMemo(() => {
    if (!editMove || !editPath) return null;
    const key = editPath.join(".");
    const idx = points.findIndex((p) => p.pathKey === key);
    if (idx > 0) {
      const prev = points[idx - 1]!;
      return { x: prev.x, y: prev.y };
    }
    return {
      x: geom.x + Math.floor(geom.width / 2),
      y: geom.y + Math.floor(geom.height / 2),
    };
  }, [editMove, editPath, points, geom]);

  const editCurve =
    editMove && editFrom && editTo
      ? (editMove.curve ?? defaultCurve(editFrom, editTo))
      : null;

  if (!open) {
    return (
      <button
        type="button"
        className="macro-lab-fab"
        onClick={() => onOpenChange(true)}
        title={t("macros.lab.show")}
        aria-label={t("macros.lab.show")}
      >
        <FlaskConical size={14} aria-hidden />
        <span>{t("macros.lab.short")}</span>
      </button>
    );
  }

  const total = Math.max(1, timeline.durationMs);

  return (
    <aside
      className={[
        "macro-lab-panel",
        trainFullscreen ? "is-train-fullscreen" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={t("macros.lab.title")}
    >
      <header className="macro-lab-panel-head">
        <div className="macro-lab-panel-title">
          <FlaskConical size={14} aria-hidden />
          <strong>{t("macros.lab.title")}</strong>
          {scrubbing ? (
            <span className="macro-lab-sim-badge">
              {t("macros.lab.scrubBadge")}
            </span>
          ) : null}
        </div>
        {liveCursor ? (
          <p
            className="macro-lab-live-coords"
            title={t("macros.lab.liveCursor", {
              x: liveCursor.x,
              y: liveCursor.y,
            })}
          >
            <span className="macro-lab-live-dot" aria-hidden />
            {liveCursor.x}, {liveCursor.y}
          </p>
        ) : null}
        <button
          type="button"
          className="caster-btn caster-btn-ghost"
          onClick={() => onOpenChange(false)}
          aria-label={t("macros.lab.hide")}
          title={t("macros.lab.hide")}
        >
          ×
        </button>
      </header>
      <div className="macro-lab-mode-bar caster-segmented" role="tablist">
        {(["logic", "visual", "real"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            role="tab"
            aria-selected={labMode === mode}
            className={[
              "caster-segmented-btn",
              labMode === mode ? "active" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={() => {
              setLabMode(mode);
              if (mode === "visual") setOverlayOn(true);
              if (mode === "logic") setOverlayOn(false);
            }}
          >
            {mode === "logic"
              ? t("macros.lab.modeLogic")
              : mode === "visual"
                ? t("macros.lab.modeVisual")
                : t("macros.lab.modeReal")}
          </button>
        ))}
      </div>
      <p className="macro-lab-lead">
        {trainOn
          ? t("macros.lab.trainLead")
          : labMode === "visual"
            ? t("macros.lab.modeVisualHint")
            : labMode === "real"
              ? t("macros.lab.modeRealHint")
              : dryRun
                ? t("macros.lab.dryRunLead")
                : t("macros.lab.previewLead")}
      </p>
      {labMode === "real" && onRunSelected ? (
        <button
          type="button"
          className="caster-btn"
          disabled={running}
          onClick={() => onRunSelected()}
        >
          {t("macros.lab.runSelected")}
        </button>
      ) : null}
      {points.length === 0 && !hasKeyEvents && !trainOn ? (
        <p className="macro-lab-empty">{t("macros.lab.empty")}</p>
      ) : null}
        <LabPathCanvas
          geom={geom}
          points={points}
          referencePoints={pathRef?.points}
          drillPoints={
            trainOn && trainDrill === "tracking"
              ? drillRef?.points ??
                (waypoints.length >= 2 ? waypoints : undefined)
              : undefined
          }
          trainTarget={trainTarget}
          showGrid={true}
          orbitHint={orbitHint}
          waypoints={waypoints}
          activePathKey={highlightKey}
          ghost={ghost}
          editCurve={editCurve}
          editFrom={editFrom}
          editTo={editTo}
          onCurveChange={
            editMove && editPath && onChangeAction
              ? (curve) =>
                  onChangeAction(editPath, {
                    ...editMove,
                    curve,
                    durationMs: editMove.durationMs ?? 300,
                  })
              : undefined
          }
          onMarkerClick={seekToKey}
          liveCursor={liveCursor}
          detectZones={detectZones}
        />
      {points.length === 0 && hasKeyEvents && !trainOn ? (
        <p className="macro-lab-empty macro-lab-empty--keys">
          {t("macros.lab.keysOnly")}
        </p>
      ) : null}

      {hasKeyEvents ? (
        <div
          className="macro-lab-keys"
          aria-label={t("macros.lab.keysAria")}
        >
          {activeKeys.length === 0 ? (
            <span className="macro-lab-keys-idle">{t("macros.lab.keysIdle")}</span>
          ) : (
            activeKeys.map((k) => (
              <button
                key={`${k.pathKey}:${k.phase}`}
                type="button"
                className={[
                  "macro-lab-key-pill",
                  k.held ? "is-held" : "",
                  k.phase === "up" ? "is-up" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                title={k.keyLabel}
                onClick={() => {
                  setPlaying(false);
                  const ev = timeline.events.find(
                    (e) =>
                      e.kind === "key" &&
                      e.pathKey === k.pathKey &&
                      e.keyPhase !== "hold",
                  );
                  if (ev) setPlayheadMs(ev.t0);
                  onSelectPath?.(k.path);
                }}
              >
                {k.keyLabel}
              </button>
            ))
          )}
        </div>
      ) : null}

      {timeline.events.length > 0 ? (
        <div className="macro-lab-scrub">
          <div className="macro-lab-scrub-controls">
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={running || timeline.durationMs <= 0}
              aria-label={playing ? t("macros.lab.pause") : t("macros.lab.play")}
              title={playing ? t("macros.lab.pause") : t("macros.lab.play")}
              onClick={() => {
                if (playheadMs >= timeline.durationMs) setPlayheadMs(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? (
                <Pause size={14} aria-hidden />
              ) : (
                <Play size={14} aria-hidden />
              )}
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={running || timeline.events.length === 0}
              aria-label={t("macros.lab.stepPrev")}
              title={t("macros.lab.stepPrev")}
              onClick={() => {
                setPlaying(false);
                const marks = timeline.events
                  .filter((e) => e.keyPhase !== "hold")
                  .map((e) => e.t0);
                const prev = [...marks].reverse().find((t0) => t0 < playheadMs - 0.5);
                setPlayheadMs(prev ?? 0);
              }}
            >
              ‹
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={running || timeline.events.length === 0}
              aria-label={t("macros.lab.stepNext")}
              title={t("macros.lab.stepNext")}
              onClick={() => {
                setPlaying(false);
                const marks = timeline.events
                  .filter((e) => e.keyPhase !== "hold")
                  .map((e) => e.t0);
                const next = marks.find((t0) => t0 > playheadMs + 0.5);
                setPlayheadMs(next ?? timeline.durationMs);
              }}
            >
              ›
            </button>
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={running}
              aria-label={t("macros.lab.stop")}
              title={t("macros.lab.stop")}
              onClick={() => {
                setPlaying(false);
                setPlayheadMs(0);
              }}
            >
              <Square size={14} aria-hidden />
            </button>
            <select
              className="macro-lab-speed"
              value={speed}
              disabled={running}
              aria-label={t("macros.lab.speed")}
              onChange={(e) => setSpeed(Number(e.target.value) as Speed)}
            >
              <option value={0.25}>0.25×</option>
              <option value={1}>1×</option>
              <option value={2}>2×</option>
            </select>
            <button
              type="button"
              className={[
                "caster-btn caster-btn-ghost",
                overlayOn ? "is-active" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={points.length === 0}
              aria-pressed={overlayOn}
              aria-label={t("macros.lab.overlayToggle")}
              title={t("macros.lab.overlayToggle")}
              onClick={() => {
                setOverlayOn((v) => {
                  const next = !v;
                  if (!next) void clearLabOverlay();
                  return next;
                });
              }}
            >
              <Monitor size={14} aria-hidden />
            </button>
          </div>
          <div className="macro-lab-scrub-track">
            <input
              type="range"
              className="macro-lab-scrubber"
              min={0}
              max={total}
              step={1}
              value={Math.min(playheadMs, total)}
              disabled={running}
              aria-label={t("macros.lab.scrubber")}
              onChange={(e) => {
                setPlaying(false);
                setPlayheadMs(Number(e.target.value));
              }}
            />
            <span className="macro-lab-scrub-time">
              {Math.round(playheadMs)}
              <span aria-hidden>/</span>
              {Math.round(timeline.durationMs)} ms
            </span>
          </div>
        </div>
      ) : null}

      {pathAnalysis.pointCount >= 2 ? (
        <div className="macro-lab-traj" aria-label={t("macros.lab.trajStats")}>
          <div className="macro-lab-traj-metrics">
            <span className="macro-lab-metric">
              <em>{t("macros.lab.trajStats")}</em>
              {t("macros.lab.trajDistance", {
                n: Math.round(pathAnalysis.distancePx),
              })}
            </span>
            <span className="macro-lab-metric">
              {t("macros.lab.trajDuration", { n: pathAnalysis.durationMs })}
            </span>
            {pathAnalysis.speedPxPerSec > 0 ? (
              <span className="macro-lab-metric">
                {t("macros.lab.trajSpeed", {
                  n: pathAnalysis.speedPxPerSec,
                })}
              </span>
            ) : null}
            {activeSeg && activeSeg.accelPxPerSec2 !== 0 ? (
              <span className="macro-lab-metric">
                {t("macros.lab.trajAccel", {
                  n: activeSeg.accelPxPerSec2,
                })}
              </span>
            ) : null}
          </div>
          {pathAnalysis.segments.length > 0 ? (
            <div className="macro-lab-traj-segs">
              {pathAnalysis.segments.map((seg, i) => (
                <button
                  key={`${seg.fromKey}-${seg.toKey}`}
                  type="button"
                  className={[
                    "macro-lab-traj-seg",
                    segIndex === i ? "is-active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => {
                    setSegIndex((cur) => (cur === i ? null : i));
                    const ev = timeline.events.find(
                      (e) => e.pathKey === seg.toKey,
                    );
                    if (ev) {
                      setPlaying(false);
                      setPlayheadMs(ev.t0);
                    }
                    const pt = points[seg.toIndex];
                    if (pt) onSelectPath?.(pt.path);
                  }}
                >
                  {t("macros.lab.trajSegment")} {i + 1}
                  {segIndex === i
                    ? ` · ${Math.round(seg.distancePx)} px${
                        seg.durationMs
                          ? ` · ${seg.durationMs} ms`
                          : ""
                      }`
                    : null}
                </button>
              ))}
            </div>
          ) : null}
          {activeSeg ? (
            <span className="sr-only">
              {activeSeg.distancePx} px · {activeSeg.durationMs} ms
            </span>
          ) : null}
          {macroId ? (
            <span className="macro-lab-traj-ref">
              <button
                type="button"
                className="caster-btn caster-btn-ghost"
                disabled={points.length < 2}
                onClick={() => {
                  const snap = snapshotLabReference(points, segmentDurs);
                  saveLabReference(macroId, snap);
                  setPathRef(snap);
                }}
              >
                {t("macros.lab.refFreeze")}
              </button>
              {pathRef ? (
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost"
                  onClick={() => {
                    clearLabReference(macroId);
                    setPathRef(null);
                  }}
                >
                  {t("macros.lab.refClear")}
                </button>
              ) : null}
            </span>
          ) : null}
          {editMove && editPath && onChangeAction ? (
            <label className="macro-lab-duration">
              <span>{t("macros.lab.durationEdit")}</span>
              <input
                type="number"
                min={0}
                value={editMove.durationMs ?? 300}
                onChange={(e) =>
                  onChangeAction(editPath, {
                    ...editMove,
                    durationMs: Math.max(0, Number(e.target.value) || 0),
                    curve: editMove.curve ?? defaultCurve(editFrom ?? { x: 0, y: 0 }, editTo ?? { x: 0, y: 0 }),
                  })
                }
              />
            </label>
          ) : null}
          {pathCompare ? (
            <span className="macro-lab-traj-delta">
              {t("macros.lab.refDelta", {
                dist: pathCompare.deltaDistancePx,
                dur: pathCompare.deltaDurationMs,
                mean: pathCompare.meanPointToRefPx,
              })}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="macro-lab-tools">
        <div className="macro-lab-zone-bar">
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            title={t("macros.lab.addZone")}
            onClick={() => {
              void (async () => {
                const a = await pickScreenPointDetailed();
                if (!a.ok) return;
                const b = await pickScreenPointDetailed();
                if (!b.ok) return;
                const x = Math.min(a.point.x, b.point.x);
                const y = Math.min(a.point.y, b.point.y);
                const w = Math.abs(b.point.x - a.point.x);
                const h = Math.abs(b.point.y - a.point.y);
                setDetectZones((z) => [...z, { x, y, w, h }]);
              })();
            }}
          >
            {t("macros.lab.addZoneShort")}
          </button>
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            title={t("macros.lab.linkedZones")}
            onClick={() => {
              const linked = zonesFromMacroActions(actions);
              setDetectZones((z) => [
                ...z,
                ...linked.map(({ x, y, w, h }) => ({ x, y, w, h })),
              ]);
            }}
          >
            {t("macros.lab.linkedZonesShort")}
          </button>
          {detectZones.length > 0 ? (
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              title={t("macros.lab.clearZones")}
              onClick={() => setDetectZones([])}
            >
              {t("macros.lab.clearZonesShort")}
            </button>
          ) : null}
        </div>
        <div className="macro-lab-train-bar">
          <button
            type="button"
            className={[
              "caster-btn caster-btn-ghost",
              trainOn ? "is-active" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-pressed={trainOn}
            aria-label={t("macros.lab.trainToggle")}
            title={t("macros.lab.trainToggle")}
            onClick={() => setTrainOn((v) => !v)}
          >
            <Crosshair size={14} aria-hidden />
            {t("macros.lab.trainToggle")}
          </button>
          {trainOn ? (
            <button
              type="button"
              className={[
                "caster-btn caster-btn-ghost",
                trainFullscreen ? "is-active" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-pressed={trainFullscreen}
              aria-label={
                trainFullscreen
                  ? t("macros.lab.trainExitFullscreen")
                  : t("macros.lab.trainFullscreen")
              }
              title={
                trainFullscreen
                  ? t("macros.lab.trainExitFullscreen")
                  : t("macros.lab.trainFullscreen")
              }
              onClick={() => setTrainFullscreen((v) => !v)}
            >
              {trainFullscreen ? (
                <Minimize2 size={14} aria-hidden />
              ) : (
                <Maximize2 size={14} aria-hidden />
              )}
              {trainFullscreen
                ? t("macros.lab.trainExitFullscreen")
                : t("macros.lab.trainFullscreen")}
            </button>
          ) : null}
          {trainOn ? (
            <>
              <select
                className="macro-lab-train-drill"
                value={labScene}
                aria-label={t("macros.lab.scene")}
                onChange={(e) => {
                  const id = e.target.value as LabSceneId;
                  setLabScene(id);
                  setTrainDrill(LAB_SCENES[id].defaultDrill);
                  if (macroId) {
                    setTrainStore(saveLabTrainScene(macroId, id));
                  }
                }}
              >
                {LAB_SCENE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {t(`macros.lab.sceneLabels.${id}`)}
                  </option>
                ))}
              </select>
              <select
                className="macro-lab-train-drill"
                value={trainDrill}
                aria-label={t("macros.lab.trainDrill")}
                onChange={(e) =>
                  setTrainDrill(e.target.value as LabTrainDrill)
                }
              >
                <option value="precision">
                  {t("macros.lab.trainPrecision")}
                </option>
                <option value="tracking">
                  {t("macros.lab.trainTracking")}
                </option>
                <option value="mobile">
                  {t("macros.lab.trainMobile")}
                </option>
              </select>
              {liveResult ? (
                <span className="macro-lab-train-score">
                  {t("macros.lab.trainScore", { n: liveResult.score })}
                  {liveResult.distPx != null
                    ? ` · ${t("macros.lab.trainDist", {
                        n: liveResult.distPx,
                      })}`
                    : null}
                  {liveResult.meanPointToRefPx != null
                    ? ` · ${t("macros.lab.trainMean", {
                        n: liveResult.meanPointToRefPx,
                      })}`
                    : null}
                </span>
              ) : null}
              {macroId && liveResult ? (
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost"
                  onClick={() => {
                    const next = saveLabTrainResult(macroId, {
                      ...liveResult,
                      sceneId: labScene,
                    });
                    setTrainStore(next);
                  }}
                >
                  {t("macros.lab.trainSave")}
                </button>
              ) : null}
              {trainStore?.bestByScene?.[labScene] ? (
                <span className="macro-lab-train-best">
                  {t("macros.lab.trainSceneBest", {
                    n:
                      trainStore.bestByScene[labScene]?.bestPrecision?.score ??
                      trainStore.bestByScene[labScene]?.bestMobile?.score ??
                      trainStore.bestByScene[labScene]?.bestTracking?.score ??
                      trainStore.last?.score ??
                      0,
                  })}
                </span>
              ) : trainStore?.last ? (
                <span className="macro-lab-train-best">
                  {t("macros.lab.trainLast", {
                    n: trainStore.last.score,
                    drill:
                      trainStore.last.drill === "precision"
                        ? t("macros.lab.trainPrecision")
                        : trainStore.last.drill === "mobile"
                          ? t("macros.lab.trainMobile")
                          : t("macros.lab.trainTracking"),
                  })}
                </span>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <footer className="macro-lab-meta">
        {t("macros.lab.pointCount", { count: points.length })}
        {hasKeyEvents
          ? ` · ${t("macros.lab.keyCount", {
              count: timeline.events.filter(
                (e) => e.kind === "key" && e.keyPhase !== "hold",
              ).length,
            })}`
          : null}
        {geom.width > 0 ? ` · ${geom.width}×${geom.height}` : null}
        {editMove ? ` · ${t("macros.lab.curveHint")}` : null}
      </footer>
    </aside>
  );
}
