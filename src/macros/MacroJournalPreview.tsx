import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useT } from "../i18n";
import { EmptyState } from "../ui/shell";
import type { JournalLine } from "../runs/useEngineLog";

type Props = {
  onOpenJournal?: () => void;
};

/** Lightweight journal snapshot for the Macro editor Journal tab. */
export function MacroJournalPreview({ onOpenJournal }: Props) {
  const t = useT();
  const [lines, setLines] = useState<JournalLine[]>([]);

  useEffect(() => {
    let cancelled = false;
    void invoke<{ text: string; level: string }[]>("load_journal_log_cmd")
      .then((rows) => {
        if (cancelled) return;
        const mapped = rows.slice(-12).map((r) => ({
          text: r.text,
          level: (["debug", "info", "warn", "error"].includes(r.level)
            ? r.level
            : "info") as JournalLine["level"],
        }));
        setLines(mapped);
      })
      .catch(() => {
        if (!cancelled) setLines([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const errors = lines.filter((l) => l.level === "error" || l.level === "warn");

  return (
    <div className="caster-macro-journal-preview">
      <p className="caster-editor-pane-lead">{t("macros.editorTabs.journalLead")}</p>
      {lines.length === 0 ? (
        <EmptyState
          title={t("macros.editorTabs.journalErrors")}
          lead={t("macros.editorTabs.journalLead")}
        />
      ) : (
        <ul className="caster-macro-journal-preview-list" aria-label={t("macros.editorTabs.journal")}>
          {(errors.length > 0 ? errors : lines).slice(-8).map((line, i) => (
            <li
              key={`${i}-${line.text.slice(0, 24)}`}
              className={`caster-macro-journal-preview-line is-${line.level}`}
            >
              {line.text}
            </li>
          ))}
        </ul>
      )}
      {onOpenJournal ? (
        <button
          type="button"
          className="caster-btn caster-btn-primary"
          onClick={onOpenJournal}
        >
          {t("macros.editorTabs.journalOpen")}
        </button>
      ) : null}
    </div>
  );
}
