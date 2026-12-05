import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../i18n";
import { makeAction } from "../../macros/actionFactory";
import type { MacroAction } from "../../macros/types";
import { actionTitle } from "../../macros/actionLabels";

export type CommandPaletteItem = {
  id: string;
  label: string;
  hint?: string;
  group?: string;
  onSelect: () => void;
};

type Props = {
  open: boolean;
  onClose: () => void;
  items?: CommandPaletteItem[];
  /** When set, palette can insert actions via this callback. */
  onInsertAction?: (action: MacroAction) => void;
};

const QUICK_KINDS: MacroAction["type"][] = [
  "mouse.click",
  "key.tap",
  "text.type",
  "delay",
  "control.if",
  "control.while",
  "var.set",
  "clipboard.set",
  "meta.comment",
  "http.request",
];

export function CommandPalette({
  open,
  onClose,
  items = [],
  onInsertAction,
}: Props) {
  const t = useT();
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(0);

  const builtIns = useMemo(() => {
    const out: CommandPaletteItem[] = [...items];
    if (onInsertAction) {
      for (const kind of QUICK_KINDS) {
        out.push({
          id: `add:${kind}`,
          group: t("macros.menu.empty.add"),
          label: actionTitle(kind, t),
          hint: kind,
          onSelect: () => onInsertAction(makeAction(kind, t)),
        });
      }
    }
    return out;
  }, [items, onInsertAction, t]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return builtIns;
    return builtIns.filter(
      (it) =>
        it.label.toLowerCase().includes(needle) ||
        (it.hint ?? "").toLowerCase().includes(needle) ||
        (it.group ?? "").toLowerCase().includes(needle),
    );
  }, [builtIns, q]);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setActive(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = filtered[active];
        if (item) {
          item.onSelect();
          onClose();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, active, onClose]);

  if (!open) return null;

  return (
    <div
      className="caster-command-palette-root"
      role="dialog"
      aria-modal="true"
      aria-label={t("macros.menu.empty.add")}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="caster-command-palette">
        <input
          ref={inputRef}
          className="caster-command-palette-input"
          value={q}
          placeholder={t("shell.filterActions")}
          aria-label={t("shell.filterActions")}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
        />
        <ul className="caster-command-palette-list" role="listbox">
          {filtered.length === 0 ? (
            <li className="caster-command-palette-empty">
              {t("settings.application.searchEmpty")}
            </li>
          ) : (
            filtered.map((it, i) => (
              <li key={it.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  className={[
                    "caster-command-palette-item",
                    i === active ? "is-active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => {
                    it.onSelect();
                    onClose();
                  }}
                >
                  <span className="caster-command-palette-label">{it.label}</span>
                  {it.hint ? (
                    <span className="caster-command-palette-hint">{it.hint}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
        <p className="caster-command-palette-footer">
          <kbd>↑↓</kbd> <kbd>Enter</kbd> <kbd>Esc</kbd>
        </p>
      </div>
    </div>
  );
}

/** Global Ctrl/Cmd+K listener. */
export function useCommandPaletteHotkey(onOpen: () => void) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpen();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpen]);
}
