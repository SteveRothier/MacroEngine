import { createContext, useContext, type ReactNode } from "react";
import { ChevronDown, Sparkles, X } from "lucide-react";

/** `plain` = accordion body without card borders (row disclosure). */
export type InspectorChrome = "card" | "plain";

const InspectorChromeContext = createContext<InspectorChrome>("card");

export function InspectorChromeProvider({
  variant,
  children,
}: {
  variant: InspectorChrome;
  children: ReactNode;
}) {
  return (
    <InspectorChromeContext.Provider value={variant}>
      {children}
    </InspectorChromeContext.Provider>
  );
}

type Props = {
  /** Panel title; `false` hides the title row and keeps trailing as the header. */
  title?: string | false;
  children: ReactNode;
  footer?: ReactNode;
  /** Optional leading icon in the header (defaults to sparkles). Ignored when title is false. */
  icon?: ReactNode | false;
  /** Trailing controls in the header row (e.g. Étape / Macro). */
  trailing?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  /** Accessible name when title is hidden. */
  ariaLabel?: string;
};

export function InspectorPanel({
  title = "Inspecteur",
  children,
  footer,
  icon,
  trailing,
  onClose,
  closeLabel = "Fermer",
  ariaLabel,
}: Props) {
  const hideTitle = title === false;
  const leading =
    hideTitle || icon === false
      ? null
      : (icon ?? <Sparkles size={14} aria-hidden />);
  const label =
    ariaLabel ?? (typeof title === "string" ? title : "Inspecteur");

  return (
    <aside className="caster-inspector" aria-label={label}>
      <header
        className={[
          "caster-inspector-head",
          hideTitle ? "is-mode-only" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {hideTitle ? null : (
          <div className="caster-inspector-head-start">
            {leading ? (
              <span className="caster-inspector-head-icon">{leading}</span>
            ) : null}
            <h2>{title}</h2>
          </div>
        )}
        <div className="caster-inspector-head-end">
          {trailing}
          {onClose ? (
            <button
              type="button"
              className="caster-inspector-close"
              onClick={onClose}
              aria-label={closeLabel}
              title={closeLabel}
            >
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </div>
      </header>
      <div className="caster-inspector-body">{children}</div>
      {footer ? <footer className="caster-inspector-foot">{footer}</footer> : null}
    </aside>
  );
}

export function InspectorSection({
  title,
  icon,
  summary,
  children,
  defaultOpen = true,
}: {
  title: string;
  icon?: ReactNode;
  /** Short status shown on the summary row (VS Code–style). */
  summary?: string | null;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const chrome = useContext(InspectorChromeContext);

  if (chrome === "plain") {
    return (
      <div className="caster-inspector-section caster-inspector-section--plain">
        <div className="caster-inspector-section-plain-head">
          {icon ? (
            <span className="caster-inspector-section-icon" aria-hidden>
              {icon}
            </span>
          ) : null}
          <span className="caster-inspector-section-title">{title}</span>
          {summary ? (
            <span className="caster-inspector-section-summary">{summary}</span>
          ) : null}
        </div>
        <div className="caster-inspector-section-body">{children}</div>
      </div>
    );
  }

  return (
    <details className="caster-inspector-section" open={defaultOpen}>
      <summary>
        <span className="caster-inspector-section-label">
          {icon ? (
            <span className="caster-inspector-section-icon" aria-hidden>
              {icon}
            </span>
          ) : null}
          <span className="caster-inspector-section-title">{title}</span>
          {summary ? (
            <span className="caster-inspector-section-summary">{summary}</span>
          ) : null}
        </span>
        <ChevronDown
          size={14}
          aria-hidden
          className="caster-inspector-section-chevron"
        />
      </summary>
      <div className="caster-inspector-section-body">{children}</div>
    </details>
  );
}
