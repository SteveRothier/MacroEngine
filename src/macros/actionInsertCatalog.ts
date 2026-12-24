import type { LucideIcon } from "lucide-react";
import {
  AppWindow,
  Archive,
  ArchiveRestore,
  ArrowRight,
  Bell,
  Braces,
  Calculator,
  Calendar,
  Camera,
  CircleDot,
  Clipboard,
  ClipboardCopy,
  ClipboardPaste,
  ClipboardX,
  Clock,
  Copy,
  CornerDownLeft,
  Eye,
  FileInput,
  FileOutput,
  FilePen,
  FilePlus,
  FileText,
  FileX,
  Folder,
  FolderPlus,
  FolderX,
  GitBranch,
  Globe,
  Hand,
  Image,
  Keyboard,
  Link,
  Maximize2,
  MessageSquare,
  Moon,
  MousePointer2,
  MousePointerClick,
  Move,
  MoveHorizontal,
  Play,
  Pointer,
  Power,
  Repeat,
  Replace,
  ScrollText,
  SkipForward,
  Square,
  Tag,
  Terminal,
  Type,
  UserRound,
  Variable,
  Volume2,
  Workflow,
  Zap,
} from "lucide-react";
import type { MacroAction } from "./types";

export type InsertActionItem = {
  kind: MacroAction["type"];
  labelKey: string;
  icon: LucideIcon;
};

export type InsertCategory = {
  id: string;
  labelKey: string;
  icon: LucideIcon;
  items: InsertActionItem[];
};

export type InsertCategoryCluster = {
  id: string;
  categories: InsertCategory[];
};

/** Blocs d’ajout — interaction | environnement | système */
export const INSERT_CATEGORY_CLUSTERS: InsertCategoryCluster[] = [
  {
    id: "interaction",
    categories: [
      {
        id: "mouse",
        labelKey: "macros.menu.addGroup.mouse",
        icon: MousePointerClick,
        items: [
          { kind: "mouse.click", labelKey: "macros.menu.add.click", icon: MousePointerClick },
          { kind: "mouse.multiClick", labelKey: "macros.menu.add.multiClick", icon: CircleDot },
          { kind: "mouse.move", labelKey: "macros.menu.add.move", icon: Move },
          { kind: "mouse.down", labelKey: "macros.menu.add.down", icon: Pointer },
          { kind: "mouse.up", labelKey: "macros.menu.add.up", icon: MousePointer2 },
          { kind: "mouse.wheel", labelKey: "macros.menu.add.wheel", icon: ScrollText },
          { kind: "mouse.drag", labelKey: "macros.action.title.mouseDrag", icon: Hand },
          { kind: "mouse.moveRelative", labelKey: "macros.action.title.mouseMoveRelative", icon: Move },
          { kind: "input.until", labelKey: "macros.action.title.inputUntil", icon: Keyboard },
        ],
      },
      {
        id: "clickFast",
        labelKey: "macros.menu.addGroup.clickFast",
        icon: Zap,
        items: [
          { kind: "click.loop", labelKey: "macros.menu.add.clickLoop", icon: Zap },
          { kind: "click.point", labelKey: "macros.menu.add.clickPoint", icon: CircleDot },
          { kind: "click.zone", labelKey: "macros.menu.add.clickZone", icon: Maximize2 },
          { kind: "click.pixelGate", labelKey: "macros.menu.add.clickPixelGate", icon: Eye },
        ],
      },
      {
        id: "keyboard",
        labelKey: "macros.menu.addGroup.keyboard",
        icon: Keyboard,
        items: [
          { kind: "key.tap", labelKey: "macros.menu.add.key", icon: Keyboard },
          { kind: "key.down", labelKey: "macros.menu.add.keyDown", icon: Pointer },
          { kind: "key.up", labelKey: "macros.menu.add.keyUp", icon: MousePointer2 },
          { kind: "text.type", labelKey: "macros.action.title.textType", icon: Type },
        ],
      },
      {
        id: "clipboard",
        labelKey: "macros.menu.addGroup.clipboard",
        icon: Clipboard,
        items: [
          { kind: "clipboard.set", labelKey: "macros.menu.add.clipSet", icon: ClipboardCopy },
          { kind: "clipboard.get", labelKey: "macros.menu.add.clipGet", icon: ClipboardPaste },
          { kind: "clipboard.clear", labelKey: "macros.action.title.clipboardClear", icon: ClipboardX },
          { kind: "clipboard.math", labelKey: "macros.action.title.clipboardMath", icon: Calculator },
        ],
      },
      {
        id: "text",
        labelKey: "macros.menu.addGroup.text",
        icon: Type,
        items: [
          { kind: "text.replace", labelKey: "macros.action.title.textReplace", icon: Replace },
          { kind: "text.transform", labelKey: "macros.action.title.textTransform", icon: Type },
          { kind: "text.typeDate", labelKey: "macros.action.title.textTypeDate", icon: Calendar },
          { kind: "text.typeEnv", labelKey: "macros.action.title.textTypeEnv", icon: Variable },
          { kind: "var.datetime", labelKey: "macros.action.title.varDatetime", icon: Clock },
        ],
      },
      {
        id: "flow",
        labelKey: "macros.menu.addGroup.flow",
        icon: GitBranch,
        items: [
          { kind: "delay", labelKey: "macros.menu.add.delay", icon: Clock },
          { kind: "control.if", labelKey: "macros.menu.add.if", icon: GitBranch },
          { kind: "control.while", labelKey: "macros.menu.add.while", icon: Repeat },
          { kind: "var.set", labelKey: "macros.menu.add.var", icon: Variable },
          { kind: "var.math", labelKey: "macros.action.title.varMath", icon: Calculator },
          { kind: "var.copy", labelKey: "macros.action.title.varCopy", icon: Copy },
          { kind: "var.reset", labelKey: "macros.action.title.varReset", icon: Variable },
          { kind: "var.convert", labelKey: "macros.action.title.varConvert", icon: Variable },
          { kind: "var.append", labelKey: "macros.action.title.varAppend", icon: Variable },
          { kind: "control.break", labelKey: "macros.action.title.controlBreak", icon: Square },
          { kind: "control.continue", labelKey: "macros.action.title.controlContinue", icon: SkipForward },
          { kind: "control.label", labelKey: "macros.action.title.controlLabel", icon: Tag },
          { kind: "control.goto", labelKey: "macros.action.title.controlGoto", icon: ArrowRight },
        ],
      },
    ],
  },
  {
    id: "environment",
    categories: [
      {
        id: "wait",
        labelKey: "macros.menu.addGroup.wait",
        icon: Clock,
        items: [
          { kind: "wait.until", labelKey: "macros.action.title.waitUntil", icon: Clock },
          { kind: "wait.window", labelKey: "macros.action.title.waitWindow", icon: AppWindow },
          { kind: "wait.process", labelKey: "macros.action.title.waitProcess", icon: Terminal },
          { kind: "wait.pixel", labelKey: "macros.action.title.waitPixel", icon: Eye },
          { kind: "wait.image", labelKey: "macros.action.title.waitImage", icon: Image },
          { kind: "wait.ocr", labelKey: "macros.action.title.waitOcr", icon: Type },
          { kind: "wait.user", labelKey: "macros.action.title.waitUser", icon: UserRound },
        ],
      },
      {
        id: "window",
        labelKey: "macros.menu.addGroup.window",
        icon: AppWindow,
        items: [
          { kind: "window.focus", labelKey: "macros.menu.add.windowFocus", icon: AppWindow },
          { kind: "window.click", labelKey: "macros.menu.add.windowClick", icon: MousePointerClick },
          { kind: "window.key", labelKey: "macros.menu.add.windowKey", icon: Keyboard },
          { kind: "window.close", labelKey: "macros.action.title.windowClose", icon: Square },
          { kind: "window.state", labelKey: "macros.action.title.windowState", icon: Maximize2 },
          { kind: "window.visibility", labelKey: "macros.action.title.windowVisibility", icon: Eye },
          { kind: "window.move", labelKey: "macros.action.title.windowMove", icon: Move },
          { kind: "window.resize", labelKey: "macros.action.title.windowResize", icon: MoveHorizontal },
          { kind: "window.get", labelKey: "macros.action.title.windowGet", icon: FileText },
        ],
      },
      {
        id: "files",
        labelKey: "macros.menu.addGroup.files",
        icon: FileText,
        items: [
          { kind: "file.copy", labelKey: "macros.menu.add.fileCopy", icon: Copy },
          { kind: "file.move", labelKey: "macros.action.title.fileMove", icon: Move },
          { kind: "file.delete", labelKey: "macros.action.title.fileDelete", icon: FileX },
          { kind: "file.rename", labelKey: "macros.action.title.fileRename", icon: FilePen },
          { kind: "file.read", labelKey: "macros.action.title.fileRead", icon: FileInput },
          { kind: "file.write", labelKey: "macros.action.title.fileWrite", icon: FileOutput },
          { kind: "file.append", labelKey: "macros.action.title.fileAppend", icon: FilePlus },
          { kind: "folder.create", labelKey: "macros.action.title.folderCreate", icon: FolderPlus },
          { kind: "folder.delete", labelKey: "macros.action.title.folderDelete", icon: FolderX },
          { kind: "folder.zip", labelKey: "macros.action.title.folderZip", icon: Archive },
          { kind: "folder.unzip", labelKey: "macros.action.title.folderUnzip", icon: ArchiveRestore },
        ],
      },
      {
        id: "screen",
        labelKey: "macros.menu.addGroup.screen",
        icon: Camera,
        items: [
          { kind: "screen.image", labelKey: "macros.menu.add.screenImage", icon: Image },
          { kind: "screen.ocr", labelKey: "macros.action.title.screenOcr", icon: Type },
          { kind: "screen.pixel", labelKey: "macros.action.title.screenPixel", icon: CircleDot },
          { kind: "screen.findPixel", labelKey: "macros.action.title.screenFindPixel", icon: Eye },
          { kind: "screen.capture", labelKey: "macros.action.title.screenCapture", icon: Camera },
        ],
      },
    ],
  },
  {
    id: "system",
    categories: [
      {
        id: "system",
        labelKey: "macros.menu.addGroup.system",
        icon: Terminal,
        items: [
          { kind: "macro.run", labelKey: "macros.menu.add.macroRun", icon: Play },
          { kind: "function.call", labelKey: "macros.action.title.functionCall", icon: Workflow },
          { kind: "event.emit", labelKey: "macros.action.title.eventEmit", icon: Zap },
          { kind: "event.wait", labelKey: "macros.action.title.eventWait", icon: Clock },
          { kind: "http.request", labelKey: "macros.menu.add.http", icon: Globe },
          { kind: "json.path", labelKey: "macros.menu.add.jsonPath", icon: Braces },
          { kind: "process.run", labelKey: "macros.menu.add.process", icon: Terminal },
          { kind: "app.notify", labelKey: "macros.menu.add.appNotify", icon: Bell },
          { kind: "dialog.message", labelKey: "macros.action.title.dialogMessage", icon: MessageSquare },
          { kind: "dialog.confirm", labelKey: "macros.action.title.dialogConfirm", icon: MessageSquare },
          { kind: "dialog.prompt", labelKey: "macros.action.title.dialogPrompt", icon: MessageSquare },
          { kind: "app.launch", labelKey: "macros.action.title.appLaunch", icon: Workflow },
          { kind: "app.url", labelKey: "macros.action.title.appUrl", icon: Link },
          { kind: "app.beep", labelKey: "macros.action.title.appBeep", icon: Volume2 },
          { kind: "system.sleep", labelKey: "macros.action.title.systemSleep", icon: Moon },
          { kind: "system.shutdown", labelKey: "macros.action.title.systemShutdown", icon: Power },
          { kind: "uia.click", labelKey: "macros.action.title.uiaClick", icon: MousePointerClick },
          { kind: "uia.setValue", labelKey: "macros.action.title.uiaSetValue", icon: Type },
          { kind: "checkpoint.save", labelKey: "macros.menu.add.checkpointSave", icon: Tag },
          { kind: "checkpoint.resume", labelKey: "macros.menu.add.checkpointResume", icon: CornerDownLeft },
          { kind: "timer.start", labelKey: "macros.action.title.timerStart", icon: Clock },
          { kind: "timer.read", labelKey: "macros.action.title.timerRead", icon: Clock },
          { kind: "log.write", labelKey: "macros.action.title.logWrite", icon: FileText },
          { kind: "file.exists", labelKey: "macros.action.title.fileExists", icon: FileText },
        ],
      },
      {
        id: "meta",
        labelKey: "macros.menu.addGroup.meta",
        icon: MessageSquare,
        items: [
          { kind: "meta.comment", labelKey: "macros.action.title.metaComment", icon: MessageSquare },
          { kind: "meta.group", labelKey: "macros.action.title.metaGroup", icon: Folder },
        ],
      },
    ],
  },
];

export const INSERT_CATEGORIES: InsertCategory[] =
  INSERT_CATEGORY_CLUSTERS.flatMap((c) => c.categories);

function catItems(...ids: string[]): InsertActionItem[] {
  const byId = new Map(INSERT_CATEGORIES.map((c) => [c.id, c]));
  const out: InsertActionItem[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const cat = byId.get(id);
    if (!cat) continue;
    for (const item of cat.items) {
      if (seen.has(item.kind)) continue;
      seen.add(item.kind);
      out.push(item);
    }
  }
  return out;
}

/**
 * CDC Blazing toolstrip categories (row 1 tabs → row 2 tiles).
 * Souris · Clavier · Temps · Écran · Fichiers · Flux · Système · Autres
 */
export const INSERT_TOOLSTRIP_CATEGORIES: InsertCategory[] = [
  {
    id: "mouse",
    labelKey: "macros.menu.addGroup.mouse",
    icon: MousePointerClick,
    items: catItems("mouse"),
  },
  {
    id: "keyboard",
    labelKey: "macros.menu.addGroup.keyboard",
    icon: Keyboard,
    items: catItems("keyboard").filter((i) => i.kind !== "text.type"),
  },
  {
    id: "time",
    labelKey: "macros.menu.addGroup.time",
    icon: Clock,
    items: [
      { kind: "delay", labelKey: "macros.menu.add.delay", icon: Clock },
      ...catItems("wait"),
    ],
  },
  {
    id: "screen",
    labelKey: "macros.menu.addGroup.screen",
    icon: Camera,
    items: catItems("screen"),
  },
  {
    id: "files",
    labelKey: "macros.menu.addGroup.files",
    icon: FileText,
    items: catItems("files"),
  },
  {
    id: "flow",
    labelKey: "macros.menu.addGroup.flow",
    icon: GitBranch,
    items: catItems("flow").filter((i) => i.kind !== "delay"),
  },
  {
    id: "system",
    labelKey: "macros.menu.addGroup.system",
    icon: Terminal,
    items: [
      ...catItems("window"),
      ...catItems("system").filter(
        (i) =>
          !i.kind.startsWith("dialog.") &&
          i.kind !== "checkpoint.save" &&
          i.kind !== "checkpoint.resume",
      ),
    ],
  },
  {
    id: "other",
    labelKey: "macros.menu.addGroup.other",
    icon: Clipboard,
    items: [
      ...catItems("clipboard"),
      { kind: "text.type", labelKey: "macros.action.title.textType", icon: Type },
      ...catItems("text"),
      ...catItems("system").filter((i) => i.kind.startsWith("dialog.")),
      ...catItems("meta"),
      ...catItems("system").filter(
        (i) =>
          i.kind === "checkpoint.save" || i.kind === "checkpoint.resume",
      ),
    ],
  },
];

/** How many action tiles stay visible before overflow menu. */
export const TOOLSTRIP_VISIBLE_TILES = 8;