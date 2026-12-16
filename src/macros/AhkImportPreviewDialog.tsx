import { createPortal } from "react-dom";
import { useT } from "../i18n";

export type AhkImportWarning = {
  line: number;
  message: string;
  severity: string;
};

export type AhkImportPreview = {
  actionCount: number;
  warnings: AhkImportWarning[];
  name: string;
};

type Props = {
  open: boolean;
  preview: AhkImportPreview | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function AhkImportPreviewDialog({
  open,
  preview,
  busy,
  onCancel,
  onConfirm,
}: Props) {
  const t = useT();
  if (!open || !preview) return null;

  return createPortal(
    <div
      className="caster-dialog-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="caster-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ahk-import-title"
        style={{ width: "min(480px, 94vw)", maxHeight: "85vh" }}
      >
        <h2 id="ahk-import-title" className="caster-dialog-title">
          {t("macros.toast.ahkImportTitle")}
        </h2>
        <div className="caster-dialog-body caster-dialog-body--stack">
          <p>
            {t("macros.toast.ahkImportSummary", {
              name: preview.name,
              n: preview.actionCount,
              w: preview.warnings.length,
            })}
          </p>
          {preview.warnings.length > 0 ? (
            <ul
              style={{
                margin: 0,
                paddingLeft: 16,
                maxHeight: "36vh",
                overflow: "auto",
                fontSize: 12,
              }}
            >
              {preview.warnings.map((w, i) => (
                <li key={`${w.line}-${i}`}>
                  L{w.line} [{w.severity}] — {w.message}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ opacity: 0.8 }}>{t("macros.toast.ahkImportClean")}</p>
          )}
        </div>
        <div className="caster-dialog-actions">
          <button
            type="button"
            className="caster-btn caster-btn-primary"
            disabled={busy || preview.actionCount === 0}
            onClick={onConfirm}
          >
            {t("macros.toast.ahkImportConfirm")}
          </button>
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={busy}
            onClick={onCancel}
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
