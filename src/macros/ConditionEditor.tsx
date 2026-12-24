import type { ReactNode } from "react";
import { useT } from "../i18n";
import { Select } from "../ui/shell";
import type { CompareOp, Condition, Operand } from "./types";
import {
  COMPARE_OP_OPTS,
  operandDisplay,
  operandMode,
  setOperandValue,
  switchOperandMode,
} from "./conditionOps";

type Props = {
  condition: Condition;
  disabled?: boolean;
  onChange: (condition: Condition) => void;
  /** `stack` = inspecteur Étape ; `inline` = barre compacte. */
  layout?: "inline" | "stack";
};

function ConditionField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="caster-condition-field">
      <span className="caster-condition-field-label">{label}</span>
      {children}
    </label>
  );
}

function OperandField({
  value,
  disabled,
  ariaLabel,
  stack,
  onChange,
}: {
  value: Operand;
  disabled?: boolean;
  ariaLabel: string;
  stack?: boolean;
  onChange: (next: Operand) => void;
}) {
  const t = useT();
  const mode = operandMode(value);
  return (
    <span
      className={[
        "caster-condition-operand",
        stack ? "caster-condition-operand--stack" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <Select
        className={
          stack
            ? "caster-select caster-condition-mode"
            : "action-cell-select caster-condition-mode"
        }
        disabled={disabled}
        value={mode}
        ariaLabel={ariaLabel}
        options={[
          { value: "var", label: t("macros.params.operandVarShort") },
          { value: "lit", label: t("macros.params.operandLitShort") },
        ]}
        onChange={(v) =>
          onChange(switchOperandMode(value, v === "var" ? "var" : "lit"))
        }
      />
      <input
        type="text"
        className="action-cell-input caster-condition-value"
        disabled={disabled}
        value={operandDisplay(value)}
        aria-label={
          mode === "var"
            ? t("macros.params.operandVarShort")
            : t("macros.params.varValue")
        }
        onChange={(e) => onChange(setOperandValue(value, e.target.value))}
      />
    </span>
  );
}

/** Compare editor: compact one-line or stacked inspector fields. */
export function ConditionEditor({
  condition,
  disabled,
  onChange,
  layout = "inline",
}: Props) {
  const t = useT();
  const stack = layout === "stack";
  const hideRight = condition.op === "empty";

  const compose = (
    <div className="caster-condition-compose">
      <button
        type="button"
        className="caster-btn caster-btn-ghost"
        disabled={disabled}
        onClick={() =>
          onChange({
            ...condition,
            all: [...(condition.all ?? [condition]), { ...condition, all: undefined, any: undefined, not: undefined }],
            any: undefined,
            not: undefined,
          })
        }
      >
        {t("macros.params.condAll")}
      </button>
      <button
        type="button"
        className="caster-btn caster-btn-ghost"
        disabled={disabled}
        onClick={() =>
          onChange({
            ...condition,
            any: [...(condition.any ?? [condition]), { ...condition, all: undefined, any: undefined, not: undefined }],
            all: undefined,
            not: undefined,
          })
        }
      >
        {t("macros.params.condAny")}
      </button>
      <button
        type="button"
        className="caster-btn caster-btn-ghost"
        disabled={disabled}
        onClick={() =>
          onChange({
            ...condition,
            not: condition.not
              ? undefined
              : { ...condition, all: undefined, any: undefined, not: undefined },
            all: undefined,
            any: undefined,
          })
        }
      >
        {t("macros.params.condNot")}
      </button>
    </div>
  );

  if (stack) {
    return (
      <div
        className="caster-condition-editor caster-condition-editor--stack"
        role="group"
        aria-label={t("macros.params.ifOperator")}
      >
        {compose}
        <ConditionField label={t("macros.params.ifLeft")}>
          <OperandField
            value={condition.left}
            disabled={disabled}
            ariaLabel={t("macros.params.ifLeft")}
            stack
            onChange={(left) => onChange({ ...condition, left })}
          />
        </ConditionField>
        <ConditionField label={t("macros.params.ifOperator")}>
          <Select
            className="caster-select caster-condition-op"
            disabled={disabled}
            value={condition.op}
            ariaLabel={t("macros.params.ifOperator")}
            options={COMPARE_OP_OPTS}
            onChange={(op) =>
              onChange({ ...condition, op: op as CompareOp })
            }
          />
        </ConditionField>
        {hideRight ? null : (
          <ConditionField label={t("macros.params.ifRight")}>
            <OperandField
              value={condition.right}
              disabled={disabled}
              ariaLabel={t("macros.params.ifRight")}
              stack
              onChange={(right) => onChange({ ...condition, right })}
            />
          </ConditionField>
        )}
      </div>
    );
  }

  return (
    <div
      className="caster-condition-editor"
      role="group"
      aria-label={t("macros.params.ifOperator")}
    >
      {compose}
      <OperandField
        value={condition.left}
        disabled={disabled}
        ariaLabel={t("macros.params.ifLeft")}
        onChange={(left) => onChange({ ...condition, left })}
      />
      <Select
        className="action-cell-select caster-condition-op"
        disabled={disabled}
        value={condition.op}
        ariaLabel={t("macros.params.ifOperator")}
        options={COMPARE_OP_OPTS}
        onChange={(op) =>
          onChange({ ...condition, op: op as CompareOp })
        }
      />
      {hideRight ? null : (
        <OperandField
          value={condition.right}
          disabled={disabled}
          ariaLabel={t("macros.params.ifRight")}
          onChange={(right) => onChange({ ...condition, right })}
        />
      )}
    </div>
  );
}
