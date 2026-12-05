import { useMemo } from "react";
import { useT } from "../i18n";
import { EditorTabPanel, EditorTabs } from "../ui/shell";

export type MacroEditorTabId =
  | "macro"
  | "activation"
  | "scope"
  | "properties"
  | "journal";

type Props = {
  value: MacroEditorTabId;
  onChange: (id: MacroEditorTabId) => void;
  journalBadge?: boolean;
  actionCount?: number;
  errorCount?: number;
};

const TAB_IDS: MacroEditorTabId[] = [
  "macro",
  "activation",
  "scope",
  "properties",
  "journal",
];

export function MacroEditorTabs({
  value,
  onChange,
  journalBadge,
  actionCount = 0,
  errorCount = 0,
}: Props) {
  const t = useT();
  const items = useMemo(
    () =>
      TAB_IDS.map((id) => ({
        id,
        label: t(`macros.editorTabs.${id}`),
        badge: id === "journal" ? journalBadge : undefined,
        counts:
          id === "macro"
            ? [
                { value: actionCount, tone: "muted" as const },
                ...(errorCount > 0
                  ? [{ value: errorCount, tone: "error" as const }]
                  : []),
              ]
            : undefined,
      })),
    [actionCount, errorCount, journalBadge, t],
  );

  return (
    <EditorTabs
      value={value}
      onChange={onChange}
      items={items}
      ariaLabel={t("macros.settings.title")}
    />
  );
}

export { EditorTabPanel as MacroEditorTabPanel };
