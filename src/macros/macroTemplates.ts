import { makeAction } from "./actionFactory";
import { createClickLoopAction, createClickPointAction } from "./clickLoop";
import { newActionId, type MacroAction } from "./types";

export type MacroTemplateId =
  | "autoclicker"
  | "point-sequence"
  | "fixed-click"
  | "circle-click"
  | "burst-click"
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

/** Ordered catalog for menus / biblio. */
export const MACRO_TEMPLATE_IDS: MacroTemplateId[] = [
  "autoclicker",
  "point-sequence",
  "fixed-click",
  "circle-click",
  "burst-click",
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

/** Empty-state colonne Clicker — 5 starters les plus courants. */
export const EMPTY_CLICKER_TEMPLATE_IDS: MacroTemplateId[] = [
  "autoclicker",
  "point-sequence",
  "fixed-click",
  "circle-click",
  "burst-click",
];

/** Empty-state colonne Macro — 5 starters les plus courants. */
export const EMPTY_MACRO_TEMPLATE_IDS: MacroTemplateId[] = [
  "paste-clipboard",
  "key-repeat",
  "autofill",
  "window-focus",
  "conditional-seq",
];

export function templateLabelKey(id: MacroTemplateId): string {
  const map: Record<MacroTemplateId, string> = {
    autoclicker: "macros.menu.empty.templateAutoclicker",
    "point-sequence": "macros.menu.empty.templatePointSequence",
    "fixed-click": "macros.menu.empty.templateFixedClick",
    "circle-click": "macros.menu.empty.templateCircleClick",
    "burst-click": "macros.menu.empty.templateBurstClick",
    "repeat-click": "macros.menu.empty.templateRepeatClick",
    "paste-clipboard": "macros.menu.empty.templatePaste",
    "pixel-loop": "macros.menu.empty.templatePixelLoop",
    "key-repeat": "macros.menu.empty.templateKeyRepeat",
    "window-focus": "macros.menu.empty.templateWindowFocus",
    "file-process": "macros.menu.empty.templateFileProcess",
    autofill: "macros.menu.empty.templateAutofill",
    "visual-watch": "macros.menu.empty.templateVisualWatch",
    "conditional-seq": "macros.menu.empty.templateConditional",
    "reusable-group": "macros.menu.empty.templateGroup",
  };
  return map[id];
}

/** One-line hint under empty-state starters. */
export function templateHintKey(id: MacroTemplateId): string {
  const map: Record<MacroTemplateId, string> = {
    autoclicker: "macros.menu.empty.hintAutoclicker",
    "point-sequence": "macros.menu.empty.hintPointSequence",
    "fixed-click": "macros.menu.empty.hintFixedClick",
    "circle-click": "macros.menu.empty.hintCircleClick",
    "burst-click": "macros.menu.empty.hintBurstClick",
    "repeat-click": "macros.menu.empty.hintRepeatClick",
    "paste-clipboard": "macros.menu.empty.hintPaste",
    "pixel-loop": "macros.menu.empty.hintPixelLoop",
    "key-repeat": "macros.menu.empty.hintKeyRepeat",
    "window-focus": "macros.menu.empty.hintWindowFocus",
    "file-process": "macros.menu.empty.hintFileProcess",
    autofill: "macros.menu.empty.hintAutofill",
    "visual-watch": "macros.menu.empty.hintVisualWatch",
    "conditional-seq": "macros.menu.empty.hintConditional",
    "reusable-group": "macros.menu.empty.hintGroup",
  };
  return map[id];
}

/** Default document name stem when creating from biblio. */
export function templateDefaultName(id: MacroTemplateId): string {
  const map: Record<MacroTemplateId, string> = {
    autoclicker: "Autoclicker",
    "point-sequence": "Séquence de points",
    "fixed-click": "Point fixe",
    "circle-click": "Cercle aléatoire",
    "burst-click": "Rafales",
    "repeat-click": "Clic répété",
    "paste-clipboard": "Coller",
    "pixel-loop": "Boucle pixel",
    "key-repeat": "Répétition clavier",
    "window-focus": "Focus fenêtre",
    "file-process": "Fichiers",
    autofill: "Saisie auto",
    "visual-watch": "Surveillance visuelle",
    "conditional-seq": "Séquence conditionnelle",
    "reusable-group": "Groupe réutilisable",
  };
  return map[id];
}

/** Starter sequences for empty-state / palette / biblio templates. */
export function buildTemplateActions(id: MacroTemplateId): MacroAction[] {
  switch (id) {
    case "autoclicker": {
      const loop = createClickLoopAction({
        cps: 10,
        target: { type: "currentCursor" },
      });
      return [loop];
    }
    case "point-sequence": {
      const loop = createClickLoopAction({ cps: 8 });
      loop.actions = [
        createClickPointAction({ x: 100, y: 100, clicks: 1 }),
        createClickPointAction({ x: 200, y: 150, clicks: 1, pauseAfterMs: 200 }),
        createClickPointAction({ x: 300, y: 200, clicks: 1 }),
      ];
      return [loop];
    }
    case "fixed-click": {
      const loop = createClickLoopAction({
        cps: 12,
        target: { type: "fixed", x: 960, y: 540 },
      });
      return [loop];
    }
    case "circle-click": {
      const loop = createClickLoopAction({
        cps: 10,
        target: { type: "circle", x: 960, y: 540, radius: 40, count: 8 },
      });
      return [loop];
    }
    case "burst-click": {
      const loop = createClickLoopAction({
        cps: 20,
        burstCount: 5,
        burstPauseMs: 400,
        limitsEnabled: true,
        limitMode: "clicks",
        maxClicks: 100,
        target: { type: "currentCursor" },
      });
      return [loop];
    }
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
