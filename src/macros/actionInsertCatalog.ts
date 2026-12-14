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
          { kind: "mouse.move", labelKey: "macros.menu.add.move", icon: Move },
          { kind: "mouse.down", labelKey: "macros.menu.add.down", icon: Pointer },
          { kind: "mouse.up", labelKey: "macros.menu.add.up", icon: MousePointer2 },
          { kind: "mouse.wheel", labelKey: "macros.menu.add.wheel", icon: ScrollText },
          { kind: "mouse.drag", labelKey: "macros.action.title.mouseDrag", icon: Hand },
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
          { kind: "wait.user", labelKey: "macros.action.title.waitUser", icon: UserRound },
        ],
      },
      {
        id: "window",
        labelKey: "macros.menu.addGroup.window",
        icon: AppWindow,
        items: [
          { kind: "window.focus", labelKey: "macros.menu.add.windowFocus", icon: AppWindow },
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
          { kind: "clicker.start", labelKey: "macros.menu.add.clickerStart", icon: Zap },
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
        ],
      },
      {
        id: "meta",
        labelKey: "macros.menu.addGroup.meta",
        icon: MessageSquare,
        items: [
          { kind: "meta.comment", labelKey: "macros.action.title.metaComment", icon: MessageSquare },
        ],
      },
    ],
  },
];

export const INSERT_CATEGORIES: InsertCategory[] =
  INSERT_CATEGORY_CLUSTERS.flatMap((c) => c.categories);