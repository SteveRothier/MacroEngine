import { useEffect } from "react";
import { useT } from "../../i18n";

export type ShortcutCheatRow = {
  keys: string[];
  labelKey:
    | "settings.application.shortcutPalette"
    | "settings.application.shortcutUndo"
    | "settings.application.shortcutDelete"
    | "settings.application.shortcutGrid"
    | "settings.application.shortcutCheat"
    | "settings.application.shortcutCloseTab"
    | "settings.application.shortcutNewMacro";
};

/** Shared editor + shell shortcuts (Settings + `?` overlay). */
export const EDITOR_SHORTCUT_ROWS: ShortcutCheatRow[] = [
  { keys: ["Ctrl", "K"], labelKey: "settings.application.shortcutPalette" },
  { keys: ["Ctrl", "Z"], labelKey: "settings.application.shortcutUndo" },
  { keys: ["Del"], labelKey: "settings.application.shortcutDelete" },
  { keys: ["↑", "↓"], labelKey: "settings.application.shortcutGrid" },
  { keys: ["Ctrl", "W"], labelKey: "settings.application.shortcutCloseTab" },
  { keys: ["Ctrl", "T"], labelKey: "settings.application.shortcutNewMacro" },
  { keys: ["?"], labelKey: "settings.application.shortcutCheat" },
];

type Props = {
  open: boolean;
  onClose: () => void;
};

function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return (
    t.tagName === "INPUT" ||
    t.tagName === "TEXTAREA" ||
    t.tagName === "SELECT" ||
    t.isContentEditable
  );
}

export function useShortcutsCheatHotkey(onOpen: () => void) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "?" && !(e.key === "/" && e.shiftKey)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      onOpen();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);
}

export function ShortcutsCheatSheet({ open, onClose }: Props) {
  const t = useT();

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="caster-shortcuts-cheat-root"
      role="dialog"
      aria-modal="true"
      aria-labelledby="caster-shortcuts-cheat-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="caster-shortcuts-cheat-card">
        <header className="caster-shortcuts-cheat-header">
          <h2 id="caster-shortcuts-cheat-title">
            {t("settings.application.shortcutsCheat")}
          </h2>
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            aria-label={t("common.close")}
            onClick={onClose}
          >
            Esc
          </button>
        </header>
        <ul className="caster-shortcuts-cheat-list">
          {EDITOR_SHORTCUT_ROWS.map((row) => (
            <li key={row.labelKey} className="caster-shortcuts-cheat-row">
              <span className="caster-shortcuts-cheat-keys">
                {row.keys.map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
              <span>{t(row.labelKey)}</span>
            </li>
          ))}
        </ul>
        <p className="caster-shortcuts-cheat-footer">
          {t("settings.application.shortcutsCheatOverlayHint")}
        </p>
      </div>
    </div>
  );
}
