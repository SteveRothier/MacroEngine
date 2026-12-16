import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n";
import { actionTitle } from "./actionLabels";
import { ActionProps } from "./ActionProps";
import { ControlFlowAdvancedProps } from "./ControlFlowAdvancedProps";
import { ConditionEditor } from "./ConditionEditor";
import type { MacroAction } from "./types";

type TabId = "principal" | "advanced" | "conditions" | "comment";

type Props = {
  action: MacroAction;
  open: boolean;
  disabled?: boolean;
  title?: string;
  style?: React.CSSProperties;
  onChange: (next: MacroAction) => void;
  onApply: () => void;
  onReset: () => void;
  onCancel: () => void;
};

function actionHasCondition(action: MacroAction): boolean {
  return (
    action.type === "control.if" ||
    action.type === "control.while" ||
    action.type === "wait.until"
  );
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
}: Props) {
  const t = useT();
  const [tab, setTab] = useState<TabId>("principal");
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const hasConditions = actionHasCondition(action);
  const heading = title ?? actionTitle(action.type, t);

  useEffect(() => {
    setTab("principal");
  }, [action.id]);

  useEffect(() => {
    if (tab !== "advanced" || !bodyRef.current) return;
    for (const el of bodyRef.current.querySelectorAll("details.inline-click-advanced")) {
      (el as HTMLDetailsElement).open = true;
    }
  }, [tab, action.id, action.type]);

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
        <strong className="action-list-detail-card-title">{heading}</strong>
        <nav className="action-list-detail-card-tabs" aria-label={heading}>
          <button
            type="button"
            className={
              tab === "principal"
                ? "action-list-detail-tab is-active"
                : "action-list-detail-tab"
            }
            onClick={() => setTab("principal")}
          >
            {t("macros.detailCard.principal")}
          </button>
          <button
            type="button"
            className={
              tab === "advanced"
                ? "action-list-detail-tab is-active"
                : "action-list-detail-tab"
            }
            onClick={() => setTab("advanced")}
          >
            {t("macros.inspector.advanced")}
          </button>
          <button
            type="button"
            className={[
              "action-list-detail-tab",
              tab === "conditions" ? "is-active" : "",
              !hasConditions ? "is-disabled" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            disabled={!hasConditions}
            onClick={() => hasConditions && setTab("conditions")}
          >
            {t("macros.detailCard.conditions")}
          </button>
          <button
            type="button"
            className={
              tab === "comment"
                ? "action-list-detail-tab is-active"
                : "action-list-detail-tab"
            }
            onClick={() => setTab("comment")}
          >
            {t("macros.detailCard.comment")}
          </button>
        </nav>
      </header>

      <div
        ref={bodyRef}
        className="action-list-detail-card-body"
        data-tab={tab}
      >
        {tab === "principal" ? (
          action.type === "control.while" ? (
            <ControlFlowAdvancedProps
              action={action}
              disabled={disabled}
              onChange={onChange}
            />
          ) : (
            <ActionProps
              action={action}
              disabled={disabled}
              onChange={onChange}
            />
          )
        ) : null}

        {tab === "advanced" ? (
          action.type === "mouse.click" ||
          action.type === "mouse.move" ||
          action.type === "http.request" ? (
            <ActionProps
              action={action}
              disabled={disabled}
              onChange={onChange}
            />
          ) : (
            <p className="action-list-detail-stub">
              {t("macros.inspector.advancedLead")}
            </p>
          )
        ) : null}

        {tab === "conditions" && hasConditions ? (
          <div className="action-list-detail-conditions">
            {action.type === "control.if" ||
            action.type === "control.while" ||
            action.type === "wait.until" ? (
              <ConditionEditor
                condition={action.condition}
                disabled={disabled}
                onChange={(condition) =>
                  onChange({ ...action, condition })
                }
              />
            ) : null}
          </div>
        ) : null}

        {tab === "comment" ? (
          <label className="action-list-detail-comment">
            <span className="action-list-detail-comment-label">
              {t("macros.detailCard.comment")}
            </span>
            <textarea
              className="action-list-detail-comment-input"
              rows={4}
              disabled={disabled}
              value={action.note ?? ""}
              placeholder={t("macros.detailCard.commentPlaceholder")}
              onChange={(e) => {
                const note = e.target.value;
                onChange({
                  ...action,
                  note: note || undefined,
                });
              }}
            />
          </label>
        ) : null}
      </div>

      <footer className="action-list-detail-card-foot">
        <button
          type="button"
          className="caster-btn caster-btn-ghost"
          disabled={disabled}
          onClick={onReset}
        >
          {t("macros.detailCard.reset")}
        </button>
        <button
          type="button"
          className="caster-btn caster-btn-ghost"
          disabled={disabled}
          onClick={onCancel}
        >
          {t("macros.detailCard.cancel")}
        </button>
        <button
          type="button"
          className="caster-btn caster-btn-primary"
          disabled={disabled}
          onClick={onApply}
        >
          {t("macros.detailCard.apply")}
        </button>
      </footer>
    </div>
  );
}
