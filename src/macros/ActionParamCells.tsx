import { useState, type ReactNode } from "react";
import { useT, type TFunction } from "../i18n";
import { Select, useToast } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import {
  pickScreenPointDetailed,
  type PixelPickPreview,
} from "../pick";
import { PixelPickBanner } from "../ui/PixelPickBanner";
import { ConditionEditor } from "./ConditionEditor";
import { ConditionInlineFields } from "./ConditionInlineFields";
import {
  actionColumnSummaries,
  isComplexAction,
  type ActionColumnSummaries,
} from "./actionLabels";
import {
  CONDITION_FAMILY_OPTS,
  conditionFamily,
  setConditionFamily,
  type ConditionFamily,
} from "./conditionOps";
import type { KeyMods, MacroAction } from "./types";

function mouseButtonOpts(t: TFunction) {
  return [
    { value: "left", label: t("macros.action.button.left") },
    { value: "right", label: t("macros.action.button.right") },
    { value: "middle", label: t("macros.action.button.middle") },
  ];
}

function positionOpts(t: TFunction) {
  return [
    { value: "cursor", label: t("macros.params.cursor") },
    { value: "position", label: t("macros.params.xy") },
  ];
}

type Props = {
  action: MacroAction;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
  /** Kept for call-site compatibility (row select). */
  onActivate?: () => void;
  /** @deprecated Prefer per-slot summaries from actionColumnSummaries. */
  summary?: string;
  /** Closed-row mockup: summaries only (default true). */
  summaryOnly?: boolean;
  /** Show warning mark in DÉTAIL when the row has validation errors. */
  hasError?: boolean;
};

function detailLooksLikeCoords(detail: string | undefined): boolean {
  if (!detail) return false;
  return /^X\s|-?\d/.test(detail) || detail.includes(" Y ");
}

function modsOf(action: { mods?: KeyMods }): KeyMods {
  return {
    ctrl: !!action.mods?.ctrl,
    alt: !!action.mods?.alt,
    shift: !!action.mods?.shift,
  };
}

function Col({
  slot,
  summary,
  children,
}: {
  slot: "primary" | "detail" | "extra";
  summary?: string;
  children?: ReactNode;
}) {
  const hasSummary = summary != null && summary !== "";
  const hasEditors = children != null;
  return (
    <div className={`act-col act-col--${slot}`}>
      {hasSummary ? (
        <span className="act-params-summary" title={summary}>
          {summary}
        </span>
      ) : null}
      {hasEditors ? (
        <div className="act-params-editors">{children}</div>
      ) : (
        <div className="act-params-editors act-params-editors--empty" aria-hidden />
      )}
    </div>
  );
}

function PickButton({
  disabled,
  picking,
  onPick,
  pickLabel,
  overlayLabel,
}: {
  disabled?: boolean;
  picking: boolean;
  onPick: () => void;
  pickLabel: string;
  overlayLabel: string;
}) {
  return (
    <button
      type="button"
      className={[
        "action-cell-btn",
        "action-cell-btn--pick",
        picking ? "is-capturing" : "",
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={disabled || picking}
      title={picking ? overlayLabel : pickLabel}
      aria-label={picking ? overlayLabel : pickLabel}
      onClick={() => void onPick()}
    >
      <span aria-hidden>⌖</span>
    </button>
  );
}

function useScreenPick(
  disabled: boolean | undefined,
  onChangeXY: (x: number | null, y: number | null) => void,
) {
  const t = useT();
  const toast = useToast();
  const [picking, setPicking] = useState(false);
  const [pickPreview, setPickPreview] = useState<PixelPickPreview>(null);

  async function onPickScreen() {
    if (disabled || picking) return;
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

  return { picking, pickPreview, onPickScreen, t };
}

function usePositionFields({
  x,
  y,
  optional,
  disabled,
  onChangeXY,
}: {
  x: number | null | undefined;
  y: number | null | undefined;
  optional?: boolean;
  disabled?: boolean;
  onChangeXY: (x: number | null, y: number | null) => void;
}) {
  const { picking, pickPreview, onPickScreen, t } = useScreenPick(
    disabled,
    onChangeXY,
  );
  const isCursor = optional && x == null && y == null;

  return {
    banner: (
      <PixelPickBanner
        active={picking}
        preview={pickPreview}
        showColor={false}
      />
    ),
    detail: (
      <>
        {optional ? (
          <Select
            className="action-cell-select"
            disabled={disabled || picking}
            value={isCursor ? "cursor" : "position"}
            title={t("macros.params.position")}
            ariaLabel={t("macros.params.position")}
            options={positionOpts(t)}
            onChange={(v) => {
              if (v === "cursor") onChangeXY(null, null);
              else onChangeXY(x ?? 0, y ?? 0);
            }}
          />
        ) : null}
        {!isCursor ? (
          <>
            <WheelNumberInput
              className="action-cell-input action-cell-num"
              disabled={disabled || picking}
              value={x ?? 0}
              title={t("macros.params.coordX")}
              aria-label={t("macros.params.coordX")}
              onValueChange={(n) => onChangeXY(n, y ?? 0)}
            />
            <WheelNumberInput
              className="action-cell-input action-cell-num"
              disabled={disabled || picking}
              value={y ?? 0}
              title={t("macros.params.coordY")}
              aria-label={t("macros.params.coordY")}
              onValueChange={(n) => onChangeXY(x ?? 0, n)}
            />
          </>
        ) : null}
      </>
    ),
    extra: (
      <PickButton
        disabled={disabled}
        picking={picking}
        onPick={onPickScreen}
        pickLabel={t("macros.params.pickScreen")}
        overlayLabel={t("macros.params.pickOverlay")}
      />
    ),
  };
}

function MouseButtonCols({
  action,
  disabled,
  cols,
  onChange,
}: {
  action: Extract<
    MacroAction,
    { type: "mouse.click" | "mouse.down" | "mouse.up" }
  >;
  disabled?: boolean;
  cols: ActionColumnSummaries;
  onChange: (action: MacroAction) => void;
}) {
  const t = useT();
  const pos = usePositionFields({
    x: action.x,
    y: action.y,
    optional: true,
    disabled,
    onChangeXY: (nx, ny) => onChange({ ...action, x: nx, y: ny }),
  });
  return (
    <>
      <Col slot="primary" summary={cols.primary}>
        {pos.banner}
        <Select
          className="action-cell-select"
          disabled={disabled}
          value={action.button ?? "left"}
          title={t("macros.params.button")}
          ariaLabel={t("macros.params.button")}
          options={mouseButtonOpts(t)}
          onChange={(v) =>
            onChange({
              ...action,
              button: v as "left" | "right" | "middle",
            })
          }
        />
      </Col>
      <Col slot="detail" summary={cols.detail}>
        {pos.detail}
      </Col>
      <Col slot="extra" summary={cols.extra}>
        {pos.extra}
      </Col>
    </>
  );
}

function MouseMoveCols({
  action,
  disabled,
  cols,
  onChange,
}: {
  action: Extract<MacroAction, { type: "mouse.move" }>;
  disabled?: boolean;
  cols: ActionColumnSummaries;
  onChange: (action: MacroAction) => void;
}) {
  const pos = usePositionFields({
    x: action.x,
    y: action.y,
    disabled,
    onChangeXY: (nx, ny) =>
      onChange({
        ...action,
        x: nx ?? action.x,
        y: ny ?? action.y,
      }),
  });
  return (
    <>
      <Col slot="primary" summary={cols.primary}>
        {pos.banner}
        {pos.detail}
      </Col>
      <Col slot="detail" summary={cols.detail} />
      <Col slot="extra" summary={cols.extra}>
        {pos.extra}
      </Col>
    </>
  );
}

function MouseWheelCols({
  action,
  disabled,
  cols,
  onChange,
}: {
  action: Extract<MacroAction, { type: "mouse.wheel" }>;
  disabled?: boolean;
  cols: ActionColumnSummaries;
  onChange: (action: MacroAction) => void;
}) {
  const t = useT();
  const pos = usePositionFields({
    x: action.x,
    y: action.y,
    optional: true,
    disabled,
    onChangeXY: (nx, ny) => onChange({ ...action, x: nx, y: ny }),
  });
  return (
    <>
      <Col slot="primary" summary={cols.primary}>
        {pos.banner}
        <WheelNumberInput
          className="action-cell-input action-cell-num"
          disabled={disabled}
          value={action.delta}
          title={t("macros.params.wheelDeltaShort")}
          aria-label={t("macros.params.wheelDeltaAria")}
          onValueChange={(n) => onChange({ ...action, delta: n })}
        />
      </Col>
      <Col slot="detail" summary={cols.detail}>
        {pos.detail}
      </Col>
      <Col slot="extra" summary={cols.extra}>
        {pos.extra}
      </Col>
    </>
  );
}

/** Param cells: closed rows = ACTION / DÉTAIL summaries; editors live in expand. */
export function ActionParamCells({
  action,
  disabled,
  onChange,
  summaryOnly = true,
  hasError = false,
}: Props) {
  const t = useT();
  const cols = actionColumnSummaries(action, t);

  if (summaryOnly) {
    if (action.type === "delay") {
      const pct = Math.max(
        4,
        Math.min(100, (Math.max(0, action.ms) / 1000) * 100),
      );
      return (
        <>
          <Col slot="primary" summary={cols.primary} />
          <div className="act-col act-col--detail">
            {hasError ? (
              <span className="act-detail-warn" title={t("macros.validation.chipNegativeDelay")}>
                <span className="act-detail-warn-mark" aria-hidden>
                  △
                </span>
                {t("macros.action.detail.invalid")}
              </span>
            ) : (
              <span
                className="act-delay-bar"
                style={{ ["--delay-pct" as string]: `${pct}%` }}
                title={`${action.ms} ${t("macros.params.unitMs")}`}
                aria-hidden
              />
            )}
          </div>
        </>
      );
    }
    const detail =
      cols.detail === "delay-bar" ? undefined : cols.detail;
    const showCrosshair = detailLooksLikeCoords(detail);
    return (
      <>
        <Col slot="primary" summary={cols.primary} />
        <div className="act-col act-col--detail">
          {detail ? (
            <span className="act-params-summary" title={detail}>
              {hasError ? (
                <span className="act-detail-warn-mark" aria-hidden>
                  △
                </span>
              ) : null}
              {showCrosshair && !hasError ? (
                <span className="act-detail-crosshair" aria-hidden>
                  ⌖
                </span>
              ) : null}
              {detail}
            </span>
          ) : hasError ? (
            <span className="act-detail-warn">
              <span className="act-detail-warn-mark" aria-hidden>
                △
              </span>
              {t("macros.action.detail.invalid")}
            </span>
          ) : (
            <div
              className="act-params-editors act-params-editors--empty"
              aria-hidden
            />
          )}
        </div>
      </>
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
        <Col slot="primary" summary={cols.primary}>
          <Select
            className="action-cell-select caster-condition-family"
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
        </Col>
        <Col slot="detail" summary={cols.detail}>
          <div className="act-col-condition">
            {family === "compare" ? (
              <ConditionEditor
                condition={action.condition}
                disabled={disabled}
                onChange={(condition) => onChange({ ...action, condition })}
              />
            ) : (
              <ConditionInlineFields
                condition={action.condition}
                disabled={disabled}
                onChange={(condition) => onChange({ ...action, condition })}
              />
            )}
          </div>
        </Col>
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (isComplexAction(action.type)) {
    return (
      <>
        <Col slot="primary" summary={cols.primary} />
        <Col slot="detail" summary={cols.detail} />
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (action.type === "delay") {
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <span className="action-cell-inline-unit">
            <WheelNumberInput
              className="action-cell-input action-cell-num action-cell-num--wide"
              min={0}
              disabled={disabled}
              value={action.ms}
              title={t("macros.params.durationMs")}
              aria-label={t("macros.params.durationMsAria")}
              onValueChange={(n) => onChange({ ...action, ms: n })}
            />
            <span className="action-cell-unit">{t("macros.params.unitMs")}</span>
          </span>
        </Col>
        <Col slot="detail" summary={cols.detail} />
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (
    action.type === "mouse.click" ||
    action.type === "mouse.down" ||
    action.type === "mouse.up"
  ) {
    return (
      <MouseButtonCols
        action={action}
        disabled={disabled}
        cols={cols}
        onChange={onChange}
      />
    );
  }

  if (action.type === "mouse.move") {
    return (
      <MouseMoveCols
        action={action}
        disabled={disabled}
        cols={cols}
        onChange={onChange}
      />
    );
  }

  if (action.type === "mouse.wheel") {
    return (
      <MouseWheelCols
        action={action}
        disabled={disabled}
        cols={cols}
        onChange={onChange}
      />
    );
  }

  if (
    action.type === "key.tap" ||
    action.type === "key.down" ||
    action.type === "key.up"
  ) {
    const mods = modsOf(action);
    const toggleMod = (key: keyof KeyMods) => {
      if (disabled) return;
      onChange({ ...action, mods: { ...mods, [key]: !mods[key] } });
    };
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <input
            className="action-cell-input action-cell-key"
            type="text"
            disabled={disabled}
            value={action.key}
            title={t("macros.params.key")}
            aria-label={t("macros.params.keyAria")}
            onChange={(e) => onChange({ ...action, key: e.target.value })}
          />
        </Col>
        <Col slot="detail" summary={cols.detail}>
          <div className="action-cell-mods" role="group" aria-label="Modifiers">
            {(
              [
                ["ctrl", "Ctrl"],
                ["alt", "Alt"],
                ["shift", "Shift"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={["action-cell-mod", mods[key] ? "is-on" : ""]
                  .filter(Boolean)
                  .join(" ")}
                disabled={disabled}
                aria-pressed={mods[key]}
                title={label}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMod(key);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </Col>
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (action.type === "text.type") {
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <input
            className="action-cell-input action-cell-text"
            type="text"
            disabled={disabled}
            value={action.text}
            title={t("macros.action.title.textType")}
            aria-label={t("macros.action.title.textType")}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </Col>
        <Col slot="detail" summary={cols.detail} />
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (action.type === "meta.comment") {
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <input
            className="action-cell-input action-cell-text"
            type="text"
            disabled={disabled}
            value={action.text}
            title={t("macros.action.title.metaComment")}
            aria-label={t("macros.action.title.metaComment")}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </Col>
        <Col slot="detail" summary={cols.detail} />
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (action.type === "clipboard.set") {
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <input
            className="action-cell-input action-cell-text"
            type="text"
            disabled={disabled}
            value={action.text}
            title={t("macros.params.clipboardText")}
            aria-label={t("macros.params.clipboardTextAria")}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </Col>
        <Col slot="detail" summary={cols.detail} />
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (action.type === "clipboard.get") {
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <input
            className="action-cell-input action-cell-key"
            type="text"
            disabled={disabled}
            value={action.name}
            title={t("macros.params.operandVar")}
            aria-label={t("macros.params.varNameAria")}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </Col>
        <Col slot="detail" summary={cols.detail} />
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  if (action.type === "var.set") {
    return (
      <>
        <Col slot="primary" summary={cols.primary}>
          <input
            className="action-cell-input action-cell-key"
            type="text"
            disabled={disabled}
            value={action.name}
            title={t("macros.params.varName")}
            aria-label={t("macros.params.varNameAria")}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </Col>
        <Col slot="detail" summary={cols.detail}>
          <input
            className="action-cell-input action-cell-text"
            type="text"
            disabled={disabled}
            value={String(action.value)}
            title={t("macros.params.varValue")}
            aria-label={t("macros.params.varValue")}
            onChange={(e) => {
              const raw = e.target.value;
              let value: string | number | boolean = raw;
              if (raw === "true") value = true;
              else if (raw === "false") value = false;
              else if (raw.trim() !== "" && !Number.isNaN(Number(raw))) {
                value = Number(raw);
              }
              onChange({ ...action, value });
            }}
          />
        </Col>
        <Col slot="extra" summary={cols.extra} />
      </>
    );
  }

  return (
    <>
      <Col slot="primary" summary={cols.primary} />
      <Col slot="detail" summary={cols.detail} />
      <Col slot="extra" summary={cols.extra} />
    </>
  );
}
