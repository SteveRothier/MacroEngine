import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { useT } from "../i18n";
import { pickScreenPointDetailed } from "../pick";
import {
  FALLBACK_SCREEN_GEOM,
  type ScreenGeomDto,
} from "../clicker/clickerTypes";
import {
  pushZoneOverlayState,
  setZoneOverlayVisible,
} from "../clicker/zoneOverlay";

export type UiaControlRow = {
  name: string;
  automationId?: string | null;
  controlType?: string | null;
  x: number;
  y: number;
  w?: number | null;
  h?: number | null;
};

export type UiaPickResult = {
  name: string | null;
  automationId: string | null;
  windowTitle: string | null;
};

type Props = {
  open: boolean;
  windowTitle: string;
  controls: UiaControlRow[];
  onClose: () => void;
  onApply: (result: UiaPickResult) => void;
};

async function highlightRect(
  x: number,
  y: number,
  w: number,
  h: number,
): Promise<void> {
  let geom: ScreenGeomDto = FALLBACK_SCREEN_GEOM;
  try {
    geom = await invoke<ScreenGeomDto>("get_screen_geom");
  } catch {
    /* fallback */
  }
  await setZoneOverlayVisible(true);
  await pushZoneOverlayState(geom, [
    {
      type: "custom",
      id: "uia-inspect",
      x,
      y,
      width: Math.max(1, w),
      height: Math.max(1, h),
      kind: "safety",
    },
  ]);
}

async function clearHighlight(): Promise<void> {
  try {
    await pushZoneOverlayState(FALLBACK_SCREEN_GEOM, []);
    await setZoneOverlayVisible(false);
  } catch {
    /* ignore */
  }
}

export function UiaInspectorDialog({
  open,
  windowTitle,
  controls,
  onClose,
  onApply,
}: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [hoverKey, setHoverKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      void clearHighlight();
    }
    return () => {
      void clearHighlight();
    };
  }, [open]);

  const applyRow = useCallback(
    (c: UiaControlRow) => {
      onApply({
        name: c.name || null,
        automationId: c.automationId || null,
        windowTitle: windowTitle.trim() || null,
      });
      onClose();
    },
    [onApply, onClose, windowTitle],
  );

  const onPointerPick = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      const picked = await pickScreenPointDetailed();
      if (!picked.ok) return;
      type FromPoint = {
        name: string;
        automationId?: string | null;
        controlType?: string | null;
        x: number;
        y: number;
        w: number;
        h: number;
        windowTitle?: string | null;
      };
      const el = await invoke<FromPoint>("uia_element_from_point", {
        x: picked.point.x,
        y: picked.point.y,
      });
      await highlightRect(el.x, el.y, el.w, el.h);
      onApply({
        name: el.name?.trim() ? el.name : null,
        automationId: el.automationId || null,
        windowTitle: el.windowTitle?.trim()
          ? el.windowTitle
          : windowTitle.trim() || null,
      });
      onClose();
    } catch {
      /* ignore */
    } finally {
      setBusy(false);
    }
  }, [busy, onApply, onClose, windowTitle]);

  if (!open) return null;

  return createPortal(
    <div
      className="caster-dialog-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="caster-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="uia-inspect-title"
        style={{ width: "min(520px, 94vw)", maxHeight: "85vh" }}
      >
        <h2 id="uia-inspect-title" className="caster-dialog-title">
          {t("macros.params.uiaInspectTitle")}
        </h2>
        <div className="caster-dialog-body caster-dialog-body--stack">
          <p style={{ margin: 0, fontSize: 13, opacity: 0.85 }}>
            {t("macros.params.uiaInspectHint")}
          </p>
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={busy}
            onClick={() => void onPointerPick()}
          >
            {t("macros.params.uiaInspectPointer")}
          </button>
          <div
            style={{
              maxHeight: "42vh",
              overflow: "auto",
              border: "1px solid var(--caster-border, #333)",
              borderRadius: 6,
              fontSize: 12,
            }}
          >
            {controls.length === 0 ? (
              <p style={{ padding: 8, margin: 0 }}>
                {t("macros.params.uiaInspectEmpty")}
              </p>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {controls.map((c, i) => {
                  const key = `${c.automationId ?? ""}:${c.name}:${i}`;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        style={{
                          width: "100%",
                          justifyContent: "flex-start",
                          textAlign: "left",
                          borderRadius: 0,
                          background:
                            hoverKey === key
                              ? "var(--caster-hover, rgba(255,255,255,0.06))"
                              : undefined,
                        }}
                        onMouseEnter={() => {
                          setHoverKey(key);
                          const w = c.w ?? 24;
                          const h = c.h ?? 24;
                          void highlightRect(
                            c.x - Math.floor(w / 2),
                            c.y - Math.floor(h / 2),
                            w,
                            h,
                          );
                        }}
                        onClick={() => applyRow(c)}
                      >
                        <span>
                          {c.name}
                          {c.automationId ? ` · ${c.automationId}` : ""}
                          {c.controlType ? ` · ${c.controlType}` : ""}
                          {` (${c.x}, ${c.y})`}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
        <div className="caster-dialog-actions">
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={busy}
            onClick={onClose}
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
