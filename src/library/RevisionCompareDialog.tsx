import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale, useT } from "../i18n";
import type { AutomationKind } from "../automations/types";
import { diffLibraryJson, type DiffLine } from "./diffLibraryJson";
import {
  formatRevisionLabel,
  listItemRevisions,
  readItemCurrent,
  readItemRevision,
  restoreItemRevision,
  type ItemRevision,
} from "./revisionIo";

const CURRENT_ID = "__current__";

type Props = {
  open: boolean;
  kind: AutomationKind;
  itemId: string;
  itemName: string;
  /** Prefill left side (older) revision id. */
  initialLeftId?: string | null;
  onClose: () => void;
  onRestored: () => void;
  onError: (message: string) => void;
};

export function RevisionCompareDialog({
  open,
  kind,
  itemId,
  itemName,
  initialLeftId,
  onClose,
  onRestored,
  onError,
}: Props) {
  const t = useT();
  const { locale } = useLocale();
  const [revs, setRevs] = useState<ItemRevision[]>([]);
  const [leftId, setLeftId] = useState<string>(CURRENT_ID);
  const [rightId, setRightId] = useState<string>(CURRENT_ID);
  const [lines, setLines] = useState<DiffLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const list = await listItemRevisions(kind, itemId);
        if (cancelled) return;
        setRevs(list);
        const left =
          initialLeftId && list.some((r) => r.id === initialLeftId)
            ? initialLeftId
            : list[0]?.id ?? CURRENT_ID;
        setLeftId(left);
        setRightId(CURRENT_ID);
      } catch {
        if (!cancelled) onError(t("automations.menu.row.historyCompareFail"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, kind, itemId, initialLeftId, onError, t]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const leftJson =
          leftId === CURRENT_ID
            ? await readItemCurrent(kind, itemId)
            : await readItemRevision(kind, itemId, leftId);
        const rightJson =
          rightId === CURRENT_ID
            ? await readItemCurrent(kind, itemId)
            : await readItemRevision(kind, itemId, rightId);
        if (cancelled) return;
        setLines(diffLibraryJson(leftJson, rightJson, kind));
      } catch {
        if (!cancelled) {
          setLines([]);
          onError(t("automations.menu.row.historyCompareFail"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, kind, itemId, leftId, rightId, onError, t]);

  const options = useMemo(() => {
    const cur = {
      id: CURRENT_ID,
      label: t("automations.menu.row.historyCurrent"),
    };
    return [
      cur,
      ...revs.map((r) => ({
        id: r.id,
        label: formatRevisionLabel(r.savedAt, locale),
      })),
    ];
  }, [revs, locale, t]);

  const canRestoreLeft = leftId !== CURRENT_ID;

  async function onRestore() {
    if (!canRestoreLeft || busy) return;
    setBusy(true);
    try {
      await restoreItemRevision(kind, itemId, leftId);
      onRestored();
      onClose();
    } catch {
      onError(t("automations.menu.row.historyRestoreFail"));
    } finally {
      setBusy(false);
    }
  }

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
        aria-labelledby="rev-compare-title"
        style={{ width: "min(560px, 94vw)", maxHeight: "85vh" }}
      >
        <h2 id="rev-compare-title" className="caster-dialog-title">
          {t("automations.menu.row.historyCompareTitle", { name: itemName })}
        </h2>
        <div className="caster-dialog-body caster-dialog-body--stack">
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
            }}
          >
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              <span>{t("automations.menu.row.historyCompareLeft")}</span>
              <select
                className="caster-dialog-input"
                value={leftId}
                disabled={loading || busy}
                onChange={(e) => setLeftId(e.target.value)}
              >
                {options.map((o) => (
                  <option key={`l-${o.id}`} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
              <span>{t("automations.menu.row.historyCompareRight")}</span>
              <select
                className="caster-dialog-input"
                value={rightId}
                disabled={loading || busy}
                onChange={(e) => setRightId(e.target.value)}
              >
                {options.map((o) => (
                  <option key={`r-${o.id}`} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div
            style={{
              marginTop: 8,
              maxHeight: "42vh",
              overflow: "auto",
              border: "1px solid var(--caster-border, #333)",
              borderRadius: 6,
              padding: 8,
              fontSize: 12,
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
            }}
          >
            {loading ? (
              <p>{t("automations.menu.row.historyCompareLoading")}</p>
            ) : lines.length === 0 ? (
              <p>{t("automations.menu.row.historyCompareEmpty")}</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {lines.map((line, i) => (
                  <li key={`${line.path}-${i}`} style={{ marginBottom: 6 }}>
                    <strong data-kind={line.kind}>
                      {line.kind === "added"
                        ? "+"
                        : line.kind === "removed"
                          ? "−"
                          : "~"}{" "}
                      {line.path}
                    </strong>
                    {line.before != null || line.after != null ? (
                      <div style={{ opacity: 0.85, marginTop: 2 }}>
                        {line.before != null ? (
                          <div>− {line.before}</div>
                        ) : null}
                        {line.after != null ? <div>+ {line.after}</div> : null}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="caster-dialog-actions">
          {canRestoreLeft ? (
            <button
              type="button"
              className="caster-btn caster-btn-danger"
              disabled={busy || loading}
              onClick={() => void onRestore()}
            >
              {t("automations.menu.row.historyRestoreConfirm")}
            </button>
          ) : null}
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
