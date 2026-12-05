import type { ReactNode } from "react";

type FormProps = {
  children: ReactNode;
  hint?: string;
  className?: string;
};

/** Conteneur dense du panneau sous-ligne (disclosure). */
export function InlineActionForm({ children, hint, className }: FormProps) {
  return (
    <div
      className={["inline-action-form", className].filter(Boolean).join(" ")}
    >
      {hint ? <p className="inline-action-hint">{hint}</p> : null}
      <div className="inline-action-grid">{children}</div>
    </div>
  );
}

type ZoneProps = {
  label?: string;
  children: ReactNode;
};

/** Séparateur textuel optionnel (primary / options) sans chevron. */
export function InlineZone({ label, children }: ZoneProps) {
  return (
    <div className="inline-action-zone">
      {label ? <div className="inline-zone-label">{label}</div> : null}
      <div className="inline-action-grid">{children}</div>
    </div>
  );
}

type FieldProps = {
  label: string;
  children: ReactNode;
  /** Span full width of the 2-col grid. */
  full?: boolean;
  hint?: string;
};

export function InlineField({ label, children, full, hint }: FieldProps) {
  return (
    <label
      className={[
        "caster-field",
        "inline-action-field",
        full ? "inline-action-field--full" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span>{label}</span>
      {children}
      {hint ? <span className="caster-field-hint">{hint}</span> : null}
    </label>
  );
}
