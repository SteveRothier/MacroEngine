import { invoke } from "@tauri-apps/api/core";
import { runLibraryConvert } from "../automations/convertLibraryItem";
import type {
  AutomationFolderOption,
  AutomationRow,
} from "../automations/types";
import {
  confirmAction,
} from "../ui";
import type { useT } from "../i18n";
import type { useToast } from "../ui/shell";
import {
  clickerTemplateDefaultName,
  getClickerTemplate,
  type ClickerTemplateId,
} from "../clicker/clickerTemplates";
import { clickerConfigToLoop } from "../macros/clickLoop";
import {
  buildTemplateActions,
  templateDefaultName,
  type MacroTemplateId,
} from "../macros/macroTemplates";
import type { MacroDocument } from "../macros/types";
import { sanitizeMacroDocument } from "../macros/types";
import { computeFolderReorderIds } from "./libFolderOrder";
import {
  patchFoldersAfterFolderMove,
  patchRowsAfterItemMove,
} from "./libOptimisticMove";
import { errMessage, folderNavKey, rowDomKey, stubRow } from "./libTree";
import type { useUnifiedAutomations } from "../automations/useUnifiedAutomations";

type UnifiedAutomations = ReturnType<typeof useUnifiedAutomations>;

export type LibraryMutationsDeps = {
  t: ReturnType<typeof useT>;
  toast: ReturnType<typeof useToast>;
  bump: () => void;
  onOpen: (row: AutomationRow) => void;
  onRefresh?: () => void;
  onItemRenamed?: (
    kind: AutomationRow["kind"],
    id: string,
    newName: string,
  ) => void;
  onItemDeleted?: (kind: AutomationRow["kind"], id: string) => void;
  confirmTrash: boolean;
  confirmDeleteFolder: boolean;
  confirmLaunchFromHome?: boolean;
  captureSnapshot: UnifiedAutomations["captureSnapshot"];
  applyLocalMove: UnifiedAutomations["applyLocalMove"];
  replaceAutomationsSnapshot: UnifiedAutomations["replaceAutomationsSnapshot"];
  setEditingKey: (key: string | null) => void;
};

export function useLibraryMutations({
  t,
  toast,
  bump,
  onOpen,
  onRefresh,
  onItemRenamed,
  onItemDeleted,
  confirmTrash,
  confirmDeleteFolder,
  confirmLaunchFromHome = false,
  captureSnapshot,
  applyLocalMove,
  replaceAutomationsSnapshot,
  setEditingKey,
}: LibraryMutationsDeps) {
  /** Persist a new folder; returns nav key on success, null on failure/cancel. */
  async function commitCreateFolder(
    parentId: string | null,
    name: string,
  ): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    try {
      const folder = await invoke<{ id: string }>("create_library_folder_cmd", {
        kind: "macro",
        name: trimmed,
        parentId,
      });
      toast.success(t("automations.toast.folderCreated", { name: trimmed }));
      bump();
      return folderNavKey(folder.id);
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
      return null;
    }
  }

  /** Create macro from built-in template, seed actions, open editor. */
  async function createMacroFromTemplate(
    templateId: MacroTemplateId,
    folderId: string | null,
  ): Promise<string | null> {
    const actions = buildTemplateActions(templateId);
    if (!actions.length) return null;
    const baseName = templateDefaultName(templateId);
    try {
      const created = await invoke<MacroDocument>("create_saved_macro", {
        name: baseName,
      });
      const id = created.name;
      const loaded = sanitizeMacroDocument(
        await invoke<MacroDocument>("load_saved_macro", { name: id }),
      );
      const next: MacroDocument = {
        ...loaded,
        actions,
      };
      await invoke("save_saved_macro", { id, doc: next });
      if (folderId) {
        await invoke("move_library_item_cmd", {
          kind: "macro",
          id,
          folderId,
          beforeId: null,
        });
      }
      bump();
      toast.success(t("shell.macroCreated"));
      const folder =
        folderId == null
          ? null
          : ({
              id: folderId,
              name: "",
              sortOrder: 0,
              parentId: null,
            } satisfies AutomationFolderOption);
      const row = stubRow("macro", id, id, folder);
      onOpen(row);
      return rowDomKey(row);
    } catch (e) {
      toast.error(errMessage(e, t("shell.createMacroFailed")));
      return null;
    }
  }

  /** Create a macro with click.loop from a legacy clicker template. */
  async function createClickerFromTemplate(
    templateId: ClickerTemplateId,
    folderId: string | null,
  ): Promise<string | null> {
    const tpl = getClickerTemplate(templateId);
    if (!tpl) return null;
    const baseName = clickerTemplateDefaultName(templateId);
    try {
      const loop = clickerConfigToLoop(tpl.build());
      const created = await invoke<MacroDocument>("create_saved_macro", {
        name: baseName,
      });
      const id = created.name;
      const loaded = sanitizeMacroDocument(
        await invoke<MacroDocument>("load_saved_macro", { name: id }),
      );
      const next: MacroDocument = {
        ...loaded,
        actions: [loop],
      };
      await invoke("save_saved_macro", { id, doc: next });
      if (folderId) {
        await invoke("move_library_item_cmd", {
          kind: "macro",
          id,
          folderId,
          beforeId: null,
        });
      }
      bump();
      toast.success(t("shell.macroCreated"));
      const folder =
        folderId == null
          ? null
          : ({
              id: folderId,
              name: "",
              sortOrder: 0,
              parentId: null,
            } satisfies AutomationFolderOption);
      const row = stubRow("macro", id, id, folder);
      onOpen(row);
      return rowDomKey(row);
    } catch (e) {
      toast.error(errMessage(e, t("shell.createMacroFailed")));
      return null;
    }
  }

  /** Persist a named item; returns rowDomKey on success, null on failure/cancel. */
  async function commitCreateItem(
    kind: AutomationRow["kind"],
    name: string,
    folderId: string | null,
  ): Promise<string | null> {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const folder =
      folderId == null
        ? null
        : ({
            id: folderId,
            name: "",
            sortOrder: 0,
            parentId: null,
          } satisfies AutomationFolderOption);
    try {
      if (kind === "macro") {
        const doc = await invoke<{ name: string }>("create_saved_macro", {
          name: trimmed,
        });
        if (folderId) {
          await invoke("move_library_item_cmd", {
            kind: "macro",
            id: doc.name,
            folderId,
            beforeId: null,
          });
        }
        bump();
        toast.success(t("shell.macroCreated"));
        const row = stubRow("macro", doc.name, doc.name, folder);
        onOpen(row);
        return rowDomKey(row);
      }
      if (kind === "clicker") {
        // Fusion: new "clicker" creates a macro with click.loop.
        const created = await invoke<MacroDocument>("create_saved_macro", {
          name: trimmed,
        });
        const id = created.name;
        const loaded = sanitizeMacroDocument(
          await invoke<MacroDocument>("load_saved_macro", { name: id }),
        );
        const { createClickLoopAction } = await import("../macros/clickLoop");
        const next: MacroDocument = {
          ...loaded,
          actions: [createClickLoopAction()],
        };
        await invoke("save_saved_macro", { id, doc: next });
        if (folderId) {
          await invoke("move_library_item_cmd", {
            kind: "macro",
            id,
            folderId,
            beforeId: null,
          });
        }
        bump();
        toast.success(t("shell.macroCreated"));
        const row = stubRow("macro", id, id, folder);
        onOpen(row);
        return rowDomKey(row);
      }
      toast.error(t("automations.toast.moveFail"));
      return null;
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
      return null;
    }
  }

  function startFolderRename(folder: AutomationFolderOption) {
    setEditingKey(folderNavKey(folder.id));
  }

  async function applyFolderRename(
    folder: AutomationFolderOption,
    next: string,
  ) {
    setEditingKey(null);
    const name = next.trim();
    if (!name || name === folder.name) return;
    try {
      await invoke("rename_library_folder_cmd", {
        kind: "macro",
        id: folder.id,
        name,
      });
      toast.success(t("automations.toast.folderRenamed", { name }));
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  function renameFolder(folder: AutomationFolderOption) {
    startFolderRename(folder);
  }

  async function setFolderLinkedExe(folder: AutomationFolderOption) {
    const current = folder.linkedExe?.trim() ?? "";
    const next = window.prompt(
      t("automations.menu.empty.linkedExePrompt"),
      current,
    );
    if (next == null) return;
    const linked = next.trim();
    try {
      await invoke("set_library_folder_linked_exe_cmd", {
        id: folder.id,
        linkedExe: linked || null,
      });
      toast.success(
        linked
          ? t("automations.toast.folderLinked", { name: linked })
          : t("automations.toast.folderUnlinked"),
      );
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  async function deleteFolder(folder: AutomationFolderOption) {
    if (confirmDeleteFolder) {
      const ok = await confirmAction({
        title: t("automations.confirm.deleteFolderTitle"),
        message: t("automations.confirm.deleteFolderMessage", {
          name: folder.name,
        }),
        confirmLabel: t("automations.confirm.deleteConfirm"),
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await invoke("delete_library_folder_cmd", {
        kind: "macro",
        id: folder.id,
      });
      toast.success(
        t("automations.toast.folderDeleted", { name: folder.name }),
      );
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  function startRowRename(row: AutomationRow) {
    if (row.locked) return;
    setEditingKey(rowDomKey(row));
  }

  async function applyRowRename(row: AutomationRow, next: string) {
    setEditingKey(null);
    if (row.locked) return;
    const to = next.trim();
    if (!to || to === row.name) return;
    try {
      if (row.kind === "macro") {
        const doc = await invoke<{ name: string }>("rename_saved_macro", {
          from: row.id,
          to,
        });
        onItemRenamed?.(row.kind, row.id, doc.name);
        toast.success(t("automations.toast.renamed", { name: doc.name }));
      } else {
        const preset = await invoke<{ name: string }>("rename_clicker_preset", {
          from: row.id,
          to,
        });
        onItemRenamed?.(row.kind, row.id, preset.name);
        toast.success(t("automations.toast.renamed", { name: preset.name }));
      }
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  function renameRow(row: AutomationRow) {
    startRowRename(row);
  }

  async function duplicateRow(row: AutomationRow) {
    try {
      if (row.kind === "macro") {
        const copy = await invoke<{ name: string }>("duplicate_saved_macro", {
          name: row.id,
        });
        bump();
        toast.success(
          t("automations.toast.duplicatedOne", { name: copy.name }),
        );
        onOpen({ ...row, id: copy.name, name: copy.name });
      } else {
        const copy = await invoke<{ name: string }>(
          "duplicate_clicker_preset",
          { name: row.id },
        );
        bump();
        toast.success(
          t("automations.toast.duplicatedOne", { name: copy.name }),
        );
        onOpen({ ...row, id: copy.name, name: copy.name });
      }
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  async function toggleFavorite(row: AutomationRow) {
    try {
      await invoke("set_quick_favorite", {
        kind: row.kind,
        id: row.id,
        favorite: !row.favorite,
      });
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.favoriteFail")));
    }
  }

  async function setItemIcon(row: AutomationRow, icon: string | null) {
    try {
      await invoke("set_library_item_icon_cmd", {
        kind: row.kind,
        id: row.id,
        icon,
      });
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  async function setLocked(row: AutomationRow, locked: boolean) {
    try {
      await invoke("set_library_item_locked_cmd", {
        kind: row.kind,
        id: row.id,
        locked,
      });
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  async function deleteRow(row: AutomationRow) {
    if (row.locked) {
      toast.error(t("automations.toast.unlockBeforeDelete"));
      return;
    }
    if (confirmTrash) {
      const ok = await confirmAction({
        title: t("automations.confirm.deleteTitle"),
        message: t("automations.confirm.deleteOne", { name: row.name }),
        confirmLabel: t("automations.confirm.deleteConfirm"),
        danger: true,
      });
      if (!ok) return;
    }
    try {
      if (row.kind === "macro") {
        await invoke("delete_saved_macro", { name: row.id });
      } else {
        await invoke("delete_clicker_preset", { name: row.id });
      }
      toast.success(t("automations.toast.deleted"));
      onItemDeleted?.(row.kind, row.id);
      bump();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.deleteFail")));
    }
  }

  /** Bulk delete: one confirm dialog (if `confirmTrash`), locked rows skipped. */
  async function deleteRows(rows: AutomationRow[]): Promise<boolean> {
    const deletable = rows.filter((r) => !r.locked);
    const lockedCount = rows.length - deletable.length;
    if (deletable.length === 0) {
      if (lockedCount > 0) {
        toast.error(t("automations.toast.unlockBeforeDelete"));
      }
      return false;
    }
    if (confirmTrash) {
      const ok = await confirmAction({
        title: t("automations.confirm.deleteTitle"),
        message:
          deletable.length === 1
            ? t("automations.confirm.deleteOne", { name: deletable[0].name })
            : t("automations.confirm.deleteManyOther", {
                count: deletable.length,
              }),
        confirmLabel: t("automations.confirm.deleteConfirm"),
        danger: true,
      });
      if (!ok) return false;
    }
    let failed = false;
    for (const row of deletable) {
      try {
        if (row.kind === "macro") {
          await invoke("delete_saved_macro", { name: row.id });
        } else {
          await invoke("delete_clicker_preset", { name: row.id });
        }
        onItemDeleted?.(row.kind, row.id);
      } catch (e) {
        failed = true;
        toast.error(errMessage(e, t("automations.toast.deleteFail")));
      }
    }
    if (!failed) toast.success(t("automations.toast.deleted"));
    if (lockedCount > 0) {
      toast.error(t("automations.toast.unlockBeforeDelete"));
    }
    bump();
    return !failed;
  }

  async function moveRow(
    row: AutomationRow,
    folder: AutomationFolderOption | null,
    beforeId?: string | null,
    beforeKind?: AutomationRow["kind"] | null,
  ) {
    const snap = captureSnapshot();
    const nextFolderId = folder?.id ?? null;
    const folderLabel = folder?.name ?? t("common.empty");
    applyLocalMove({
      rows: patchRowsAfterItemMove(
        snap.rows,
        row,
        nextFolderId,
        folderLabel,
        beforeId ?? null,
        beforeKind ?? null,
      ),
    });
    try {
      await invoke("move_library_item_cmd", {
        kind: row.kind,
        id: row.id,
        folderId: nextFolderId,
        beforeId: beforeId ?? null,
        beforeKind: beforeKind ?? null,
      });
      toast.success(t("automations.toast.moved"));
      bump();
    } catch (e) {
      replaceAutomationsSnapshot(snap);
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }


  async function moveFolder(
    folder: AutomationFolderOption,
    parentId: string | null,
    beforeFolderId: string | null,
  ) {
    const snap = captureSnapshot();
    const ordered = computeFolderReorderIds(
      snap.folders,
      folder.id,
      parentId,
      beforeFolderId,
    );
    const patched = patchFoldersAfterFolderMove(
      snap.folders,
      folder.id,
      parentId,
      beforeFolderId,
    );
    if (!ordered || !patched) {
      toast.error(t("automations.toast.moveFail"));
      return;
    }
    applyLocalMove({ folders: patched });
    try {
      if ((folder.parentId ?? null) !== parentId) {
        await invoke("set_library_folder_parent_cmd", {
          id: folder.id,
          parentId,
        });
      }
      await invoke("reorder_library_folders_cmd", { orderedIds: ordered });
      toast.success(t("automations.toast.moved"));
      bump();
    } catch (e) {
      replaceAutomationsSnapshot(snap);
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  async function launchRow(row: AutomationRow) {
    if (confirmLaunchFromHome) {
      const ok = await confirmAction({
        title: t("automations.confirm.launchTitle"),
        message: t("automations.confirm.launchMessage", { name: row.name }),
        confirmLabel: t("automations.confirm.launchConfirm"),
      });
      if (!ok) return;
    }
    try {
      if (row.kind === "macro") {
        await invoke("launch_saved_macro", { name: row.id });
      } else {
        await invoke("launch_clicker_preset", { name: row.id });
      }
      onRefresh?.();
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  async function revealRow(row: AutomationRow) {
    try {
      await invoke("reveal_library_entry", { kind: row.kind, name: row.id });
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.revealFail")));
    }
  }

  async function convertRow(row: AutomationRow, toKind: AutomationRow["kind"]) {
    try {
      const outcome = await runLibraryConvert({
        fromKind: row.kind,
        id: row.id,
        toKind,
        name: row.name,
        t,
      });
      if (!outcome) return;
      bump();
      if (outcome.openAfter) {
        onOpen({
          ...row,
          kind: toKind,
          id: outcome.result.newId,
          name: outcome.result.newName,
        });
      }
    } catch (e) {
      toast.error(errMessage(e, t("automations.toast.moveFail")));
    }
  }

  return {
    commitCreateFolder,
    commitCreateItem,
    createMacroFromTemplate,
    createClickerFromTemplate,
    startFolderRename,
    applyFolderRename,
    renameFolder,
    setFolderLinkedExe,
    deleteFolder,
    startRowRename,
    applyRowRename,
    renameRow,
    duplicateRow,
    toggleFavorite,
    setItemIcon,
    setLocked,
    deleteRow,
    deleteRows,
    moveRow,
    moveFolder,
    launchRow,
    revealRow,
    convertRow,
  };
}
