import type { ReactNode } from "react";

export type EditorTabCount = {
  value: number | string;
  tone?: "muted" | "error";
};

export type EditorTabItem<T extends string = string> = {
  id: T;
  label: string;
  badge?: boolean;
  counts?: EditorTabCount[];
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
          <span className="caster-editor-tab-label">{item.label}</span>
          {item.counts?.map((c, i) => (
            <span
              key={`${item.id}-c-${i}`}
              className={[
                "caster-editor-tab-count",
                c.tone === "error" ? "is-error" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {c.value}
            </span>
          ))}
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
