import type { TFunction } from "../i18n";
import type { StatusKind } from "../ui/shell";
import type { LibraryKind } from "../library/types";

export type AutomationKind = LibraryKind;

export type AutomationStatus = "healthy" | "attention" | "locked" | "failed";

export type AutomationRow = {
  id: string;
  name: string;
  kind: AutomationKind;
  triggerLabel: string;
  folderLabel: string;
  folderId: string | null;
  status: AutomationStatus;
  lastRunLabel: string;
  lastRunTooltip?: string;
  /** Unix ms of latest run (for Accueil lastRun sort). */
  lastRunAt?: number;
  favorite: boolean;
  locked: boolean;
  /** When false, triggers are ignored by the engine. */
  enabled?: boolean;
  /** Optional emoji glyph for Accueil. */
  icon?: string | null;
  /** Hotkey conflict with another item id (same kind or cross-kind). */
  conflictWith?: { kind: AutomationKind; id: string; name: string } | null;
  dirty: boolean;
  meta?: string;
  /** Preview extras (hover). */
  previewCps?: number;
  previewMode?: string;
  previewActionCount?: number;
  /** Library index order within kind+folder. */
  sortOrder?: number;
};

export function statusToPill(
  status: AutomationStatus,
  t: TFunction,
): {
  kind: StatusKind;
  label: string;
} {
  switch (status) {
    case "healthy":
      return { kind: "healthy", label: t("automations.status.pillOk") };
    case "attention":
      return { kind: "attention", label: t("automations.status.pillModified") };
    case "locked":
      return { kind: "paused", label: t("automations.status.pillLocked") };
    case "failed":
      return { kind: "failed", label: t("automations.status.pillError") };
  }
}

export type DisplayOptions = {
  sortBy: "order" | "name" | "type" | "status" | "lastRun";
  sortDir: "asc" | "desc";
};

export type AutomationFilter = "all" | "favorites" | "recent";

/** Accueil secondary filter: restrict by library kind. */
export type AutomationKindFilter = "all" | "macro" | "clicker" | "script";

/** Shared folder option for Accueil / bulk move (macros + clickers). */
export type AutomationFolderOption = {
  id: string;
  name: string;
  sortOrder?: number;
  parentId?: string | null;
  /** Foreground exe that auto-enables items in this folder. */
  linkedExe?: string | null;
};

export function folderOptionKey(
  f: Pick<AutomationFolderOption, "id"> | { id: string },
): string {
  return f.id;
}

export type FilterCounts = {
  all: number;
  favorites: number;
  recent: number;
  macro: number;
  clicker: number;
};

export const DEFAULT_DISPLAY: DisplayOptions = {
  sortBy: "order",
  sortDir: "asc",
};

export const COLLAPSED_SECTIONS_KEY = "caster.accueil.collapsedSections";
