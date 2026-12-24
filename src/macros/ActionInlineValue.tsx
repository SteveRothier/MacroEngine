import { useT } from "../i18n";
import { parseLit } from "./conditionOps";
import {
  actionRepeatCount,
  type KeyMods,
  type MacroAction,
} from "./types";

type Props = {
  action: MacroAction;
  disabled?: boolean;
  onChange: (next: MacroAction) => void;
};

function modsOf(mods: KeyMods | undefined): Required<KeyMods> {
  return {
    ctrl: !!mods?.ctrl,
    alt: !!mods?.alt,
    shift: !!mods?.shift,
    win: !!mods?.win,
  };
}

function TextInput({
  value,
  disabled,
  label,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  label: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      className="action-list-cell-input action-inline-input"
      type="text"
      disabled={disabled}
      value={value}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

/** Compact editors shown in the VALEUR column for simple actions. */
export function ActionInlineValue({ action, disabled, onChange }: Props) {
  const t = useT();
  const repeat = actionRepeatCount(action);

  let fields = null;
  switch (action.type) {
    case "delay":
      fields = (
        <label className="action-inline-unit">
          <input
            className="action-list-cell-input action-inline-input action-inline-input--num"
            type="number"
            min={0}
            disabled={disabled}
            value={action.ms}
            aria-label={t("macros.params.durationMs")}
            onChange={(e) =>
              onChange({
                ...action,
                ms: Math.max(0, Math.floor(Number(e.target.value) || 0)),
              })
            }
            onClick={(e) => e.stopPropagation()}
          />
          <span>{t("macros.params.unitMs")}</span>
        </label>
      );
      break;
    case "app.notify":
      fields = (
        <>
          <TextInput
            value={action.title}
            disabled={disabled}
            label={t("macros.params.notifyTitle")}
            onChange={(title) => onChange({ ...action, title })}
          />
          <TextInput
            value={action.body ?? ""}
            disabled={disabled}
            label={t("macros.params.notifyBody")}
            onChange={(body) =>
              onChange({ ...action, body: body || undefined })
            }
          />
        </>
      );
      break;
    case "text.type":
    case "meta.comment":
      fields = (
        <TextInput
          value={action.text}
          disabled={disabled}
          label={
            action.type === "text.type"
              ? t("macros.action.title.textType")
              : t("macros.action.title.metaComment")
          }
          onChange={(text) => onChange({ ...action, text })}
        />
      );
      break;
    case "key.tap":
    case "key.down":
    case "key.up": {
      const mods = modsOf(action.mods);
      fields = (
        <>
          <TextInput
            value={action.key}
            disabled={disabled}
            label={t("macros.params.key")}
            onChange={(key) => onChange({ ...action, key })}
          />
          <span className="action-inline-mods">
            {(["ctrl", "alt", "shift", "win"] as const).map((mod) => (
              <button
                key={mod}
                type="button"
                className={
                  mods[mod]
                    ? "action-inline-mod is-on"
                    : "action-inline-mod"
                }
                disabled={disabled}
                aria-pressed={mods[mod]}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange({
                    ...action,
                    mods: { ...mods, [mod]: !mods[mod] },
                  });
                }}
              >
                {mod === "ctrl"
                  ? "Ctrl"
                  : mod === "alt"
                    ? "Alt"
                    : mod === "win"
                      ? "Win"
                      : "Shift"}
              </button>
            ))}
          </span>
        </>
      );
      break;
    }
    case "var.set":
      fields = (
        <>
          <TextInput
            value={action.name}
            disabled={disabled}
            label={t("macros.params.varName")}
            onChange={(name) => onChange({ ...action, name })}
          />
          <TextInput
            value={
              typeof action.value === "string"
                ? action.value
                : String(action.value)
            }
            disabled={disabled}
            label={t("macros.params.varValue")}
            onChange={(raw) =>
              onChange({ ...action, value: parseLit(raw) })
            }
          />
        </>
      );
      break;
    case "clipboard.set":
      fields = (
        <TextInput
          value={action.text}
          disabled={disabled}
          label={t("macros.action.title.clipboardSet")}
          onChange={(text) => onChange({ ...action, text })}
        />
      );
      break;
    case "clipboard.get":
      fields = (
        <TextInput
          value={action.name}
          disabled={disabled}
          label={t("macros.params.operandVar")}
          onChange={(name) => onChange({ ...action, name })}
        />
      );
      break;
    case "window.focus":
      fields = (
        <TextInput
          value={action.title}
          disabled={disabled}
          label={t("macros.params.windowTitle")}
          onChange={(title) => onChange({ ...action, title })}
        />
      );
      break;
    case "app.url":
      fields = (
        <TextInput
          value={action.url}
          disabled={disabled}
          label={t("macros.params.url")}
          onChange={(url) => onChange({ ...action, url })}
        />
      );
      break;
    case "control.label":
      fields = (
        <TextInput
          value={action.name}
          disabled={disabled}
          label={t("macros.params.labelName")}
          onChange={(name) => onChange({ ...action, name })}
        />
      );
      break;
    case "control.goto":
      fields = (
        <TextInput
          value={action.label}
          disabled={disabled}
          label={t("macros.params.gotoLabel")}
          onChange={(label) => onChange({ ...action, label })}
        />
      );
      break;
    case "checkpoint.save":
    case "checkpoint.resume":
      fields = (
        <TextInput
          value={action.name}
          disabled={disabled}
          label={t("macros.params.checkpointName")}
          onChange={(name) => onChange({ ...action, name })}
        />
      );
      break;
    default:
      fields = null;
  }

  return (
    <div className="action-inline-value">
      {fields}
      <label className="action-inline-repeat">
        <span aria-hidden>×</span>
        <input
          className="action-list-cell-input action-inline-input action-inline-input--num"
          type="number"
          min={1}
          max={9999}
          disabled={disabled}
          value={repeat}
          aria-label={t("macros.detailCard.repeatCount")}
          onChange={(e) => {
            const n = Math.max(
              1,
              Math.min(9999, Math.floor(Number(e.target.value) || 1)),
            );
            onChange({
              ...action,
              repeat: n <= 1 ? undefined : n,
            });
          }}
          onClick={(e) => e.stopPropagation()}
        />
      </label>
    </div>
  );
}
