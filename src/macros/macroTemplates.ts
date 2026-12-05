import { makeAction } from "./actionFactory";
import { newActionId, type MacroAction } from "./types";

export type MacroTemplateId =
  | "repeat-click"
  | "paste-clipboard"
  | "pixel-loop";

/** Starter sequences for empty-state / palette templates. */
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
            { id: newActionId(), type: "var.set", name: "n", value: 1 },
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
    default:
      return [];
  }
}
