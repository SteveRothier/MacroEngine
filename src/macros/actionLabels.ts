import type { TFunction } from "../i18n";
import {
  CONDITION_FAMILY_OPTS,
  conditionFamily,
  formatCond,
} from "./conditionOps";
import { summarizeClickLoop } from "./clickLoop";
import { formatKeyChord, type MacroAction } from "./types";

const TITLE_KEYS: Record<MacroAction["type"], string> = {
  "mouse.click": "macros.action.title.mouseClick",
  "mouse.multiClick": "macros.action.title.mouseMultiClick",
  "mouse.move": "macros.action.title.mouseMove",
  "mouse.down": "macros.action.title.mouseDown",
  "mouse.up": "macros.action.title.mouseUp",
  "mouse.wheel": "macros.action.title.mouseWheel",
  delay: "macros.action.title.delay",
  "process.run": "macros.action.title.processRun",
  "http.request": "macros.action.title.httpRequest",
  "json.path": "macros.action.title.jsonPath",
  "macro.run": "macros.action.title.macroRun",
  "function.call": "macros.action.title.functionCall",
  "event.emit": "macros.action.title.eventEmit",
  "event.wait": "macros.action.title.eventWait",
  "clicker.start": "macros.action.title.clickerStart",
  "click.loop": "macros.action.title.clickLoop",
  "click.point": "macros.action.title.clickPoint",
  "click.zone": "macros.action.title.clickZone",
  "click.pixelGate": "macros.action.title.clickPixelGate",
  "key.tap": "macros.action.title.keyTap",
  "key.down": "macros.action.title.keyDown",
  "key.up": "macros.action.title.keyUp",
  "text.type": "macros.action.title.textType",
  "meta.comment": "macros.action.title.metaComment",
  "meta.group": "macros.action.title.metaGroup",
  "clipboard.set": "macros.action.title.clipboardSet",
  "clipboard.get": "macros.action.title.clipboardGet",
  "var.set": "macros.action.title.varSet",
  "control.if": "macros.action.title.controlIf",
  "control.while": "macros.action.title.controlWhile",
  "window.focus": "macros.action.title.windowFocus",
  "window.click": "macros.action.title.windowClick",
  "window.key": "macros.action.title.windowKey",
  "app.notify": "macros.action.title.appNotify",
  "file.copy": "macros.action.title.fileCopy",
  "checkpoint.save": "macros.action.title.checkpointSave",
  "checkpoint.resume": "macros.action.title.checkpointResume",
  "screen.image": "macros.action.title.screenImage",
  "screen.ocr": "macros.action.title.screenOcr",
  "wait.until": "macros.action.title.waitUntil",
  "control.break": "macros.action.title.controlBreak",
  "control.continue": "macros.action.title.controlContinue",
  "control.label": "macros.action.title.controlLabel",
  "control.goto": "macros.action.title.controlGoto",
  "var.math": "macros.action.title.varMath",
  "dialog.message": "macros.action.title.dialogMessage",
  "dialog.confirm": "macros.action.title.dialogConfirm",
  "dialog.prompt": "macros.action.title.dialogPrompt",
  "window.close": "macros.action.title.windowClose",
  "window.state": "macros.action.title.windowState",
  "window.visibility": "macros.action.title.windowVisibility",
  "window.move": "macros.action.title.windowMove",
  "window.resize": "macros.action.title.windowResize",
  "window.get": "macros.action.title.windowGet",
  "file.move": "macros.action.title.fileMove",
  "file.delete": "macros.action.title.fileDelete",
  "file.rename": "macros.action.title.fileRename",
  "file.read": "macros.action.title.fileRead",
  "file.write": "macros.action.title.fileWrite",
  "file.append": "macros.action.title.fileAppend",
  "folder.create": "macros.action.title.folderCreate",
  "folder.delete": "macros.action.title.folderDelete",
  "folder.zip": "macros.action.title.folderZip",
  "folder.unzip": "macros.action.title.folderUnzip",
  "screen.pixel": "macros.action.title.screenPixel",
  "screen.findPixel": "macros.action.title.screenFindPixel",
  "screen.capture": "macros.action.title.screenCapture",
  "mouse.drag": "macros.action.title.mouseDrag",
  "app.launch": "macros.action.title.appLaunch",
  "app.url": "macros.action.title.appUrl",
  "app.beep": "macros.action.title.appBeep",
  "system.shutdown": "macros.action.title.systemShutdown",
  "system.sleep": "macros.action.title.systemSleep",
  "clipboard.clear": "macros.action.title.clipboardClear",
  "clipboard.math": "macros.action.title.clipboardMath",
  "wait.window": "macros.action.title.waitWindow",
  "wait.process": "macros.action.title.waitProcess",
  "wait.pixel": "macros.action.title.waitPixel",
  "wait.image": "macros.action.title.waitImage",
  "wait.ocr": "macros.action.title.waitOcr",
  "wait.user": "macros.action.title.waitUser",
  "text.replace": "macros.action.title.textReplace",
  "text.transform": "macros.action.title.textTransform",
  "text.typeDate": "macros.action.title.textTypeDate",
  "text.typeEnv": "macros.action.title.textTypeEnv",
  "var.datetime": "macros.action.title.varDatetime",
  "uia.click": "macros.action.title.uiaClick",
  "uia.setValue": "macros.action.title.uiaSetValue",
  "input.until": "macros.action.title.inputUntil",
  "mouse.moveRelative": "macros.action.title.mouseMoveRelative",
  "timer.start": "macros.action.title.timerStart",
  "timer.read": "macros.action.title.timerRead",
  "log.write": "macros.action.title.logWrite",
  "file.exists": "macros.action.title.fileExists",
  "var.copy": "macros.action.title.varCopy",
  "var.reset": "macros.action.title.varReset",
  "var.convert": "macros.action.title.varConvert",
  "var.append": "macros.action.title.varAppend",
};

export function actionTitle(type: MacroAction["type"], t: TFunction): string {
  return t(TITLE_KEYS[type]);
}

/** Short list-column codes (Blazing-style Commande / Code). */
const LIST_CODES: Record<MacroAction["type"], string> = {
  "mouse.click": "CLICK",
  "mouse.multiClick": "MCLK",
  "mouse.move": "MOVE",
  "mouse.down": "MDOWN",
  "mouse.up": "MUP",
  "mouse.wheel": "WHEEL",
  "mouse.drag": "DRAG",
  delay: "DELAY",
  "process.run": "PROC",
  "http.request": "HTTP",
  "json.path": "JSON",
  "macro.run": "MACRO",
  "function.call": "FN",
  "event.emit": "EMIT",
  "event.wait": "EWAIT",
  "clicker.start": "CLKR",
  "click.loop": "LOOP",
  "click.point": "PT",
  "click.zone": "ZONE",
  "click.pixelGate": "PIX",
  "key.tap": "KEY",
  "key.down": "KDOWN",
  "key.up": "KUP",
  "text.type": "TYPE",
  "meta.comment": "NOTE",
  "meta.group": "GROUP",
  "clipboard.set": "CLIP+",
  "clipboard.get": "CLIP<",
  "clipboard.clear": "CLIPX",
  "clipboard.math": "CLIP#",
  "var.set": "VAR",
  "var.math": "MATH",
  "var.datetime": "DATE",
  "control.if": "IF",
  "control.while": "LOOP",
  "control.break": "BRK",
  "control.continue": "CONT",
  "control.label": "LBL",
  "control.goto": "GOTO",
  "window.focus": "WFOC",
  "window.click": "WCLK",
  "window.key": "WKEY",
  "window.close": "WCLS",
  "window.state": "WST",
  "window.visibility": "WVIS",
  "window.move": "WMOV",
  "window.resize": "WSZ",
  "window.get": "WGET",
  "app.notify": "NOTIFY",
  "app.launch": "LAUNCH",
  "app.url": "URL",
  "app.beep": "BEEP",
  "file.copy": "FCPY",
  "file.move": "FMOV",
  "file.delete": "FDEL",
  "file.rename": "FREN",
  "file.read": "FRD",
  "file.write": "FWR",
  "file.append": "FAPP",
  "folder.create": "DIR+",
  "folder.delete": "DIRX",
  "folder.zip": "ZIP",
  "folder.unzip": "UNZIP",
  "checkpoint.save": "CKPT+",
  "checkpoint.resume": "CKPT<",
  "screen.image": "IMG",
  "screen.ocr": "OCR",
  "screen.pixel": "PX",
  "screen.findPixel": "FINDX",
  "screen.capture": "CAP",
  "wait.until": "WAIT",
  "wait.window": "WWIN",
  "wait.process": "WPROC",
  "wait.pixel": "WPX",
  "wait.image": "WIMG",
  "wait.ocr": "WOCR",
  "wait.user": "WUSER",
  "dialog.message": "MSG",
  "dialog.confirm": "CONF",
  "dialog.prompt": "PROMPT",
  "system.shutdown": "SHUT",
  "system.sleep": "SLEEP",
  "text.replace": "REPL",
  "text.transform": "XFORM",
  "text.typeDate": "TDATE",
  "text.typeEnv": "TENV",
  "uia.click": "UIA",
  "uia.setValue": "UIAV",
  "input.until": "UNTIL",
  "mouse.moveRelative": "MREL",
  "timer.start": "TMR+",
  "timer.read": "TMR",
  "log.write": "LOG",
  "file.exists": "FEX",
  "var.copy": "VCPY",
  "var.reset": "VRST",
  "var.convert": "VCNV",
  "var.append": "VAPP",
};

export function actionListCode(type: MacroAction["type"]): string {
  return LIST_CODES[type] ?? type.split(".").pop()?.toUpperCase() ?? "—";
}

export function mouseButtonLabel(
  button: string | null | undefined,
  t: TFunction,
): string {
  switch (button) {
    case "right":
      return t("macros.action.button.right");
    case "middle":
      return t("macros.action.button.middle");
    default:
      return t("macros.action.button.left");
  }
}

function xySuffix(x?: number | null, y?: number | null): string {
  if (x != null && y != null) return ` @ ${x}, ${y}`;
  return "";
}

function positionSummary(
  x: number | null | undefined,
  y: number | null | undefined,
  t: TFunction,
  optional?: boolean,
): string {
  if (optional && (x == null || y == null)) return t("macros.params.cursor");
  if (x != null && y != null) return t("macros.action.detail.xy", { x, y });
  return t("macros.params.xy");
}

function clickPhrase(
  button: string | null | undefined,
  t: TFunction,
): string {
  switch (button) {
    case "right":
      return t("macros.action.desc.clickRight");
    case "middle":
      return t("macros.action.desc.clickMiddle");
    default:
      return t("macros.action.desc.clickLeft");
  }
}

function modsSummary(mods?: { ctrl?: boolean; alt?: boolean; shift?: boolean; win?: boolean } | null): string {
  const parts: string[] = [];
  if (mods?.ctrl) parts.push("Ctrl");
  if (mods?.alt) parts.push("Alt");
  if (mods?.shift) parts.push("Shift");
  if (mods?.win) parts.push("Win");
  return parts.join("+");
}

/** Idle summaries aligned to PRINCIPAL / DÉTAIL / EXTRA edit slots. */
export type ActionColumnSummaries = {
  primary: string;
  detail?: string;
  extra?: string;
};

export function actionColumnSummaries(
  action: MacroAction,
  t: TFunction,
): ActionColumnSummaries {
  switch (action.type) {
    case "mouse.click":
      return {
        primary: clickPhrase(action.button, t),
        detail: positionSummary(action.x, action.y, t, true),
      };
    case "mouse.multiClick":
      return {
        primary: t("macros.action.detail.multiClickPoints", {
          n: action.points.length,
        }),
        detail: action.title?.trim() || undefined,
      };
    case "mouse.down":
    case "mouse.up":
      return {
        primary: mouseButtonLabel(action.button, t),
        detail: positionSummary(action.x, action.y, t, true),
      };
    case "mouse.move":
      return { primary: t("macros.action.detail.xy", { x: action.x, y: action.y }) };
    case "mouse.wheel":
      return {
        primary: String(action.delta),
        detail: positionSummary(action.x, action.y, t, true),
      };
    case "delay":
      return {
        primary: t("macros.action.desc.waitMs", { ms: action.ms }),
        detail: "delay-bar",
      };
    case "key.tap":
    case "key.down":
    case "key.up": {
      const mods = modsSummary(action.mods);
      return {
        primary: action.key.trim() || "…",
        detail: mods || undefined,
      };
    }
    case "text.type": {
      const text = action.text.trim();
      return {
        primary: text ? text.slice(0, 40) : t("macros.action.detail.empty"),
      };
    }
    case "meta.comment": {
      const text = (action.text || action.note || "").trim();
      return {
        primary: text || t("macros.action.detail.empty"),
      };
    }
    case "meta.group": {
      const n = action.actions?.length ?? 0;
      return {
        primary: action.name.trim() || t("macros.action.title.metaGroup"),
        detail: String(n),
      };
    }
    case "clipboard.set": {
      const text = action.text.trim();
      return {
        primary: text ? text.slice(0, 32) : t("macros.action.detail.empty"),
      };
    }
    case "clipboard.get":
      return {
        primary: action.name
          ? `→ ${action.name}`
          : t("macros.action.detail.empty"),
      };
    case "var.set":
      return {
        primary: action.name || t("macros.action.detail.empty"),
        detail: JSON.stringify(action.value),
      };
    case "control.if":
    case "control.while": {
      const family = conditionFamily(action.condition);
      const opt = CONDITION_FAMILY_OPTS.find((o) => o.value === family);
      return {
        primary: opt ? t(opt.labelKey) : family,
        detail: formatCond(action.condition),
      };
    }
    case "screen.image":
      return {
        primary: action.path.trim() || t("macros.action.detail.empty"),
        detail: positionSummary(action.x, action.y, t),
        extra:
          action.x2 != null && action.y2 != null
            ? `→ ${action.x2},${action.y2}`
            : undefined,
      };
    case "screen.findPixel":
      return {
        primary: action.color.trim() || t("macros.action.detail.empty"),
        detail:
          action.x1 != null && action.y1 != null
            ? `${action.x1},${action.y1}`
            : undefined,
        extra:
          action.x2 != null && action.y2 != null
            ? `→ ${action.x2},${action.y2}`
            : undefined,
      };
    case "screen.pixel":
      return {
        primary: positionSummary(action.x, action.y, t),
        detail: action.destVar ? `→ ${action.destVar}` : undefined,
      };
    case "wait.pixel":
      return {
        primary: positionSummary(action.x, action.y, t),
        detail: action.color.trim() || undefined,
      };
    case "wait.image":
      return {
        primary: action.path.trim() || t("macros.action.detail.empty"),
        detail: positionSummary(action.x, action.y, t),
      };
    case "wait.user": {
      const mods = modsSummary(action.mods);
      return {
        primary:
          action.key?.trim() ||
          (action.mouseMove
            ? t("macros.params.waitMouseMove")
            : t("macros.action.detail.empty")),
        detail: mods || undefined,
        extra:
          action.timeoutMs != null ? `${action.timeoutMs} ms` : undefined,
      };
    }
    case "wait.window":
      return {
        primary: action.title.trim() || t("macros.action.detail.empty"),
        detail:
          action.appear === false
            ? t("macros.params.waitDisappear")
            : t("macros.params.waitAppear"),
      };
    case "wait.process":
      return {
        primary: action.exe.trim() || t("macros.action.detail.empty"),
        detail:
          action.appear === false
            ? t("macros.params.waitDisappear")
            : t("macros.params.waitAppear"),
      };
    case "uia.click":
    case "uia.setValue":
      return {
        primary: action.windowTitle.trim() || t("macros.action.detail.empty"),
        detail: action.name?.trim() || action.automationId?.trim() || undefined,
        extra:
          action.type === "uia.setValue"
            ? action.value.trim() || undefined
            : undefined,
      };
    case "screen.ocr":
      return {
        primary: action.destVar.trim() || t("macros.action.detail.empty"),
        detail: `${action.x},${action.y} → ${action.x2},${action.y2}`,
      };
    case "wait.ocr":
      return {
        primary: action.contains.trim() || t("macros.action.detail.empty"),
        detail: `${action.x},${action.y} → ${action.x2},${action.y2}`,
      };
    case "file.copy":
    case "file.move":
    case "file.rename":
      return {
        primary: action.from.trim() || t("macros.action.detail.empty"),
        detail: action.to.trim() ? `→ ${action.to}` : undefined,
      };
    case "http.request":
      return {
        primary: (action.method ?? "GET").toUpperCase(),
        detail: action.url.trim() || t("macros.action.detail.empty"),
      };
    case "mouse.drag":
      return {
        primary: `${action.x1},${action.y1}`,
        detail: `→ ${action.x2},${action.y2}`,
        extra: mouseButtonLabel(action.button, t),
      };
    case "dialog.message":
    case "dialog.confirm":
    case "dialog.prompt":
      return {
        primary: action.title?.trim() || t("macros.action.detail.empty"),
        detail: action.text.trim() || undefined,
      };
    default:
      return { primary: actionDetail(action, t) };
  }
}

export function actionDetail(action: MacroAction, t: TFunction): string {
  switch (action.type) {
    case "mouse.click":
    case "mouse.down":
    case "mouse.up":
      return `${mouseButtonLabel(action.button, t)}${xySuffix(action.x, action.y)}`;
    case "mouse.move":
      return `${action.x}, ${action.y}`;
    case "mouse.wheel":
      return `${action.delta}${xySuffix(action.x, action.y)}`;
    case "delay":
      return `${action.ms} ms`;
    case "process.run":
      return action.command.trim()
        ? action.command
        : t("macros.action.detail.empty");
    case "macro.run":
      return action.macroId.trim()
        ? action.macroId
        : t("macros.action.detail.empty");
    case "function.call":
      return action.functionId.trim()
        ? action.functionId
        : t("macros.action.detail.empty");
    case "event.emit":
    case "event.wait":
      return action.name.trim()
        ? action.name
        : t("macros.action.detail.empty");
    case "clicker.start":
      return action.presetId.trim()
        ? action.presetId
        : t("macros.action.detail.empty");
    case "click.loop":
      return summarizeClickLoop(action);
    case "click.point":
      return `(${action.x}, ${action.y}) ×${action.clicks ?? 1}`;
    case "click.zone":
      return action.zone.type;
    case "click.pixelGate":
      return `(${action.x}, ${action.y}) rgb(${action.r},${action.g},${action.b})`;
    case "http.request":
      return action.url.trim()
        ? `${(action.method ?? "GET").toUpperCase()} ${action.url}`
        : t("macros.action.detail.empty");
    case "json.path":
      return action.path.trim()
        ? `${action.sourceVar} → ${action.path}`
        : t("macros.action.detail.empty");
    case "key.tap":
    case "key.down":
    case "key.up":
      return formatKeyChord(action.key, action.mods);
    case "text.type": {
      const text = action.text.trim();
      return text ? text.slice(0, 40) : t("macros.action.detail.empty");
    }
    case "meta.comment": {
      const text = action.text.trim() || action.note?.trim() || "";
      return text || t("macros.action.detail.empty");
    }
    case "meta.group":
      return action.name.trim() || t("macros.action.title.metaGroup");
    case "clipboard.set": {
      const text = action.text.trim();
      return text ? text.slice(0, 32) : t("macros.action.detail.empty");
    }
    case "clipboard.get":
      return action.name
        ? `→ ${action.name}`
        : t("macros.action.detail.empty");
    case "var.set":
      return `${action.name} = ${JSON.stringify(action.value)}`;
    case "control.if":
    case "control.while":
      return formatCond(action.condition);
    case "window.focus":
      return action.title.trim() || t("macros.action.detail.empty");
    case "window.click":
      return action.title.trim()
        ? `${action.title.trim()} (${action.x}, ${action.y})`
        : t("macros.action.detail.empty");
    case "window.key": {
      const chord = formatKeyChord(action.key, action.mods);
      const title = action.title.trim();
      if (!title && !chord) return t("macros.action.detail.empty");
      return title ? `${title} · ${chord || "…"}` : chord;
    }
    case "mouse.multiClick":
      return t("macros.action.detail.multiClickPoints", {
        n: action.points.length,
      });
    case "app.notify":
      return action.title.trim() || t("macros.action.detail.empty");
    case "file.copy":
      return action.from.trim()
        ? `${action.from} → ${action.to}`
        : t("macros.action.detail.empty");
    case "checkpoint.save":
    case "checkpoint.resume":
      return action.name.trim() || t("macros.action.detail.empty");
    case "screen.image": {
      const region =
        action.x2 != null && action.y2 != null
          ? ` (${action.x},${action.y})–(${action.x2},${action.y2})`
          : xySuffix(action.x, action.y);
      return action.path.trim()
        ? `${action.path.trim()}${region}`
        : t("macros.action.detail.empty");
    }
    case "wait.until":
      return formatCond(action.condition);
    case "wait.window":
      return action.title.trim() || t("macros.action.detail.empty");
    case "wait.process":
      return action.exe.trim() || t("macros.action.detail.empty");
    case "wait.pixel":
      return `${action.x},${action.y} ${action.color}`;
    case "wait.image":
      return action.path.trim()
        ? `${action.path.trim()}${xySuffix(action.x, action.y)}`
        : t("macros.action.detail.empty");
    case "wait.user": {
      const mods = modsSummary(action.mods);
      const key = action.key?.trim();
      if (key) return mods ? `${mods}+${key}` : key;
      if (action.mouseMove) return t("macros.params.waitMouseMove");
      return t("macros.action.detail.empty");
    }
    case "control.label":
      return action.name.trim() || t("macros.action.detail.empty");
    case "control.goto":
      return action.label.trim() || t("macros.action.detail.empty");
    case "var.math":
      return `${action.name} ${action.op} ${JSON.stringify(action.value)}`;
    case "dialog.message":
    case "dialog.confirm":
    case "dialog.prompt":
      return action.text.trim() || action.title?.trim() || t("macros.action.detail.empty");
    case "window.close":
    case "window.state":
    case "window.visibility":
    case "window.move":
    case "window.resize":
    case "window.get":
      return action.title.trim() || t("macros.action.detail.empty");
    case "file.move":
    case "file.rename":
    case "folder.zip":
    case "folder.unzip":
      return action.from.trim()
        ? `${action.from} → ${action.to}`
        : t("macros.action.detail.empty");
    case "file.delete":
    case "file.read":
    case "file.write":
    case "file.append":
    case "folder.create":
    case "folder.delete":
    case "screen.capture":
      return action.path.trim() || t("macros.action.detail.empty");
    case "screen.pixel":
      return `${action.x},${action.y} → ${action.destVar}`;
    case "screen.findPixel":
      return action.color.trim() || t("macros.action.detail.empty");
    case "mouse.drag":
      return `${action.x1},${action.y1} → ${action.x2},${action.y2}`;
    case "app.launch":
      return action.path.trim() || t("macros.action.detail.empty");
    case "app.url":
      return action.url.trim() || t("macros.action.detail.empty");
    case "clipboard.math":
      return String(action.delta ?? 1);
    case "text.replace":
      return `${action.sourceVar} → ${action.destVar}`;
    case "text.transform":
      return `${action.op} ${action.sourceVar}`;
    case "text.typeDate":
      return action.format?.trim() || t("macros.action.detail.empty");
    case "text.typeEnv":
      return action.name.trim() || t("macros.action.detail.empty");
    case "var.datetime":
      return action.destVar.trim() || t("macros.action.detail.empty");
    case "var.copy":
      return `${action.from} → ${action.to}`;
    case "var.reset":
      return action.name.trim() || t("macros.action.detail.empty");
    case "var.convert":
      return `${action.name} → ${action.toType}`;
    case "var.append":
      return `${action.name} += ${JSON.stringify(action.value)}`;
    case "uia.click":
    case "uia.setValue":
      return action.windowTitle.trim() || t("macros.action.detail.empty");
    case "screen.ocr":
      return action.destVar.trim() || t("macros.action.detail.empty");
    case "wait.ocr":
      return action.contains.trim() || t("macros.action.detail.empty");
    default:
      return t("macros.action.detail.empty");
  }
}

export {
  actionHasDisclosure,
  actionHasInlineEdit,
  isComplexAction,
} from "./actionDisclosure";

/** Category tone for action-list `#` coloring (see shell.css `[data-tone]`). */
export function actionTone(type: MacroAction["type"]): string {
  switch (type) {
    case "control.if":
    case "control.while":
    case "control.break":
    case "control.continue":
    case "control.label":
    case "control.goto":
      return "logic";
    case "mouse.click":
    case "mouse.multiClick":
    case "mouse.move":
    case "mouse.down":
    case "mouse.up":
    case "mouse.wheel":
    case "mouse.drag":
      return "mouse";
    case "key.tap":
    case "key.down":
    case "key.up":
    case "text.type":
    case "window.key":
      return "key";
    case "delay":
    case "wait.until":
    case "wait.window":
    case "wait.process":
    case "wait.pixel":
    case "wait.image":
    case "wait.ocr":
    case "wait.user":
      return "wait";
    case "meta.comment":
    case "meta.group":
      return "system";
    case "var.set":
    case "var.math":
    case "var.datetime":
    case "var.copy":
    case "var.reset":
    case "var.convert":
    case "var.append":
    case "clipboard.set":
    case "clipboard.get":
    case "clipboard.clear":
    case "clipboard.math":
    case "text.replace":
    case "text.transform":
      return "data";
    case "window.focus":
    case "window.click":
    case "window.close":
    case "window.state":
    case "window.visibility":
    case "window.move":
    case "window.resize":
    case "window.get":
    case "file.copy":
    case "file.move":
    case "file.delete":
    case "file.rename":
    case "file.read":
    case "file.write":
    case "file.append":
    case "folder.create":
    case "folder.delete":
    case "folder.zip":
    case "folder.unzip":
    case "screen.image":
    case "screen.ocr":
    case "screen.pixel":
    case "screen.findPixel":
    case "screen.capture":
      return "env";
    case "macro.run":
    case "function.call":
    case "event.emit":
    case "event.wait":
    case "clicker.start":
    case "click.loop":
    case "click.point":
    case "click.zone":
    case "click.pixelGate":
    case "http.request":
    case "json.path":
    case "process.run":
    case "app.notify":
    case "app.launch":
    case "app.url":
    case "app.beep":
    case "system.shutdown":
    case "system.sleep":
    case "checkpoint.save":
    case "checkpoint.resume":
    case "dialog.message":
    case "dialog.confirm":
    case "dialog.prompt":
    case "uia.click":
    case "uia.setValue":
      return "system";
    case "text.typeDate":
    case "text.typeEnv":
      return "key";
    default:
      return "run";
  }
}

/** Short category pill label for Linear action rows (mock). */
export function actionCategoryPill(
  type: MacroAction["type"],
  t: TFunction,
): string {
  switch (actionTone(type)) {
    case "mouse":
      return t("macros.action.pill.mouse");
    case "wait":
    case "env":
      return t("macros.action.pill.wait");
    case "key":
      return t("macros.action.pill.key");
    case "logic":
      return t("macros.action.pill.logic");
    case "data":
      return t("macros.action.pill.data");
    case "system":
      return t("macros.action.pill.system");
    case "run":
      return t("macros.action.pill.run");
    default:
      return t("macros.action.pill.run");
  }
}

export function branchLabel(
  branch: "then" | "else" | "body",
  t: TFunction,
): string {
  if (branch === "then") return t("macros.action.branch.then");
  if (branch === "else") return t("macros.action.branch.else");
  return t("macros.action.branch.body");
}

/** Index of matching `mouse.up` if `start` begins a down→moves→up drag; else null. */
export function dragGestureEndIndex(
  list: MacroAction[],
  start: number,
): number | null {
  if (list[start]?.type !== "mouse.down") return null;
  let i = start + 1;
  let sawMove = false;
  while (i < list.length) {
    const typ = list[i]?.type;
    if (typ === "mouse.move") {
      sawMove = true;
      i += 1;
      continue;
    }
    if (typ === "delay") {
      i += 1;
      continue;
    }
    if (typ === "mouse.up" && sawMove) return i;
    break;
  }
  return null;
}

/** X/Y for ListView columns (null when not a positioned action). */
export function actionListXy(action: MacroAction): {
  x: number | null;
  y: number | null;
} {
  if (action.type === "mouse.multiClick") {
    const p = action.points[0];
    if (!p) return { x: null, y: null };
    return { x: p.x, y: p.y };
  }
  if (!("x" in action) || !("y" in action)) return { x: null, y: null };
  const x = action.x;
  const y = action.y;
  return {
    x: typeof x === "number" && Number.isFinite(x) ? x : null,
    y: typeof y === "number" && Number.isFinite(y) ? y : null,
  };
}

/**
 * Non-XY detail for ListView (ms, key, button, condition…).
 * Prefer `actionListValueLabel` for the VALEUR column (detail + coords packed).
 */
export function actionListDetail(action: MacroAction, t: TFunction): string {
  const xy = actionListXy(action);
  const hasXy = xy.x != null || xy.y != null;
  switch (action.type) {
    case "mouse.click":
      return clickPhrase(action.button, t);
    case "mouse.down":
    case "mouse.up":
      return mouseButtonLabel(action.button, t);
    case "mouse.move":
      return hasXy ? "" : t("macros.action.detail.xy", { x: action.x, y: action.y });
    case "mouse.wheel":
      return String(action.delta);
    case "delay":
      return t("macros.action.desc.waitMs", { ms: action.ms });
    case "key.tap":
    case "key.down":
    case "key.up": {
      const mods = modsSummary(action.mods);
      const key = action.key.trim() || "…";
      return mods ? `${mods}+${key}` : key;
    }
    default: {
      const cols = actionColumnSummaries(action, t);
      const parts = [cols.primary, cols.detail, cols.extra].filter(
        (p): p is string => Boolean(p) && p !== "delay-bar",
      );
      if (hasXy) {
        return parts
          .filter((p) => !detailLooksLikeCoords(p))
          .join(" · ");
      }
      return parts.join(" · ");
    }
  }
}

function quoteValue(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return `“${trimmed.length > 42 ? `${trimmed.slice(0, 42)}…”` : trimmed}”`;
}

function withRepeat(action: MacroAction, message: string, t: TFunction): string {
  const repeat = action.repeat;
  if (repeat == null || repeat <= 1) return message;
  return `${message} · ${t("macros.action.value.times", { n: repeat })}`;
}

/**
 * VALEUR column — readable phrase built from the action properties.
 */
export function actionListValueLabel(action: MacroAction, t: TFunction): string {
  return withRepeat(action, actionValueMessage(action, t), t);
}

function actionValueMessage(action: MacroAction, t: TFunction): string {
  switch (action.type) {
    case "mouse.click":
    case "mouse.down":
    case "mouse.up": {
      const button = mouseButtonLabel(action.button, t);
      const parts = [
        action.type === "mouse.click" && action.count === 2
          ? t("macros.action.value.doubleClick", { button })
          : button,
      ];
      if (action.x != null && action.y != null) {
        parts.push(`(${action.x}, ${action.y})`);
      }
      if (action.type === "mouse.click" && (action.jitterPx ?? 0) > 0) {
        parts.push(t("macros.action.value.jitter", { n: action.jitterPx ?? 0 }));
      }
      if (action.type === "mouse.click" && (action.postDelayMs ?? 0) > 0) {
        parts.push(t("macros.action.value.after", { ms: action.postDelayMs ?? 0 }));
      }
      return parts.join(" · ");
    }
    case "mouse.move":
      return action.relative
        ? t("macros.action.value.relative", { x: action.x, y: action.y })
        : t("macros.action.value.atPosition", { x: action.x, y: action.y });
    case "mouse.drag":
      return `(${action.x1}, ${action.y1}) → (${action.x2}, ${action.y2})`;
    case "mouse.wheel":
      return action.delta < 0
        ? t("macros.action.value.wheelDown", { n: Math.abs(action.delta) })
        : t("macros.action.value.wheelUp", { n: action.delta });
    case "delay":
      return `${action.ms} ms`;
    case "key.tap":
      return formatKeyChord(action.key, action.mods) || "…";
    case "key.down":
      return t("macros.action.value.hold", {
        key: formatKeyChord(action.key, action.mods) || "…",
      });
    case "key.up":
      return t("macros.action.value.release", {
        key: formatKeyChord(action.key, action.mods) || "…",
      });
    case "text.type":
      return quoteValue(action.text) || t("macros.action.detail.empty");
    case "meta.comment":
      return quoteValue(action.text || action.note || "") || t("macros.action.detail.empty");
    case "app.notify":
      return quoteValue(action.body?.trim() || action.title) || t("macros.action.detail.empty");
    case "var.set":
      return `${action.name || "…"} = ${JSON.stringify(action.value)}`;
    case "var.copy":
      return `${action.from} → ${action.to}`;
    case "var.reset":
      return action.name || t("macros.action.detail.empty");
    case "var.convert":
      return `${action.name} → ${action.toType}`;
    case "var.append":
      return `${action.name} += ${JSON.stringify(action.value)}`;
    case "clipboard.set":
      return quoteValue(action.text) || t("macros.action.detail.empty");
    case "click.loop": {
      const c = action.config;
      const button =
        c.inputKind === "keyboard"
          ? c.key || "…"
          : mouseButtonLabel(c.button, t);
      const cadence =
        c.timingMode === "interval"
          ? `${c.intervalMs} ms`
          : c.rateUnit === "perSecond"
            ? `${c.cps} CPS`
            : `${c.cps}/${c.rateUnit === "perMinute" ? "min" : c.rateUnit === "perHour" ? "h" : "j"}`;
      const target =
        c.target.type === "fixed" || c.target.type === "circle"
          ? `(${c.target.x}, ${c.target.y})`
          : t("macros.params.cursor");
      return `${button} — ${cadence} · ${target}`;
    }
    case "click.point":
      return `${t("macros.action.value.atPosition", { x: action.x, y: action.y })} ×${action.clicks ?? 1}`;
    case "http.request":
      return action.url.trim()
        ? `${(action.method ?? "GET").toUpperCase()} ${action.url.trim()}`
        : t("macros.action.detail.empty");
    case "control.if":
    case "control.while":
    case "wait.until":
      return formatCond(action.condition) || actionListDetail(action, t) || "—";
    default: {
      const detail = actionDetail(action, t).trim();
      return detail || "—";
    }
  }
}

function detailLooksLikeCoords(detail: string): boolean {
  return /^X\s|-?\d/.test(detail) || detail.includes(" Y ") || /^\d+,\d+/.test(detail);
}

/** Title that collapses a recorded drag into a readable gesture label. */
export function actionTitleInList(
  list: MacroAction[],
  index: number,
  t: TFunction,
): string {
  const action = list[index];
  if (!action) return "";
  const end = dragGestureEndIndex(list, index);
  if (end != null) return t("macros.action.title.drag");
  for (let s = 0; s < index; s++) {
    const e = dragGestureEndIndex(list, s);
    if (e == null || index > e || index <= s) continue;
    if (index === e && action.type === "mouse.up") {
      return t("macros.action.title.dragEnd");
    }
    if (action.type === "mouse.move") {
      return t("macros.action.title.trajectory");
    }
  }
  return actionTitle(action.type, t);
}
