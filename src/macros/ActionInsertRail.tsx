import {
  AppWindow,
  Bell,
  Camera,
  Clipboard,
  ClipboardPaste,
  Clock,
  Eye,
  GitBranch,
  Hand,
  Image,
  Keyboard,
  MessageSquare,
  MoreHorizontal,
  MousePointer2,
  MousePointerClick,
  Move,
  Pointer,
  Repeat,
  ScrollText,
  Terminal,
  Type,
  UserRound,
  Variable,
  X,
} from "lucide-react";
import { useT } from "../i18n";
import {
  ActionPickerMenu,
  Tooltip,
  type ActionPickerEntry,
} from "../ui/shell";
import type { MacroAction } from "./types";

type Props = {
  disabled?: boolean;
  onInsert: (kind: MacroAction["type"]) => void;
  /** Full catalog for the « More » menu. */
  moreMenuItems?: ActionPickerEntry[];
};

type PaletteItem = {
  kind: MacroAction["type"];
  icon: typeof MousePointer2;
  labelKey: string;
};

type PaletteGroup = {
  id: string;
  items: PaletteItem[];
};

/**
 * Dense full-width command strip.
 * Groups (left → right):
 *  Souris · Saisie · Presse-papiers · Flux · Attente · Fenêtre/Écran · Système · Meta · More
 */
const PALETTE_GROUPS: PaletteGroup[] = [
  {
    id: "mouse",
    items: [
      { kind: "mouse.click", icon: MousePointerClick, labelKey: "macros.menu.add.click" },
      { kind: "mouse.move", icon: Move, labelKey: "macros.menu.add.move" },
      { kind: "mouse.down", icon: Pointer, labelKey: "macros.menu.add.down" },
      { kind: "mouse.up", icon: MousePointer2, labelKey: "macros.menu.add.up" },
      { kind: "mouse.wheel", icon: ScrollText, labelKey: "macros.menu.add.wheel" },
      { kind: "mouse.drag", icon: Hand, labelKey: "macros.action.title.mouseDrag" },
    ],
  },
  {
    id: "input",
    items: [
      { kind: "key.tap", icon: Keyboard, labelKey: "macros.menu.add.key" },
      { kind: "text.type", icon: Type, labelKey: "macros.action.title.textType" },
    ],
  },
  {
    id: "clip",
    items: [
      { kind: "clipboard.set", icon: Clipboard, labelKey: "macros.menu.add.clipSet" },
      { kind: "clipboard.get", icon: ClipboardPaste, labelKey: "macros.menu.add.clipGet" },
    ],
  },
  {
    id: "flow",
    items: [
      { kind: "delay", icon: Clock, labelKey: "macros.menu.add.delay" },
      { kind: "control.if", icon: GitBranch, labelKey: "macros.menu.add.if" },
      { kind: "control.while", icon: Repeat, labelKey: "macros.menu.add.while" },
      { kind: "var.set", icon: Variable, labelKey: "macros.menu.add.var" },
    ],
  },
  {
    id: "wait",
    items: [
      { kind: "wait.pixel", icon: Eye, labelKey: "macros.action.title.waitPixel" },
      { kind: "wait.image", icon: Image, labelKey: "macros.action.title.waitImage" },
      { kind: "wait.user", icon: UserRound, labelKey: "macros.action.title.waitUser" },
    ],
  },
  {
    id: "window",
    items: [
      { kind: "window.focus", icon: AppWindow, labelKey: "macros.menu.add.windowFocus" },
      { kind: "window.close", icon: X, labelKey: "macros.action.title.windowClose" },
      { kind: "screen.capture", icon: Camera, labelKey: "macros.action.title.screenCapture" },
    ],
  },
  {
    id: "system",
    items: [
      { kind: "app.notify", icon: Bell, labelKey: "macros.menu.add.appNotify" },
      { kind: "process.run", icon: Terminal, labelKey: "macros.menu.add.process" },
      { kind: "dialog.message", icon: MessageSquare, labelKey: "macros.action.title.dialogMessage" },
    ],
  },
  {
    id: "meta",
    items: [
      {
        kind: "meta.comment",
        icon: MessageSquare,
        labelKey: "macros.action.title.metaComment",
      },
    ],
  },
];

export function ActionInsertRail({
  disabled,
  onInsert,
  moreMenuItems,
}: Props) {
  const t = useT();
  const hasMore = Boolean(moreMenuItems && moreMenuItems.length > 0);
  return (
    <div
      className="action-insert-palette action-insert-palette--commandstrip"
      role="toolbar"
      aria-orientation="horizontal"
      aria-label={t("macros.menu.add.railAria")}
    >
      <div className="action-insert-palette-strip">
        {PALETTE_GROUPS.map((group) => (
          <div
            key={group.id}
            className="action-insert-palette-group"
            role="group"
            data-group={group.id}
          >
            {group.items.map(({ kind, icon: Icon, labelKey }) => (
              <Tooltip key={kind} side="bottom" content={t(labelKey)}>
                <button
                  type="button"
                  className="action-insert-palette-btn"
                  disabled={disabled}
                  aria-label={t(labelKey)}
                  onClick={() => onInsert(kind)}
                >
                  <Icon size={15} strokeWidth={1.75} aria-hidden />
                </button>
              </Tooltip>
            ))}
          </div>
        ))}
        {hasMore ? (
          <div
            className="action-insert-palette-group action-insert-palette-group--more"
            role="group"
          >
            <ActionPickerMenu
              label={t("macros.menu.add.more")}
              disabled={disabled}
              items={moreMenuItems!}
              triggerClassName="action-insert-palette-btn action-insert-palette-btn--more"
              triggerContent={
                <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden />
              }
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
