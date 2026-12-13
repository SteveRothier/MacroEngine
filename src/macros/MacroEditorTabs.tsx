import { useMemo } from "react";
import { useT } from "../i18n";
import { EditorTabPanel, EditorTabs } from "../ui/shell";

export type MacroEditorTabId =
  | "macro"
  | "activation"
  | "scope"
  | "properties"
  | "journal";

export type MacroSettingsTabId = Exclude<MacroEditorTabId, "macro">;

type Props = {
  value: MacroEditorTabId;
  onChange: (id: MacroEditorTabId) => void;
  journalBadge?: boolean;
  actionCount?: number;
  errorCount?: number;
  /** Settings drawer: hide the Macro tab (list is always visible). */
  settingsOnly?: boolean;
};

const ALL_TAB_IDS: MacroEditorTabId[] = [
  "macro",
  "activation",
  "scope",
  "properties",
  "journal",
];

const SETTINGS_TAB_IDS: MacroSettingsTabId[] = [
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
  settingsOnly = false,
}: Props) {
  const t = useT();
  const tabIds = settingsOnly ? SETTINGS_TAB_IDS : ALL_TAB_IDS;
  const items = useMemo(
    () =>
      tabIds.map((id) => ({
        id,
        label: t(`macros.editorTabs.${id}`),
        badge: id === "journal" ? journalBadge : undefined,
        counts:
          !settingsOnly && id === "macro"
            ? [
                { value: actionCount, tone: "muted" as const },
                ...(errorCount > 0
                  ? [{ value: errorCount, tone: "error" as const }]
                  : []),
              ]
            : undefined,
      })),
    [actionCount, errorCount, journalBadge, settingsOnly, t, tabIds],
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
