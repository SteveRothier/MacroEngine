import type { TFunction } from "../i18n";
import type { ActionPickerEntry } from "../ui/shell/ActionPickerMenu";
import { newActionId, type MacroAction } from "./types";
import {
  createClickLoopAction,
  createClickPixelGateAction,
  createClickPointAction,
  createClickZoneAction,
} from "./clickLoop";
import { INSERT_CATEGORIES } from "./actionInsertCatalog";

export function makeAction(
  kind: MacroAction["type"],
  _t?: TFunction,
): MacroAction {
  const id = newActionId();
  switch (kind) {
    case "mouse.click":
      return { id, type: "mouse.click", button: "left", count: 1 };
    case "mouse.multiClick":
      return {
        id,
        type: "mouse.multiClick",
        points: [
          { x: 0, y: 0, button: "left" },
          { x: 100, y: 0, button: "left" },
        ],
      };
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
    case "window.click":
      return {
        id,
        type: "window.click",
        title: "",
        x: 0,
        y: 0,
        button: "left",
        count: 1,
      };
    case "window.key":
      return { id, type: "window.key", title: "", key: "A" };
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
        as: "string",
      };
    case "var.copy":
      return { id, type: "var.copy", from: "src", to: "dst" };
    case "var.reset":
      return { id, type: "var.reset", name: "n" };
    case "var.convert":
      return { id, type: "var.convert", name: "n", toType: "number" };
    case "var.append":
      return { id, type: "var.append", name: "list", value: "" };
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
    case "input.until":
      return {
        id,
        type: "input.until",
        kind: "key",
        key: "Shift",
        condition: { left: { var: "n" }, op: "gt", right: 0 },
        timeoutMs: 30000,
      };
    case "mouse.moveRelative":
      return { id, type: "mouse.moveRelative", dx: 10, dy: 0 };
    case "timer.start":
      return { id, type: "timer.start", name: "t1" };
    case "timer.read":
      return { id, type: "timer.read", name: "t1", destVar: "elapsed" };
    case "log.write":
      return { id, type: "log.write", message: "log" };
    case "file.exists":
      return { id, type: "file.exists", path: "", destVar: "exists" };
    default:
      return { id, type: "process.run", command: "cmd", args: ["/C", "echo", "hi"] };
  }
}

/** Menu d’ajout — même catalogue que le rail d’insertion (icônes + click.loop). */
export function buildActionAddMenu(
  onSelect: (kind: MacroAction["type"]) => void,
  t: TFunction,
): ActionPickerEntry[] {
  const s = 14;
  return INSERT_CATEGORIES.map((cat) => ({
    id: cat.id,
    label: t(cat.labelKey),
    items: cat.items.map((item) => {
      const Icon = item.icon;
      return {
        id: item.kind,
        label: t(item.labelKey),
        hint: item.kind,
        icon: <Icon size={s} aria-hidden />,
        onSelect: () => onSelect(item.kind),
      };
    }),
  }));
}
