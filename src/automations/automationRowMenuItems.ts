import type { ReactNode } from "react";
import type { TFunction } from "../i18n";
import type { MenuItemDef } from "../ui/shell";
import type { AutomationFolderOption, AutomationRow } from "./types";
import { folderOptionKey } from "./types";

export type AutomationRowMenuActions = {
  onOpen: () => void;
  onLaunch: () => void;
  onRename?: () => void;
  onDuplicate?: () => void;
  onToggleFavorite?: () => void;
  onLock?: () => void;
  onUnlock?: () => void;
  onReveal?: () => void;
  /** Expand / scroll to the row's Accueil folder section. */
  onGoToFolder?: () => void;
  /** Revision submenu entries (label + restore). */
  historyItems?: { id: string; label: string }[];
  onRestoreRevision?: (revisionId: string) => void;
  /** Open compare dialog (optionally preselect a revision). */
  onCompareRevisions?: (revisionId?: string) => void;
  /** Folders for « Déplacer vers > » (same kind). Null = Sans dossier. */
  moveFolders?: AutomationFolderOption[];
  onMoveToFolder?: (folder: AutomationFolderOption | null) => void;
  /** Convert to another kind (submenu targets). */
  onConvertTo?: (toKind: AutomationRow["kind"]) => void;
  onDelete: () => void;
  onExport?: () => void;
  /** Persist library icon accent token (null = kind default). */
  onSetIconAccent?: (accent: string | null) => void;
  iconAccentOptions?: { id: string; label: string }[];
  icons?: {
    open?: ReactNode;
    launch?: ReactNode;
    rename?: ReactNode;
    duplicate?: ReactNode;
    favorite?: ReactNode;
    lock?: ReactNode;
    unlock?: ReactNode;
    move?: ReactNode;
    reveal?: ReactNode;
    goToFolder?: ReactNode;
    history?: ReactNode;
    convert?: ReactNode;
    convertMacro?: ReactNode;
    convertClicker?: ReactNode;
    export?: ReactNode;
    delete?: ReactNode;
    iconColor?: ReactNode;
  };
};

/** Shared items for Accueil ⋯ menu and context menu. */
export function buildAutomationRowMenuItems(
  row: AutomationRow,
  t: TFunction,
  actions: AutomationRowMenuActions,
): MenuItemDef[] {
  const items: MenuItemDef[] = [
    {
      id: "open",
      label: t("common.open"),
      icon: actions.icons?.open,
      onSelect: actions.onOpen,
    },
  ];
  if (actions.onRename && !row.locked) {
    items.push({
      id: "rename",
      label: t("automations.menu.row.rename"),
      icon: actions.icons?.rename,
      onSelect: actions.onRename,
    });
  }
  if (actions.onDuplicate && !row.locked) {
    items.push({
      id: "duplicate",
      label: t("automations.menu.row.duplicate"),
      icon: actions.icons?.duplicate,
      onSelect: actions.onDuplicate,
    });
  }
  items.push({
    id: "launch",
    label: t("automations.menu.row.launch"),
    icon: actions.icons?.launch,
    onSelect: actions.onLaunch,
  });

  items.push({ id: "sep-mid", label: "", separator: true });

  if (actions.onToggleFavorite) {
    items.push({
      id: "favorite",
      label: row.favorite
        ? t("automations.menu.row.removeFavorite")
        : t("automations.menu.row.addFavorite"),
      icon: actions.icons?.favorite,
      onSelect: actions.onToggleFavorite,
    });
  }
  if (actions.onSetIconAccent && actions.iconAccentOptions) {
    const colorSub: MenuItemDef[] = [
      {
        id: "icon-default",
        label: t("automations.menu.row.iconColorDefault"),
        onSelect: () => actions.onSetIconAccent?.(null),
      },
      ...actions.iconAccentOptions.map((opt) => ({
        id: `icon-${opt.id}`,
        label: opt.label,
        onSelect: () => actions.onSetIconAccent?.(opt.id),
      })),
    ];
    items.push({
      id: "icon-color",
      label: t("automations.menu.row.changeIcon"),
      icon: actions.icons?.iconColor,
      submenu: colorSub,
    });
  }
  if (actions.onExport) {
    items.push({
      id: "export",
      label: t("automations.toolbar.exportSelection").replace("…", ""),
      icon: actions.icons?.export,
      onSelect: actions.onExport,
    });
  }
  if (row.locked && actions.onUnlock) {
    items.push({
      id: "unlock",
      label: t("automations.menu.row.unlock"),
      icon: actions.icons?.unlock,
      onSelect: actions.onUnlock,
    });
  } else if (!row.locked && actions.onLock) {
    items.push({
      id: "lock",
      label: t("automations.menu.row.lock"),
      icon: actions.icons?.lock,
      onSelect: actions.onLock,
    });
  }
  if (actions.onMoveToFolder && !row.locked) {
    const folders = (actions.moveFolders ?? []).filter(
      (f) => f.id !== row.folderId,
    );
    const moveSub: MenuItemDef[] = [];
    if (row.folderId != null) {
      moveSub.push({
        id: "move-root",
        label: t("automations.menu.row.noFolder"),
        icon: actions.icons?.move,
        onSelect: () => actions.onMoveToFolder?.(null),
      });
    }
    for (const f of folders) {
      moveSub.push({
        id: `move-${folderOptionKey(f)}`,
        label: f.name,
        icon: actions.icons?.move,
        onSelect: () => actions.onMoveToFolder?.(f),
      });
    }
    if (moveSub.length > 0) {
      items.push({
        id: "move",
        label: t("automations.menu.row.moveTo"),
        icon: actions.icons?.move,
        submenu: moveSub,
      });
    }
  }

  if (actions.onReveal) {
    items.push({
      id: "reveal",
      label: t("automations.menu.row.reveal"),
      icon: actions.icons?.reveal,
      onSelect: actions.onReveal,
    });
  }
  if (
    actions.historyItems &&
    (actions.onRestoreRevision || actions.onCompareRevisions)
  ) {
    const historySub: MenuItemDef[] = [];
    if (actions.onCompareRevisions) {
      historySub.push({
        id: "history-compare",
        label: t("automations.menu.row.historyCompare"),
        disabled: actions.historyItems.length === 0,
        onSelect: () => actions.onCompareRevisions?.(),
      });
    }
    if (actions.historyItems.length === 0) {
      historySub.push({
        id: "history-empty",
        label: t("automations.menu.row.historyEmpty"),
        disabled: true,
        onSelect: () => undefined,
      });
    } else {
      for (const h of actions.historyItems) {
        historySub.push({
          id: `rev-${h.id}`,
          label: h.label,
          submenu: [
            ...(actions.onCompareRevisions
              ? [
                  {
                    id: `rev-compare-${h.id}`,
                    label: t("automations.menu.row.historyCompare"),
                    onSelect: () => actions.onCompareRevisions?.(h.id),
                  },
                ]
              : []),
            ...(actions.onRestoreRevision
              ? [
                  {
                    id: `rev-restore-${h.id}`,
                    label: t("automations.menu.row.historyRestoreConfirm"),
                    onSelect: () => actions.onRestoreRevision?.(h.id),
                  },
                ]
              : []),
          ],
        });
      }
    }
    items.push({
      id: "history",
      label: t("automations.menu.row.history"),
      icon: actions.icons?.history,
      submenu: historySub,
    });
  }
  if (actions.onGoToFolder && row.folderId) {
    items.push({
      id: "go-folder",
      label: t("automations.menu.row.goToFolder"),
      icon: actions.icons?.goToFolder,
      onSelect: actions.onGoToFolder,
    });
  }

  if (actions.onConvertTo && !row.locked) {
    const targets =
      row.kind === "macro" ? (["clicker"] as const) : (["macro"] as const);
    items.push({
      id: "convert",
      label: t("automations.menu.row.convertTo"),
      icon: actions.icons?.convert,
      submenu: targets.map((to) => ({
        id: `convert-${to}`,
        label: t(`automations.convert.kind.${to}`),
        icon:
          to === "macro"
            ? actions.icons?.convertMacro
            : actions.icons?.convertClicker,
        onSelect: () => actions.onConvertTo?.(to),
      })),
    });
  }

  if (!row.locked) {
    items.push(
      { id: "sep-del", label: "", separator: true },
      {
        id: "delete",
        label: t("automations.menu.row.delete"),
        icon: actions.icons?.delete,
        danger: true,
        onSelect: actions.onDelete,
      },
    );
  }
  return items;
}
