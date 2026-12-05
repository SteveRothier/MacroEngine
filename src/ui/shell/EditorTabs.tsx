import type { ReactNode } from "react";

export type EditorTabItem<T extends string = string> = {
  id: T;
  label: string;
  badge?: boolean;
};

type TabsProps<T extends string> = {
  value: T;
  onChange: (id: T) => void;
  items: EditorTabItem<T>[];
  ariaLabel: string;
  className?: string;
};

/** Shared editor tablist — Macro, Clicker multi-vues, etc. */
export function EditorTabs<T extends string>({
  value,
  onChange,
  items,
  ariaLabel,
  className,
}: TabsProps<T>) {
  return (
    <div
      className={["caster-editor-tabs", className].filter(Boolean).join(" ")}
      role="tablist"
      aria-label={ariaLabel}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={value === item.id}
          className={[
            "caster-editor-tab",
            value === item.id ? "is-active" : "",
            item.badge ? "has-badge" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

type PanelProps<T extends string> = {
  id: T;
  active: T;
  children: ReactNode;
};

export function EditorTabPanel<T extends string>({
  id,
  active,
  children,
}: PanelProps<T>) {
  if (id !== active) return null;
  return (
    <div
      className="caster-editor-tab-panel"
      role="tabpanel"
      id={`caster-tab-${id}`}
    >
      {children}
    </div>
  );
}
