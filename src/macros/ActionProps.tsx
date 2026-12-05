import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Crosshair,
  Database,
  Filter,
  Keyboard,
  Settings2,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import { Segmented, Switch } from "../ui";
import {
  InspectorSection,
  Select,
} from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import type { KeyMods, MacroAction } from "./types";
import { PointFields } from "./PointFields";
import { isCatalogAction } from "./actionDisclosure";
import { CatalogActionProps } from "./CatalogActionProps";
import {
  InlineActionForm,
  InlineField,
  InlineZone,
} from "./InlineActionForm";
import {
  CONDITION_FAMILY_OPTS,
  conditionFamily,
  parseLit,
  setConditionFamily,
  type ConditionFamily,
} from "./conditionOps";
import { ConditionEditor } from "./ConditionEditor";
import { ConditionInlineFields } from "./ConditionInlineFields";
import { useT, type TFunction } from "../i18n";

type MouseButton = "left" | "middle" | "right";

function pointSummary(
  x: number | string | null | undefined,
  y: number | string | null | undefined,
): string | null {
  if (x == null && y == null) return null;
  const sx = x == null || x === "" ? "—" : String(x);
  const sy = y == null || y === "" ? "—" : String(y);
  return `${sx}, ${sy}`;
}

function MouseButtonGlyph({ which }: { which: MouseButton }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      aria-hidden
      className="action-props-mouse-glyph"
    >
      <rect
        x="4"
        y="1.5"
        width="8"
        height="13"
        rx="3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      <path
        d="M8 1.5v5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
      />
      {which === "left" ? (
        <path d="M4 1.5h4v5H4.8A2.3 2.3 0 0 1 4 4.2V1.5z" fill="currentColor" />
      ) : null}
      {which === "right" ? (
        <path d="M8 1.5h4v2.7A2.3 2.3 0 0 1 11.2 6.5H8V1.5z" fill="currentColor" />
      ) : null}
      {which === "middle" ? (
        <rect x="7.15" y="2.6" width="1.7" height="3.4" rx="0.85" fill="currentColor" />
      ) : null}
    </svg>
  );
}

function mouseButtonSegmentLabel(which: MouseButton, t: TFunction): ReactNode {
  const text =
    which === "left"
      ? t("macros.action.button.left")
      : which === "middle"
        ? t("macros.action.button.middle")
        : t("macros.action.button.right");
  return (
    <span className="action-props-mouse-seg-label">
      <MouseButtonGlyph which={which} />
      {text}
    </span>
  );
}

function MouseButtonSegmented({
  value,
  disabled,
  onChange,
}: {
  value: MouseButton;
  disabled?: boolean;
  onChange: (value: MouseButton) => void;
}) {
  const t = useT();
  return (
    <Segmented
      ariaLabel={t("macros.params.button")}
      value={value}
      disabled={disabled}
      options={[
        { value: "left", label: mouseButtonSegmentLabel("left", t) },
        { value: "middle", label: mouseButtonSegmentLabel("middle", t) },
        { value: "right", label: mouseButtonSegmentLabel("right", t) },
      ]}
      onChange={onChange}
    />
  );
}

const HTTP_METHOD_OPTS = [
  { value: "GET", label: "GET" },
  { value: "POST", label: "POST" },
  { value: "PUT", label: "PUT" },
  { value: "DELETE", label: "DELETE" },
];

type Props = {
  action: MacroAction | null;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
};

function modsOf(action: { mods?: KeyMods }): KeyMods {
  return {
    ctrl: !!action.mods?.ctrl,
    alt: !!action.mods?.alt,
    shift: !!action.mods?.shift,
  };
}

type KeyAction = Extract<
  MacroAction,
  { type: "key.tap" | "key.down" | "key.up" }
>;

function KeyActionProps({
  action,
  disabled,
  onChange,
}: {
  action: KeyAction;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
}) {
  const t = useT();
  const mods = modsOf(action);
  const [capturing, setCapturing] = useState(false);
  const captureBtnRef = useRef<HTMLButtonElement>(null);
  const actionRef = useRef(action);
  actionRef.current = action;

  const keyTitle =
    action.type === "key.down"
      ? t("macros.menu.add.keyDown")
      : action.type === "key.up"
        ? t("macros.menu.add.keyUp")
        : t("macros.params.key");

  useEffect(() => {
    if (!capturing || disabled) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(false);
        return;
      }
      const label = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      setCapturing(false);
      onChange({
        ...actionRef.current,
        key: label,
        mods: {
          ctrl: e.ctrlKey || e.metaKey,
          alt: e.altKey,
          shift: e.shiftKey,
        },
      });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing, disabled, onChange]);

  useEffect(() => {
    if (disabled) setCapturing(false);
  }, [disabled]);

  useEffect(() => {
    if (!capturing) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (captureBtnRef.current?.contains(target)) return;
      setCapturing(false);
    }
    window.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      window.removeEventListener("pointerdown", onPointerDown, true);
  }, [capturing]);

  const keySummary = [action.key?.trim(), mods.ctrl && "Ctrl", mods.alt && "Alt", mods.shift && "Shift"]
    .filter(Boolean)
    .join("+") || null;

  return (
    <InspectorSection
      title={t("macros.inspector.key")}
      icon={<Keyboard size={15} />}
      summary={keySummary}
    >
      <div className="props-grid action-props">
        <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
          <span>
            {keyTitle} {t("macros.params.keyVarOk")}
          </span>
          <input
            type="text"
            disabled={disabled}
            value={action.key}
            onChange={(e) => onChange({ ...action, key: e.target.value })}
          />
        </label>
        <div
          className="action-props-key-mods"
          style={{ gridColumn: "1 / -1" }}
        >
          <Switch
            checked={!!mods.ctrl}
            disabled={disabled}
            label="Ctrl"
            onChange={(checked) =>
              onChange({ ...action, mods: { ...mods, ctrl: checked } })
            }
          />
          <Switch
            checked={!!mods.alt}
            disabled={disabled}
            label="Alt"
            onChange={(checked) =>
              onChange({ ...action, mods: { ...mods, alt: checked } })
            }
          />
          <Switch
            checked={!!mods.shift}
            disabled={disabled}
            label="Shift"
            onChange={(checked) =>
              onChange({ ...action, mods: { ...mods, shift: checked } })
            }
          />
        </div>
        <button
          ref={captureBtnRef}
          type="button"
          className={[
            "caster-macro-settings-hotkey",
            "action-props-key-capture",
            capturing ? "is-capturing" : "",
            !action.key && !capturing ? "is-empty" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          disabled={disabled}
          aria-label={
            capturing
              ? t("macros.params.hotkeyCapturing")
              : t("macros.params.captureKey")
          }
          style={{ gridColumn: "1 / -1" }}
          onClick={() => setCapturing((v) => !v)}
        >
          <Keyboard size={14} aria-hidden />
          <span>
            {capturing
              ? t("macros.params.hotkeyCapturing")
              : t("macros.params.captureKey")}
          </span>
        </button>
      </div>
    </InspectorSection>
  );
}

export function ActionProps({
  action,
  disabled,
  onChange,
}: Props) {
  const t = useT();

  if (!action) {
    return null;
  }

  if (action.type === "mouse.click") {
    return (
      <>
        <InspectorSection
          title={t("macros.inspector.position")}
          icon={<Crosshair size={15} />}
          summary={pointSummary(action.x, action.y)}
          defaultOpen
        >
          <div className="props-grid action-props">
            <PointFields
              x={action.x}
              y={action.y}
              optional
              disabled={disabled}
              onChangeXY={(nx, ny) => onChange({ ...action, x: nx, y: ny })}
            />
          </div>
        </InspectorSection>
        <InspectorSection
          title={t("macros.inspector.options")}
          icon={<Settings2 size={15} />}
          summary={String(action.button ?? "left")}
          defaultOpen={false}
        >
          <div className="props-grid action-props">
            <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
              <span>{t("macros.params.button")}</span>
              <MouseButtonSegmented
                value={(action.button ?? "left") as MouseButton}
                disabled={disabled}
                onChange={(button) => onChange({ ...action, button })}
              />
            </div>
            <label className="caster-field">
              <span>{t("macros.params.clickCount")}</span>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                max={20}
                value={action.count ?? 1}
                onValueChange={(n) =>
                  onChange({
                    ...action,
                    count: Math.max(1, Math.min(20, Math.floor(n))),
                  })
                }
              />
            </label>
          </div>
        </InspectorSection>
      </>
    );
  }

  if (action.type === "mouse.move") {
    return (
      <InspectorSection
          title={t("macros.inspector.position")}
          icon={<Crosshair size={15} />}
          summary={pointSummary(action.x, action.y)}
        >
        <div className="props-grid action-props">
          <PointFields
            x={action.x}
            y={action.y}
            disabled={disabled}
            onChangeXY={(nx, ny) =>
              onChange({
                ...action,
                x: nx ?? action.x,
                y: ny ?? action.y,
              })
            }
          />
          <div className="caster-settings-row" style={{ gridColumn: "1 / -1" }}>
            <div className="caster-settings-row-label">
              <span>{t("macros.params.moveRelative")}</span>
            </div>
            <div className="caster-settings-row-control">
              <Switch
                checked={!!action.relative}
                disabled={disabled}
                aria-label={t("macros.params.moveRelative")}
                onChange={(checked) =>
                  onChange({ ...action, relative: checked })
                }
              />
            </div>
          </div>
        </div>
      </InspectorSection>
    );
  }

  if (action.type === "mouse.down" || action.type === "mouse.up") {
    return (
      <>
        <InspectorSection
          title={t("macros.inspector.position")}
          icon={<Crosshair size={15} />}
          summary={pointSummary(action.x, action.y)}
        >
          <div className="props-grid action-props">
            <PointFields
              x={action.x}
              y={action.y}
              optional
              disabled={disabled}
              onChangeXY={(nx, ny) => onChange({ ...action, x: nx, y: ny })}
            />
          </div>
        </InspectorSection>
        <InspectorSection
          title={t("macros.inspector.options")}
          icon={<Settings2 size={15} />}
          summary={String(action.button ?? "left")}
          defaultOpen={false}
        >
          <div className="props-grid action-props">
            <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
              <span>{t("macros.params.button")}</span>
              <MouseButtonSegmented
                value={(action.button ?? "left") as MouseButton}
                disabled={disabled}
                onChange={(button) => onChange({ ...action, button })}
              />
            </div>
          </div>
        </InspectorSection>
      </>
    );
  }

  if (action.type === "mouse.wheel") {
    return (
      <>
        <InspectorSection
          title={t("macros.inspector.options")}
          icon={<Settings2 size={15} />}
        >
          <div className="props-grid">
            <label className="caster-field">
              <span>{t("macros.params.wheelDelta")}</span>
              <WheelNumberInput
                disabled={disabled}
                value={action.delta}
                onValueChange={(n) => onChange({ ...action, delta: n })}
              />
            </label>
          </div>
        </InspectorSection>
        <InspectorSection
          title={t("macros.inspector.position")}
          icon={<Crosshair size={15} />}
        >
          <div className="props-grid">
            <PointFields
              x={action.x}
              y={action.y}
              optional
              disabled={disabled}
              onChangeXY={(nx, ny) => onChange({ ...action, x: nx, y: ny })}
            />
          </div>
        </InspectorSection>
      </>
    );
  }

  if (action.type === "delay") {
    return (
      <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Timer size={15} />}
      >
        <label className="caster-field">
          <span>{t("macros.params.durationMs")}</span>
          <WheelNumberInput
            min={0}
            disabled={disabled}
            value={action.ms}
            onValueChange={(n) => onChange({ ...action, ms: n })}
          />
        </label>
      </InspectorSection>
    );
  }

  if (action.type === "http.request") {
    return (
      <InlineActionForm>
        <InlineZone label={t("macros.inspector.request")}>
            <label className="caster-field">
              <span>{t("macros.params.httpMethod")}</span>
              <Select
                className="caster-select"
                value={action.method ?? "GET"}
                disabled={disabled}
                options={HTTP_METHOD_OPTS}
                onChange={(method) => onChange({ ...action, method })}
              />
            </label>
            <label className="caster-field">
              <span>{t("macros.params.httpUrl")}</span>
              <input
                type="text"
                disabled={disabled}
                value={action.url}
                placeholder="https://…"
                onChange={(e) => onChange({ ...action, url: e.target.value })}
              />
            </label>
            <label className="caster-field inline-action-field--full">
              <span>{t("macros.params.httpBody")}</span>
              <textarea
                rows={3}
                disabled={disabled}
                value={action.body ?? ""}
                onChange={(e) =>
                  onChange({
                    ...action,
                    body: e.target.value === "" ? null : e.target.value,
                  })
                }
                style={{
                  fontFamily: "ui-monospace, Consolas, monospace",
                  width: "100%",
                }}
              />
            </label>
        </InlineZone>
        <InlineZone label={t("macros.params.httpHeaders")}>
          <p className="caster-settings-group-hint">
            {t("macros.params.httpAdvancedHint")}
          </p>
          <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
            {(action.headers ?? []).map((h, i) => (
              <div key={i} className="props-grid" style={{ marginTop: 6 }}>
                <input
                  type="text"
                  disabled={disabled}
                  placeholder={t("macros.params.httpHeaderName")}
                  value={h.name}
                  onChange={(e) => {
                    const headers = [...(action.headers ?? [])];
                    headers[i] = { ...headers[i], name: e.target.value };
                    onChange({ ...action, headers });
                  }}
                />
                <input
                  type="text"
                  disabled={disabled}
                  placeholder={t("macros.params.httpHeaderValue")}
                  value={h.value}
                  onChange={(e) => {
                    const headers = [...(action.headers ?? [])];
                    headers[i] = { ...headers[i], value: e.target.value };
                    onChange({ ...action, headers });
                  }}
                />
                <button
                  type="button"
                  className="ghost"
                  disabled={disabled}
                  onClick={() => {
                    const headers = (action.headers ?? []).filter(
                      (_, j) => j !== i,
                    );
                    onChange({ ...action, headers });
                  }}
                >
                  {t("macros.params.httpRemoveHeader")}
                </button>
              </div>
            ))}
            <div className="actions wrap" style={{ marginTop: 8 }}>
              <button
                type="button"
                className="ghost"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...action,
                    headers: [
                      ...(action.headers ?? []),
                      { name: "", value: "" },
                    ],
                  })
                }
              >
                {t("macros.params.httpAddHeader")}
              </button>
              <button
                type="button"
                className="ghost"
                disabled={disabled}
                onClick={() => {
                  const headers = [...(action.headers ?? [])];
                  const idx = headers.findIndex(
                    (h) => h.name.toLowerCase() === "authorization",
                  );
                  const bearer = {
                    name: "Authorization",
                    value: "Bearer {{token}}",
                  };
                  if (idx >= 0) headers[idx] = bearer;
                  else headers.push(bearer);
                  onChange({ ...action, headers });
                }}
              >
                {t("macros.params.httpAddBearer")}
              </button>
            </div>
          </div>
        </InlineZone>
        <InlineZone label={t("macros.inspector.response")}>
            <label className="caster-field">
              <span>{t("macros.params.httpTimeout")}</span>
              <WheelNumberInput
                min={0}
                disabled={disabled}
                value={action.timeoutMs ?? 10000}
                onValueChange={(n) => onChange({ ...action, timeoutMs: n })}
              />
              <span className="caster-field-hint">
                {t("macros.params.httpTimeoutHint")}
              </span>
            </label>
            <div className="caster-settings-row">
              <div className="caster-settings-row-label">
                <span>{t("macros.params.httpFailOn4xx")}</span>
              </div>
              <div className="caster-settings-row-control">
                <Switch
                  checked={!!action.failOnStatus}
                  disabled={disabled}
                  aria-label={t("macros.params.httpFailOn4xx")}
                  onChange={(checked) =>
                    onChange({ ...action, failOnStatus: checked })
                  }
                />
              </div>
            </div>
            <label className="caster-field">
              <span>{t("macros.params.httpStatusVar")}</span>
              <input
                type="text"
                disabled={disabled}
                placeholder="status"
                value={action.statusVar ?? ""}
                onChange={(e) =>
                  onChange({
                    ...action,
                    statusVar: e.target.value === "" ? null : e.target.value,
                  })
                }
              />
            </label>
            <label className="caster-field">
              <span>{t("macros.params.httpBodyVar")}</span>
              <input
                type="text"
                disabled={disabled}
                placeholder="body"
                value={action.bodyVar ?? ""}
                onChange={(e) =>
                  onChange({
                    ...action,
                    bodyVar: e.target.value === "" ? null : e.target.value,
                  })
                }
              />
            </label>
        </InlineZone>
      </InlineActionForm>
    );
  }

  if (action.type === "json.path") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.jsonSourceVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.sourceVar}
            onChange={(e) =>
              onChange({ ...action, sourceVar: e.target.value })
            }
          />
        </InlineField>
        <InlineField label={t("macros.params.jsonPath")}>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.jsonDestVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "macro.run") {
    return (
      <InlineActionForm>
        <LibraryIdPickerProps
          kind="macro"
          label={t("macros.params.macroId")}
          tip={t("macros.params.macroRunTip")}
          value={action.macroId}
          disabled={disabled}
          emptyLabel={t("macros.library.choose")}
          onChange={(macroId) => onChange({ ...action, macroId })}
        />
      </InlineActionForm>
    );
  }

  if (action.type === "clicker.start") {
    return (
      <InlineActionForm>
        <LibraryIdPickerProps
          kind="clicker"
          label={t("macros.params.clickerPresetId")}
          tip={t("macros.params.clickerStartTip")}
          value={action.presetId}
          disabled={disabled}
          emptyLabel={t("macros.library.choose")}
          onChange={(presetId) => onChange({ ...action, presetId })}
        />
      </InlineActionForm>
    );
  }

  if (
    action.type === "key.tap" ||
    action.type === "key.down" ||
    action.type === "key.up"
  ) {
    return (
      <KeyActionProps
        action={action}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (action.type === "clipboard.set") {
    return (
      <InspectorSection
        title={t("macros.inspector.data")}
        icon={<Database size={15} />}
      >
        <label className="caster-field">
          <span>{t("macros.params.clipboardText")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.text}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </label>
      </InspectorSection>
    );
  }

  if (action.type === "clipboard.get") {
    return (
      <InspectorSection
        title={t("macros.inspector.data")}
        icon={<Database size={15} />}
      >
        <label className="caster-field">
          <span>{t("macros.params.operandVar")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </label>
      </InspectorSection>
    );
  }

  if (action.type === "var.set") {
    return (
      <InspectorSection
        title={t("macros.inspector.data")}
        icon={<Database size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field">
            <span>{t("macros.params.varName")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.varValue")}</span>
            <input
              type="text"
              disabled={disabled}
              value={
                typeof action.value === "string"
                  ? action.value
                  : String(action.value)
              }
              onChange={(e) =>
                onChange({ ...action, value: parseLit(e.target.value) })
              }
            />
          </label>
        </div>
      </InspectorSection>
    );
  }

  if (action.type === "control.if" || action.type === "control.while") {
    const family = conditionFamily(action.condition);
    const familyOpts = CONDITION_FAMILY_OPTS.map((o) => ({
      value: o.value,
      label: t(o.labelKey),
    }));
    return (
      <>
        <InspectorSection
          title={t("macros.inspector.condition")}
          icon={<Filter size={15} />}
        >
          <div className="caster-condition-panel">
            <label className="caster-field">
              <span>{t("macros.params.conditionMode")}</span>
              <Select
                className="caster-select"
                disabled={disabled}
                value={family}
                ariaLabel={t("macros.params.conditionMode")}
                options={familyOpts}
                onChange={(v) =>
                  onChange({
                    ...action,
                    condition: setConditionFamily(
                      action.condition,
                      v as ConditionFamily,
                    ),
                  })
                }
              />
            </label>
            {family === "compare" ? (
              <ConditionEditor
                condition={action.condition}
                disabled={disabled}
                layout="stack"
                onChange={(condition) => onChange({ ...action, condition })}
              />
            ) : (
              <ConditionInlineFields
                condition={action.condition}
                disabled={disabled}
                layout="stack"
                onChange={(condition) => onChange({ ...action, condition })}
              />
            )}
          </div>
        </InspectorSection>
        {action.type === "control.while" ? (
          <InspectorSection
            title={t("macros.inspector.options")}
            icon={<SlidersHorizontal size={15} />}
          >
            <label className="caster-field">
              <span>{t("macros.params.maxIterations")}</span>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={action.maxIterations ?? 10000}
                onValueChange={(n) =>
                  onChange({
                    ...action,
                    maxIterations: Number.isFinite(n)
                      ? Math.max(1, Math.floor(n))
                      : 10000,
                  })
                }
              />
            </label>
          </InspectorSection>
        ) : null}
      </>
    );
  }

  if (action.type === "window.focus") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "app.notify") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.notifyTitle")}>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.notifyBody")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.body ?? ""}
            onChange={(e) => onChange({ ...action, body: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "file.copy") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.fileFrom")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.from}
            onChange={(e) => onChange({ ...action, from: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.fileTo")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.to}
            onChange={(e) => onChange({ ...action, to: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "checkpoint.save" || action.type === "checkpoint.resume") {
    const isSave = action.type === "checkpoint.save";
    return (
      <InlineActionForm
        hint={t(
          isSave
            ? "macros.params.checkpointSaveHint"
            : "macros.params.checkpointResumeHint",
        )}
      >
        <InlineField label={t("macros.params.checkpointName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            placeholder="main"
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "screen.image") {
    return (
      <InlineActionForm>
        <InlineZone label={t("macros.params.zonePrimary")}>
          <InlineField label={t("macros.params.imagePath")} full hint={t("macros.params.imagePathHint")}>
            <input
              type="text"
              disabled={disabled}
              value={action.path}
              placeholder="C:\\templates\\btn.png"
              onChange={(e) => onChange({ ...action, path: e.target.value })}
            />
          </InlineField>
          <InlineField label={t("macros.params.imageRegionStart")} full hint={t("macros.params.imageCoordsHint")}>
            <PointFields
              x={action.x}
              y={action.y}
              disabled={disabled}
              onChangeXY={(x, y) =>
                onChange({
                  ...action,
                  x: Math.floor(x ?? 0),
                  y: Math.floor(y ?? 0),
                })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.imageRegionEnd")} full>
            <PointFields
              x={action.x2 ?? null}
              y={action.y2 ?? null}
              optional
              disabled={disabled}
              onChangeXY={(x, y) =>
                onChange({
                  ...action,
                  x2: x == null ? null : Math.floor(x),
                  y2: y == null ? null : Math.floor(y),
                })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.imageThreshold")} hint={t("macros.params.imageThresholdHint")}>
            <WheelNumberInput
              disabled={disabled}
              min={1}
              max={100}
              value={action.threshold ?? 85}
              onValueChange={(n) =>
                onChange({
                  ...action,
                  threshold: Math.max(1, Math.min(100, Math.floor(n))),
                })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.imageTimeout")}>
            <WheelNumberInput
              disabled={disabled}
              min={0}
              value={action.timeoutMs ?? 0}
              onValueChange={(n) =>
                onChange({
                  ...action,
                  timeoutMs: Math.max(0, Math.floor(n)),
                })
              }
            />
          </InlineField>
        </InlineZone>
        <InlineZone label={t("macros.params.zoneOptions")}>
          <InlineField label={t("macros.params.destX")}>
            <input
              type="text"
              disabled={disabled}
              value={action.destX ?? ""}
              onChange={(e) =>
                onChange({ ...action, destX: e.target.value || null })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.destY")}>
            <input
              type="text"
              disabled={disabled}
              value={action.destY ?? ""}
              onChange={(e) =>
                onChange({ ...action, destY: e.target.value || null })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.moveCursor")} full>
            <Switch
              checked={!!action.moveCursor}
              disabled={disabled}
              aria-label={t("macros.params.moveCursor")}
              onChange={(checked) =>
                onChange({ ...action, moveCursor: checked })
              }
            />
          </InlineField>
        </InlineZone>
      </InlineActionForm>
    );
  }

  if (isCatalogAction(action.type)) {
    return (
      <CatalogActionProps
        action={action}
        disabled={disabled}
        onChange={onChange}
      />
    );
  }

  if (action.type !== "process.run") {
    return null;
  }

  return (
    <InlineActionForm>
      <InlineField label={t("macros.params.processCommand")} full>
        <input
          type="text"
          disabled={disabled}
          value={action.command}
          onChange={(e) => onChange({ ...action, command: e.target.value })}
        />
      </InlineField>
      <InlineField label={t("macros.params.processArgs")} full>
        <input
          type="text"
          disabled={disabled}
          value={(action.args ?? []).join(" ")}
          onChange={(e) =>
            onChange({
              ...action,
              args: e.target.value.trim()
                ? e.target.value.trim().split(/\s+/)
                : [],
            })
          }
        />
      </InlineField>
    </InlineActionForm>
  );
}

function LibraryIdPickerProps({
  kind,
  label,
  tip,
  value,
  disabled,
  emptyLabel,
  onChange,
}: {
  kind: "macro" | "clicker";
  label: string;
  tip: string;
  value: string;
  disabled?: boolean;
  emptyLabel: string;
  onChange: (id: string) => void;
}) {
  const [items, setItems] = useState<{ id: string; name: string }[]>([]);

  useEffect(() => {
    let cancelled = false;
    void invoke<{ items: { id: string; name: string }[] }>(
      "get_library_index_cmd",
      { kind },
    )
      .then((dto) => {
        if (!cancelled) {
          setItems(
            (dto.items ?? [])
              .filter((i) => i.id)
              .map((i) => ({ id: i.id, name: i.name || i.id })),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  const opts = [
    { value: "", label: emptyLabel },
    ...items.map((i) => ({ value: i.id, label: i.name })),
  ];

  return (
    <div className="props-grid">
      <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
        <span>{label}</span>
        <Select
          className="caster-select"
          disabled={disabled}
          value={value}
          options={opts}
          onChange={onChange}
        />
      </label>
      <p
        className="caster-control-flow-branch-count"
        style={{ gridColumn: "1 / -1", margin: 0 }}
      >
        {tip}
      </p>
    </div>
  );
}
