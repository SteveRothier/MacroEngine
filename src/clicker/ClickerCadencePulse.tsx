import { useEffect, useState } from "react";
import { useT } from "../i18n";
import type { ClickerEditor } from "./useClickerEditor";

type Props = {
  editor: ClickerEditor;
};

function intervalFromEditor(e: ClickerEditor): number {
  if (e.timingMode === "interval") {
    return Math.max(40, Math.min(2000, e.intervalMs || 100));
  }
  let cps = Math.max(0.5, e.cps || 1);
  if (e.rateUnit === "perMinute") cps /= 60;
  else if (e.rateUnit === "perHour") cps /= 3600;
  else if (e.rateUnit === "perDay") cps /= 86400;
  return Math.max(40, Math.min(2000, 1000 / cps));
}

/** Visual metronome — no mouse injection. */
export function ClickerCadencePulse({ editor: e }: Props) {
  const t = useT();
  const [beat, setBeat] = useState(0);
  const baseMs = intervalFromEditor(e);
  const jitter = e.randomEnabled ? Math.max(0, Math.min(95, e.randomPct)) / 100 : 0;
  const duty =
    e.dutyMode === "holdPct"
      ? Math.max(5, Math.min(95, e.duty ?? 50)) / 100
      : 0.18;

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const tick = () => {
      if (cancelled) return;
      setBeat((n) => n + 1);
      const factor = jitter > 0 ? 1 + (Math.random() * 2 - 1) * jitter : 1;
      const delay = Math.max(40, baseMs * factor);
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, baseMs);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [baseMs, jitter]);

  return (
    <div
      className="caster-clicker-cadence-pulse"
      role="status"
      aria-label={t("clicker.editor.pulseAria")}
    >
      <span className="caster-clicker-cadence-pulse-label">
        {t("clicker.editor.pulseLabel")}
      </span>
      <span className="caster-clicker-cadence-pulse-value">
        {e.cadenceDisplay}
      </span>
      <span
        key={beat}
        className="caster-clicker-cadence-pulse-dot"
        style={{ animationDuration: `${Math.max(80, baseMs * duty)}ms` }}
      />
      <span
        className="caster-clicker-cadence-pulse-track"
        aria-hidden
      >
        <span
          key={`bar-${beat}`}
          className="caster-clicker-cadence-pulse-bar"
          style={{ animationDuration: `${baseMs}ms` }}
        />
      </span>
    </div>
  );
}
