import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ClipboardCopy,
  Download,
  Filter,
  MoreHorizontal,
  Pin,
  Trash2,
} from "lucide-react";
import { DropdownMenu, EmptyState, Tooltip, useToast } from "../ui/shell";
import type { DropdownEntry } from "../ui/shell";
import { useT } from "../i18n";
import type { JournalLine } from "./useEngineLog";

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
  /** Compact mode for embedding under editor tabs. */
  embedded?: boolean;
};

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

/** Shared journal filters + dense log list (dock + éditeur bas). */
export function JournalLogView({
  lines,
  onClear,
  emptyCta,
  preferredFilter,
  highlightNeedle,
  embedded = false,
}: Props) {
  const t = useT();
  const toast = useToast();
  const initial = applyPreferred(preferredFilter);
  const [severity, setSeverity] = useState<SeverityFilter>(initial.severity);
  const [kind, setKind] = useState<KindFilter>(initial.kind);
  const [query, setQuery] = useState("");
  const [follow, setFollow] = useState(true);
  const bodyRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(follow);
  followRef.current = follow;

  useEffect(() => {
    if (!preferredFilter) return;
    const next = applyPreferred(preferredFilter);
    setSeverity(next.severity);
    setKind(next.kind);
  }, [preferredFilter]);

  useEffect(() => {
    if (!follow) return;
    const el = bodyRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines, follow, severity, kind, query]);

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
          <span className="caster-journal-kind-label">{kindLabels[kind]}</span>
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
  );
}
