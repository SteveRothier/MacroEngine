import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ChevronDown,
  PanelBottomClose,
  PanelBottomOpen,
  Pause,
  Play,
  TriangleAlert,
} from "lucide-react";
import { Tooltip } from "../ui/shell";
import type { StatusBarState } from "../ui/shell";
import { useT } from "../i18n";
import type { JournalLine } from "./useEngineLog";
import {
  JournalLogView,
  type JournalPreferredFilter,
} from "./JournalLogView";

export type { JournalPreferredFilter };

type Props = {
  lines: JournalLine[];
  onClear: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  emptyCta?: { label: string; onClick: () => void };
  statusState?: StatusBarState;
  hotkeyHint?: string | null;
  timerLabel?: string | null;
  message?: string | null;
  preferredFilter?: JournalPreferredFilter;
  highlightNeedle?: string | null;
  /** When true, only the status footer is shown (journal lives in editor panel). */
  panelSuppressed?: boolean;
};

const JOURNAL_H_KEY = "caster-journal-h";
const JOURNAL_H_DEFAULT = 200;
const JOURNAL_H_MIN = 120;

function journalHMax(): number {
  if (typeof window === "undefined") return 320;
  return Math.max(JOURNAL_H_MIN + 40, Math.round(window.innerHeight * 0.4));
}

function clampJournalH(h: number): number {
  return Math.max(JOURNAL_H_MIN, Math.min(journalHMax(), Math.round(h)));
}

function readJournalH(): number {
  try {
    const n = Number(localStorage.getItem(JOURNAL_H_KEY));
    if (Number.isFinite(n)) return clampJournalH(n);
  } catch {
    /* ignore */
  }
  return JOURNAL_H_DEFAULT;
}

export function RunJournalDock({
  lines,
  onClear,
  open,
  onOpenChange,
  emptyCta,
  statusState = "idle",
  hotkeyHint,
  timerLabel,
  message,
  preferredFilter,
  highlightNeedle,
  panelSuppressed = false,
}: Props) {
  const t = useT();
  const [height, setHeight] = useState(readJournalH);
  const heightRef = useRef(height);
  heightRef.current = height;
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);

  const panelOpen = open && !panelSuppressed;

  useEffect(() => {
    if (!panelOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onOpenChange(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [panelOpen, onOpenChange]);

  const onResizePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragRef.current = { startY: e.clientY, startH: heightRef.current };
    },
    [],
  );

  const onResizePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag) return;
      const next = clampJournalH(drag.startH + (drag.startY - e.clientY));
      heightRef.current = next;
      setHeight(next);
    },
    [],
  );

  const onResizePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!dragRef.current) return;
      dragRef.current = null;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      try {
        localStorage.setItem(JOURNAL_H_KEY, String(heightRef.current));
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const errorCount = lines.reduce(
    (n, l) => (l.level === "error" || l.level === "warn" ? n + 1 : n),
    0,
  );

  const statusAria =
    statusState === "running"
      ? t("shell.exec.running")
      : statusState === "paused"
        ? t("shell.exec.paused")
        : statusState === "error"
          ? t("shell.errorTitle")
          : t("shell.exec.ready");

  const dotClass =
    statusState === "running"
      ? "is-running"
      : statusState === "paused"
        ? "is-paused"
        : statusState === "error"
          ? "is-error"
          : "is-ready";

  const runLabel =
    message?.trim() ||
    (statusState === "running"
      ? t("shell.exec.running")
      : statusState === "paused"
        ? t("shell.exec.paused")
        : statusState === "error"
          ? t("shell.errorTitle")
          : t("shell.exec.ready"));

  return (
    <div
      className={[
        "caster-journal-dock",
        panelOpen ? "is-open" : "is-collapsed",
        panelSuppressed ? "is-suppressed" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="region"
      aria-label={t("runs.aria")}
      style={
        panelOpen
          ? { ["--caster-journal-h" as string]: `${height}px` }
          : undefined
      }
    >
      {panelOpen ? (
        <>
          <div
            className="caster-journal-splitter"
            role="separator"
            aria-orientation="horizontal"
            aria-valuemin={JOURNAL_H_MIN}
            aria-valuemax={journalHMax()}
            aria-valuenow={height}
            onPointerDown={onResizePointerDown}
            onPointerMove={onResizePointerMove}
            onPointerUp={onResizePointerUp}
            onPointerCancel={onResizePointerUp}
          />
          <div className="caster-journal-panel">
            <JournalLogView
              lines={lines}
              onClear={onClear}
              emptyCta={emptyCta}
              preferredFilter={preferredFilter}
              highlightNeedle={highlightNeedle}
            />
          </div>
        </>
      ) : null}

      <div
        className="caster-journal-footer"
        role="status"
        aria-live="polite"
        aria-label={statusAria}
      >
        <button
          type="button"
          className="caster-journal-footer-toggle"
          aria-expanded={panelOpen}
          onClick={() => {
            if (panelSuppressed) return;
            onOpenChange(!open);
          }}
          disabled={panelSuppressed}
        >
          <ChevronDown
            size={14}
            aria-hidden
            className={[
              "caster-journal-footer-chevron",
              panelOpen ? "is-open" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          />
          <span
            className={`caster-status-bar-dot ${dotClass}`}
            aria-hidden
          />
          {statusState === "running" ? (
            <Play
              className={`caster-status-bar-icon ${dotClass}`}
              size={12}
              aria-hidden
            />
          ) : statusState === "paused" ? (
            <Pause
              className={`caster-status-bar-icon ${dotClass}`}
              size={12}
              aria-hidden
            />
          ) : statusState === "error" ? (
            <TriangleAlert
              className={`caster-status-bar-icon ${dotClass}`}
              size={12}
              aria-hidden
            />
          ) : null}
          <span className="caster-journal-footer-run">{runLabel}</span>
        </button>
        <span className="caster-status-bar-spacer" />
        {errorCount > 0 ? (
          <button
            type="button"
            className="caster-journal-footer-errors"
            title={t("runs.errorCountTitle", { n: errorCount })}
            onClick={() => {
              if (panelSuppressed) return;
              if (!open) onOpenChange(true);
            }}
          >
            {t("runs.errorCount", { n: errorCount })}
          </button>
        ) : null}
        {hotkeyHint ? (
          <span className="caster-status-bar-meta">{hotkeyHint}</span>
        ) : null}
        {timerLabel ? (
          <span className="caster-status-bar-timer">{timerLabel}</span>
        ) : null}
        {!panelSuppressed ? (
          <Tooltip content={open ? t("runs.close") : t("runs.openPanel")}>
            <button
              type="button"
              className="caster-titlebar-btn caster-titlebar-icon-btn caster-journal-footer-panel-btn"
              aria-label={open ? t("runs.close") : t("runs.openPanel")}
              onClick={() => onOpenChange(!open)}
            >
              {open ? (
                <PanelBottomClose size={13} aria-hidden />
              ) : (
                <PanelBottomOpen size={13} aria-hidden />
              )}
            </button>
          </Tooltip>
        ) : null}
      </div>
    </div>
  );
}
