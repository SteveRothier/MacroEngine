import { makeAction } from "./actionFactory";
import { newActionId, type MacroAction } from "./types";

export type MacroTemplateId =
  | "repeat-click"
  | "paste-clipboard"
  | "pixel-loop"
  | "key-repeat"
  | "window-focus"
  | "file-process"
  | "autofill"
  | "visual-watch"
  | "conditional-seq"
  | "reusable-group";

/** Ordered catalog for menus / biblio (excludes clicker-only starters). */
export const MACRO_TEMPLATE_IDS: MacroTemplateId[] = [
  "repeat-click",
  "key-repeat",
  "paste-clipboard",
  "autofill",
  "window-focus",
  "file-process",
  "pixel-loop",
  "visual-watch",
  "conditional-seq",
  "reusable-group",
];

export function templateLabelKey(id: MacroTemplateId): string {
  const map: Record<MacroTemplateId, string> = {
    "repeat-click": "macros.menu.empty.templateRepeatClick",
    "paste-clipboard": "macros.menu.empty.templatePaste",
    "pixel-loop": "macros.menu.empty.templatePixelLoop",
    "key-repeat": "macros.menu.empty.templateKeyRepeat",
    "window-focus": "macros.menu.empty.templateWindowFocus",
    "file-process": "macros.menu.empty.templateFileProcess",
    "autofill": "macros.menu.empty.templateAutofill",
    "visual-watch": "macros.menu.empty.templateVisualWatch",
    "conditional-seq": "macros.menu.empty.templateConditional",
    "reusable-group": "macros.menu.empty.templateGroup",
  };
  return map[id];
}

/** Default document name stem when creating from biblio. */
export function templateDefaultName(id: MacroTemplateId): string {
  const map: Record<MacroTemplateId, string> = {
    "repeat-click": "Clic répété",
    "paste-clipboard": "Coller",
    "pixel-loop": "Boucle pixel",
    "key-repeat": "Répétition clavier",
    "window-focus": "Focus fenêtre",
    "file-process": "Fichiers",
    "autofill": "Saisie auto",
    "visual-watch": "Surveillance visuelle",
    "conditional-seq": "Séquence conditionnelle",
    "reusable-group": "Groupe réutilisable",
  };
  return map[id];
}

/** Starter sequences for empty-state / palette / biblio templates. */
export function buildTemplateActions(id: MacroTemplateId): MacroAction[] {
  switch (id) {
    case "repeat-click":
      return [
        { id: newActionId(), type: "var.set", name: "n", value: 0 },
        {
          id: newActionId(),
          type: "control.while",
          condition: {
            left: { var: "n" },
            op: "lt",
            right: 10,
          },
          maxIterations: 10,
          body: [
            makeAction("mouse.click"),
            { id: newActionId(), type: "delay", ms: 50 },
            {
              id: newActionId(),
              type: "var.math",
              name: "n",
              op: "add",
              value: 1,
            },
          ],
        },
      ];
    case "paste-clipboard":
      return [
        {
          id: newActionId(),
          type: "key.tap",
          key: "V",
          mods: { ctrl: true },
        },
      ];
    case "pixel-loop":
      return [
        {
          id: newActionId(),
          type: "control.while",
          condition: {
            predicate: "pixel.color",
            left: 0,
            op: "ne",
            right: "#000000",
            params: { x: 0, y: 0, color: "#000000", tolerance: 8 },
          },
          maxIterations: 1000,
          body: [
            { id: newActionId(), type: "delay", ms: 100 },
            {
              id: newActionId(),
              type: "screen.image",
              path: "",
              x: 0,
              y: 0,
              threshold: 85,
              timeoutMs: 0,
            },
          ],
        },
      ];
    case "key-repeat":
      return [
        { id: newActionId(), type: "var.set", name: "i", value: 0 },
        {
          id: newActionId(),
          type: "control.while",
          condition: { left: { var: "i" }, op: "lt", right: 5 },
          maxIterations: 5,
          body: [
            { id: newActionId(), type: "key.tap", key: "Tab" },
            { id: newActionId(), type: "delay", ms: 80 },
            {
              id: newActionId(),
              type: "var.math",
              name: "i",
              op: "add",
              value: 1,
            },
          ],
        },
      ];
    case "window-focus":
      return [
        { id: newActionId(), type: "window.focus", title: "Untitled" },
        { id: newActionId(), type: "delay", ms: 200 },
        {
          id: newActionId(),
          type: "wait.window",
          title: "Untitled",
          appear: true,
          timeoutMs: 5000,
        },
      ];
    case "file-process":
      return [
        {
          id: newActionId(),
          type: "file.read",
          path: "input.txt",
          destVar: "content",
        },
        {
          id: newActionId(),
          type: "text.transform",
          sourceVar: "content",
          op: "trim",
          destVar: "content",
        },
        {
          id: newActionId(),
          type: "file.copy",
          from: "input.txt",
          to: "output.txt",
        },
      ];
    case "autofill":
      return [
        { id: newActionId(), type: "text.type", text: "exemple@mail.com" },
        { id: newActionId(), type: "key.tap", key: "Tab" },
        { id: newActionId(), type: "delay", ms: 50 },
        { id: newActionId(), type: "text.type", text: "motdepasse" },
        { id: newActionId(), type: "key.tap", key: "Return" },
      ];
    case "visual-watch":
      return [
        {
          id: newActionId(),
          type: "wait.pixel",
          x: 100,
          y: 100,
          color: "#00FF00",
          tolerance: 16,
          timeoutMs: 30000,
        },
        makeAction("mouse.click"),
        {
          id: newActionId(),
          type: "wait.image",
          path: "",
          x: 0,
          y: 0,
          threshold: 85,
          timeoutMs: 10000,
        },
      ];
    case "conditional-seq":
      return [
        { id: newActionId(), type: "var.set", name: "ready", value: 1 },
        {
          id: newActionId(),
          type: "control.if",
          condition: { left: { var: "ready" }, op: "eq", right: 1 },
          then: [
            makeAction("mouse.click"),
            { id: newActionId(), type: "delay", ms: 100 },
          ],
          else: [
            {
              id: newActionId(),
              type: "app.notify",
              title: "Caster",
              body: "Non prêt",
            },
          ],
        },
      ];
    case "reusable-group":
      return [
        {
          id: newActionId(),
          type: "meta.group",
          name: "Étape réutilisable",
          actions: [
            makeAction("mouse.move"),
            { id: newActionId(), type: "delay", ms: 100 },
            makeAction("mouse.click"),
          ],
        },
      ];
    default:
      return [];
  }
}
