import { invoke } from "@tauri-apps/api/core";
import type { AutomationKind } from "../automations/types";

export type ItemRevision = {
  id: string;
  savedAt: number;
  bytes: number;
};

export async function listItemRevisions(
  kind: AutomationKind,
  id: string,
): Promise<ItemRevision[]> {
  return invoke<ItemRevision[]>("list_item_revisions", { kind, id });
}

export async function readItemRevision(
  kind: AutomationKind,
  id: string,
  revisionId: string,
): Promise<unknown> {
  return invoke("read_item_revision", { kind, id, revisionId });
}

export async function readItemCurrent(
  kind: AutomationKind,
  id: string,
): Promise<unknown> {
  return invoke("read_item_current", { kind, id });
}

export async function restoreItemRevision(
  kind: AutomationKind,
  id: string,
  revisionId: string,
): Promise<void> {
  await invoke("restore_item_revision", {
    kind,
    id,
    revisionId,
  });
}

export function formatRevisionLabel(
  savedAt: number,
  locale: string,
): string {
  try {
    return new Date(savedAt).toLocaleString(locale === "en" ? "en-US" : "fr-FR", {
      dateStyle: "short",
      timeStyle: "medium",
    });
  } catch {
    return new Date(savedAt).toISOString();
  }
}
