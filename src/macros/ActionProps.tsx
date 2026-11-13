import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Crosshair,
  Database,
  FileCode2,
  Filter,
  Globe,
  Keyboard,
  Settings2,
  SlidersHorizontal,
  Target,
  Timer,
} from "lucide-react";
import { Segmented, Switch } from "../ui";
import {
  DropdownMenu,
  InspectorSection,
  Select,
  Tooltip,
  useToast,
} from "../ui/shell";
import type { DropdownEntry } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import {
  cancelScreenPick,
  pickScreenPointDetailed,
  type PixelPickPreview,
} from "../pick";
import { PixelPickBanner } from "../ui/PixelPickBanner";
import type { KeyMods, MacroAction } from "./types";
import {
  CONDITION_FAMILY_OPTS,
  conditionFamily,
  parseLit,
  setConditionFamily,
  type ConditionFamily,
} from "./conditionOps";
import { ConditionEditor } from "./ConditionEditor";
import { ConditionInlineFields } from "./ConditionInlineFields";
import type { ScriptDoc } from "../scripts/types";
import { ScriptParamsFields } from "../scripts/ScriptParamsFields";
import { activePermissionLabels } from "../scripts/ScriptPermissionsMenu";
import { parseParamDefs } from "../scripts/parseParams";
import {
  getScriptPresets,
  type ScriptPreset,
} from "../scripts/presets";
import { useT, type TFunction } from "../i18n";
import { actionTitle } from "./actionLabels";

type MouseButton = "left" | "middle" | "right";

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
  onOpenScript?: (scriptId: string, label?: string) => void;
};

function modsOf(action: { mods?: KeyMods }): KeyMods {
  return {
    ctrl: !!action.mods?.ctrl,
    alt: !!action.mods?.alt,
    shift: !!action.mods?.shift,
  };
}

type PointFieldsProps = {
  x: number | null | undefined;
  y: number | null | undefined;
  optional?: boolean;
  disabled?: boolean;
  onChangeXY: (x: number | null, y: number | null) => void;
};

function PointFields({
  x,
  y,
  optional = false,
  disabled,
  onChangeXY,
}: PointFieldsProps) {
  const t = useT();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const [pickPreview, setPickPreview] = useState<PixelPickPreview>(null);
  const mode: "cursor" | "position" =
    optional && x == null && y == null ? "cursor" : "position";

  async function onPickScreen() {
    if (disabled) return;
    if (picking) {
      void cancelScreenPick();
      return;
    }
    setPicking(true);
    setPickPreview(null);
    try {
      const result = await pickScreenPointDetailed(setPickPreview);
      if (result.ok) {
        onChangeXY(result.point.x, result.point.y);
      } else if (result.reason !== "cancel") {
        toast.error(t("macros.params.pickCancelled"));
      }
    } finally {
      setPickPreview(null);
      setPicking(false);
    }
  }

  const banner = (
    <PixelPickBanner
      active={picking}
      preview={pickPreview}
      showColor={false}
    />
  );

  const pickButton = (
    <Tooltip side="top" content={t("macros.params.pickScreen")}>
      <button
        type="button"
        className={[
          "caster-btn",
          "caster-btn-ghost",
          "action-props-pick-btn",
          picking ? "is-capturing" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        disabled={disabled}
        aria-label={t("macros.params.pickScreen")}
        aria-pressed={picking}
        onClick={() => void onPickScreen()}
      >
        <span aria-hidden>⌖</span>
      </button>
    </Tooltip>
  );

  if (optional) {
    return (
      <>
        {banner}
        <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
          <div className="action-props-point-mode-row">
            <Segmented
              ariaLabel={t("macros.params.positionModeAria")}
              value={mode}
              disabled={disabled || picking}
              options={[
                { value: "cursor", label: t("macros.params.cursor") },
                { value: "position", label: t("macros.params.position") },
              ]}
              onChange={(v) => {
                if (v === "cursor") {
                  onChangeXY(null, null);
                } else if (x == null && y == null) {
                  onChangeXY(0, 0);
                }
              }}
            />
          </div>
          {mode === "position" ? (
            <div className="action-props-xy-row">
              <WheelNumberInput
                className="action-props-xy-input"
                disabled={disabled || picking}
                value={x ?? ""}
                aria-label={t("macros.params.coordX")}
                onValueChange={(n) => onChangeXY(n, y ?? null)}
                onEmptyChange={() => onChangeXY(null, y ?? null)}
              />
              <span className="action-props-xy-sep" aria-hidden>
                ×
              </span>
              <WheelNumberInput
                className="action-props-xy-input"
                disabled={disabled || picking}
                value={y ?? ""}
                aria-label={t("macros.params.coordY")}
                onValueChange={(n) => onChangeXY(x ?? null, n)}
                onEmptyChange={() => onChangeXY(x ?? null, null)}
              />
              {pickButton}
            </div>
          ) : null}
        </div>
      </>
    );
  }

  return (
    <>
      {banner}
      <div
        className="caster-field action-props-xy-field"
        style={{ gridColumn: "1 / -1" }}
      >
        <div className="action-props-xy-row">
          <WheelNumberInput
            className="action-props-xy-input"
            disabled={disabled || picking}
            value={x ?? ""}
            aria-label={t("macros.params.coordX")}
            onValueChange={(n) => onChangeXY(n, y ?? 0)}
          />
          <span className="action-props-xy-sep" aria-hidden>
            ×
          </span>
          <WheelNumberInput
            className="action-props-xy-input"
            disabled={disabled || picking}
            value={y ?? ""}
            aria-label={t("macros.params.coordY")}
            onValueChange={(n) => onChangeXY(x ?? 0, n)}
          />
          {pickButton}
        </div>
      </div>
    </>
  );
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

  return (
    <InspectorSection
      title={t("macros.inspector.key")}
      icon={<Keyboard size={15} />}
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
  onOpenScript,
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

  if (action.type === "mouse.move") {
    return (
      <InspectorSection
          title={t("macros.inspector.position")}
          icon={<Crosshair size={15} />}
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
      <>
        <InspectorSection
          title={t("macros.inspector.request")}
          icon={<Globe size={15} />}
        >
          <div className="props-grid">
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
                onChange={(e) => onChange({ ...action, url: e.target.value })}
              />
            </label>
            <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
              <span>{t("macros.params.httpBody")}</span>
              <textarea
                rows={4}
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
            <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
              <span>{t("macros.params.httpHeaders")}</span>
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
          </div>
        </InspectorSection>
        <InspectorSection
          title={t("macros.inspector.response")}
          icon={<SlidersHorizontal size={15} />}
        >
          <div className="props-grid">
            <label className="caster-field">
              <span>{t("macros.params.httpTimeout")}</span>
              <WheelNumberInput
                min={0}
                disabled={disabled}
                value={action.timeoutMs ?? 10000}
                onValueChange={(n) => onChange({ ...action, timeoutMs: n })}
              />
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
          </div>
        </InspectorSection>
      </>
    );
  }

  if (action.type === "json.path") {
    return (
      <InspectorSection
        title={t("macros.inspector.data")}
        icon={<Database size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field">
            <span>{t("macros.params.jsonSourceVar")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.sourceVar}
              onChange={(e) =>
                onChange({ ...action, sourceVar: e.target.value })
              }
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.jsonPath")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.path}
              onChange={(e) => onChange({ ...action, path: e.target.value })}
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.jsonDestVar")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.destVar}
              onChange={(e) => onChange({ ...action, destVar: e.target.value })}
            />
          </label>
        </div>
      </InspectorSection>
    );
  }

  if (action.type === "script.run") {
    return (
      <ScriptRunProps
        action={action}
        disabled={disabled}
        onChange={onChange}
        onOpenScript={onOpenScript}
      />
    );
  }

  if (action.type === "macro.run") {
    return (
      <InspectorSection
        title={t("macros.inspector.target")}
        icon={<Target size={15} />}
      >
        <LibraryIdPickerProps
          kind="macro"
          label={t("macros.params.macroId")}
          tip={t("macros.params.macroRunTip")}
          value={action.macroId}
          disabled={disabled}
          emptyLabel={t("macros.library.scriptSourceChoose")}
          onChange={(macroId) => onChange({ ...action, macroId })}
        />
      </InspectorSection>
    );
  }

  if (action.type === "clicker.start") {
    return (
      <InspectorSection
        title={t("macros.inspector.target")}
        icon={<Target size={15} />}
      >
        <LibraryIdPickerProps
          kind="clicker"
          label={t("macros.params.clickerPresetId")}
          tip={t("macros.params.clickerStartTip")}
          value={action.presetId}
          disabled={disabled}
          emptyLabel={t("macros.library.scriptSourceChoose")}
          onChange={(presetId) => onChange({ ...action, presetId })}
        />
      </InspectorSection>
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

  if (action.type !== "process.run") {
    return null;
  }

  return (
    <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Timer size={15} />}
      >
      <div className="props-grid">
        <label className="caster-field">
          <span>{t("macros.params.processCommand")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.command}
            onChange={(e) => onChange({ ...action, command: e.target.value })}
          />
        </label>
        <label className="caster-field">
          <span>{t("macros.params.processArgs")}</span>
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
        </label>
      </div>
    </InspectorSection>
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

function ScriptRunProps({
  action,
  disabled,
  onChange,
  onOpenScript,
}: {
  action: Extract<MacroAction, { type: "script.run" }>;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
  onOpenScript?: (scriptId: string, label?: string) => void;
}) {
  const t = useT();
  const presets = useMemo(() => getScriptPresets(t), [t]);
  const [scripts, setScripts] = useState<ScriptDoc[]>([]);
  const [libDoc, setLibDoc] = useState<ScriptDoc | null>(null);
  const [sourceOpen, setSourceOpen] = useState(true);
  const [paramsOpen, setParamsOpen] = useState(true);
  const [execOpen, setExecOpen] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void invoke<ScriptDoc[]>("list_scripts_cmd")
      .then((list) => {
        if (!cancelled) setScripts(list);
      })
      .catch(() => {
        if (!cancelled) setScripts([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const useLibrary = !!(action.scriptId && action.scriptId.length > 0);

  useEffect(() => {
    if (!useLibrary || !action.scriptId) {
      setLibDoc(null);
      return;
    }
    let cancelled = false;
    void invoke<ScriptDoc>("load_script_cmd", { id: action.scriptId })
      .then((doc) => {
        if (!cancelled) setLibDoc(doc);
      })
      .catch(() => {
        if (!cancelled) setLibDoc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [useLibrary, action.scriptId]);

  const paramSource = useLibrary ? (libDoc?.source ?? "") : (action.source ?? "");
  const defs = parseParamDefs(paramSource);
  const params = action.params ?? {};
  const permLabels = libDoc ? activePermissionLabels(libDoc, t) : [];

  function applyPreset(preset: ScriptPreset) {
    onChange({
      ...action,
      scriptId: null,
      source: preset.source,
      params: {},
    });
  }

  return (
    <div className="caster-scriptrun-props">
      <div className="caster-scriptrun-props-title">
        {actionTitle("script.run", t)}
        {useLibrary && libDoc ? (
          <span className="caster-scriptrun-props-sub">· {libDoc.name}</span>
        ) : !useLibrary ? (
          <span className="caster-scriptrun-props-sub">
            · {t("macros.library.scriptSourceInline")}
          </span>
        ) : null}
      </div>

      <section className="caster-scriptrun-section">
        <button
          type="button"
          className="caster-scriptrun-section-head"
          onClick={() => setSourceOpen((v) => !v)}
        >
          {t("macros.params.scriptSectionSource")} {sourceOpen ? "▾" : "▸"}
        </button>
        {sourceOpen ? (
          <div className="caster-scriptrun-section-body props-grid">
            <div className="caster-field" style={{ gridColumn: "1 / -1" }}>
              <Segmented
                value={useLibrary ? "library" : "inline"}
                onChange={(mode) => {
                  if (mode === "inline") {
                    onChange({ ...action, scriptId: null });
                  } else {
                    const first = scripts[0]?.id ?? null;
                    onChange({
                      ...action,
                      scriptId: action.scriptId || first,
                      source: "",
                    });
                  }
                }}
                options={[
                  { value: "library", label: t("macros.library.title") },
                  {
                    value: "inline",
                    label: t("macros.library.scriptSourceInline"),
                  },
                ]}
                disabled={disabled}
              />
            </div>
            {useLibrary ? (
              <>
                <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
                  <span>{t("macros.library.scriptSourceLibrary")}</span>
                  <Select
                    className="caster-select"
                    disabled={disabled}
                    value={action.scriptId ?? ""}
                    options={[
                      { value: "", label: t("macros.library.scriptSourceChoose") },
                      ...scripts.map((s) => ({ value: s.id, label: s.name })),
                    ]}
                    onChange={(v) => {
                      const scriptId = v === "" ? null : v;
                      onChange({
                        ...action,
                        scriptId,
                        source: scriptId ? "" : action.source ?? "",
                      });
                    }}
                  />
                </label>
                {libDoc && permLabels.length > 0 ? (
                  <div
                    className="caster-script-perm-chips"
                    style={{ gridColumn: "1 / -1" }}
                  >
                    {permLabels.map((p) => (
                      <span key={p} className="caster-script-perm-chip">
                        {p}
                      </span>
                    ))}
                  </div>
                ) : null}
                {action.scriptId && onOpenScript ? (
                  <button
                    type="button"
                    className="caster-btn caster-btn-ghost"
                    style={{ gridColumn: "1 / -1" }}
                    disabled={disabled}
                    onClick={() =>
                      onOpenScript(action.scriptId!, libDoc?.name)
                    }
                  >
                    {t("macros.library.openInEditor")}
                  </button>
                ) : null}
              </>
            ) : (
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="caster-field">
                  <span>{t("macros.params.scriptSourceJs")}</span>
                  <textarea
                    rows={7}
                    disabled={disabled}
                    value={action.source ?? ""}
                    onChange={(e) =>
                      onChange({ ...action, source: e.target.value })
                    }
                    className="caster-script-inline-source"
                  />
                </label>
                <div className="caster-scriptrun-examples">
                  <DropdownMenu
                    label={t("macros.params.scriptExamples")}
                    disabled={disabled}
                    triggerClassName="caster-btn caster-btn-ghost"
                    menuClassName="caster-scriptrun-examples-menu"
                    items={
                      [
                        ...presets.map((p) => ({
                          id: `ex-${p.id}`,
                          label: p.name,
                          icon: <FileCode2 size={14} />,
                          onSelect: () => applyPreset(p),
                        })),
                        { id: "sep-min", label: "", separator: true },
                        {
                          id: "minimal",
                          label: t("macros.params.scriptTemplateMinimal"),
                          icon: <FileCode2 size={14} />,
                          onSelect: () => {
                            onChange({
                              ...action,
                              source: t("macros.action.minimalScriptSource"),
                            });
                          },
                        },
                      ] satisfies DropdownEntry[]
                    }
                  />
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {defs.length > 0 ? (
        <section className="caster-scriptrun-section">
          <button
            type="button"
            className="caster-scriptrun-section-head"
            onClick={() => setParamsOpen((v) => !v)}
          >
            {t("macros.params.scriptSectionParams")} {paramsOpen ? "▾" : "▸"}
          </button>
          {paramsOpen ? (
            <div className="caster-scriptrun-section-body">
              <ScriptParamsFields
                defs={defs}
                values={params}
                disabled={disabled}
                compact={false}
                onChange={(name, value) =>
                  onChange({
                    ...action,
                    params: { ...params, [name]: value },
                  })
                }
              />
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="caster-scriptrun-section">
        <button
          type="button"
          className="caster-scriptrun-section-head"
          onClick={() => setExecOpen((v) => !v)}
        >
          {t("macros.params.scriptSectionExec")} {execOpen ? "▾" : "▸"}
        </button>
        {execOpen ? (
          <div className="caster-scriptrun-section-body props-grid">
            <label className="caster-field">
              <span>{t("macros.params.httpTimeout")}</span>
              <WheelNumberInput
                min={0}
                disabled={disabled}
                value={action.timeoutMs ?? 10000}
                onValueChange={(n) =>
                  onChange({ ...action, timeoutMs: n })
                }
              />
            </label>
            <label className="caster-field">
              <span>{t("macros.params.scriptResultVar")}</span>
              <Tooltip content={t("macros.params.scriptResultVarTip")}>
                <input
                  type="text"
                  disabled={disabled}
                  placeholder={t("macros.params.scriptResultPlaceholder")}
                  value={action.resultVar ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...action,
                      resultVar:
                        e.target.value.trim() === "" ? null : e.target.value,
                    })
                  }
                />
              </Tooltip>
            </label>
          </div>
        ) : null}
      </section>
    </div>
  );
}
