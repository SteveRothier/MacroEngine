import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ChevronDown,
  ClipboardCopy,
  Download,
  Filter,
  MoreHorizontal,
  PanelBottomClose,
  PanelBottomOpen,
  Pause,
  Pin,
  Play,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import {
  DropdownMenu,
  EmptyState,
  Tooltip,
  useToast,
} from "../ui/shell";
import type { DropdownEntry, StatusBarState } from "../ui/shell";
import { useT } from "../i18n";
import type { JournalLine } from "./useEngineLog";

/** Public preferred filter (editor focus) — kept for MainApp compat. */
export type JournalPreferredFilter =
  | "all"
  | "macro"
  | "clicker"
    | "system"
  | "errors";

type SeverityFilter = "all" | "errors";
type KindFilter = "any" | "macro" | "clicker" | "system";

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

function matchesKind(line: JournalLine, kind: KindFilter): boolean {
  if (kind === "any") return true;
  const text = line.text;
  const isMacro = /\bmacros?\b|Macro\s*[«"]/i.test(text);
  const isClicker = /\bclickers?\b|Clicker\s*[«"]/i.test(text);
  if (kind === "macro") return isMacro;
  if (kind === "clicker") return isClicker;
  return !isMacro && !isClicker;
}

function matchesSeverity(line: JournalLine, severity: SeverityFilter): boolean {
  if (severity === "all") return true;
  return line.level === "error" || line.level === "warn";
}

function applyPreferred(
  preferred: JournalPreferredFilter | undefined,
): { severity: SeverityFilter; kind: KindFilter } {
  if (!preferred || preferred === "all") {
    return { severity: "all", kind: "any" };
  }
  if (preferred === "errors") {
    return { severity: "errors", kind: "any" };
  }
  return { severity: "all", kind: preferred };
}

function levelDotClass(level: JournalLine["level"]): string {
  if (level === "error") return "is-error";
  if (level === "warn") return "is-warn";
  if (level === "debug") return "is-debug";
  return "is-info";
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
}: Props) {
  const t = useT();
  const toast = useToast();
  const initial = applyPreferred(preferredFilter);
  const [severity, setSeverity] = useState<SeverityFilter>(initial.severity);
  const [kind, setKind] = useState<KindFilter>(initial.kind);
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const [height, setHeight] = useState(readJournalH);
  const bodyRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(follow);
  followRef.current = follow;
  const heightRef = useRef(height);
  heightRef.current = height;
  const dragRef = useRef<{ startY: number; startH: number } | null>(null);

  useEffect(() => {
    if (!preferredFilter) return;
    const next = applyPreferred(preferredFilter);
    setSeverity(next.severity);
    setKind(next.kind);
  }, [preferredFilter]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onOpenChange(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open || !follow) return;
    const el = bodyRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines, open, follow, severity, kind, query]);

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

  const kindLabels: Record<KindFilter, string> = {
    any: t("runs.filterAll"),
    macro: t("runs.filterMacros"),
    clicker: t("runs.filterClicker"),
    system: t("runs.filterSystem"),
  };

  const q = query.trim().toLowerCase();
  const filtered = lines.filter((l) => {
    if (!matchesSeverity(l, severity)) return false;
    if (!matchesKind(l, kind)) return false;
    if (!q) return true;
    return l.text.toLowerCase().includes(q);
  });
  const text = filtered.map((l) => l.text).join("\n");

  const errorCount = lines.reduce(
    (n, l) => (l.level === "error" || l.level === "warn" ? n + 1 : n),
    0,
  );

  const copyFiltered = () => {
    void navigator.clipboard.writeText(text).then(
      () => toast.success(t("runs.exportOk")),
      () => {
        /* ignore */
      },
    );
  };

  const saveFiltered = () => {
    void (async () => {
      try {
        const filePath = await save({
          defaultPath: "caster-journal.txt",
          filters: [{ name: "Text", extensions: ["txt"] }],
        });
        if (!filePath) return;
        await invoke("write_text_file", { path: filePath, contents: text });
        toast.success(t("runs.exportFileOk"));
      } catch {
        toast.error(t("runs.exportFileFail"));
      }
    })();
  };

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

  const kindMenuItems: DropdownEntry[] = (
    ["any", "macro", "clicker", "system"] as KindFilter[]
  ).map((k) => ({
    id: k,
    label: kind === k ? `✓ ${kindLabels[k]}` : kindLabels[k],
    onSelect: () => setKind(k),
  }));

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
        open ? "is-open" : "is-collapsed",
      ]
        .filter(Boolean)
        .join(" ")}
      role="region"
      aria-label={t("runs.aria")}
      style={
        open
          ? { ["--caster-journal-h" as string]: `${height}px` }
          : undefined
      }
    >
      {open ? (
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
            <div className="caster-journal-toolbar">
              <div
                className="caster-segmented caster-journal-severity"
                role="group"
                aria-label={t("runs.filterAria")}
              >
                <button
                  type="button"
                  className={[
                    "caster-segmented-btn",
                    severity === "all" ? "active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => setSeverity("all")}
                >
                  {t("runs.filterAll")}
                </button>
                <button
                  type="button"
                  className={[
                    "caster-segmented-btn",
                    "caster-journal-filter--errors",
                    severity === "errors" ? "active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => setSeverity("errors")}
                >
                  {t("runs.filterErrorsShort")}
                </button>
              </div>
              <DropdownMenu
                label={t("runs.filterKindAria")}
                ariaLabel={t("runs.filterKindAria")}
                align="start"
                triggerClassName={[
                  "caster-titlebar-btn",
                  "caster-titlebar-icon-btn",
                  "caster-journal-kind-btn",
                  kind !== "any" ? "active" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                items={kindMenuItems}
              >
                <Filter size={13} aria-hidden />
              </DropdownMenu>
              {kind !== "any" ? (
                <span className="caster-journal-kind-label">
                  {kindLabels[kind]}
                </span>
              ) : null}
              <input
                type="search"
                className="caster-search-inline caster-journal-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("runs.searchPlaceholder")}
                aria-label={t("runs.searchAria")}
              />
              <span className="caster-journal-toolbar-spacer" />
              <Tooltip content={t("runs.followTitle")}>
                <button
                  type="button"
                  className={[
                    "caster-titlebar-btn",
                    "caster-titlebar-icon-btn",
                    follow ? "active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  aria-label={t("runs.follow")}
                  aria-pressed={follow}
                  onClick={() => setFollow((v) => !v)}
                >
                  <Pin size={13} aria-hidden />
                </button>
              </Tooltip>
              <DropdownMenu
                label={t("runs.moreActions")}
                ariaLabel={t("runs.moreActions")}
                align="end"
                triggerClassName="caster-titlebar-btn caster-titlebar-icon-btn"
                items={[
                  {
                    id: "copy",
                    label: t("runs.export"),
                    icon: <ClipboardCopy size={14} aria-hidden />,
                    disabled: filtered.length === 0,
                    onSelect: copyFiltered,
                  },
                  {
                    id: "export",
                    label: t("runs.exportFile"),
                    icon: <Download size={14} aria-hidden />,
                    disabled: filtered.length === 0,
                    onSelect: saveFiltered,
                  },
                  { id: "sep-clear", label: "", separator: true },
                  {
                    id: "clear",
                    label: t("runs.clear"),
                    icon: <Trash2 size={14} aria-hidden />,
                    danger: true,
                    onSelect: onClear,
                  },
                ]}
              >
                <MoreHorizontal size={13} aria-hidden />
              </DropdownMenu>
            </div>
            <div
              className="caster-journal-body"
              ref={bodyRef}
              onScroll={() => {
                const el = bodyRef.current;
                if (!el) return;
                const atBottom =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                if (!atBottom && followRef.current) setFollow(false);
                else if (atBottom && !followRef.current) setFollow(true);
              }}
            >
              {filtered.length === 0 ? (
                <div className="caster-journal-empty">
                  {lines.length === 0 ? (
                    <EmptyState
                      title={t("runs.emptyTitle")}
                      lead={t("runs.emptyLead")}
                      actions={
                        emptyCta ? (
                          <button
                            type="button"
                            className="caster-btn caster-btn-ghost"
                            onClick={emptyCta.onClick}
                          >
                            {emptyCta.label}
                          </button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <EmptyState
                      title={t("runs.emptyFilteredTitle")}
                      lead={t("runs.emptyFilteredLead")}
                      actions={
                        <button
                          type="button"
                          className="caster-btn caster-btn-ghost"
                          onClick={() => {
                            setSeverity("all");
                            setKind("any");
                            setQuery("");
                          }}
                        >
                          {t("runs.clearFilters")}
                        </button>
                      }
                    />
                  )}
                </div>
              ) : (
                filtered.map((line, i) => (
                  <div
                    key={`${i}-${line.level}-${line.text.slice(0, 24)}`}
                    className={[
                      "caster-journal-line",
                      `caster-journal-line--${line.level}`,
                      highlightNeedle &&
                      line.text
                        .toLowerCase()
                        .includes(highlightNeedle.toLowerCase())
                        ? "is-highlight"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    <span
                      className={`caster-journal-level-dot ${levelDotClass(line.level)}`}
                      aria-hidden
                    />
                    <span className="caster-journal-line-text">{line.text}</span>
                  </div>
                ))
              )}
            </div>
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
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
        >
          <ChevronDown
            size={14}
            aria-hidden
            className={[
              "caster-journal-footer-chevron",
              open ? "is-open" : "",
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
              setSeverity("errors");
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
      </div>
    </div>
  );
}
