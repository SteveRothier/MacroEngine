import type { ReactNode } from "react";
import {
  Braces,
  Clipboard,
  Clock,
  GitBranch,
  Globe,
  Keyboard,
  MousePointer2,
  Play,
  Repeat,
  Terminal,
  Variable,
  Zap,
} from "lucide-react";
import type { TFunction } from "../i18n";
import type { ActionPickerEntry } from "../ui/shell/ActionPickerMenu";
import { newActionId, type MacroAction } from "./types";
import {
  createClickLoopAction,
  createClickPixelGateAction,
  createClickPointAction,
  createClickZoneAction,
} from "./clickLoop";

export function makeAction(
  kind: MacroAction["type"],
  _t?: TFunction,
): MacroAction {
  const id = newActionId();
  switch (kind) {
    case "mouse.click":
      return { id, type: "mouse.click", button: "left", count: 1 };
    case "mouse.move":
      return { id, type: "mouse.move", x: 0, y: 0, relative: false };
    case "mouse.down":
      return { id, type: "mouse.down", button: "left" };
    case "mouse.up":
      return { id, type: "mouse.up", button: "left" };
    case "mouse.wheel":
      return { id, type: "mouse.wheel", delta: -120 };
    case "delay":
      return { id, type: "delay", ms: 100 };
    case "http.request":
      return {
        id,
        type: "http.request",
        method: "GET",
        url: "https://example.com",
        timeoutMs: 5000,
        headers: [],
        failOnStatus: false,
      };
    case "json.path":
      return {
        id,
        type: "json.path",
        sourceVar: "body",
        path: "",
        destVar: "value",
      };
    case "key.tap":
      return { id, type: "key.tap", key: "A" };
    case "key.down":
      return { id, type: "key.down", key: "A" };
    case "key.up":
      return { id, type: "key.up", key: "A" };
    case "text.type":
      return { id, type: "text.type", text: "" };
    case "meta.comment":
      return { id, type: "meta.comment", text: "" };
    case "meta.group":
      return { id, type: "meta.group", name: "Groupe", actions: [] };
    case "clipboard.set":
      return { id, type: "clipboard.set", text: "" };
    case "clipboard.get":
      return { id, type: "clipboard.get", name: "clip" };
    case "var.set":
      return { id, type: "var.set", name: "n", value: 1 };
    case "control.if":
      return {
        id,
        type: "control.if",
        condition: { left: { var: "n" }, op: "gt", right: 0 },
        then: [],
        else: [],
      };
    case "control.while":
      return {
        id,
        type: "control.while",
        condition: { left: { var: "n" }, op: "gt", right: 0 },
        body: [],
        maxIterations: 10000,
      };
    case "window.focus":
      return { id, type: "window.focus", title: "" };
    case "app.notify":
      return { id, type: "app.notify", title: "Caster", body: "" };
    case "file.copy":
      return { id, type: "file.copy", from: "", to: "" };
    case "checkpoint.save":
      return { id, type: "checkpoint.save", name: "cp1" };
    case "checkpoint.resume":
      return { id, type: "checkpoint.resume", name: "cp1" };
    case "screen.image":
      return {
        id,
        type: "screen.image",
        path: "",
        x: 0,
        y: 0,
        threshold: 85,
        timeoutMs: 0,
      };
    case "wait.until":
      return {
        id,
        type: "wait.until",
        condition: { left: 1, op: "eq", right: 1 },
        timeoutMs: 30000,
        pollMs: 100,
        onTimeout: "fail",
      };
    case "control.break":
      return { id, type: "control.break" };
    case "control.continue":
      return { id, type: "control.continue" };
    case "control.label":
      return { id, type: "control.label", name: "label1" };
    case "control.goto":
      return { id, type: "control.goto", label: "label1" };
    case "var.math":
      return { id, type: "var.math", name: "n", op: "add", value: 1 };
    case "dialog.message":
      return { id, type: "dialog.message", title: "Caster", text: "" };
    case "dialog.confirm":
      return {
        id,
        type: "dialog.confirm",
        title: "Caster",
        text: "",
        destVar: "ok",
      };
    case "dialog.prompt":
      return {
        id,
        type: "dialog.prompt",
        title: "Caster",
        text: "",
        destVar: "input",
        default: "",
      };
    case "window.close":
      return { id, type: "window.close", title: "" };
    case "window.state":
      return { id, type: "window.state", title: "", state: "minimize" };
    case "window.visibility":
      return { id, type: "window.visibility", title: "", visible: true };
    case "window.move":
      return { id, type: "window.move", title: "", x: 0, y: 0 };
    case "window.resize":
      return { id, type: "window.resize", title: "", w: 800, h: 600 };
    case "window.get":
      return { id, type: "window.get", title: "", outPrefix: "win_" };
    case "file.move":
      return { id, type: "file.move", from: "", to: "" };
    case "file.delete":
      return { id, type: "file.delete", path: "" };
    case "file.rename":
      return { id, type: "file.rename", from: "", to: "" };
    case "file.read":
      return { id, type: "file.read", path: "", destVar: "file" };
    case "file.write":
      return { id, type: "file.write", path: "", text: "" };
    case "file.append":
      return { id, type: "file.append", path: "", text: "" };
    case "folder.create":
      return { id, type: "folder.create", path: "" };
    case "folder.delete":
      return { id, type: "folder.delete", path: "" };
    case "folder.zip":
      return { id, type: "folder.zip", from: "", to: "" };
    case "folder.unzip":
      return { id, type: "folder.unzip", from: "", to: "" };
    case "screen.pixel":
      return { id, type: "screen.pixel", x: 0, y: 0, destVar: "color" };
    case "screen.findPixel":
      return {
        id,
        type: "screen.findPixel",
        color: "#FFFFFF",
        tolerance: 16,
        destX: "px",
        destY: "py",
      };
    case "screen.capture":
      return { id, type: "screen.capture", path: "capture.png" };
    case "mouse.drag":
      return {
        id,
        type: "mouse.drag",
        button: "left",
        x1: 0,
        y1: 0,
        x2: 100,
        y2: 100,
      };
    case "app.launch":
      return { id, type: "app.launch", path: "", args: [] };
    case "app.url":
      return { id, type: "app.url", url: "https://" };
    case "app.beep":
      return { id, type: "app.beep" };
    case "system.shutdown":
      return { id, type: "system.shutdown" };
    case "system.sleep":
      return { id, type: "system.sleep" };
    case "clipboard.clear":
      return { id, type: "clipboard.clear" };
    case "clipboard.math":
      return { id, type: "clipboard.math", delta: 1 };
    case "wait.window":
      return {
        id,
        type: "wait.window",
        title: "",
        appear: true,
        timeoutMs: 30000,
      };
    case "wait.process":
      return {
        id,
        type: "wait.process",
        exe: "",
        appear: true,
        timeoutMs: 30000,
      };
    case "wait.pixel":
      return {
        id,
        type: "wait.pixel",
        x: 0,
        y: 0,
        color: "#FFFFFF",
        tolerance: 16,
        timeoutMs: 30000,
      };
    case "wait.image":
      return {
        id,
        type: "wait.image",
        path: "",
        x: 0,
        y: 0,
        threshold: 85,
        timeoutMs: 30000,
      };
    case "wait.user":
      return { id, type: "wait.user", mouseMove: false, timeoutMs: 60000 };
    case "text.replace":
      return {
        id,
        type: "text.replace",
        sourceVar: "s",
        pattern: "",
        replacement: "",
        destVar: "s",
      };
    case "text.transform":
      return {
        id,
        type: "text.transform",
        sourceVar: "s",
        op: "trim",
        destVar: "s",
        arg: "",
      };
    case "text.typeDate":
      return { id, type: "text.typeDate", format: "%Y-%m-%d" };
    case "text.typeEnv":
      return { id, type: "text.typeEnv", name: "USERNAME" };
    case "var.datetime":
      return {
        id,
        type: "var.datetime",
        destVar: "now",
        format: "%Y-%m-%d %H:%M:%S",
      };
    case "uia.click":
      return { id, type: "uia.click", windowTitle: "" };
    case "uia.setValue":
      return { id, type: "uia.setValue", windowTitle: "", value: "" };
    case "screen.ocr":
      return {
        id,
        type: "screen.ocr",
        x: 0,
        y: 0,
        x2: 200,
        y2: 80,
        destVar: "ocrText",
      };
    case "wait.ocr":
      return {
        id,
        type: "wait.ocr",
        x: 0,
        y: 0,
        x2: 200,
        y2: 80,
        contains: "",
        timeoutMs: 30000,
        destVar: "ocrText",
      };
    case "macro.run":
      return { id, type: "macro.run", macroId: "" };
    case "clicker.start":
      return { id, type: "clicker.start", presetId: "" };
    case "click.loop": {
      const loop = createClickLoopAction();
      return { ...loop, id };
    }
    case "click.point": {
      const p = createClickPointAction();
      return { ...p, id };
    }
    case "click.zone": {
      const z = createClickZoneAction({
        type: "custom",
        id: `z${Math.random().toString(36).slice(2, 7)}`,
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        action: "stop",
        kind: "safety",
        color: "#c45c4a",
        clickMode: "random",
      });
      return { ...z, id };
    }
    case "click.pixelGate": {
      const g = createClickPixelGateAction();
      return { ...g, id };
    }
    case "process.run":
      return { id, type: "process.run", command: "cmd", args: ["/C", "echo", "hi"] };
    case "function.call":
      return { id, type: "function.call", functionId: "" };
    case "event.emit":
      return { id, type: "event.emit", name: "signal" };
    case "event.wait":
      return {
        id,
        type: "event.wait",
        name: "signal",
        timeoutMs: 30000,
        destVar: "eventPayload",
      };
    default:
      return { id, type: "process.run", command: "cmd", args: ["/C", "echo", "hi"] };
  }
}

function ic(node: ReactNode): ReactNode {
  return node;
}

export function buildActionAddMenu(
  onSelect: (kind: MacroAction["type"]) => void,
  t: TFunction,
): ActionPickerEntry[] {
  const s = 14;
  return [
    {
      id: "mouse",
      label: t("macros.menu.addGroup.mouse"),
      items: [
        {
          id: "click",
          label: t("macros.menu.add.click"),
          hint: "mouse.click",
          icon: ic(<MousePointer2 size={s} />),
          onSelect: () => onSelect("mouse.click"),
        },
        {
          id: "move",
          label: t("macros.menu.add.move"),
          hint: "mouse.move",
          icon: ic(<MousePointer2 size={s} />),
          onSelect: () => onSelect("mouse.move"),
        },
        {
          id: "down",
          label: t("macros.menu.add.down"),
          hint: "mouse.down",
          icon: ic(<MousePointer2 size={s} />),
          onSelect: () => onSelect("mouse.down"),
        },
        {
          id: "up",
          label: t("macros.menu.add.up"),
          hint: "mouse.up",
          icon: ic(<MousePointer2 size={s} />),
          onSelect: () => onSelect("mouse.up"),
        },
        {
          id: "wheel",
          label: t("macros.menu.add.wheel"),
          hint: "mouse.wheel",
          icon: ic(<MousePointer2 size={s} />),
          onSelect: () => onSelect("mouse.wheel"),
        },
        { id: "drag", label: t("macros.action.title.mouseDrag"), hint: "mouse.drag", icon: ic(<MousePointer2 size={s} />), onSelect: () => onSelect("mouse.drag") },
      ],
    },
    {
      id: "keyboard",
      label: t("macros.menu.addGroup.keyboard"),
      items: [
        {
          id: "key",
          label: t("macros.menu.add.key"),
          hint: "key.tap",
          icon: ic(<Keyboard size={s} />),
          onSelect: () => onSelect("key.tap"),
        },
        {
          id: "keydown",
          label: t("macros.menu.add.keyDown"),
          hint: "key.down",
          icon: ic(<Keyboard size={s} />),
          onSelect: () => onSelect("key.down"),
        },
        {
          id: "keyup",
          label: t("macros.menu.add.keyUp"),
          hint: "key.up",
          icon: ic(<Keyboard size={s} />),
          onSelect: () => onSelect("key.up"),
        },
        {
          id: "texttype",
          label: t("macros.action.title.textType"),
          hint: "text.type",
          icon: ic(<Keyboard size={s} />),
          onSelect: () => onSelect("text.type"),
        },
      ],
    },
    {
      id: "clip",
      label: t("macros.menu.addGroup.clipboard"),
      items: [
        {
          id: "clipset",
          label: t("macros.menu.add.clipSet"),
          hint: "clipboard.set",
          icon: ic(<Clipboard size={s} />),
          onSelect: () => onSelect("clipboard.set"),
        },
        {
          id: "clipget",
          label: t("macros.menu.add.clipGet"),
          hint: "clipboard.get",
          icon: ic(<Clipboard size={s} />),
          onSelect: () => onSelect("clipboard.get"),
        },
        {
          id: "clipclear",
          label: t("macros.action.title.clipboardClear"),
          hint: "clipboard.clear",
          icon: ic(<Clipboard size={s} />),
          onSelect: () => onSelect("clipboard.clear"),
        },
        {
          id: "clipmath",
          label: t("macros.action.title.clipboardMath"),
          hint: "clipboard.math",
          icon: ic(<Clipboard size={s} />),
          onSelect: () => onSelect("clipboard.math"),
        },
      ],
    },
    {
      id: "dialog",
      label: t("macros.menu.addGroup.dialog"),
      items: [
        { id: "dlg-msg", label: t("macros.action.title.dialogMessage"), hint: "dialog.message", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("dialog.message") },
        { id: "dlg-confirm", label: t("macros.action.title.dialogConfirm"), hint: "dialog.confirm", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("dialog.confirm") },
        { id: "dlg-prompt", label: t("macros.action.title.dialogPrompt"), hint: "dialog.prompt", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("dialog.prompt") },
      ],
    },
    {
      id: "text",
      label: t("macros.menu.addGroup.text"),
      items: [
        { id: "text-replace", label: t("macros.action.title.textReplace"), hint: "text.replace", icon: ic(<Keyboard size={s} />), onSelect: () => onSelect("text.replace") },
        { id: "text-transform", label: t("macros.action.title.textTransform"), hint: "text.transform", icon: ic(<Keyboard size={s} />), onSelect: () => onSelect("text.transform") },
        { id: "text-date", label: t("macros.action.title.textTypeDate"), hint: "text.typeDate", icon: ic(<Keyboard size={s} />), onSelect: () => onSelect("text.typeDate") },
        { id: "text-env", label: t("macros.action.title.textTypeEnv"), hint: "text.typeEnv", icon: ic(<Keyboard size={s} />), onSelect: () => onSelect("text.typeEnv") },
        { id: "var-datetime", label: t("macros.action.title.varDatetime"), hint: "var.datetime", icon: ic(<Variable size={s} />), onSelect: () => onSelect("var.datetime") },
      ],
    },
    {
      id: "flow",
      label: t("macros.menu.addGroup.flow"),
      items: [
        {
          id: "delay",
          label: t("macros.menu.add.delay"),
          hint: "delay",
          icon: ic(<Clock size={s} />),
          onSelect: () => onSelect("delay"),
        },
        {
          id: "if",
          label: t("macros.menu.add.if"),
          hint: "control.if",
          icon: ic(<GitBranch size={s} />),
          onSelect: () => onSelect("control.if"),
        },
        {
          id: "while",
          label: t("macros.menu.add.while"),
          hint: "control.while",
          icon: ic(<Repeat size={s} />),
          onSelect: () => onSelect("control.while"),
        },
        {
          id: "var",
          label: t("macros.menu.add.var"),
          hint: "var.set",
          icon: ic(<Variable size={s} />),
          onSelect: () => onSelect("var.set"),
        },
        { id: "var-math", label: t("macros.action.title.varMath"), hint: "var.math", icon: ic(<Variable size={s} />), onSelect: () => onSelect("var.math") },
        { id: "break", label: t("macros.action.title.controlBreak"), hint: "control.break", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.break") },
        { id: "continue", label: t("macros.action.title.controlContinue"), hint: "control.continue", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.continue") },
        { id: "label", label: t("macros.action.title.controlLabel"), hint: "control.label", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.label") },
        { id: "goto", label: t("macros.action.title.controlGoto"), hint: "control.goto", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.goto") },
      ],
    },

    {
      id: "wait",
      label: t("macros.menu.addGroup.wait"),
      items: [
        { id: "wait-until", label: t("macros.action.title.waitUntil"), hint: "wait.until", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.until") },
        { id: "wait-window", label: t("macros.action.title.waitWindow"), hint: "wait.window", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.window") },
        { id: "wait-process", label: t("macros.action.title.waitProcess"), hint: "wait.process", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.process") },
        { id: "wait-pixel", label: t("macros.action.title.waitPixel"), hint: "wait.pixel", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.pixel") },
        { id: "wait-image", label: t("macros.action.title.waitImage"), hint: "wait.image", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.image") },
        { id: "wait-user", label: t("macros.action.title.waitUser"), hint: "wait.user", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.user") },
      ],
    },
    {
      id: "window",
      label: t("macros.menu.addGroup.window"),
      items: [
        { id: "win-focus", label: t("macros.menu.add.windowFocus"), hint: "window.focus", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.focus") },
        { id: "win-close", label: t("macros.action.title.windowClose"), hint: "window.close", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.close") },
        { id: "win-state", label: t("macros.action.title.windowState"), hint: "window.state", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.state") },
        { id: "win-vis", label: t("macros.action.title.windowVisibility"), hint: "window.visibility", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.visibility") },
        { id: "win-move", label: t("macros.action.title.windowMove"), hint: "window.move", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.move") },
        { id: "win-resize", label: t("macros.action.title.windowResize"), hint: "window.resize", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.resize") },
        { id: "win-get", label: t("macros.action.title.windowGet"), hint: "window.get", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("window.get") },
      ],
    },
    {
      id: "files",
      label: t("macros.menu.addGroup.files"),
      items: [
        { id: "file-copy", label: t("macros.menu.add.fileCopy"), hint: "file.copy", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.copy") },
        { id: "file-move", label: t("macros.action.title.fileMove"), hint: "file.move", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.move") },
        { id: "file-delete", label: t("macros.action.title.fileDelete"), hint: "file.delete", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.delete") },
        { id: "file-rename", label: t("macros.action.title.fileRename"), hint: "file.rename", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.rename") },
        { id: "file-read", label: t("macros.action.title.fileRead"), hint: "file.read", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.read") },
        { id: "file-write", label: t("macros.action.title.fileWrite"), hint: "file.write", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.write") },
        { id: "file-append", label: t("macros.action.title.fileAppend"), hint: "file.append", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.append") },
        { id: "folder-create", label: t("macros.action.title.folderCreate"), hint: "folder.create", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("folder.create") },
        { id: "folder-delete", label: t("macros.action.title.folderDelete"), hint: "folder.delete", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("folder.delete") },
        { id: "folder-zip", label: t("macros.action.title.folderZip"), hint: "folder.zip", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("folder.zip") },
        { id: "folder-unzip", label: t("macros.action.title.folderUnzip"), hint: "folder.unzip", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("folder.unzip") },
      ],
    },
    {
      id: "screen",
      label: t("macros.menu.addGroup.screen"),
      items: [
        { id: "screen-image", label: t("macros.menu.add.screenImage"), hint: "screen.image", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("screen.image") },
        { id: "screen-pixel", label: t("macros.action.title.screenPixel"), hint: "screen.pixel", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("screen.pixel") },
        { id: "screen-find", label: t("macros.action.title.screenFindPixel"), hint: "screen.findPixel", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("screen.findPixel") },
        { id: "screen-cap", label: t("macros.action.title.screenCapture"), hint: "screen.capture", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("screen.capture") },
      ],
    },
    {
      id: "sys",
      label: t("macros.menu.addGroup.system"),
      items: [
        {
          id: "macro-run",
          label: t("macros.menu.add.macroRun"),
          hint: "macro.run",
          icon: ic(<Play size={s} />),
          onSelect: () => onSelect("macro.run"),
        },
        {
          id: "clicker-start",
          label: t("macros.menu.add.clickerStart"),
          hint: "clicker.start",
          icon: ic(<Zap size={s} />),
          onSelect: () => onSelect("clicker.start"),
        },
        {
          id: "http",
          label: t("macros.menu.add.http"),
          hint: "http.request",
          icon: ic(<Globe size={s} />),
          onSelect: () => onSelect("http.request"),
        },
        {
          id: "json",
          label: t("macros.menu.add.jsonPath"),
          hint: "json.path",
          icon: ic(<Braces size={s} />),
          onSelect: () => onSelect("json.path"),
        },
        {
          id: "process",
          label: t("macros.menu.add.process"),
          hint: "process.run",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("process.run"),
        },
        {
          id: "window-focus",
          label: t("macros.menu.add.windowFocus"),
          hint: "window.focus",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("window.focus"),
        },
        {
          id: "app-notify",
          label: t("macros.menu.add.appNotify"),
          hint: "app.notify",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("app.notify"),
        },
        {
          id: "app-launch",
          label: t("macros.action.title.appLaunch"),
          hint: "app.launch",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("app.launch"),
        },
        {
          id: "app-url",
          label: t("macros.action.title.appUrl"),
          hint: "app.url",
          icon: ic(<Globe size={s} />),
          onSelect: () => onSelect("app.url"),
        },
        {
          id: "app-beep",
          label: t("macros.action.title.appBeep"),
          hint: "app.beep",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("app.beep"),
        },
        {
          id: "sys-sleep",
          label: t("macros.action.title.systemSleep"),
          hint: "system.sleep",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("system.sleep"),
        },
        {
          id: "sys-shutdown",
          label: t("macros.action.title.systemShutdown"),
          hint: "system.shutdown",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("system.shutdown"),
        },
        {
          id: "uia-click",
          label: t("macros.action.title.uiaClick"),
          hint: "uia.click",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("uia.click"),
        },
        {
          id: "uia-set",
          label: t("macros.action.title.uiaSetValue"),
          hint: "uia.setValue",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("uia.setValue"),
        },
        {
          id: "checkpoint-save",
          label: t("macros.menu.add.checkpointSave"),
          hint: "checkpoint.save",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("checkpoint.save"),
        },
        {
          id: "checkpoint-resume",
          label: t("macros.menu.add.checkpointResume"),
          hint: "checkpoint.resume",
          icon: ic(<Terminal size={s} />),
          onSelect: () => onSelect("checkpoint.resume"),
        },
      ],
    },
  ];
}
