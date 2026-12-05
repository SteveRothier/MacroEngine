import {
  Braces,
  Clipboard,
  Clock,
  GitBranch,
  Keyboard,
  MessageSquare,
  MousePointer2,
  Type,
} from "lucide-react";
import { useT } from "../i18n";
import type { MacroAction } from "./types";

type Props = {
  disabled?: boolean;
  onInsert: (kind: MacroAction["type"]) => void;
};

const RAIL: {
  kind: MacroAction["type"];
  icon: typeof MousePointer2;
  labelKey: string;
}[] = [
  { kind: "mouse.click", icon: MousePointer2, labelKey: "macros.menu.add.click" },
  { kind: "key.tap", icon: Keyboard, labelKey: "macros.menu.add.key" },
  { kind: "text.type", icon: Type, labelKey: "macros.action.title.textType" },
  { kind: "delay", icon: Clock, labelKey: "macros.menu.add.delay" },
  { kind: "control.if", icon: GitBranch, labelKey: "macros.menu.add.if" },
  { kind: "var.set", icon: Braces, labelKey: "macros.menu.add.var" },
  { kind: "clipboard.set", icon: Clipboard, labelKey: "macros.menu.add.clipSet" },
  { kind: "meta.comment", icon: MessageSquare, labelKey: "macros.action.title.metaComment" },
];

/** Compact Jitbit-style insert strip (monochrome). */
export function ActionInsertRail({ disabled, onInsert }: Props) {
  const t = useT();
  return (
    <div
      className="action-insert-rail"
      role="toolbar"
      aria-label={t("macros.menu.list.emptyCtxAria")}
    >
      {RAIL.map(({ kind, icon: Icon, labelKey }) => {
        const label = t(labelKey);
        return (
          <button
            key={kind}
            type="button"
            className="action-insert-rail-btn"
            disabled={disabled}
            title={label}
            aria-label={label}
            onClick={() => onInsert(kind)}
          >
            <Icon size={15} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
