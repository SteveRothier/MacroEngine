import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Check,
  CircleDot,
  Clock,
  Keyboard,
  Mouse,
  MousePointer2,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from "lucide-react";
import { useT } from "../i18n";
import { Switch } from "../ui";
import { Select } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { actionTitle, actionTone } from "./actionLabels";
import { ActionProps } from "./ActionProps";
import { ActionPointPreview } from "./ActionPointPreview";
import { actionPreviewPoint } from "./actionPreviewPoint";
import { ConditionEditor } from "./ConditionEditor";
import {
  actionIsEnabled,
  actionRepeatCount,
  type Condition,
  type MacroAction,
} from "./types";

type TabId = "properties" | "conditions" | "advanced";

type Props = {
  action: MacroAction;
  open: boolean;
  disabled?: boolean;
  title?: string;
  pinned?: boolean;
  style?: CSSProperties;
  onChange: (next: MacroAction) => void;
  onApply: () => void;
  onReset: () => void;
  onCancel: () => void;
  onPinnedChange?: (pinned: boolean) => void;
  breakpointWhen?: Condition;
  onBreakpointWhenChange?: (next: Condition | undefined) => void;
  actionOnError?: "stop" | "continue" | "retry" | "retryDelay" | "goto";
  onActionOnErrorChange?: (
    next: "stop" | "continue" | "retry" | "retryDelay" | "goto" | undefined,
  ) => void;
  actionRetryDelayMs?: number;
  onActionRetryDelayChange?: (next: number | undefined) => void;
  actionOnErrorGoto?: string;
  onActionOnErrorGotoChange?: (next: string | undefined) => void;
  actionMaxRetries?: number;
  onActionMaxRetriesChange?: (next: number | undefined) => void;
};

function actionHasCondition(action: MacroAction): boolean {
  return (
    action.type === "control.if" ||
    action.type === "control.while" ||
    action.type === "wait.until"
  );
}

function actionHasAdvanced(_action: MacroAction): boolean {
  return true;
}

function actionIcon(type: MacroAction["type"]): LucideIcon {
  if (type.startsWith("mouse.") || type.startsWith("window.click")) {
    return type === "mouse.click" ? Mouse : MousePointer2;
  }
  if (type.startsWith("key.") || type === "text.type" || type === "window.key") {
    return Keyboard;
  }
  if (type === "delay" || type.startsWith("wait.")) return Clock;
  return CircleDot;
}

export function ActionDetailCard({
  action,
  open,
  disabled,
  title,
  style,
  onChange,
  onApply,
  onReset,
  onCancel,
  breakpointWhen,
  onBreakpointWhenChange,
  actionOnError,
  onActionOnErrorChange,
  actionRetryDelayMs,
  onActionRetryDelayChange,
  actionOnErrorGoto,
  onActionOnErrorGotoChange,
  actionMaxRetries,
  onActionMaxRetriesChange,
}: Props) {
  const t = useT();
  const [tab, setTab] = useState<TabId>("properties");
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const hasConditions = actionHasCondition(action);
  const hasAdvanced = actionHasAdvanced(action);
  const heading = title ?? actionTitle(action.type, t);
  const point = actionPreviewPoint(action);
  const Icon = actionIcon(action.type);
  const tone = actionTone(action.type);
  const lead =
    action.type === "mouse.click"
      ? t("macros.detailCard.clickLead")
      : t(
          tone === "mouse" ||
            tone === "wait" ||
            tone === "key" ||
            tone === "logic" ||
            tone === "data" ||
            tone === "system"
            ? `macros.action.lead.${tone}`
            : "macros.action.lead.run",
        );

  useEffect(() => {
    setTab(
      action.type === "control.if" || action.type === "control.while"
        ? "conditions"
        : "properties",
    );
  }, [action.id, action.type]);

  useEffect(() => {
    if (tab !== "advanced" || !bodyRef.current) return;
    for (const el of bodyRef.current.querySelectorAll(
      "details.inline-click-advanced",
    )) {
      (el as HTMLDetailsElement).open = true;
    }
  }, [tab, action.id, action.type]);

  const tabs: { id: TabId; label: string; icon: LucideIcon }[] = [
    {
      id: "properties",
      label: t("macros.detailCard.general"),
      icon: Settings,
    },
  ];
  if (hasConditions) {
    tabs.push({
      id: "conditions",
      label: t("macros.detailCard.conditions"),
      icon: SlidersHorizontal,
    });
  }
  if (hasAdvanced) {
    tabs.push({
      id: "advanced",
      label: t("macros.inspector.advanced"),
      icon: SlidersHorizontal,
    });
  }
  const activeTab = tabs.some((item) => item.id === tab) ? tab : "properties";
  const clickLike = action.type === "mouse.click";

  const setRepeat = (n: number) => {
    const next = Math.max(1, Math.min(9999, Math.floor(n)));
    onChange({ ...action, repeat: next <= 1 ? undefined : next });
  };

  return (
    <div
      className={[
        "action-list-detail-card",
        open ? "is-open" : "is-closing",
      ]
        .filter(Boolean)
        .join(" ")}
      role="dialog"
      aria-label={heading}
      style={style}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <header className="action-list-detail-card-head">
        <div className="action-list-detail-card-title-row">
          <span className="action-list-detail-card-icon" aria-hidden>
            <Icon size={16} strokeWidth={2} />
          </span>
          <div className="action-list-detail-card-titles">
            <h2 className="action-list-detail-card-title">
              {t("macros.detailCard.actionPrefix", { name: heading })}
            </h2>
            <p className="action-list-detail-card-lead">{lead}</p>
          </div>
          <button
            type="button"
            className="caster-unstyled-btn action-list-detail-card-close"
            title={t("macros.detailCard.cancel")}
            aria-label={t("macros.detailCard.cancel")}
            onClick={onCancel}
          >
            <X size={15} aria-hidden />
          </button>
        </div>
        {tabs.length > 1 ? (
          <nav
            className="action-list-detail-card-tabs"
            aria-label={heading}
            role="tablist"
          >
            {tabs.map((item) => {
              const TabIcon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === item.id}
                  className={
                    activeTab === item.id
                      ? "caster-unstyled-btn action-list-detail-tab is-active"
                      : "caster-unstyled-btn action-list-detail-tab"
                  }
                  onClick={() => setTab(item.id)}
                >
                  <TabIcon size={13} aria-hidden />
                  {item.label}
                </button>
              );
            })}
          </nav>
        ) : null}
      </header>

      <div
        ref={bodyRef}
        className="action-list-detail-card-body"
        data-tab={activeTab}
      >
        <div
          className={
            activeTab === "properties"
              ? "action-list-detail-pane is-active"
              : "action-list-detail-pane"
          }
          data-tab="properties"
          inert={activeTab !== "properties"}
          aria-hidden={activeTab !== "properties"}
        >
          <div className="action-detail-properties">
            <div className="action-detail-properties-form">
              {action.type === "control.if" ||
              action.type === "control.while" ? null : (
                <ActionProps
                  action={action}
                  disabled={disabled}
                  hideCondition={action.type === "wait.until"}
                  clickPane="general"
                  onChange={onChange}
                />
              )}
              {point && !clickLike ? (
                <div className="action-detail-inline-preview">
                  <ActionPointPreview x={point.x} y={point.y} />
                </div>
              ) : null}
              {clickLike ? null : (
                <div className="action-detail-step-meta">
                  <label className="action-detail-step-repeat">
                    <span>{t("macros.detailCard.repetition")}</span>
                    <WheelNumberInput
                      disabled={disabled}
                      min={1}
                      max={9999}
                      value={actionRepeatCount(action)}
                      onValueChange={setRepeat}
                    />
                  </label>
                  <label className="action-detail-step-switch">
                    <span>{t("macros.menu.list.enableStep")}</span>
                    <Switch
                      checked={actionIsEnabled(action)}
                      disabled={disabled}
                      aria-label={t("macros.menu.list.enableStep")}
                      onChange={(checked) =>
                        onChange({
                          ...action,
                          enabled: checked ? undefined : false,
                        })
                      }
                    />
                  </label>
                  <label className="action-detail-step-switch">
                    <span>{t("macros.menu.ctx.breakpoint")}</span>
                    <Switch
                      checked={!!action.breakpoint}
                      disabled={disabled}
                      aria-label={t("macros.menu.ctx.breakpoint")}
                      onChange={(checked) => {
                        onChange({
                          ...action,
                          breakpoint: checked ? true : undefined,
                        });
                        if (!checked) onBreakpointWhenChange?.(undefined);
                      }}
                    />
                </label>
                {action.breakpoint && onBreakpointWhenChange ? (
                  <div className="action-detail-breakpoint-when">
                    <span>{t("macros.toolbar.breakpointWhen")}</span>
                    <ConditionEditor
                      condition={
                        breakpointWhen ?? {
                          left: { var: "" },
                          op: "eq",
                          right: 1,
                        }
                      }
                      disabled={disabled}
                      layout="stack"
                      onChange={onBreakpointWhenChange}
                    />
                  </div>
                ) : null}
                </div>
              )}
            </div>
          </div>
        </div>

        {hasConditions ? (
          <div
            className={
              activeTab === "conditions"
                ? "action-list-detail-pane is-active"
                : "action-list-detail-pane"
            }
            data-tab="conditions"
            inert={activeTab !== "conditions"}
            aria-hidden={activeTab !== "conditions"}
          >
            <div className="action-list-detail-conditions">
              {action.type === "control.if" ||
              action.type === "control.while" ? (
                <ActionProps
                  action={action}
                  disabled={disabled}
                  onChange={onChange}
                />
              ) : action.type === "wait.until" ? (
                <ConditionEditor
                  condition={action.condition}
                  disabled={disabled}
                  layout="stack"
                  onChange={(condition) => onChange({ ...action, condition })}
                />
              ) : null}
            </div>
          </div>
        ) : null}

        {hasAdvanced ? (
          <div
            className={
              activeTab === "advanced"
                ? "action-list-detail-pane is-active"
                : "action-list-detail-pane"
            }
            data-tab="advanced"
            inert={activeTab !== "advanced"}
            aria-hidden={activeTab !== "advanced"}
          >
            <div className="action-detail-advanced">
              {clickLike ? (
                <ActionProps
                  action={action}
                  disabled={disabled}
                  clickPane="advanced"
                  onChange={onChange}
                />
              ) : action.type === "http.request" ||
                action.type === "click.loop" ? (
                <ActionProps
                  action={action}
                  disabled={disabled}
                  onChange={onChange}
                />
              ) : (
                <label className="action-detail-row">
                  <span>{t("macros.detailCard.comment")}</span>
                  <input
                    type="text"
                    disabled={disabled}
                    value={action.note ?? ""}
                    onChange={(e) =>
                      onChange({
                        ...action,
                        note: e.target.value.trim()
                          ? e.target.value
                          : undefined,
                      })
                    }
                  />
                </label>
              )}
              <div className="action-detail-step-meta">
                <label className="action-detail-step-switch">
                  <span>{t("macros.menu.list.enableStep")}</span>
                  <Switch
                    checked={actionIsEnabled(action)}
                    disabled={disabled}
                    aria-label={t("macros.menu.list.enableStep")}
                    onChange={(checked) =>
                      onChange({
                        ...action,
                        enabled: checked ? undefined : false,
                      })
                    }
                  />
                </label>
                <label className="action-detail-step-switch">
                  <span>{t("macros.menu.ctx.breakpoint")}</span>
                  <Switch
                    checked={!!action.breakpoint}
                    disabled={disabled}
                    aria-label={t("macros.menu.ctx.breakpoint")}
                    onChange={(checked) => {
                      onChange({
                        ...action,
                        breakpoint: checked ? true : undefined,
                      });
                      if (!checked) onBreakpointWhenChange?.(undefined);
                    }}
                  />
                </label>
                {action.breakpoint && onBreakpointWhenChange ? (
                  <div className="action-detail-breakpoint-when">
                    <span>{t("macros.toolbar.breakpointWhen")}</span>
                    <ConditionEditor
                      condition={
                        breakpointWhen ?? {
                          left: { var: "" },
                          op: "eq",
                          right: 1,
                        }
                      }
                      disabled={disabled}
                      layout="stack"
                      onChange={onBreakpointWhenChange}
                    />
                  </div>
                ) : null}
                {onActionOnErrorChange ? (
                  <label className="action-detail-row">
                    <span>{t("macros.settings.onError")}</span>
                    <Select
                      className="caster-select"
                      disabled={disabled}
                      value={actionOnError ?? ""}
                      options={[
                        {
                          value: "",
                          label: t("macros.detailCard.onErrorInherit"),
                        },
                        {
                          value: "stop",
                          label: t("macros.settings.onErrorStop"),
                        },
                        {
                          value: "continue",
                          label: t("macros.settings.onErrorContinue"),
                        },
                        {
                          value: "retry",
                          label: t("macros.settings.onErrorRetry"),
                        },
                        {
                          value: "retryDelay",
                          label: t("macros.settings.onErrorRetryDelay"),
                        },
                        {
                          value: "goto",
                          label: t("macros.settings.onErrorGoto"),
                        },
                      ]}
                      onChange={(v) =>
                        onActionOnErrorChange(
                          v
                            ? (v as
                                | "stop"
                                | "continue"
                                | "retry"
                                | "retryDelay"
                                | "goto")
                            : undefined,
                        )
                      }
                    />
                  </label>
                ) : null}
                {actionOnError === "retryDelay" && onActionRetryDelayChange ? (
                  <label className="action-detail-row">
                    <span>{t("macros.settings.retryDelayMs")}</span>
                    <WheelNumberInput
                      disabled={disabled}
                      min={0}
                      value={actionRetryDelayMs ?? 250}
                      onValueChange={(n) =>
                        onActionRetryDelayChange(
                          Math.max(0, Math.floor(n)) || undefined,
                        )
                      }
                    />
                  </label>
                ) : null}
                {actionOnError === "goto" && onActionOnErrorGotoChange ? (
                  <label className="action-detail-row">
                    <span>{t("macros.settings.onErrorGotoLabel")}</span>
                    <input
                      className="caster-input"
                      disabled={disabled}
                      value={actionOnErrorGoto ?? ""}
                      onChange={(e) =>
                        onActionOnErrorGotoChange(
                          e.target.value.trim() || undefined,
                        )
                      }
                    />
                  </label>
                ) : null}
                {(actionOnError === "retry" || actionOnError === "retryDelay") &&
                onActionMaxRetriesChange ? (
                  <label className="action-detail-row">
                    <span>{t("macros.settings.maxRetries")}</span>
                    <WheelNumberInput
                      disabled={disabled}
                      min={0}
                      value={actionMaxRetries ?? 3}
                      onValueChange={(n) =>
                        onActionMaxRetriesChange(
                          Math.max(0, Math.floor(n)),
                        )
                      }
                    />
                  </label>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <footer className="action-list-detail-card-foot">
        <button
          type="button"
          className="caster-btn caster-btn-ghost action-list-detail-card-reset"
          disabled={disabled}
          onClick={onReset}
        >
          <RotateCcw size={13} aria-hidden />
          {t("macros.detailCard.reset")}
        </button>
        <button
          type="button"
          className="caster-btn caster-btn-primary action-list-detail-card-apply"
          disabled={disabled}
          onClick={onApply}
        >
          <Check size={14} aria-hidden />
          {t("macros.detailCard.apply")}
        </button>
      </footer>
    </div>
  );
}
