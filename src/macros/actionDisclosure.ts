import type { MacroAction } from "./types";

/**
 * Single source for types that open the under-row disclosure panel.
 * Keep in sync with forms in ActionProps / CatalogActionProps.
 */
export const DISCLOSURE_KINDS = [
  "http.request",
  "json.path",
  "macro.run",
  "clicker.start",
  "process.run",
  "window.focus",
  "app.notify",
  "file.copy",
  "checkpoint.save",
  "checkpoint.resume",
  "screen.image",
  "wait.until",
  "wait.window",
  "wait.process",
  "wait.pixel",
  "wait.image",
  "wait.user",
  "var.math",
  "dialog.message",
  "dialog.confirm",
  "dialog.prompt",
  "window.close",
  "window.state",
  "window.visibility",
  "window.move",
  "window.resize",
  "window.get",
  "file.move",
  "file.delete",
  "file.rename",
  "file.read",
  "file.write",
  "file.append",
  "folder.create",
  "folder.delete",
  "folder.zip",
  "folder.unzip",
  "screen.pixel",
  "screen.findPixel",
  "screen.capture",
  "mouse.drag",
  "app.launch",
  "app.url",
  "clipboard.math",
  "text.replace",
  "text.transform",
  "text.typeDate",
  "text.typeEnv",
  "var.datetime",
  "uia.click",
  "uia.setValue",
  "control.label",
  "control.goto",
  "control.while",
] as const satisfies readonly MacroAction["type"][];

export type DisclosureKind = (typeof DISCLOSURE_KINDS)[number];

const DISCLOSURE_SET = new Set<string>(DISCLOSURE_KINDS);

/** Catalog-only handlers (not legacy ActionProps branches). */
export const CATALOG_DISCLOSURE_KINDS = [
  "wait.until",
  "control.label",
  "control.goto",
  "var.math",
  "dialog.message",
  "dialog.confirm",
  "dialog.prompt",
  "window.close",
  "window.state",
  "window.visibility",
  "window.move",
  "window.resize",
  "window.get",
  "file.move",
  "file.delete",
  "file.rename",
  "file.read",
  "file.write",
  "file.append",
  "folder.create",
  "folder.delete",
  "folder.zip",
  "folder.unzip",
  "screen.pixel",
  "screen.findPixel",
  "screen.capture",
  "mouse.drag",
  "app.launch",
  "app.url",
  "clipboard.math",
  "wait.window",
  "wait.process",
  "wait.pixel",
  "wait.image",
  "wait.user",
  "text.replace",
  "text.transform",
  "text.typeDate",
  "text.typeEnv",
  "var.datetime",
  "uia.click",
  "uia.setValue",
] as const satisfies readonly MacroAction["type"][];

const CATALOG_SET = new Set<string>(CATALOG_DISCLOSURE_KINDS);

export function actionHasDisclosure(type: MacroAction["type"]): boolean {
  return DISCLOSURE_SET.has(type);
}

/** Alias historique : même ensemble que le disclosure (sauf while traité à part côté UI). */
export function isComplexAction(type: MacroAction["type"]): boolean {
  return type !== "control.while" && DISCLOSURE_SET.has(type);
}

export function isCatalogAction(type: MacroAction["type"]): boolean {
  return CATALOG_SET.has(type);
}
