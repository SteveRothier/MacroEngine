import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import {
  ClipboardCopy,
  Download,
  Filter,
  Search,
  Trash2,
} from "lucide-react";
import { DropdownMenu, Tooltip, useToast } from "../ui/shell";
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
  highlightNeedles?: string[];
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

/** Shared journal filters + dense log list (dock + éditeur bas). */
export function JournalLogView({
  lines,
  onClear,
  emptyCta,
  preferredFilter,
  highlightNeedle,
  highlightNeedles,
  embedded = false,
}: Props) {
  const needles = [
    ...(highlightNeedle ? [highlightNeedle] : []),
    ...(highlightNeedles ?? []),
  ]
    .map((n) => n.trim())
    .filter(Boolean);
  const t = useT();
  const toast = useToast();
  const initial = applyPreferred(preferredFilter);
  const [severity, setSeverity] = useState<SeverityFilter>(initial.severity);
  const [kind, setKind] = useState<KindFilter>(initial.kind);
  const [query, setQuery] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!preferredFilter) return;
    const next = applyPreferred(preferredFilter);
    setSeverity(next.severity);
    setKind(next.kind);
  }, [preferredFilter]);

  /* Toujours collé en bas — pas d’option de désactivation. */
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [lines, severity, kind, query]);

  const kindLabels: Record<KindFilter, string> = {
    any: t("runs.filterAll"),
    macro: t("runs.filterMacros"),
    clicker: t("runs.filterMacros"),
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
    ["any", "macro", "system"] as KindFilter[]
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
        <span className="caster-journal-toolbar-spacer" />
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
      <div className="caster-journal-body" ref={bodyRef} role="log">
        {filtered.length === 0 ? (
          <p className="caster-journal-empty">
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
                  }}
                >
                  {t("runs.clearFilters")}
                </button>
              </>
            )}
          </p>
        ) : (
          filtered.map((line, i) => (
            <div
              key={`${i}-${line.level}-${line.text.slice(0, 24)}`}
              className={[
                "caster-journal-line",
                `caster-journal-line--${line.level}`,
                needles.some((n) => line.text.includes(n))
                  ? "is-compare-diff"
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {line.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
