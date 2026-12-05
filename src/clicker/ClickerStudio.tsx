import {
  useCallback,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Crosshair, Map as MapIcon, MousePointer2 } from "lucide-react";
import { InspectorPanel, useTitleBarSlot } from "../ui/shell";
import type { EngineStatus, HotkeyBindings } from "../macros/types";
import type { ThemeMode } from "../theme";
import { useT } from "../i18n";
import { ClickerMetaBar, ClickerMetaTools } from "./ClickerMetaBar";
import { ClickerTitleBarTools } from "./ClickerTitleBarTools";
import { ClickerZonePreview } from "./ClickerZonePreview";
import { ClickerTargetPreview } from "./ClickerTargetPreview";
import { ClickerCadencePulse } from "./ClickerCadencePulse";
import { ClickerSequenceTimeline } from "./ClickerSequenceTimeline";
import { ClickerEntrySection } from "./sections/ClickerEntrySection";
import { ClickerLimitsSection } from "./sections/ClickerLimitsSection";
import { ClickerTargetSection } from "./sections/ClickerTargetSection";
import { ClickerZonesSection } from "./sections/ClickerZonesSection";
import { useClickerEditor } from "./useClickerEditor";

type Props = {
  presetId: string;
  onBack?: () => void;
  status: EngineStatus;
  onStatus: (s: EngineStatus) => void;
  refresh: () => Promise<void>;
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  onDirtyChange?: (id: string, dirty: boolean) => void;
  onRenamed?: (from: string, to: string) => void;
  hotkeys: HotkeyBindings;
  onOpenProcessSettings?: () => void;
  onSavedAsNew?: (id: string) => void;
  active?: boolean;
};

type SceneLayer = "target" | "zones";
type TargetMode = "cursor" | "fixed" | "sequence" | "circle";

function currentTargetMode(e: {
  pointsEnabled: boolean;
  targetFixed: boolean;
  circleEnabled: boolean;
}): TargetMode {
  if (e.pointsEnabled) return "sequence";
  if (e.circleEnabled) return "circle";
  if (e.targetFixed) return "fixed";
  return "cursor";
}

export function ClickerStudio({
  presetId,
  onBack,
  status,
  onStatus,
  refresh,
  theme,
  onDirtyChange,
  onRenamed,
  hotkeys,
  onOpenProcessSettings,
  onSavedAsNew,
  active = true,
}: Props) {
  const t = useT();
  const [sceneLayer, setSceneLayer] = useState<SceneLayer>("target");
  const [propsWidth, setPropsWidth] = useState(() => {
    try {
      const n = Number(localStorage.getItem("caster-clicker-props-w"));
      if (Number.isFinite(n)) return Math.max(220, Math.min(380, Math.round(n)));
    } catch {
      /* ignore */
    }
    return 280;
  });
  const propsWidthRef = useRef(propsWidth);
  propsWidthRef.current = propsWidth;
  const propsDragRef = useRef<{ startX: number; startW: number } | null>(null);

  const handleDirtyChange = useCallback(
    (dirty: boolean) => onDirtyChange?.(presetId, dirty),
    [onDirtyChange, presetId],
  );

  const editor = useClickerEditor({
    presetId,
    status,
    onStatus,
    refresh,
    theme,
    onDirtyChange: handleDirtyChange,
    onRenamed,
  });

  const titleBarPortal = useTitleBarSlot(
    editor.presetName || presetId,
    <ClickerTitleBarTools
      editor={editor}
      meta={<ClickerMetaBar editor={editor} />}
      metaTools={<ClickerMetaTools editor={editor} />}
      onBack={onBack}
      hotkeys={hotkeys}
      onSavedAsNew={onSavedAsNew}
    />,
    { active },
  );

  const mode = currentTargetMode(editor);

  const setMode = (next: TargetMode) => {
    if (editor.editDisabled) return;
    if (next === "cursor") {
      editor.setTargetFixed(false);
      editor.setPointsEnabled(false);
      editor.setCircleEnabled(false);
    } else if (next === "fixed") {
      editor.setTargetFixed(true);
      editor.setPointsEnabled(false);
      editor.setCircleEnabled(false);
    } else if (next === "circle") {
      editor.setCircleEnabled(true);
      editor.setTargetFixed(false);
      editor.setPointsEnabled(false);
    } else {
      editor.setPointsEnabled(true);
      editor.setCircleEnabled(false);
      editor.setTargetFixed(false);
    }
  };

  const onPropsResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      propsDragRef.current = {
        startX: e.clientX,
        startW: propsWidthRef.current,
      };
      document.body.classList.add("is-inspector-resizing");
    },
    [],
  );

  const onPropsResizePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = propsDragRef.current;
      if (!drag) return;
      const next = Math.max(
        220,
        Math.min(380, Math.round(drag.startW + (drag.startX - e.clientX))),
      );
      propsWidthRef.current = next;
      setPropsWidth(next);
    },
    [],
  );

  const onPropsResizePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!propsDragRef.current) return;
      propsDragRef.current = null;
      document.body.classList.remove("is-inspector-resizing");
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      try {
        localStorage.setItem(
          "caster-clicker-props-w",
          String(propsWidthRef.current),
        );
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const showSequenceChrome = sceneLayer === "target" && mode === "sequence";
  const hasFixedPoint =
    Number.isFinite(editor.targetX) && Number.isFinite(editor.targetY);
  const showFixedEmpty =
    sceneLayer === "target" && mode === "fixed" && !hasFixedPoint;
  const showSequenceEmpty =
    sceneLayer === "target" && mode === "sequence" && editor.points.length === 0;
  const showZonesEmpty =
    sceneLayer === "zones" &&
    (editor.zoneModel?.customZones?.length ?? 0) === 0;

  return (
    <div className="caster-page caster-clicker-studio caster-clicker-studio--editor">
      {titleBarPortal}
      <div className="caster-editor-layout">
        <div className="caster-clicker-scene" aria-label={t("clicker.editor.sceneAria")}>
          <div className="caster-clicker-scene-chrome">
            <div
              className="caster-segmented"
              role="tablist"
              aria-label={t("clicker.scenario.mapLayerAria")}
            >
              <button
                type="button"
                role="tab"
                aria-selected={sceneLayer === "target"}
                className={[
                  "caster-segmented-btn",
                  sceneLayer === "target" ? "active" : "",
                ].join(" ")}
                onClick={() => setSceneLayer("target")}
              >
                <Crosshair size={13} aria-hidden />
                {t("clicker.editor.layerTarget")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sceneLayer === "zones"}
                className={[
                  "caster-segmented-btn",
                  sceneLayer === "zones" ? "active" : "",
                ].join(" ")}
                onClick={() => setSceneLayer("zones")}
              >
                <MapIcon size={13} aria-hidden />
                {t("clicker.editor.layerZones")}
              </button>
            </div>

            {sceneLayer === "target" ? (
              <div
                className="caster-segmented"
                role="radiogroup"
                aria-label={t("clicker.editor.modeAria")}
              >
                {(
                  [
                    ["cursor", t("clicker.editor.modeCursor"), MousePointer2],
                    ["fixed", t("clicker.editor.modeFixed"), Crosshair],
                    ["circle", t("clicker.editor.modeCircle"), Crosshair],
                    ["sequence", t("clicker.editor.modeSequence"), MapIcon],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={mode === id}
                    className={[
                      "caster-segmented-btn",
                      mode === id ? "active" : "",
                    ].join(" ")}
                    disabled={editor.editDisabled}
                    onClick={() => setMode(id)}
                  >
                    <Icon size={13} aria-hidden />
                    {label}
                  </button>
                ))}
              </div>
            ) : null}

            <ClickerCadencePulse editor={editor} />
          </div>

          <div className="caster-clicker-scene-stage">
            {sceneLayer === "target" ? (
              <ClickerTargetPreview editor={editor} />
            ) : (
              <ClickerZonePreview editor={editor} />
            )}

            {mode === "cursor" && sceneLayer === "target" ? (
              <p className="caster-clicker-scene-hint">
                {t("clicker.editor.emptyCursor")}
              </p>
            ) : null}

            {mode === "circle" && sceneLayer === "target" ? (
              <div className="caster-clicker-scene-hint caster-clicker-circle-fields">
                <label>
                  R
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={editor.circleRadius}
                    disabled={editor.editDisabled}
                    onChange={(ev) =>
                      editor.setCircleRadius(Number(ev.target.value) || 1)
                    }
                  />
                </label>
                <label>
                  N
                  <input
                    type="number"
                    min={3}
                    max={64}
                    value={editor.circleCount}
                    disabled={editor.editDisabled}
                    onChange={(ev) =>
                      editor.setCircleCount(Number(ev.target.value) || 3)
                    }
                  />
                </label>
              </div>
            ) : null}

            {showFixedEmpty ? (
              <div className="caster-clicker-scene-empty">
                <strong>{t("clicker.editor.emptyFixed")}</strong>
                <p>{t("clicker.editor.emptyFixedLead")}</p>
                <button
                  type="button"
                  className="caster-btn caster-btn-primary"
                  disabled={editor.editDisabled || editor.capturingPoints}
                  onClick={() => void editor.onTogglePointCapture()}
                >
                  {t("clicker.editor.emptyFixed")}
                </button>
              </div>
            ) : null}

            {showSequenceEmpty ? (
              <div className="caster-clicker-scene-empty">
                <strong>{t("clicker.editor.emptySequence")}</strong>
                <p>{t("clicker.editor.emptySequenceLead")}</p>
                <button
                  type="button"
                  className="caster-btn caster-btn-primary"
                  disabled={editor.editDisabled || editor.capturingPoints}
                  onClick={() => void editor.onTogglePointCapture()}
                >
                  {t("clicker.editor.emptySequence")}
                </button>
              </div>
            ) : null}

            {showZonesEmpty ? (
              <div className="caster-clicker-scene-empty">
                <strong>{t("clicker.editor.emptyZones")}</strong>
                <p>{t("clicker.editor.emptyZonesLead")}</p>
              </div>
            ) : null}
          </div>

          {showSequenceChrome ? (
            <ClickerSequenceTimeline editor={editor} />
          ) : null}
        </div>

        <div
          className="caster-inspector-shell"
          style={{ width: propsWidth }}
        >
          <div
            className="caster-inspector-splitter"
            role="separator"
            aria-orientation="vertical"
            onPointerDown={onPropsResizePointerDown}
            onPointerMove={onPropsResizePointerMove}
            onPointerUp={onPropsResizePointerUp}
            onPointerCancel={onPropsResizePointerUp}
          />
          <InspectorPanel
            title={false}
            ariaLabel={t("clicker.editor.inspectorAria")}
          >
            <ClickerEntrySection editor={editor} />
            {sceneLayer === "target" ? (
              <ClickerTargetSection editor={editor} />
            ) : (
              <ClickerZonesSection editor={editor} />
            )}
            <ClickerLimitsSection
              editor={editor}
              onOpenProcessSettings={onOpenProcessSettings}
            />
          </InspectorPanel>
        </div>
      </div>
    </div>
  );
}
