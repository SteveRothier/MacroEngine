import fs from "fs";

const NEW_TYPES = `
  | { id: string; type: "wait.until"; condition: Condition; timeoutMs?: number; pollMs?: number; onTimeout?: string }
  | { id: string; type: "control.break" }
  | { id: string; type: "control.continue" }
  | { id: string; type: "control.label"; name: string }
  | { id: string; type: "control.goto"; label: string }
  | { id: string; type: "var.math"; name: string; op: string; value: MacroValue }
  | { id: string; type: "dialog.message"; title?: string; text: string }
  | { id: string; type: "dialog.confirm"; title?: string; text: string; destVar?: string | null }
  | { id: string; type: "dialog.prompt"; title?: string; text: string; destVar: string; default?: string }
  | { id: string; type: "window.close"; title: string }
  | { id: string; type: "window.state"; title: string; state: string }
  | { id: string; type: "window.visibility"; title: string; visible?: boolean }
  | { id: string; type: "window.move"; title: string; x: number; y: number }
  | { id: string; type: "window.resize"; title: string; w: number; h: number }
  | { id: string; type: "window.get"; title: string; outPrefix?: string }
  | { id: string; type: "file.move"; from: string; to: string }
  | { id: string; type: "file.delete"; path: string }
  | { id: string; type: "file.rename"; from: string; to: string }
  | { id: string; type: "file.read"; path: string; destVar: string }
  | { id: string; type: "file.write"; path: string; text: string }
  | { id: string; type: "file.append"; path: string; text: string }
  | { id: string; type: "folder.create"; path: string }
  | { id: string; type: "folder.delete"; path: string }
  | { id: string; type: "folder.zip"; from: string; to: string }
  | { id: string; type: "folder.unzip"; from: string; to: string }
  | { id: string; type: "screen.pixel"; x: number; y: number; destVar: string }
  | {
      id: string;
      type: "screen.findPixel";
      color: string;
      tolerance?: number;
      x1?: number | null;
      y1?: number | null;
      x2?: number | null;
      y2?: number | null;
      destX?: string | null;
      destY?: string | null;
      moveCursor?: boolean;
    }
  | {
      id: string;
      type: "screen.capture";
      path: string;
      x?: number | null;
      y?: number | null;
      w?: number | null;
      h?: number | null;
    }
  | { id: string; type: "mouse.drag"; button?: "left" | "right" | "middle"; x1: number; y1: number; x2: number; y2: number }
  | { id: string; type: "app.launch"; path: string; args?: string[] }
  | { id: string; type: "app.url"; url: string }
  | { id: string; type: "app.beep" }
  | { id: string; type: "system.shutdown" }
  | { id: string; type: "system.sleep" }
  | { id: string; type: "clipboard.clear" }
  | { id: string; type: "clipboard.math"; delta?: number }
  | { id: string; type: "wait.window"; title: string; appear?: boolean; timeoutMs?: number }
  | { id: string; type: "wait.process"; exe: string; appear?: boolean; timeoutMs?: number }
  | { id: string; type: "wait.pixel"; x: number; y: number; color: string; tolerance?: number; timeoutMs?: number }
  | { id: string; type: "wait.user"; key?: string | null; mods?: KeyMods; mouseMove?: boolean; timeoutMs?: number | null }
  | { id: string; type: "text.replace"; sourceVar: string; pattern: string; replacement: string; destVar: string }
  | { id: string; type: "text.transform"; sourceVar: string; op: string; destVar: string; arg?: string }
  | { id: string; type: "text.typeDate"; format?: string }
  | { id: string; type: "text.typeEnv"; name: string }
  | { id: string; type: "var.datetime"; destVar: string; format?: string }
  | { id: string; type: "uia.click"; windowTitle: string; automationId?: string | null; name?: string | null }
  | { id: string; type: "uia.setValue"; windowTitle: string; automationId?: string | null; name?: string | null; value: string }
`;

const typesPath = "src/macros/types.ts";
let types = fs.readFileSync(typesPath, "utf8");
if (!types.includes('"wait.until"')) {
  types = types.replace(
    `| { id: string; type: "mouse.move"; x: number; y: number }`,
    `| { id: string; type: "mouse.move"; x: number; y: number; relative?: boolean }`,
  );
  types = types.replace(
    `type: "mouse.click";
      button?: "left" | "right" | "middle";
      x?: number | null;
      y?: number | null;
    }`,
    `type: "mouse.click";
      button?: "left" | "right" | "middle";
      x?: number | null;
      y?: number | null;
      count?: number;
    }`,
  );
  types = types.replace(
    `timeoutMs?: number;
    }
>;`,
    `timeoutMs?: number;
      x2?: number | null;
      y2?: number | null;
      destX?: string | null;
      destY?: string | null;
      moveCursor?: boolean;
    }
${NEW_TYPES}
>;`,
  );
  fs.writeFileSync(typesPath, types);
  console.log("types.ts patched");
} else {
  console.log("types.ts already patched");
}

const kinds = [
  ["wait.until", "waitUntil", `{ id, type: "wait.until", condition: { left: 1, op: "eq", right: 1 }, timeoutMs: 30000, pollMs: 100, onTimeout: "fail" }`],
  ["control.break", "controlBreak", `{ id, type: "control.break" }`],
  ["control.continue", "controlContinue", `{ id, type: "control.continue" }`],
  ["control.label", "controlLabel", `{ id, type: "control.label", name: "label1" }`],
  ["control.goto", "controlGoto", `{ id, type: "control.goto", label: "label1" }`],
  ["var.math", "varMath", `{ id, type: "var.math", name: "n", op: "add", value: 1 }`],
  ["dialog.message", "dialogMessage", `{ id, type: "dialog.message", title: "Caster", text: "" }`],
  ["dialog.confirm", "dialogConfirm", `{ id, type: "dialog.confirm", title: "Caster", text: "", destVar: "ok" }`],
  ["dialog.prompt", "dialogPrompt", `{ id, type: "dialog.prompt", title: "Caster", text: "", destVar: "input", default: "" }`],
  ["window.close", "windowClose", `{ id, type: "window.close", title: "" }`],
  ["window.state", "windowState", `{ id, type: "window.state", title: "", state: "minimize" }`],
  ["window.visibility", "windowVisibility", `{ id, type: "window.visibility", title: "", visible: true }`],
  ["window.move", "windowMove", `{ id, type: "window.move", title: "", x: 0, y: 0 }`],
  ["window.resize", "windowResize", `{ id, type: "window.resize", title: "", w: 800, h: 600 }`],
  ["window.get", "windowGet", `{ id, type: "window.get", title: "", outPrefix: "win_" }`],
  ["file.move", "fileMove", `{ id, type: "file.move", from: "", to: "" }`],
  ["file.delete", "fileDelete", `{ id, type: "file.delete", path: "" }`],
  ["file.rename", "fileRename", `{ id, type: "file.rename", from: "", to: "" }`],
  ["file.read", "fileRead", `{ id, type: "file.read", path: "", destVar: "file" }`],
  ["file.write", "fileWrite", `{ id, type: "file.write", path: "", text: "" }`],
  ["file.append", "fileAppend", `{ id, type: "file.append", path: "", text: "" }`],
  ["folder.create", "folderCreate", `{ id, type: "folder.create", path: "" }`],
  ["folder.delete", "folderDelete", `{ id, type: "folder.delete", path: "" }`],
  ["folder.zip", "folderZip", `{ id, type: "folder.zip", from: "", to: "" }`],
  ["folder.unzip", "folderUnzip", `{ id, type: "folder.unzip", from: "", to: "" }`],
  ["screen.pixel", "screenPixel", `{ id, type: "screen.pixel", x: 0, y: 0, destVar: "color" }`],
  ["screen.findPixel", "screenFindPixel", `{ id, type: "screen.findPixel", color: "#FFFFFF", tolerance: 16, destX: "px", destY: "py" }`],
  ["screen.capture", "screenCapture", `{ id, type: "screen.capture", path: "capture.png" }`],
  ["mouse.drag", "mouseDrag", `{ id, type: "mouse.drag", button: "left", x1: 0, y1: 0, x2: 100, y2: 100 }`],
  ["app.launch", "appLaunch", `{ id, type: "app.launch", path: "", args: [] }`],
  ["app.url", "appUrl", `{ id, type: "app.url", url: "https://" }`],
  ["app.beep", "appBeep", `{ id, type: "app.beep" }`],
  ["system.shutdown", "systemShutdown", `{ id, type: "system.shutdown" }`],
  ["system.sleep", "systemSleep", `{ id, type: "system.sleep" }`],
  ["clipboard.clear", "clipboardClear", `{ id, type: "clipboard.clear" }`],
  ["clipboard.math", "clipboardMath", `{ id, type: "clipboard.math", delta: 1 }`],
  ["wait.window", "waitWindow", `{ id, type: "wait.window", title: "", appear: true, timeoutMs: 30000 }`],
  ["wait.process", "waitProcess", `{ id, type: "wait.process", exe: "", appear: true, timeoutMs: 30000 }`],
  ["wait.pixel", "waitPixel", `{ id, type: "wait.pixel", x: 0, y: 0, color: "#FFFFFF", tolerance: 16, timeoutMs: 30000 }`],
  ["wait.user", "waitUser", `{ id, type: "wait.user", mouseMove: false, timeoutMs: 60000 }`],
  ["text.replace", "textReplace", `{ id, type: "text.replace", sourceVar: "s", pattern: "", replacement: "", destVar: "s" }`],
  ["text.transform", "textTransform", `{ id, type: "text.transform", sourceVar: "s", op: "trim", destVar: "s", arg: "" }`],
  ["text.typeDate", "textTypeDate", `{ id, type: "text.typeDate", format: "%Y-%m-%d" }`],
  ["text.typeEnv", "textTypeEnv", `{ id, type: "text.typeEnv", name: "USERNAME" }`],
  ["var.datetime", "varDatetime", `{ id, type: "var.datetime", destVar: "now", format: "%Y-%m-%d %H:%M:%S" }`],
  ["uia.click", "uiaClick", `{ id, type: "uia.click", windowTitle: "" }`],
  ["uia.setValue", "uiaSetValue", `{ id, type: "uia.setValue", windowTitle: "", value: "" }`],
];

const factoryPath = "src/macros/actionFactory.tsx";
let factory = fs.readFileSync(factoryPath, "utf8");
if (!factory.includes("wait.until")) {
  const cases = kinds
    .map(
      ([ty, , body]) =>
        `      case "${ty}":\n        return ${body};`,
    )
    .join("\n");
  factory = factory.replace(
    `      return { id, type: "meta.comment", text: "" };`,
    `${cases}\n      return { id, type: "meta.comment", text: "" };`,
  );
  // Fix: the above puts cases before meta.comment return but meta.comment has its own case.
  // Better insert before default
  factory = fs.readFileSync(factoryPath, "utf8");
  const insert = kinds
    .map(([ty, , body]) => `      case "${ty}":\n        return ${body};`)
    .join("\n");
  factory = factory.replace(
    `      case "meta.comment":\n        return { id, type: "meta.comment", text: "" };`,
    `${insert}\n      case "meta.comment":\n        return { id, type: "meta.comment", text: "" };`,
  );

  // Extend menus
  const menuExtra = `
    {
      id: "wait",
      label: t("macros.menu.addGroup.wait"),
      items: [
        { id: "wait-until", label: t("macros.action.title.waitUntil"), hint: "wait.until", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.until") },
        { id: "wait-window", label: t("macros.action.title.waitWindow"), hint: "wait.window", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.window") },
        { id: "wait-process", label: t("macros.action.title.waitProcess"), hint: "wait.process", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.process") },
        { id: "wait-pixel", label: t("macros.action.title.waitPixel"), hint: "wait.pixel", icon: ic(<Clock size={s} />), onSelect: () => onSelect("wait.pixel") },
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
        { id: "file-read", label: t("macros.action.title.fileRead"), hint: "file.read", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.read") },
        { id: "file-write", label: t("macros.action.title.fileWrite"), hint: "file.write", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("file.write") },
        { id: "folder-zip", label: t("macros.action.title.folderZip"), hint: "folder.zip", icon: ic(<Terminal size={s} />), onSelect: () => onSelect("folder.zip") },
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
`;
  factory = factory.replace(
    `    {
      id: "sys",`,
    menuExtra + `    {
      id: "sys",`,
  );
  // Add flow + drag items
  factory = factory.replace(
    `          onSelect: () => onSelect("var.set"),
        },
      ],
    },`,
    `          onSelect: () => onSelect("var.set"),
        },
        { id: "var-math", label: t("macros.action.title.varMath"), hint: "var.math", icon: ic(<Variable size={s} />), onSelect: () => onSelect("var.math") },
        { id: "break", label: t("macros.action.title.controlBreak"), hint: "control.break", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.break") },
        { id: "continue", label: t("macros.action.title.controlContinue"), hint: "control.continue", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.continue") },
        { id: "label", label: t("macros.action.title.controlLabel"), hint: "control.label", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.label") },
        { id: "goto", label: t("macros.action.title.controlGoto"), hint: "control.goto", icon: ic(<GitBranch size={s} />), onSelect: () => onSelect("control.goto") },
      ],
    },`,
  );
  factory = factory.replace(
    `          onSelect: () => onSelect("mouse.wheel"),
        },
      ],
    },`,
    `          onSelect: () => onSelect("mouse.wheel"),
        },
        { id: "drag", label: t("macros.action.title.mouseDrag"), hint: "mouse.drag", icon: ic(<MousePointer2 size={s} />), onSelect: () => onSelect("mouse.drag") },
      ],
    },`,
  );
  fs.writeFileSync(factoryPath, factory);
  console.log("actionFactory patched");
} else {
  console.log("actionFactory already patched");
}

// TITLE_KEYS
const labelsPath = "src/macros/actionLabels.ts";
let labels = fs.readFileSync(labelsPath, "utf8");
if (!labels.includes("wait.until")) {
  const entries = kinds
    .map(([ty, key]) => `  "${ty}": "macros.action.title.${key}",`)
    .join("\n");
  labels = labels.replace(
    `  "screen.image": "macros.action.title.screenImage",
};`,
    `  "screen.image": "macros.action.title.screenImage",
${entries}
};`,
  );
  // tone: wait.* -> wait, window/file -> system, etc. default already handles
  labels = labels.replace(
    `    case "delay":
      return "wait";`,
    `    case "delay":
    case "wait.until":
    case "wait.window":
    case "wait.process":
    case "wait.pixel":
    case "wait.user":
      return "wait";`,
  );
  labels = labels.replace(
    `    case "control.if":
    case "control.while":
      return "logic";`,
    `    case "control.if":
    case "control.while":
    case "control.break":
    case "control.continue":
    case "control.label":
    case "control.goto":
      return "logic";`,
  );
  labels = labels.replace(
    `    case "mouse.wheel":
      return "mouse";`,
    `    case "mouse.wheel":
    case "mouse.drag":
      return "mouse";`,
  );
  fs.writeFileSync(labelsPath, labels);
  console.log("actionLabels patched");
}

// i18n FR + EN titles (minimal)
const i18nPath = "src/i18n/catalogs/macros.ts";
let i18n = fs.readFileSync(i18nPath, "utf8");
if (!i18n.includes("waitUntil:")) {
  const frTitles = kinds
    .map(([ty, key]) => {
      const label = ty.replace(/\./g, " ");
      return `        ${key}: "${label}",`;
    })
    .join("\n");
  const frGroups = `
      addGroup: {
        mouse: "Souris",
        keyboard: "Clavier",
        clipboard: "Presse-papiers",
        flow: "Flux",
        system: "Système",
        wait: "Attente",
        window: "Fenêtre",
        files: "Fichiers",
        screen: "Écran",
      },`;
  // Insert titles near screenImage in title block - find screenImage in title section
  i18n = i18n.replace(
    /screenImage: "([^"]+)",/,
    (m) => `${m}\n${frTitles}`,
  );
  // Only first occurrence - FR. For EN the replace_all might double - do carefully
  // Actually replace_all will hit both FR and EN - good if we want both same for now
  // Menu groups - may already exist partially
  if (!i18n.includes('wait: "Attente"') && !i18n.includes("wait: \"Wait\"")) {
    i18n = i18n.replace(
      /addGroup: \{\s*mouse:/,
      `addGroup: {\n        wait: "Attente",\n        window: "Fenêtre",\n        files: "Fichiers",\n        screen: "Écran",\n        mouse:`,
    );
    // EN block - second addGroup
    let seen = 0;
    i18n = i18n.replace(/addGroup: \{\s*\n(\s*)mouse:/g, (m, sp) => {
      seen++;
      if (seen === 1) {
        return `addGroup: {\n${sp}wait: "Attente",\n${sp}window: "Fenêtre",\n${sp}files: "Fichiers",\n${sp}screen: "Écran",\n${sp}mouse:`;
      }
      return `addGroup: {\n${sp}wait: "Wait",\n${sp}window: "Window",\n${sp}files: "Files",\n${sp}screen: "Screen",\n${sp}mouse:`;
    });
  }
  fs.writeFileSync(i18nPath, i18n);
  console.log("i18n patched");
}

console.log("FE patch done", kinds.length);
