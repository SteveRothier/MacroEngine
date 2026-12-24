import { AlertTriangle, Wrench } from "lucide-react";
import { useT } from "../i18n";
import type {
  ActionIssue,
  ActionIssueCode,
  ActionIssueFix,
} from "./validateMacroActions";

type Props = {
  issues: ActionIssue[];
  onSelectIssue: (issue: ActionIssue) => void;
  onFixIssue: (issue: ActionIssue, fix?: ActionIssueFix) => void;
  onFixAll: () => void;
};

const SHORT_LABEL: Record<ActionIssueCode, string> = {
  offscreen: "macros.validation.chipOffscreen",
  negative_delay: "macros.validation.chipNegativeDelay",
  empty_required: "macros.validation.chipEmptyRequired",
  multi_click_points: "macros.validation.chipMultiClickPoints",
};

function issueIndexPad(issue: ActionIssue): string {
  const last = issue.path[issue.path.length - 1];
  const n = typeof last === "number" ? last + 1 : 1;
  return String(n).padStart(2, "0");
}

export function MacroValidationBanner({
  issues,
  onSelectIssue,
  onFixIssue: _onFixIssue,
  onFixAll,
}: Props) {
  const t = useT();
  const errors = issues.filter((i) => i.severity === "error");
  if (errors.length === 0) return null;

  const fixable = errors.filter(
    (i) => i.fix && i.fix.kind !== "recapture",
  ).length;
  const chips = errors.slice(0, 4);

  return (
    <div
      className="caster-macro-validation-banner caster-macro-validation-banner--compact caster-motion-slide-down"
      role="alert"
      data-macro-validation-banner
    >
      <div className="caster-macro-validation-banner-main">
        <AlertTriangle size={15} aria-hidden />
        <span className="caster-macro-validation-banner-title">
          {t("macros.validation.bannerTitle", { count: errors.length })}
        </span>
      </div>
      <div className="caster-macro-validation-banner-chips">
        {chips.map((issue) => (
          <button
            key={issue.id}
            type="button"
            className="caster-macro-validation-chip"
            title={t(issue.messageKey, issue.messageParams)}
            onClick={() => onSelectIssue(issue)}
          >
            <span className="caster-macro-validation-chip-idx">
              {issueIndexPad(issue)}
            </span>{" "}
            {t(SHORT_LABEL[issue.code])}
          </button>
        ))}
        {errors.length > chips.length ? (
          <span className="caster-macro-validation-more">
            {t("macros.validation.more", {
              count: errors.length - chips.length,
            })}
          </span>
        ) : null}
      </div>
      <div className="caster-macro-validation-banner-actions">
        {fixable > 0 ? (
          <button
            type="button"
            className="caster-btn caster-btn-ghost caster-macro-validation-fix-all"
            onClick={onFixAll}
          >
            <Wrench size={13} aria-hidden />
            {t("macros.validation.fixAll")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
