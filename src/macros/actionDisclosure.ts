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
  "click.loop",
  "click.point",
  "click.zone",
  "click.pixelGate",
  "process.run",
  "window.focus",
  "window.click",
  "window.key",
  "mouse.multiClick",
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
  "screen.ocr",
  "wait.ocr",
  "control.label",
  "control.goto",
  "control.while",
  "input.until",
  "mouse.moveRelative",
  "timer.start",
  "timer.read",
  "log.write",
  "file.exists",
  "var.copy",
  "var.reset",
  "var.convert",
  "var.append",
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
  "screen.ocr",
  "wait.ocr",
  "var.copy",
  "var.reset",
  "var.convert",
  "var.append",
] as const satisfies readonly MacroAction["type"][];

const CATALOG_SET = new Set<string>(CATALOG_DISCLOSURE_KINDS);

const NO_DISCLOSURE = new Set<string>([
  "control.else",
  "control.elseIf",
]);

/** Actions whose few fields edit directly in the list row. */
export const INLINE_ACTION_KINDS = [
  "delay",
  "app.notify",
  "text.type",
  "meta.comment",
  "key.tap",
  "key.down",
  "key.up",
  "var.set",
  "clipboard.set",
  "clipboard.get",
  "window.focus",
  "app.url",
  "app.beep",
  "control.break",
  "control.continue",
  "control.label",
  "control.goto",
  "checkpoint.save",
  "checkpoint.resume",
] as const satisfies readonly MacroAction["type"][];

const INLINE_SET = new Set<string>(INLINE_ACTION_KINDS);

export function actionHasInlineEdit(type: MacroAction["type"]): boolean {
  return INLINE_SET.has(type);
}

export function actionHasDisclosure(type: MacroAction["type"]): boolean {
  return !NO_DISCLOSURE.has(type) && !INLINE_SET.has(type);
}

/** Alias historique : colonnes liste = résumé seulement (édition via expand). */
export function isComplexAction(type: MacroAction["type"]): boolean {
  return type !== "control.while" && DISCLOSURE_SET.has(type);
}

export function isCatalogAction(type: MacroAction["type"]): boolean {
  return CATALOG_SET.has(type);
}
