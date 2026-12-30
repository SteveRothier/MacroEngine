import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ArrowDownToLine,
  Bug,
  ClipboardCopy,
  Download,
  Filter,
  MoreHorizontal,
  Search,
  Trash2,
} from "lucide-react";
import { DropdownMenu, Tooltip, useToast } from "../ui/shell";
import type { DropdownEntry } from "../ui/shell";
import { useT } from "../i18n";
import type { JournalLine } from "./useEngineLog";
import {
  journalLineIsClicker,
  journalLineIsMacro,
  journalLineMatches,
} from "./journalParse";
import { JournalLogLine } from "./JournalLogLine";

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
  emptyCta?: { label: string; onClick: () => void };
  preferredFilter?: JournalPreferredFilter;
  highlightNeedle?: string | null;
  highlightNeedles?: string[];
  /** Compact mode for embedding under editor tabs. */
  embedded?: boolean;
};

function matchesKind(line: JournalLine, kind: KindFilter): boolean {
  if (kind === "any") return true;
  const isMacro = journalLineIsMacro(line.text);
  const isClicker = journalLineIsClicker(line.text);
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

function nearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 28;
}

/** Shared journal filters + dense log list (dock + éditeur bas). */
export function JournalLogView({
  lines,
  onClear,
  emptyCta,
  preferredFilter,
  highlightNeedles,
  embedded = false,
}: Props) {
  const needles = (highlightNeedles ?? [])
    .map((n) => n.trim())
    .filter(Boolean);
  const t = useT();
  const toast = useToast();
  const initial = applyPreferred(preferredFilter);
  const [severity, setSeverity] = useState<SeverityFilter>(initial.severity);
  const [kind, setKind] = useState<KindFilter>(initial.kind);
  const [query, setQuery] = useState("");
  const [showDebug, setShowDebug] = useState(false);
  const [follow, setFollow] = useState(true);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!preferredFilter) return;
    const next = applyPreferred(preferredFilter);
    setSeverity(next.severity);
    setKind(next.kind);
  }, [preferredFilter]);

  const filtered = useMemo(() => {
    return lines.filter((l) => {
      if (!showDebug && l.level === "debug" && severity === "all") return false;
      if (!matchesSeverity(l, severity)) return false;
      if (!matchesKind(l, kind)) return false;
      return journalLineMatches(l.text, query);
    });
  }, [lines, showDebug, severity, kind, query]);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !follow) return;
    const stick = () => {
      el.scrollTop = el.scrollHeight;
    };
    stick();
    const observer = new ResizeObserver(stick);
    observer.observe(el);
    return () => observer.disconnect();
  }, [filtered, follow]);

  const kindLabels: Record<KindFilter, string> = {
    any: t("runs.filterAll"),
    macro: t("runs.filterMacros"),
    clicker: t("runs.filterClicker"),
    system: t("runs.filterSystem"),
  };

  const text = filtered.map((l) => l.text).join("\n");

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

  const kindMenuItems: DropdownEntry[] = (
    ["any", "macro", "clicker", "system"] as KindFilter[]
  ).map((k) => ({
    id: k,
    label: kind === k ? `✓ ${kindLabels[k]}` : kindLabels[k],
    onSelect: () => setKind(k),
  }));

  const moreItems: DropdownEntry[] = [
    {
      id: "kind",
      label: t("runs.filterKindAria"),
      submenu: (["any", "macro", "clicker", "system"] as KindFilter[]).map(
        (k) => ({
          id: k,
          label: kind === k ? `✓ ${kindLabels[k]}` : kindLabels[k],
          onSelect: () => setKind(k),
        }),
      ),
    },
    {
      id: "debug",
      label: showDebug ? `✓ ${t("runs.filterDebug")}` : t("runs.filterDebug"),
      onSelect: () => setShowDebug((v) => !v),
    },
    {
      id: "follow",
      label: follow ? `✓ ${t("runs.follow")}` : t("runs.follow"),
      onSelect: () => setFollow((v) => !v),
    },
    {
      id: "copy",
      label: t("runs.export"),
      disabled: filtered.length === 0,
      onSelect: copyFiltered,
    },
    {
      id: "save",
      label: t("runs.exportFile"),
      disabled: filtered.length === 0,
      onSelect: () => {
        void saveFiltered();
      },
    },
  ];

  return (
    <div
      className={[
        "caster-journal-log-view",
        embedded ? "is-embedded" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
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
        {embedded ? null : (
          <>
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
            <Tooltip content={t("runs.filterDebug")}>
              <button
                type="button"
                className={[
                  "caster-titlebar-btn",
                  "caster-titlebar-icon-btn",
                  showDebug ? "active" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-pressed={showDebug}
                aria-label={t("runs.filterDebug")}
                onClick={() => setShowDebug((v) => !v)}
              >
                <Bug size={13} aria-hidden />
              </button>
            </Tooltip>
          </>
        )}
        <div className="action-insert-search caster-journal-search">
          <label className="action-insert-search-field">
            <Search
              className="action-insert-search-icon"
              size={13}
              strokeWidth={1.5}
              aria-hidden
            />
            <input
              type="search"
              className="action-insert-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("runs.searchPlaceholder")}
              aria-label={t("runs.searchAria")}
            />
          </label>
        </div>
        <span className="caster-journal-count" aria-live="polite">
          {t("runs.lineCount", { shown: filtered.length, total: lines.length })}
        </span>
        <span className="caster-journal-toolbar-spacer" />
        {embedded ? (
          <DropdownMenu
            label={t("runs.moreActions")}
            ariaLabel={t("runs.moreActions")}
            align="end"
            triggerClassName="caster-titlebar-btn caster-titlebar-icon-btn"
            items={moreItems}
          >
            <MoreHorizontal size={13} aria-hidden />
          </DropdownMenu>
        ) : (
          <>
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
                aria-pressed={follow}
                aria-label={t("runs.follow")}
                onClick={() => setFollow((v) => !v)}
              >
                <ArrowDownToLine size={13} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip content={t("runs.export")}>
              <button
                type="button"
                className="caster-titlebar-btn caster-titlebar-icon-btn"
                aria-label={t("runs.export")}
                disabled={filtered.length === 0}
                onClick={copyFiltered}
              >
                <ClipboardCopy size={13} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip content={t("runs.exportFile")}>
              <button
                type="button"
                className="caster-titlebar-btn caster-titlebar-icon-btn"
                aria-label={t("runs.exportFile")}
                disabled={filtered.length === 0}
                onClick={saveFiltered}
              >
                <Download size={13} aria-hidden />
              </button>
            </Tooltip>
          </>
        )}
        <Tooltip content={t("runs.clear")}>
          <button
            type="button"
            className="caster-titlebar-btn caster-titlebar-icon-btn caster-titlebar-icon-btn-danger"
            aria-label={t("runs.clear")}
            onClick={onClear}
          >
            <Trash2 size={13} aria-hidden />
          </button>
        </Tooltip>
      </div>
      <div
        className="caster-journal-body"
        ref={bodyRef}
        role="log"
        onScroll={() => {
          const el = bodyRef.current;
          if (!el) return;
          setFollow(nearBottom(el));
        }}
      >
        {filtered.length === 0 ? (
          <div className="caster-journal-empty">
            <p className="caster-journal-empty-title">
              {lines.length === 0
                ? t("runs.emptyTitle")
                : t("runs.emptyFilteredTitle")}
            </p>
            <p>
              {lines.length === 0 ? (
                <>
                  {t("runs.emptyLead")}
                  {emptyCta ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="caster-journal-empty-link"
                        onClick={emptyCta.onClick}
                      >
                        {emptyCta.label}
                      </button>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  {t("runs.emptyFilteredLead")}{" "}
                  <button
                    type="button"
                    className="caster-journal-empty-link"
                    onClick={() => {
                      setSeverity("all");
                      setKind("any");
                      setQuery("");
                      setShowDebug(true);
                    }}
                  >
                    {t("runs.clearFilters")}
                  </button>
                </>
              )}
            </p>
          </div>
        ) : (
          filtered.map((line, i) => (
            <JournalLogLine
              key={`${i}-${line.level}-${line.text.slice(0, 24)}`}
              line={line}
              query={query}
              highlighted={needles.some((n) => line.text.includes(n))}
            />
          ))
        )}
      </div>
    </div>
  );
}
