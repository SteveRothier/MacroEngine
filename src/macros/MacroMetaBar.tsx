import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Keyboard, Lock } from "lucide-react";
import { useT } from "../i18n";
import { triggerHotkeyLabel, type MacroDocument } from "./types";

type NameProps = {
  doc: MacroDocument;
  locked: boolean;
  dirty?: boolean;
  onChange: (next: MacroDocument) => void;
  onNameCommit?: (name: string) => void;
  onFocusTrigger?: () => void;
};

/** Document identity: name · hotkey · dirty/lock — single chrome line. */
export function MacroMetaBar({
  doc,
  locked,
  dirty = false,
  onChange,
  onNameCommit,
  onFocusTrigger,
}: NameProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const labelRef = useRef<HTMLSpanElement>(null);
  const doneRef = useRef(false);

  const hotkeyLabel =
    doc.trigger &&
    typeof doc.trigger === "object" &&
    doc.trigger.type === "hotkey"
      ? triggerHotkeyLabel(doc.trigger)
      : null;

  useLayoutEffect(() => {
    if (!editing) return;
    const el = labelRef.current;
    if (!el) return;
    doneRef.current = false;
    el.textContent = doc.name;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [editing, doc.name]);

  useEffect(() => {
    if (locked) setEditing(false);
  }, [locked]);

  function startEditing() {
    if (locked || editing) return;
    setEditing(true);
  }

  function finish(commit: boolean) {
    if (!editing || doneRef.current) return;
    doneRef.current = true;
    const raw = (labelRef.current?.textContent ?? "").replace(/\u00a0/g, " ");
    const next = raw.trim();
    if (!commit) {
      if (labelRef.current) labelRef.current.textContent = doc.name;
      setEditing(false);
      return;
    }
    const name = next || doc.name;
    if (labelRef.current) labelRef.current.textContent = name;
    setEditing(false);
    if (name !== doc.name) onChange({ ...doc, name });
    onNameCommit?.(name);
  }

  return (
    <div
      className={[
        "caster-macro-meta",
        editing ? "caster-macro-meta--editing" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="caster-macro-meta-row caster-macro-meta-row--name">
        <span
          className="caster-macro-meta-name-btn"
          title={editing ? undefined : doc.name}
          aria-label={t("macros.toolbar.metaNameAria")}
          onDoubleClick={startEditing}
        >
          <span
            ref={labelRef}
            className="caster-macro-meta-name-label"
            role={editing ? "textbox" : undefined}
            aria-label={editing ? t("macros.toolbar.metaName") : undefined}
            contentEditable={editing && !locked}
            suppressContentEditableWarning
            spellCheck={false}
            onClick={(e) => {
              if (editing) e.stopPropagation();
            }}
            onDoubleClick={(e) => {
              if (editing) e.stopPropagation();
            }}
            onPointerDown={(e) => {
              if (editing) e.stopPropagation();
            }}
            onKeyDown={(e: ReactKeyboardEvent<HTMLSpanElement>) => {
              if (!editing) return;
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                finish(true);
              } else if (e.key === "Escape") {
                e.preventDefault();
                finish(false);
              }
            }}
            onPaste={(e) => {
              if (!editing) return;
              e.preventDefault();
              const text = e.clipboardData
                .getData("text/plain")
                .replace(/\s+/g, " ");
              document.execCommand("insertText", false, text);
            }}
            onBlur={() => finish(true)}
          >
            {editing ? null : doc.name}
          </span>
        </span>
      </div>
      <div className="caster-macro-meta-identity">
        {hotkeyLabel ? (
          <button
            type="button"
            className="caster-macro-meta-chip"
            disabled={!onFocusTrigger}
            aria-label={t("macros.params.hotkeyValue", {
              label: hotkeyLabel,
            })}
            onClick={() => onFocusTrigger?.()}
          >
            <Keyboard size={12} aria-hidden />
            <span>{hotkeyLabel}</span>
          </button>
        ) : null}
        {dirty ? (
          <span className="caster-dirty-pill caster-dirty-pill--compact">
            {t("shell.dirty")}
          </span>
        ) : null}
        {locked ? (
          <span
            className="caster-macro-meta-chip caster-macro-meta-chip--lock"
            title={t("macros.toolbar.lockTitle")}
          >
            <Lock size={12} aria-hidden />
          </span>
        ) : null}
      </div>
    </div>
  );
}
