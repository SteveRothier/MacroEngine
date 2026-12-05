import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  /** Narrow reading column for settings-like panes. */
  narrow?: boolean;
};

/** Unified scrollable pane body for editor tabs / settings sections. */
export function EditorPane({ children, className, narrow }: Props) {
  return (
    <div
      className={[
        "caster-editor-pane",
        narrow ? "caster-editor-pane--narrow" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {children}
    </div>
  );
}
