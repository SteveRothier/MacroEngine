import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Minus, Plus, RefreshCw } from "lucide-react";
import { useT } from "../i18n";

type RegionPreview = {
  pngBase64: string;
  originX: number;
  originY: number;
  width: number;
  height: number;
};

/** Capture size around the point — smaller = more zoomed in. */
const ZOOM_LEVELS = [
  { w: 120, h: 80 },
  { w: 200, h: 120 },
  { w: 320, h: 180 },
  { w: 480, h: 270 },
] as const;

const ZOOM_STORAGE_KEY = "caster.actionPreviewZoom";

type Props = {
  x: number;
  y: number;
  /** Larger frame (legacy); zoom still applies to capture size. */
  large?: boolean;
};

function readStoredZoom(): number {
  try {
    const raw = sessionStorage.getItem(ZOOM_STORAGE_KEY);
    const n = raw == null ? 1 : Number(raw);
    if (Number.isFinite(n) && n >= 0 && n < ZOOM_LEVELS.length) return n;
  } catch {
    /* ignore */
  }
  return 1;
}

export function ActionPointPreview({ x, y, large }: Props) {
  const t = useT();
  const [zoom, setZoom] = useState(readStoredZoom);
  const [preview, setPreview] = useState<RegionPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  const level = ZOOM_LEVELS[zoom] ?? ZOOM_LEVELS[1];

  const persistZoom = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, next));
    setZoom(clamped);
    try {
      sessionStorage.setItem(ZOOM_STORAGE_KEY, String(clamped));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      void invoke<RegionPreview>("capture_screen_region_png", {
        x,
        y,
        width: level.w,
        height: level.h,
      })
        .then((next) => {
          if (cancelled) return;
          setPreview(next);
          setFailed(false);
        })
        .catch(() => {
          if (cancelled) return;
          setPreview(null);
          setFailed(true);
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [x, y, level.w, level.h, tick]);

  const markerLeft =
    preview && preview.width > 0
      ? ((x - preview.originX) / preview.width) * 100
      : 50;
  const markerTop =
    preview && preview.height > 0
      ? ((y - preview.originY) / preview.height) * 100
      : 50;

  return (
    <div
      className={[
        "action-detail-preview",
        large ? "is-large" : "",
        `is-zoom-${zoom}`,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="action-detail-preview-toolbar">
        <span className="action-detail-preview-toolbar-title">
          {t("macros.detailCard.preview")}
        </span>
        <span className="action-detail-preview-toolbar-coords">
          {x}, {y}
        </span>
        <div className="action-detail-preview-toolbar-actions">
          <button
            type="button"
            className="action-detail-preview-tool-btn"
            disabled={zoom <= 0 || busy}
            title={t("macros.detailCard.previewZoomIn")}
            aria-label={t("macros.detailCard.previewZoomIn")}
            onClick={() => persistZoom(zoom - 1)}
          >
            <Plus size={13} aria-hidden />
          </button>
          <button
            type="button"
            className="action-detail-preview-tool-btn"
            disabled={zoom >= ZOOM_LEVELS.length - 1 || busy}
            title={t("macros.detailCard.previewZoomOut")}
            aria-label={t("macros.detailCard.previewZoomOut")}
            onClick={() => persistZoom(zoom + 1)}
          >
            <Minus size={13} aria-hidden />
          </button>
          <button
            type="button"
            className="action-detail-preview-tool-btn"
            disabled={busy}
            title={t("macros.detailCard.previewRefresh")}
            aria-label={t("macros.detailCard.previewRefresh")}
            onClick={() => setTick((n) => n + 1)}
          >
            <RefreshCw
              size={12}
              aria-hidden
              className={busy ? "is-spinning" : undefined}
            />
          </button>
        </div>
      </div>
      <div className="action-detail-preview-frame">
        {preview ? (
          <img alt="" src={`data:image/png;base64,${preview.pngBase64}`} />
        ) : (
          <div className="action-detail-preview-empty">
            {failed
              ? t("macros.detailCard.previewUnavailable")
              : t("macros.detailCard.previewLoading")}
          </div>
        )}
        <span
          className="action-detail-preview-marker"
          style={{ left: `${markerLeft}%`, top: `${markerTop}%` }}
          aria-hidden
        />
      </div>
    </div>
  );
}
