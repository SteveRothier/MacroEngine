import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { pickScreenPointDetailed } from "../pick";
import {
  Box,
  ChevronRight,
  Copy,
  Crosshair,
  Filter,
  Keyboard,
  Plus,
  SlidersHorizontal,
  Trash2,
  Zap,
} from "lucide-react";
import { Segmented, Slider, Switch } from "../ui";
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
  ClickLoopProps,
  ClickPixelGateProps,
  ClickPointProps,
  ClickZoneProps,
} from "./ClickLoopActionProps";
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

function mouseButtonSegmentLabel(
  which: MouseButton,
  t: TFunction,
  panelStyle?: boolean,
): ReactNode {
  const text =
    which === "left"
      ? t("macros.action.button.left")
      : which === "middle"
        ? panelStyle
          ? t("macros.action.button.middlePanel")
          : t("macros.action.button.middle")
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
  panelStyle,
}: {
  value: MouseButton;
  disabled?: boolean;
  onChange: (value: MouseButton) => void;
  /** Use “Milieu” instead of “Molette”. */
  panelStyle?: boolean;
}) {
  const t = useT();
  return (
    <Segmented
      ariaLabel={t("macros.params.button")}
      value={value}
      disabled={disabled}
      options={[
        { value: "left", label: mouseButtonSegmentLabel("left", t, panelStyle) },
        {
          value: "middle",
          label: mouseButtonSegmentLabel("middle", t, panelStyle),
        },
        {
          value: "right",
          label: mouseButtonSegmentLabel("right", t, panelStyle),
        },
      ]}
      onChange={onChange}
    />
  );
}

/** Footer expand : copy / trash seulement (Entrée/Échap restent au clavier). */
function DisclosureFooter({
  disabled,
  onDuplicate,
  onDelete,
}: {
  disabled?: boolean;
  onCommit?: () => void;
  onCancel?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}) {
  const t = useT();
  if (!onDuplicate && !onDelete) return null;
  return (
    <div className="inline-click-footer inline-click-footer--actions-only">
      <div className="inline-click-footer-actions">
        {onDuplicate ? (
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={onDuplicate}
            aria-label={t("macros.menu.ctx.duplicate")}
            title={t("macros.menu.ctx.duplicate")}
          >
            <Copy size={13} aria-hidden />
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            className="caster-btn caster-btn-ghost inline-click-footer-danger"
            disabled={disabled}
            onClick={onDelete}
            aria-label={t("macros.menu.list.deleteTitle")}
            title={t("macros.menu.list.deleteTitle")}
          >
            <Trash2 size={13} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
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
  onDuplicate?: () => void;
  onDelete?: () => void;
  /** Commit edits and close disclosure (Enter). */
  onCommit?: () => void;
  /** Revert snapshot and close disclosure (Escape). */
  onCancel?: () => void;
  /** Condition is edited on the Conditions tab. */
  hideCondition?: boolean;
  /** Click card: Général vs Avancé (avoids duplicating the full form). */
  clickPane?: "general" | "advanced" | "all";
};

function modsOf(action: { mods?: KeyMods }): KeyMods {
  return {
    ctrl: !!action.mods?.ctrl,
    alt: !!action.mods?.alt,
    shift: !!action.mods?.shift,
    win: !!action.mods?.win,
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
  onDuplicate,
  onDelete,
  onCommit,
  onCancel,
}: {
  action: KeyAction;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onCommit?: () => void;
  onCancel?: () => void;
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
          ctrl: e.ctrlKey,
          alt: e.altKey,
          shift: e.shiftKey,
          win: e.metaKey,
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
    <InlineActionForm
      className="inline-action-form--dense"
      footer={
        <DisclosureFooter
          disabled={disabled}
          onCommit={onCommit}
          onCancel={onCancel}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
      }
    >
      <label className="action-detail-row">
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
        <div className="action-detail-row">
          <span>{t("macros.params.key")}</span>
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
      <div className="action-detail-row action-props-key-mods">
        <span>Ctrl / Alt / Shift / Win</span>
        <div className="action-detail-mod-switches">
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
        <Switch
          checked={!!mods.win}
          disabled={disabled}
          label="Win"
          onChange={(checked) =>
            onChange({ ...action, mods: { ...mods, win: checked } })
          }
        />
        </div>
      </div>
      {action.type === "key.tap" ? (
        <label className="action-detail-row">
          <span>{t("macros.detailCard.holdMs")}</span>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.holdMs ?? 0}
            onValueChange={(n) =>
              onChange({
                ...action,
                holdMs: Math.max(0, Math.floor(n)) || undefined,
              })
            }
          />
        </label>
      ) : null}
    </InlineActionForm>
  );
}

function ClickActionDetailForm({
  action,
  disabled,
  pane = "all",
  onChange,
  onDuplicate,
  onDelete,
  onCommit,
  onCancel,
}: {
  action: Extract<MacroAction, { type: "mouse.click" }>;
  disabled?: boolean;
  pane?: "general" | "advanced" | "all";
  onChange: (next: MacroAction) => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onCommit?: () => void;
  onCancel?: () => void;
}) {
  const t = useT();
  const jitterOn = (action.jitterPx ?? 0) > 0 || (action.jitterMs ?? 0) > 0;
  const button = (action.button ?? "left") as MouseButton;
  const customPosition = action.x != null && action.y != null;
  const repeatOn = (action.repeat ?? 1) > 1 || action.repeatMode === "cps";
  const repeatMode: "cps" | "count" =
    action.repeatMode === "count" ? "count" : action.repeatMode === "cps" || (action.cps ?? 0) > 0
      ? "cps"
      : "count";
  const cps = Math.max(1, Math.min(50, Math.round(action.cps ?? 10)));
  const showGeneral = pane !== "advanced";
  const showAdvanced = pane !== "general";
  const cpsClicks = Math.max(1, action.repeat ?? 10);

  return (
    <InlineActionForm
      className="inline-action-form--click-mockup action-detail-click"
      footer={
        pane === "all" ? (
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        ) : null
      }
    >
      {showGeneral ? (
      <section className="action-detail-section inline-click-row--button">
        <div
          className="action-detail-btn-group"
          role="group"
          aria-label={t("macros.params.button")}
        >
          <span className="action-detail-field-label">
            {t("macros.params.button")}
          </span>
          <div className="action-detail-btn-chips">
            {(
              [
                ["left", t("macros.action.button.left")],
                ["right", t("macros.action.button.right")],
                ["middle", t("macros.action.button.middlePanel")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                disabled={disabled}
                className={
                  button === value
                    ? "caster-unstyled-btn action-detail-btn-chip is-active"
                    : "caster-unstyled-btn action-detail-btn-chip"
                }
                onClick={() => onChange({ ...action, button: value })}
              >
                <MouseButtonGlyph which={value} />
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="action-detail-select-cell action-detail-position-cell">
          <span>{t("macros.params.position")}</span>
          <span className="action-detail-position-select">
            <Crosshair size={13} aria-hidden />
            <Select
              disabled={disabled}
              value={customPosition ? "custom" : "cursor"}
              ariaLabel={t("macros.params.positionModeAria")}
              options={[
                {
                  value: "cursor",
                  label: t("macros.detailCard.positionCurrent"),
                },
                {
                  value: "custom",
                  label: t("macros.detailCard.positionCustom"),
                },
              ]}
              onChange={(v) => {
                if (v === "cursor") onChange({ ...action, x: null, y: null });
                else
                  onChange({
                    ...action,
                    x: action.x ?? 0,
                    y: action.y ?? 0,
                  });
              }}
            />
          </span>
        </label>
        {customPosition ? (
          <div className="action-detail-xy inline-click-row--xy">
            <PointFields
              x={action.x}
              y={action.y}
              optional
              disabled={disabled}
              hideModeToggle
              onChangeXY={(nx, ny) => onChange({ ...action, x: nx, y: ny })}
            />
          </div>
            ) : null}
      </section>
      ) : null}
      {showGeneral ? (
      <section className="action-detail-section action-detail-repeat-card">
        <div className="action-detail-section-head">
          <h3 className="action-detail-section-title action-detail-section-title--plain">
            <Zap size={14} aria-hidden />
            {t("macros.detailCard.repetition")}
          </h3>
          <Switch
            checked={repeatOn}
            disabled={disabled}
            aria-label={t("macros.detailCard.repetition")}
            onChange={(checked) =>
              onChange({
                ...action,
                repeat: checked ? Math.max(10, action.repeat ?? 10) : undefined,
                repeatMode: checked ? action.repeatMode ?? "cps" : undefined,
                cps: checked ? action.cps ?? 10 : action.cps,
              })
            }
          />
        </div>
        {repeatOn ? (
          <>
            <label className="action-detail-row">
              <span>{t("macros.detailCard.repeatMode")}</span>
              <Select
                disabled={disabled}
                value={repeatMode}
                ariaLabel={t("macros.detailCard.repeatMode")}
                options={[
                  {
                    value: "cps",
                    label: t("macros.detailCard.repeatModeCps"),
                  },
                  {
                    value: "count",
                    label: t("macros.detailCard.repeatModeCount"),
                  },
                ]}
                onChange={(v) => {
                  const next = v === "count" ? "count" : "cps";
                  onChange({
                    ...action,
                    repeatMode: next,
                    cps: next === "cps" ? cps : action.cps,
                  });
                }}
              />
            </label>
            {repeatMode === "cps" ? (
              <>
                <label className="action-detail-row">
                  <span>{t("macros.detailCard.speed")}</span>
                  <span className="inline-click-jitter-amt">
                    <WheelNumberInput
                      disabled={disabled}
                      min={1}
                      max={50}
                      value={cps}
                      onValueChange={(n) =>
                        onChange({
                          ...action,
                          repeatMode: "cps",
                          cps: Math.max(1, Math.min(50, Math.round(n))),
                        })
                      }
                    />
                    <span>{t("macros.detailCard.cpsUnit")}</span>
                  </span>
                </label>
                <label className="action-detail-row">
                  <span>{t("macros.detailCard.repeatCount")}</span>
                  <WheelNumberInput
                    disabled={disabled}
                    min={1}
                    max={9999}
                    value={cpsClicks}
                    onValueChange={(n) =>
                      onChange({
                        ...action,
                        repeatMode: "cps",
                        repeat: Math.max(1, Math.min(9999, Math.floor(n))),
                      })
                    }
                  />
                </label>
                <div
                  className="action-detail-cps-slider"
                  style={{
                    ["--cps-pct" as string]: `${((cps - 1) / 49) * 100}%`,
                  }}
                >
                  <Slider
                    min={1}
                    max={50}
                    value={cps}
                    disabled={disabled}
                    onChange={(n) =>
                      onChange({
                        ...action,
                        repeatMode: "cps",
                        cps: Math.max(1, Math.min(50, Math.round(n))),
                      })
                    }
                  />
                </div>
              </>
            ) : (
              <>
                <label className="action-detail-row">
                  <span>{t("macros.detailCard.repeatCount")}</span>
                  <WheelNumberInput
                    disabled={disabled}
                    min={2}
                    max={9999}
                    value={action.repeat ?? 2}
                    onValueChange={(n) =>
                      onChange({
                        ...action,
                        repeat: Math.max(2, Math.min(9999, Math.floor(n))),
                      })
                    }
                  />
                </label>
                <label className="action-detail-row">
                  <span>{t("macros.detailCard.delayBetween")}</span>
                  <span className="inline-click-jitter-amt">
                    <WheelNumberInput
                      disabled={disabled}
                      min={0}
                      value={action.postDelayMs ?? 0}
                      onValueChange={(n) =>
                        onChange({
                          ...action,
                          postDelayMs: Math.max(0, Math.floor(n)),
                        })
                      }
                    />
                    <span>{t("macros.params.unitMs")}</span>
                  </span>
                </label>
              </>
            )}
            <label className="action-detail-row">
              <span>{t("macros.detailCard.initialDelay")}</span>
              <span className="inline-click-jitter-amt">
                <WheelNumberInput
                  disabled={disabled}
                  min={0}
                  value={action.initialDelayMs ?? 0}
                  onValueChange={(n) =>
                    onChange({
                      ...action,
                      initialDelayMs: Math.max(0, Math.floor(n)) || undefined,
                    })
                  }
                />
                <span>{t("macros.params.unitMs")}</span>
              </span>
            </label>
          </>
        ) : null}
      </section>
      ) : null}
      {showGeneral ? (
      <details
        className="action-detail-variations"
        open={jitterOn || undefined}
      >
        <summary className="action-detail-variations-summary">
          <Box size={14} aria-hidden />
          <span>{t("macros.detailCard.variationsOptional")}</span>
          <ChevronRight size={14} aria-hidden />
        </summary>
        <div className="action-detail-variations-body">
          <label className="action-detail-row">
            <span>{t("macros.detailCard.variationPosition")}</span>
            <span className="inline-click-jitter-amt">
              <WheelNumberInput
                disabled={disabled}
                min={0}
                max={100}
                value={action.jitterPx ?? 0}
                onValueChange={(n) =>
                  onChange({
                    ...action,
                    jitterPx: Math.max(0, Math.min(100, Math.floor(n))),
                  })
                }
              />
              <span>{t("macros.params.unitPx")}</span>
            </span>
          </label>
          <label className="action-detail-row">
            <span>{t("macros.detailCard.delayJitter")}</span>
            <span className="inline-click-jitter-amt">
              <WheelNumberInput
                disabled={disabled}
                min={0}
                max={5000}
                value={action.jitterMs ?? 0}
                onValueChange={(n) =>
                  onChange({
                    ...action,
                    jitterMs: Math.max(0, Math.min(5000, Math.floor(n))) || undefined,
                  })
                }
              />
              <span>{t("macros.params.unitMs")}</span>
            </span>
          </label>
        </div>
      </details>
      ) : null}
      {showAdvanced ? (
      <details
        className="inline-click-advanced"
        open={pane !== "all" || undefined}
      >
        {pane === "all" ? (
        <summary className="inline-click-advanced-summary">
          <SlidersHorizontal size={13} aria-hidden />
          {t("macros.inspector.advanced")}
        </summary>
        ) : null}
        <label className="action-detail-row">
          <span>{t("macros.detailCard.clickType")}</span>
          <Select
            disabled={disabled}
            value={action.count === 2 ? "2" : "1"}
            ariaLabel={t("macros.params.clickCount")}
            options={[
              { value: "1", label: t("macros.detailCard.clickSimple") },
              { value: "2", label: t("macros.detailCard.clickDouble") },
            ]}
            onChange={(v) =>
              onChange({ ...action, count: v === "2" ? 2 : 1 })
            }
          />
        </label>
        <label className="action-detail-row inline-click-return">
          <span>{t("macros.params.returnToPosition")}</span>
          <Switch
            checked={!!action.returnToPosition}
            disabled={disabled}
            aria-label={t("macros.params.returnToPosition")}
            onChange={(checked) =>
              onChange({ ...action, returnToPosition: checked })
            }
          />
        </label>
        <label className="action-detail-row">
          <span>{t("macros.detailCard.holdMs")}</span>
          <span className="inline-click-jitter-amt">
            <WheelNumberInput
              disabled={disabled}
              min={0}
              value={action.holdMs ?? 0}
              onValueChange={(n) =>
                onChange({
                  ...action,
                  holdMs: Math.max(0, Math.floor(n)) || undefined,
                })
              }
            />
            <span>{t("macros.params.unitMs")}</span>
          </span>
        </label>
      </details>
      ) : null}
    </InlineActionForm>
  );
}

export function ActionProps({
  action,
  disabled,
  onChange,
  onDuplicate,
  onDelete,
  onCommit,
  onCancel,
  hideCondition,
  clickPane = "all",
}: Props) {
  const t = useT();

  if (!action) {
    return null;
  }

  if (action.type === "mouse.click") {
    return (
      <ClickActionDetailForm
        action={action}
        disabled={disabled}
        pane={clickPane}
        onChange={onChange}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onCommit={onCommit}
        onCancel={onCancel}
      />
    );
  }

  if (action.type === "mouse.move") {
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <div className="action-detail-row action-detail-xy inline-click-row--xy">
          <span>{t("macros.params.xy")}</span>
          <PointFields
            x={action.x}
            y={action.y}
            disabled={disabled}
            hideModeToggle
            onChangeXY={(nx, ny) =>
              onChange({
                ...action,
                x: nx ?? action.x,
                y: ny ?? action.y,
              })
            }
          />
        </div>
        <div className="action-detail-row">
          <span>{t("macros.params.moveRelative")}</span>
          <Switch
            checked={!!action.relative}
            disabled={disabled}
            aria-label={t("macros.params.moveRelative")}
            onChange={(checked) =>
              onChange({ ...action, relative: checked })
            }
          />
        </div>
        <label className="action-detail-row">
          <span>{t("macros.params.moveDuration")}</span>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.durationMs ?? 0}
            onValueChange={(n) =>
              onChange({
                ...action,
                durationMs:
                  Number.isFinite(n) && n > 0
                    ? Math.floor(n)
                    : undefined,
              })
            }
          />
        </label>
          {action.curve ? (
            <>
              <label className="action-detail-row">
                <span>{t("macros.params.curveC1")}</span>
                <span className="action-props-xy-row">
                  <WheelNumberInput
                    disabled={disabled}
                    value={action.curve.c1x}
                    onValueChange={(n) =>
                      onChange({
                        ...action,
                        curve: { ...action.curve!, c1x: Math.floor(n) },
                      })
                    }
                  />
                  <WheelNumberInput
                    disabled={disabled}
                    value={action.curve.c1y}
                    onValueChange={(n) =>
                      onChange({
                        ...action,
                        curve: { ...action.curve!, c1y: Math.floor(n) },
                      })
                    }
                  />
                </span>
              </label>
              <label className="action-detail-row">
                <span>{t("macros.params.curveC2")}</span>
                <span className="action-props-xy-row">
                  <WheelNumberInput
                    disabled={disabled}
                    value={action.curve.c2x}
                    onValueChange={(n) =>
                      onChange({
                        ...action,
                        curve: { ...action.curve!, c2x: Math.floor(n) },
                      })
                    }
                  />
                  <WheelNumberInput
                    disabled={disabled}
                    value={action.curve.c2y}
                    onValueChange={(n) =>
                      onChange({
                        ...action,
                        curve: { ...action.curve!, c2y: Math.floor(n) },
                      })
                    }
                  />
                </span>
              </label>
              <button
                type="button"
                className="caster-btn caster-btn-ghost"
                disabled={disabled}
                onClick={() =>
                  onChange({ ...action, curve: undefined })
                }
              >
                {t("macros.params.moveCurveReset")}
              </button>
            </>
          ) : null}
      </InlineActionForm>
    );
  }

  if (action.type === "mouse.down" || action.type === "mouse.up") {
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <div className="action-detail-row">
          <span>{t("macros.params.button")}</span>
          <MouseButtonSegmented
            value={(action.button ?? "left") as MouseButton}
            disabled={disabled}
            panelStyle
            onChange={(button) => onChange({ ...action, button })}
          />
        </div>
        <div className="action-detail-row action-detail-xy inline-click-row--xy">
          <span>{t("macros.params.xy")}</span>
          <PointFields
            x={action.x}
            y={action.y}
            optional
            disabled={disabled}
            hideModeToggle
            onChangeXY={(nx, ny) => onChange({ ...action, x: nx, y: ny })}
          />
        </div>
      </InlineActionForm>
    );
  }

  if (action.type === "mouse.wheel") {
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <label className="action-detail-row">
          <span>{t("macros.params.wheelDelta")}</span>
          <WheelNumberInput
            disabled={disabled}
            value={action.delta}
            onValueChange={(n) => onChange({ ...action, delta: n })}
          />
        </label>
        <label className="action-detail-row">
          <span>{t("macros.params.wheelAxis")}</span>
          <Select
            disabled={disabled}
            value={action.axis ?? "vertical"}
            ariaLabel={t("macros.params.wheelAxis")}
            options={[
              { value: "vertical", label: t("macros.params.wheelVertical") },
              { value: "horizontal", label: t("macros.params.wheelHorizontal") },
            ]}
            onChange={(v) =>
              onChange({
                ...action,
                axis: v === "horizontal" ? "horizontal" : "vertical",
              })
            }
          />
        </label>
        <div className="action-detail-row action-detail-xy inline-click-row--xy">
          <span>{t("macros.params.xy")}</span>
          <PointFields
            x={action.x}
            y={action.y}
            optional
            disabled={disabled}
            hideModeToggle
            onChangeXY={(nx, ny) => onChange({ ...action, x: nx, y: ny })}
          />
        </div>
      </InlineActionForm>
    );
  }

  if (action.type === "delay") {
    const delayPresets = [50, 100, 250, 500] as const;
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <label className="action-detail-row">
          <span>{t("macros.params.durationMs")}</span>
          <span className="action-cell-inline-unit">
            <WheelNumberInput
              min={0}
              disabled={disabled}
              value={action.ms}
              onValueChange={(n) => onChange({ ...action, ms: n })}
            />
            <span className="action-cell-unit">
              {t("macros.params.unitMs")}
            </span>
          </span>
        </label>
        <div className="action-detail-row">
          <span>{t("macros.params.unitMs")}</span>
          <Segmented
            ariaLabel={t("macros.params.durationMs")}
            value={
              delayPresets.includes(action.ms as (typeof delayPresets)[number])
                ? String(action.ms)
                : ""
            }
            disabled={disabled}
            options={delayPresets.map((ms) => ({
              value: String(ms),
              label: String(ms),
            }))}
            onChange={(v) => onChange({ ...action, ms: Number(v) })}
          />
        </div>
      </InlineActionForm>
    );
  }

  if (action.type === "http.request") {
    return (
      <InlineActionForm className="action-detail-http">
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
        <details className="inline-click-advanced">
          <summary className="inline-click-advanced-summary">
            <SlidersHorizontal size={13} aria-hidden />
            {t("macros.params.httpHeaders")}
          </summary>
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
        </details>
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
    const args = action.args ?? [];
    const returns = action.returns ?? [];
    return (
      <InspectorSection
        title={t("macros.action.title.macroRun")}
        icon={<SlidersHorizontal size={15} />}
      >
        <LibraryIdPickerProps
          kind="macro"
          label={t("macros.params.macroId")}
          tip={t("macros.params.macroRunTip")}
          value={action.macroId}
          disabled={disabled}
          emptyLabel={t("macros.library.choose")}
          onChange={(macroId) => onChange({ ...action, macroId })}
        />
        <div className="props-grid macro-run-io">
          <strong className="macro-run-io-label">{t("macros.params.macroArgs")}</strong>
          {args.map((row, i) => (
            <div key={`arg-${i}`} className="macro-run-io-row">
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.varName")}
                value={row.name}
                onChange={(e) => {
                  const next = args.slice();
                  next[i] = { ...row, name: e.target.value };
                  onChange({ ...action, args: next });
                }}
              />
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.varValue")}
                value={
                  typeof row.value === "string"
                    ? row.value
                    : typeof row.value === "object"
                      ? JSON.stringify(row.value)
                      : String(row.value)
                }
                onChange={(e) => {
                  const next = args.slice();
                  next[i] = { ...row, value: parseLit(e.target.value) };
                  onChange({ ...action, args: next });
                }}
              />
              <button
                type="button"
                className="caster-btn caster-btn-ghost"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...action,
                    args: args.filter((_, j) => j !== i),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={() =>
              onChange({
                ...action,
                args: [...args, { name: "", value: "" }],
              })
            }
          >
            {t("macros.params.macroArgAdd")}
          </button>
          <strong className="macro-run-io-label">
            {t("macros.params.macroReturns")}
          </strong>
          {returns.map((row, i) => (
            <div key={`ret-${i}`} className="macro-run-io-row">
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.macroReturnFrom")}
                value={row.from}
                onChange={(e) => {
                  const next = returns.slice();
                  next[i] = { ...row, from: e.target.value };
                  onChange({ ...action, returns: next });
                }}
              />
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.macroReturnTo")}
                value={row.to}
                onChange={(e) => {
                  const next = returns.slice();
                  next[i] = { ...row, to: e.target.value };
                  onChange({ ...action, returns: next });
                }}
              />
              <button
                type="button"
                className="caster-btn caster-btn-ghost"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...action,
                    returns: returns.filter((_, j) => j !== i),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={() =>
              onChange({
                ...action,
                returns: [...returns, { from: "", to: "" }],
              })
            }
          >
            {t("macros.params.macroReturnAdd")}
          </button>
        </div>
      </InspectorSection>
    );
  }

  if (action.type === "function.call") {
    const args = action.args ?? [];
    const returns = action.returns ?? [];
    return (
      <InspectorSection
        title={t("macros.action.title.functionCall")}
        icon={<SlidersHorizontal size={15} />}
      >
        <LibraryIdPickerProps
          kind="macro"
          functionsOnly
          label={t("macros.params.functionId")}
          tip={t("macros.params.functionCallTip")}
          value={action.functionId}
          disabled={disabled}
          emptyLabel={t("macros.library.choose")}
          onChange={(functionId) => {
            onChange({ ...action, functionId });
            if (!functionId) return;
            void invoke<{ params?: string[] }>("peek_saved_macro", {
              name: functionId,
            })
              .then((doc) => {
                const params = doc.params ?? [];
                if (params.length === 0) return;
                const prev = new Map(
                  (action.args ?? []).map((row) => [row.name, row.value]),
                );
                onChange({
                  ...action,
                  functionId,
                  args: params.map((name) => ({
                    name,
                    value: prev.get(name) ?? "",
                  })),
                });
              })
              .catch(() => undefined);
          }}
        />
        <div className="props-grid macro-run-io">
          <strong className="macro-run-io-label">{t("macros.params.macroArgs")}</strong>
          {args.map((row, i) => (
            <div key={`farg-${i}`} className="macro-run-io-row">
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.varName")}
                value={row.name}
                onChange={(e) => {
                  const next = args.slice();
                  next[i] = { ...row, name: e.target.value };
                  onChange({ ...action, args: next });
                }}
              />
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.varValue")}
                value={
                  typeof row.value === "string"
                    ? row.value
                    : typeof row.value === "object"
                      ? JSON.stringify(row.value)
                      : String(row.value)
                }
                onChange={(e) => {
                  const next = args.slice();
                  next[i] = { ...row, value: parseLit(e.target.value) };
                  onChange({ ...action, args: next });
                }}
              />
              <button
                type="button"
                className="caster-btn caster-btn-ghost"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...action,
                    args: args.filter((_, j) => j !== i),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={() =>
              onChange({
                ...action,
                args: [...args, { name: "", value: "" }],
              })
            }
          >
            {t("macros.params.macroArgAdd")}
          </button>
          <strong className="macro-run-io-label">
            {t("macros.params.macroReturns")}
          </strong>
          {returns.map((row, i) => (
            <div key={`fret-${i}`} className="macro-run-io-row">
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.macroReturnFrom")}
                value={row.from}
                onChange={(e) => {
                  const next = returns.slice();
                  next[i] = { ...row, from: e.target.value };
                  onChange({ ...action, returns: next });
                }}
              />
              <input
                type="text"
                disabled={disabled}
                placeholder={t("macros.params.macroReturnTo")}
                value={row.to}
                onChange={(e) => {
                  const next = returns.slice();
                  next[i] = { ...row, to: e.target.value };
                  onChange({ ...action, returns: next });
                }}
              />
              <button
                type="button"
                className="caster-btn caster-btn-ghost"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...action,
                    returns: returns.filter((_, j) => j !== i),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={() =>
              onChange({
                ...action,
                returns: [...returns, { from: "", to: "" }],
              })
            }
          >
            {t("macros.params.macroReturnAdd")}
          </button>
        </div>
      </InspectorSection>
    );
  }

  if (action.type === "event.emit") {
    return (
      <InspectorSection
        title={t("macros.action.title.eventEmit")}
        icon={<SlidersHorizontal size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field">
            <span>{t("macros.params.eventName")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.eventPayload")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.payload ?? ""}
              onChange={(e) =>
                onChange({
                  ...action,
                  payload: e.target.value.trim() || undefined,
                })
              }
            />
          </label>
        </div>
      </InspectorSection>
    );
  }

  if (action.type === "event.wait") {
    return (
      <InspectorSection
        title={t("macros.action.title.eventWait")}
        icon={<SlidersHorizontal size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field">
            <span>{t("macros.params.eventName")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.eventTimeout")}</span>
            <WheelNumberInput
              disabled={disabled}
              min={1}
              value={action.timeoutMs ?? 30000}
              onValueChange={(n) =>
                onChange({
                  ...action,
                  timeoutMs: Number.isFinite(n)
                    ? Math.max(1, Math.floor(n))
                    : 30000,
                })
              }
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.eventDestVar")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.destVar ?? ""}
              onChange={(e) =>
                onChange({
                  ...action,
                  destVar: e.target.value.trim() || undefined,
                })
              }
            />
          </label>
        </div>
      </InspectorSection>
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

  if (action.type === "click.loop") {
    return (
      <ClickLoopProps
        action={action}
        disabled={disabled}
        onChange={onChange}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    );
  }

  if (action.type === "click.point") {
    return (
      <ClickPointProps
        action={action}
        disabled={disabled}
        onChange={onChange}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    );
  }

  if (action.type === "click.zone") {
    return (
      <ClickZoneProps
        action={action}
        disabled={disabled}
        onChange={onChange}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    );
  }

  if (action.type === "click.pixelGate") {
    return (
      <ClickPixelGateProps
        action={action}
        disabled={disabled}
        onChange={onChange}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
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
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onCommit={onCommit}
        onCancel={onCancel}
      />
    );
  }

  if (action.type === "text.type" || action.type === "meta.comment") {
    const label =
      action.type === "text.type"
        ? t("macros.action.title.textType")
        : t("macros.action.title.metaComment");
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <label className="action-detail-row">
          <span>{label}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.text}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </label>
        {action.type === "text.type" ? (
          <>
            <label className="action-detail-row">
              <span>{t("macros.params.typeInterval")}</span>
              <WheelNumberInput
                disabled={disabled}
                min={0}
                value={action.intervalMs ?? 0}
                onValueChange={(n) =>
                  onChange({
                    ...action,
                    intervalMs: Math.max(0, Math.floor(n)) || undefined,
                  })
                }
              />
            </label>
            <label className="action-detail-row">
              <span>{t("macros.params.typeJitter")}</span>
              <WheelNumberInput
                disabled={disabled}
                min={0}
                value={action.jitterMs ?? 0}
                onValueChange={(n) =>
                  onChange({
                    ...action,
                    jitterMs: Math.max(0, Math.floor(n)) || undefined,
                  })
                }
              />
            </label>
          </>
        ) : null}
      </InlineActionForm>
    );
  }

  if (action.type === "clipboard.set") {
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <label className="action-detail-row">
          <span>{t("macros.params.clipboardText")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.text}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </label>
      </InlineActionForm>
    );
  }

  if (action.type === "clipboard.get") {
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <div className="inline-click-row">
          <label className="caster-field inline-click-opt">
            <span>{t("macros.params.operandVar")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </label>
        </div>
      </InlineActionForm>
    );
  }

  if (action.type === "var.set") {
    return (
      <InlineActionForm
        className="inline-action-form--dense"
        footer={
          <DisclosureFooter
            disabled={disabled}
            onCommit={onCommit}
            onCancel={onCancel}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        }
      >
        <div className="inline-click-row">
          <label className="caster-field inline-click-opt">
            <span>{t("macros.params.varName")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </label>
          <label className="caster-field inline-click-opt">
            <span>{t("macros.params.varValue")}</span>
            <input
              type="text"
              disabled={disabled}
              value={
                typeof action.value === "string"
                  ? action.value
                  : typeof action.value === "object"
                    ? JSON.stringify(action.value)
                    : String(action.value)
              }
              onChange={(e) =>
                onChange({ ...action, value: parseLit(e.target.value) })
              }
            />
          </label>
        </div>
      </InlineActionForm>
    );
  }

  if (action.type === "meta.group") {
    return (
      <InspectorSection
        title={t("macros.action.title.metaGroup")}
        icon={<SlidersHorizontal size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field">
            <span>{t("macros.params.groupName")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </label>
          <label className="caster-field">
            <span>{t("macros.params.groupColor")}</span>
            <input
              type="text"
              disabled={disabled}
              placeholder="#4f8cff"
              value={action.color ?? ""}
              onChange={(e) =>
                onChange({
                  ...action,
                  color: e.target.value.trim() || undefined,
                })
              }
            />
          </label>
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled || (action.actions ?? []).length === 0}
            onClick={() => {
              void invoke<{ name: string }>("create_function_from_group", {
                name: action.name || "Fonction",
                actions: action.actions ?? [],
              })
                .then((created) => {
                  onChange({
                    id: action.id,
                    type: "function.call",
                    functionId: created.name,
                    enabled: action.enabled,
                    repeat: action.repeat,
                    note: action.note,
                    breakpoint: action.breakpoint,
                  });
                })
                .catch(() => undefined);
            }}
          >
            {t("macros.params.convertGroupToFunction")}
          </button>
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

  if (action.type === "window.click") {
    const button = (action.button ?? "left") as MouseButton;
    return (
      <InlineActionForm>
        <p className="inline-action-hint">{t("macros.params.multiClickHint")}</p>
        <InlineField label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.detailCard.windowExe")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.exe ?? ""}
            onChange={(e) =>
              onChange({
                ...action,
                exe: e.target.value.trim() ? e.target.value : undefined,
              })
            }
          />
        </InlineField>
        <label className="action-detail-row">
          <span>{t("macros.params.button")}</span>
          <Select
            disabled={disabled}
            value={button}
            ariaLabel={t("macros.params.button")}
            options={[
              { value: "left", label: t("macros.action.button.left") },
              { value: "right", label: t("macros.action.button.right") },
              { value: "middle", label: t("macros.action.button.middlePanel") },
            ]}
            onChange={(next) =>
              onChange({ ...action, button: next as MouseButton })
            }
          />
        </label>
        <div className="action-detail-row action-detail-xy">
          <span>{t("macros.params.xy")}</span>
          <PointFields
            x={action.x}
            y={action.y}
            disabled={disabled}
            hideModeToggle
            onChangeXY={(nx, ny) =>
              onChange({
                ...action,
                x: nx ?? action.x,
                y: ny ?? action.y,
              })
            }
          />
        </div>
        <label className="action-detail-row">
          <span>{t("macros.detailCard.repeatCount")}</span>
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
      </InlineActionForm>
    );
  }

  if (action.type === "window.key") {
    const mods = modsOf(action);
    return (
      <InlineActionForm>
        <p className="inline-action-hint">{t("macros.params.multiClickHint")}</p>
        <InlineField label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.detailCard.windowExe")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.exe ?? ""}
            onChange={(e) =>
              onChange({
                ...action,
                exe: e.target.value.trim() ? e.target.value : undefined,
              })
            }
          />
        </InlineField>
        <label className="action-detail-row">
          <span>{t("macros.params.key")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.key}
            onChange={(e) => onChange({ ...action, key: e.target.value })}
          />
        </label>
        <div className="action-detail-row action-props-key-mods">
          <span>Ctrl / Alt / Shift / Win</span>
          <div className="action-detail-mod-switches">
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
            <Switch
              checked={!!mods.win}
              disabled={disabled}
              label="Win"
              onChange={(checked) =>
                onChange({ ...action, mods: { ...mods, win: checked } })
              }
            />
          </div>
        </div>
      </InlineActionForm>
    );
  }

  if (action.type === "mouse.multiClick") {
    const points = action.points.length >= 2 ? action.points : [
      { x: 0, y: 0, button: "left" as const },
      { x: 100, y: 0, button: "left" as const },
    ];
    return (
      <InlineActionForm>
        <p className="inline-action-hint">{t("macros.params.multiClickHint")}</p>
        <InlineField label={t("macros.params.windowTitleOptional")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title ?? ""}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) =>
              onChange({
                ...action,
                title: e.target.value.trim() ? e.target.value : null,
              })
            }
          />
        </InlineField>
        <InlineField label={t("macros.detailCard.windowExe")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.exe ?? ""}
            onChange={(e) =>
              onChange({
                ...action,
                exe: e.target.value.trim() ? e.target.value : undefined,
              })
            }
          />
        </InlineField>
        <div className="action-detail-section">
          <h3 className="action-detail-section-title">
            {t("macros.params.multiClickPoints")}
          </h3>
          {points.map((pt, idx) => (
            <div key={idx} className="action-detail-row action-detail-xy">
              <span>#{idx + 1}</span>
              <div className="action-props-xy-row">
                <PointFields
                  x={pt.x}
                  y={pt.y}
                  disabled={disabled}
                  hideModeToggle
                  onChangeXY={(nx, ny) => {
                    const next = points.map((p, i) =>
                      i === idx
                        ? { ...p, x: nx ?? p.x, y: ny ?? p.y }
                        : p,
                    );
                    onChange({ ...action, points: next });
                  }}
                />
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost action-props-pick-btn"
                  disabled={disabled || points.length <= 2}
                  title={t("macros.params.multiClickRemovePoint")}
                  aria-label={t("macros.params.multiClickRemovePoint")}
                  onClick={() => {
                    if (points.length <= 2) return;
                    onChange({
                      ...action,
                      points: points.filter((_, i) => i !== idx),
                    });
                  }}
                >
                  <Trash2 size={13} aria-hidden />
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={() => {
              const last = points[points.length - 1];
              onChange({
                ...action,
                points: [
                  ...points,
                  {
                    x: (last?.x ?? 0) + 40,
                    y: last?.y ?? 0,
                    button: last?.button ?? "left",
                  },
                ],
              });
            }}
          >
            <Plus size={13} aria-hidden />
            {t("macros.params.multiClickAddPoint")}
          </button>
        </div>
        <label className="action-detail-row">
          <span>{t("macros.params.postDelayShort")}</span>
          <span className="inline-click-jitter-amt">
            <WheelNumberInput
              disabled={disabled}
              min={0}
              value={action.postDelayMs ?? 0}
              onValueChange={(n) =>
                onChange({
                  ...action,
                  postDelayMs: Math.max(0, Math.floor(n)),
                })
              }
            />
            <span>{t("macros.params.unitMs")}</span>
          </span>
        </label>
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
      <ScreenImageProps
        action={action}
        disabled={disabled}
        onChange={onChange}
        onCommit={onCommit}
        onCancel={onCancel}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
      />
    );
  }

  if (action.type === "mouse.moveRelative") {
    return (
      <InlineActionForm>
        <label className="action-detail-row">
          <span>dX</span>
          <WheelNumberInput
            disabled={disabled}
            value={action.dx}
            onValueChange={(n) => onChange({ ...action, dx: Math.floor(n) })}
          />
        </label>
        <label className="action-detail-row">
          <span>dY</span>
          <WheelNumberInput
            disabled={disabled}
            value={action.dy}
            onValueChange={(n) => onChange({ ...action, dy: Math.floor(n) })}
          />
        </label>
      </InlineActionForm>
    );
  }

  if (action.type === "timer.start") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.varName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "timer.read") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.varName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.destVar")} full>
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

  if (action.type === "log.write") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.message")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.message}
            onChange={(e) => onChange({ ...action, message: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  if (action.type === "file.exists") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.filePath")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.destVar")} full>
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

  if (action.type === "input.until") {
    return (
      <InlineActionForm>
        <label className="action-detail-row">
          <span>{t("macros.detailCard.repeatMode")}</span>
          <Select
            disabled={disabled}
            value={action.kind ?? "key"}
            ariaLabel={t("macros.action.title.inputUntil")}
            options={[
              { value: "key", label: t("macros.action.title.keyTap") },
              { value: "mouse", label: t("macros.action.title.mouseClick") },
            ]}
            onChange={(v) =>
              onChange({ ...action, kind: v === "mouse" ? "mouse" : "key" })
            }
          />
        </label>
        {(action.kind ?? "key") === "mouse" ? (
          <label className="action-detail-row">
            <span>{t("macros.params.button")}</span>
            <Select
              disabled={disabled}
              value={action.button ?? "left"}
              ariaLabel={t("macros.params.button")}
              options={[
                { value: "left", label: t("macros.action.button.left") },
                { value: "right", label: t("macros.action.button.right") },
                { value: "middle", label: t("macros.action.button.middlePanel") },
              ]}
              onChange={(v) =>
                onChange({
                  ...action,
                  button: v as "left" | "right" | "middle",
                })
              }
            />
          </label>
        ) : (
          <InlineField label={t("macros.params.key")} full>
            <input
              type="text"
              disabled={disabled}
              value={action.key ?? ""}
              onChange={(e) => onChange({ ...action, key: e.target.value })}
            />
          </InlineField>
        )}
        <ConditionEditor
          condition={action.condition}
          disabled={disabled}
          layout="stack"
          onChange={(condition) => onChange({ ...action, condition })}
        />
      </InlineActionForm>
    );
  }

  if (isCatalogAction(action.type)) {
    return (
      <CatalogActionProps
        action={action}
        disabled={disabled}
        hideCondition={hideCondition}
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
      <div className="action-detail-row">
        <span>{t("macros.params.processWait")}</span>
        <Switch
          checked={action.wait !== false}
          disabled={disabled}
          aria-label={t("macros.params.processWait")}
          onChange={(checked) =>
            onChange({
              ...action,
              wait: checked,
              timeoutMs: checked ? action.timeoutMs : undefined,
            })
          }
        />
      </div>
      {action.wait !== false ? (
        <label className="action-detail-row">
          <span>{t("macros.params.processTimeout")}</span>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 0}
            onValueChange={(n) =>
              onChange({
                ...action,
                timeoutMs:
                  Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined,
              })
            }
          />
        </label>
      ) : null}
    </InlineActionForm>
  );
}

function ScreenImageProps({
  action,
  disabled,
  onChange,
  onCommit,
  onCancel,
  onDuplicate,
  onDelete,
}: {
  action: Extract<MacroAction, { type: "screen.image" }>;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
  onCommit?: () => void;
  onCancel?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);

  const captureTemplate = useCallback(async () => {
    if (disabled || busy) return;
    setBusy(true);
    try {
      const picked = await pickScreenPointDetailed();
      if (!picked.ok) return;
      const path = await invoke<string>("capture_template_png_at", {
        x: picked.point.x,
        y: picked.point.y,
        size: 64,
      });
      const half = 32;
      onChange({
        ...action,
        path,
        x: picked.point.x - half,
        y: picked.point.y - half,
        x2: picked.point.x + half,
        y2: picked.point.y + half,
      });
    } catch {
      /* ignore */
    } finally {
      setBusy(false);
    }
  }, [action, busy, disabled, onChange]);

  return (
    <InlineActionForm
      hint={t("macros.params.imageCaptureHint")}
      footer={
        <DisclosureFooter
          disabled={disabled}
          onCommit={onCommit}
          onCancel={onCancel}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
      }
    >
      <InlineZone label={t("macros.params.zonePrimary")}>
        <InlineField
          label={t("macros.params.imagePath")}
          full
          hint={t("macros.params.imagePathHint")}
        >
          <div className="action-props-path-row">
            <input
              type="text"
              disabled={disabled}
              value={action.path}
              placeholder="C:\\templates\\btn.png"
              onChange={(e) => onChange({ ...action, path: e.target.value })}
            />
            <button
              type="button"
              className="caster-btn caster-btn-ghost"
              disabled={disabled || busy}
              onClick={() => void captureTemplate()}
            >
              {t("macros.params.imageCapture")}
            </button>
          </div>
        </InlineField>
        <InlineField
          label={t("macros.params.imageRegionStart")}
          full
          hint={t("macros.params.imageCoordsHint")}
        >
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
        <InlineField
          label={t("macros.params.imageThreshold")}
          hint={t("macros.params.imageThresholdHint")}
        >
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

function LibraryIdPickerProps({
  kind,
  functionsOnly,
  label,
  tip,
  value,
  disabled,
  emptyLabel,
  onChange,
}: {
  kind: "macro" | "clicker";
  functionsOnly?: boolean;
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
      .then(async (dto) => {
        let next = (dto.items ?? [])
          .filter((i) => i.id)
          .map((i) => ({ id: i.id, name: i.name || i.id }));
        if (functionsOnly) {
          const kept: { id: string; name: string }[] = [];
          for (const item of next) {
            try {
              const doc = await invoke<{ kind?: string }>("peek_saved_macro", {
                name: item.id,
              });
              if (doc.kind === "function") kept.push(item);
            } catch {
              /* skip unreadable */
            }
          }
          next = kept;
        }
        if (!cancelled) setItems(next);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, functionsOnly]);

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
