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
};

const TAB_IDS: MacroEditorTabId[] = [
  "macro",
  "activation",
  "scope",
  "properties",
  "journal",
];

export function MacroEditorTabs({ value, onChange, journalBadge }: Props) {
  const t = useT();
  const items = useMemo(
    () =>
      TAB_IDS.map((id) => ({
        id,
        label: t(`macros.editorTabs.${id}`),
        badge: id === "journal" ? journalBadge : undefined,
      })),
    [journalBadge, t],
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
