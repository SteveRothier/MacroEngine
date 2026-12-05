import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useT } from "../i18n";
import type { MacroDocument } from "./types";

type NameProps = {
  doc: MacroDocument;
  locked: boolean;
  dirty?: boolean;
  onChange: (next: MacroDocument) => void;
  onNameCommit?: (name: string) => void;
  /** Engine runtime: idle | running | paused | … — chip next to name. */
  engineState?: string;
  /** Action count chip next to status (mock: Idle · N actions). */
  actionCount?: number;
};

type StripProps = {
  errorCount?: number;
  /** Estimated one-cycle duration in ms. */
  cycleMs?: number;
  hotkeyLabel?: string | null;
  targetApp?: string | null;
};

function formatCycle(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "≈ 0 s";
  if (ms < 1000) return `≈ ${Math.round(ms)} ms`;
  const s = ms / 1000;
  return `≈ ${s < 10 ? s.toFixed(2) : s.toFixed(1)} s`;
}

function statusParts(engineState: string) {
  const statusKey =
    engineState === "running"
      ? "shell.exec.running"
      : engineState === "paused"
        ? "shell.exec.paused"
        : "shell.exec.ready";
  const statusTone =
    engineState === "running"
      ? "is-running"
      : engineState === "paused"
        ? "is-paused"
        : "is-idle";
  return { statusKey, statusTone };
}

/** Nom + statut dans la titlebar (compact — sans chips L2). */
export function MacroMetaBar({
  doc,
  locked,
  dirty = false,
  onChange,
  onNameCommit,
  engineState = "idle",
  actionCount = 0,
}: NameProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const labelRef = useRef<HTMLSpanElement>(null);
  const doneRef = useRef(false);
  const { statusKey, statusTone } = statusParts(engineState);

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
        {dirty ? (
          <span className="caster-dirty-pill caster-dirty-pill--compact">
            {t("shell.dirty")}
          </span>
        ) : null}
        <span
          className={`caster-macro-meta-chip caster-macro-meta-chip--status ${statusTone}`}
        >
          {t(statusKey)}
        </span>
        <span className="caster-macro-meta-chip">
          {t("macros.toolbar.metaActions", { n: actionCount })}
        </span>
      </div>
    </div>
  );
}

/** Bande L2 allégée : erreurs · cycle · déclencheur · app (counts = titlebar). */
export function MacroMetaStrip({
  errorCount = 0,
  cycleMs = 0,
  hotkeyLabel = null,
  targetApp = null,
}: StripProps) {
  const t = useT();
  const hasChip =
    errorCount > 0 || cycleMs > 0 || Boolean(hotkeyLabel) || Boolean(targetApp);
  if (!hasChip) return null;

  return (
    <div
      className="caster-macro-meta-strip"
      aria-label={t("macros.toolbar.metaStripAria")}
    >
      <div className="caster-macro-meta-identity">
        {errorCount > 0 ? (
          <span className="caster-macro-meta-chip caster-macro-meta-chip--error">
            {t("macros.toolbar.metaErrors", { n: errorCount })}
          </span>
        ) : null}
        {cycleMs > 0 ? (
          <span className="caster-macro-meta-chip caster-macro-meta-chip--cycle">
            {t("macros.toolbar.metaCycle", { cycle: formatCycle(cycleMs) })}
          </span>
        ) : null}
        {hotkeyLabel ? (
          <span className="caster-macro-meta-chip caster-macro-meta-chip--hotkey">
            {t("macros.toolbar.metaTrigger", { key: hotkeyLabel })}
          </span>
        ) : null}
        {targetApp ? (
          <span
            className="caster-macro-meta-chip caster-macro-meta-chip--app"
            title={targetApp}
          >
            {targetApp}
          </span>
        ) : null}
      </div>
    </div>
  );
}
