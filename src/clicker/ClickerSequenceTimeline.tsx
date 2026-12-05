import { useMemo } from "react";
import { useT } from "../i18n";
import type { ClickerEditor } from "./useClickerEditor";

type Props = {
  editor: ClickerEditor;
};

function cpsToPerSecond(e: ClickerEditor): number {
  let cps = Math.max(0.5, e.cps || 1);
  if (e.timingMode === "interval") {
    return 1000 / Math.max(1, e.intervalMs || 100);
  }
  if (e.rateUnit === "perMinute") cps /= 60;
  else if (e.rateUnit === "perHour") cps /= 3600;
  else if (e.rateUnit === "perDay") cps /= 86400;
  return cps;
}

export function ClickerSequenceTimeline({ editor: e }: Props) {
  const t = useT();
  const rate = cpsToPerSecond(e);

  const clips = useMemo(() => {
    return e.points.map((p, index) => {
      const clicks = Math.max(1, p.clicks ?? 1);
      const clickMs = (clicks / rate) * 1000;
      const pauseMs = Math.max(0, p.pauseAfterMs ?? 0);
      const total = Math.max(80, clickMs + pauseMs);
      return { index, clicks, pauseMs, total, x: p.x, y: p.y };
    });
  }, [e.points, rate]);

  const sum = clips.reduce((acc, c) => acc + c.total, 0) || 1;

  if (clips.length === 0) return null;

  return (
    <div
      className="caster-clicker-timeline"
      role="list"
      aria-label={t("clicker.editor.timelineAria")}
    >
      {clips.map((clip) => {
        const selected = e.selectedPointIndex === clip.index;
        const widthPct = Math.max(4, (clip.total / sum) * 100);
        return (
          <button
            key={clip.index}
            type="button"
            role="listitem"
            className={[
              "caster-clicker-timeline-clip",
              selected ? "is-selected" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            style={{ flexGrow: clip.total, flexBasis: `${widthPct}%` }}
            disabled={e.editDisabled}
            aria-pressed={selected}
            onClick={() => e.setSelectedPointIndex(clip.index)}
            title={`${clip.x}, ${clip.y}`}
          >
            <span className="caster-clicker-timeline-clip-idx">
              {clip.index + 1}
            </span>
            <span className="caster-clicker-timeline-clip-meta">
              {t("clicker.editor.timelineClicks", { n: clip.clicks })}
              {clip.pauseMs > 0
                ? ` · ${t("clicker.editor.timelinePause", { ms: clip.pauseMs })}`
                : ""}
            </span>
          </button>
        );
      })}
    </div>
  );
}
