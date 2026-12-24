import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { ActionDetailCard } from "./ActionDetailCard";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  AppWindow,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bell,
  Camera,
  CircleDot,
  ClipboardPaste,
  Clock,
  Copy,
  Crosshair,
  Folder,
  GitBranch,
  Globe,
  Hand,
  Image,
  Keyboard,
  LayoutTemplate,
  Target,
  ListPlus,
  MessageSquare,
  MoreHorizontal,
  MousePointer2,
  MousePointerClick,
  Move,
  ChevronDown,
  Play,
  Plus,
  Pointer,
  Redo2,
  Repeat,
  Scissors,
  ScrollText,
  Square,
  Terminal,
  Trash2,
  Type,
  Undo2,
  Variable,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { confirmAction } from "../ui";
import {
  ActionPickerMenu,
  ContextMenu,
  findMenuItem,
  useContextMenuState,
  type ActionPickerEntry,
  type MenuItemDef,
} from "../ui/shell";
import { useT, type TFunction } from "../i18n";
import { buildActionAddMenu } from "./actionFactory";
import {
  EMPTY_CLICKER_TEMPLATE_IDS,
  EMPTY_MACRO_TEMPLATE_IDS,
  MACRO_TEMPLATE_IDS,
  templateHintKey,
  templateLabelKey,
  type MacroTemplateId,
} from "./macroTemplates";
import {
  flattenTree,
  getAtPath,
  isAncestorPath,
  pathKey,
  pathsEqual,
  actionIsEnabled,
  type ActionPath,
  type FlatRow,
  type MacroAction,
} from "./types";
import {
  actionColumnSummaries,
  actionHasDisclosure,
  actionHasInlineEdit,
  actionListCode,
  actionListDetail,
  actionListValueLabel,
  actionTitle,
  actionTitleInList,
  actionTone,
  branchLabel,
  dragGestureEndIndex,
} from "./actionLabels";
import {
  issuesForPath,
  type ActionIssue,
} from "./validateMacroActions";
import {
  pathHasPrefix,
  parsePathKey,
  remapCollapsedAfterReorder,
} from "./collapseRemap";
import {
  getActionListDragClipHost,
  getActionListScroller,
  hitTestDropContentY,
  type DropHit,
} from "./actionListDnD";
import { buildActionFilterIndex } from "./actionListPerf";
import { ActionInlineValue } from "./ActionInlineValue";

/** ListView row height (`--alv-row-h`). */
const ACTION_LIST_ROW_H = 28;
const ACTION_LIST_OVERSCAN = 14;

const ACTION_TYPE_ICONS: Partial<Record<MacroAction["type"], LucideIcon>> = {
  "mouse.click": MousePointerClick,
  "mouse.multiClick": CircleDot,
  "mouse.move": Move,
  "mouse.down": Pointer,
  "mouse.up": MousePointer2,
  "mouse.wheel": ScrollText,
  "mouse.drag": Hand,
  delay: Clock,
  "key.tap": Keyboard,
  "key.down": Pointer,
  "key.up": MousePointer2,
  "text.type": Type,
  "control.if": GitBranch,
  "control.while": Repeat,
  "control.break": Square,
  "control.continue": ArrowRight,
  "meta.group": Folder,
  "meta.comment": MessageSquare,
  "var.set": Variable,
  "dialog.prompt": MessageSquare,
  "dialog.message": MessageSquare,
  "dialog.confirm": MessageSquare,
  "app.notify": Bell,
  "process.run": Terminal,
  "http.request": Globe,
  "macro.run": Play,
  "window.focus": AppWindow,
  "window.click": MousePointerClick,
  "window.key": Keyboard,
  "screen.image": Image,
  "screen.capture": Camera,
  "screen.pixel": CircleDot,
  "wait.until": Clock,
  "clipboard.get": ClipboardPaste,
  "clipboard.set": Copy,
  "file.copy": Copy,
  "function.call": Workflow,
};

function ActionTypeIcon({ type }: { type: MacroAction["type"] }) {
  const Icon = ACTION_TYPE_ICONS[type] ?? CircleDot;
  return <Icon size={14} strokeWidth={2} aria-hidden />;
}

type Props = {
  actions: MacroAction[];
  /** Soft filter on type / detail / note (hides non-matching flat rows). */
  filterQuery?: string;
  selectedPath: ActionPath | null;
  activePath: ActionPath | null;
  disabled?: boolean;
  readOnly?: boolean;
  /** When false, Delete/Backspace removes without confirm dialog. */
  confirmDeleteAction?: boolean;
  onSelect: (path: ActionPath) => void;
  onReorder: (fromPath: ActionPath, toPath: ActionPath) => void;
  onRemove: (path: ActionPath) => void;
  /** Batch delete — single undo entry when provided. */
  onRemoveMany?: (paths: ActionPath[]) => void;
  onDuplicate?: (path: ActionPath) => void;
  onDuplicateMany?: (paths: ActionPath[]) => void;
  onMove?: (path: ActionPath, dir: -1 | 1) => void;
  onMoveMany?: (paths: ActionPath[], dir: -1 | 1) => void;
  onRunFrom?: (path: ActionPath) => void;
  onRunUntil?: (path: ActionPath) => void;
  onRunGroup?: (path: ActionPath) => void;
  breakpointWhen?: Record<string, import("./types").Condition>;
  onBreakpointWhen?: (
    actionId: string,
    next: import("./types").Condition | undefined,
  ) => void;
  actionOnError?: Record<
    string,
    "stop" | "continue" | "retry" | "retryDelay" | "goto"
  >;
  onActionOnError?: (
    actionId: string,
    next: "stop" | "continue" | "retry" | "retryDelay" | "goto" | undefined,
  ) => void;
  visibleColumns?: Array<"index" | "command" | "value" | "code" | "comment">;
  actionRetryDelayMs?: Record<string, number>;
  onActionRetryDelay?: (actionId: string, next: number | undefined) => void;
  actionOnErrorGoto?: Record<string, string>;
  onActionOnErrorGoto?: (actionId: string, next: string | undefined) => void;
  actionMaxRetries?: Record<string, number>;
  onActionMaxRetries?: (actionId: string, next: number | undefined) => void;
  onInsertBefore?: (path: ActionPath, kind: MacroAction["type"]) => void;
  onInsertAfter?: (path: ActionPath, kind: MacroAction["type"]) => void;
  onPasteAfter?: (path: ActionPath, action: MacroAction | MacroAction[]) => void;
  onAddKind?: (kind: MacroAction["type"]) => void;
  onOpenAddMenu?: () => void;
  onChangeAction?: (path: ActionPath, action: MacroAction) => void;
  onAddToBranch?: (
    path: ActionPath,
    branch: "then" | "else" | "body",
    kind: MacroAction["type"],
  ) => void;
  onEmptyAdd?: () => void;
  onStartRecord?: () => void;
  onApplyPreset?: (name: string) => void;
  /** Built-in starter templates (repeat click, paste, pixel loop…). */
  onApplyTemplate?: (id: string) => void;
  onClearSelection?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  addMenuItems?: ActionPickerEntry[];
  /** Authoring validation issues keyed by path. */
  issues?: ActionIssue[];
  onFixIssue?: (
    issue: ActionIssue,
    fix?: import("./validateMacroActions").ActionIssueFix,
  ) => void;
  /** Briefly pulse this path after a quick-fix. */
  pulsePathKey?: string | null;
  /** Keep the last row in view when the list grows (e.g. live record). */
  followTail?: boolean;
};

const DRAG_THRESHOLD_PX = 6;
const AUTO_SCROLL_EDGE_PX = 64;
const AUTO_SCROLL_MIN_PX_S = 140;
const AUTO_SCROLL_MAX_PX_S = 880;

/** In-memory step clipboard (not OS clipboard). Multi when copying a selection. */
let actionClipboard: MacroAction[] | null = null;

const ACTION_CLIPBOARD_EVENT = "caster-action-clipboard";

function notifyActionClipboard() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(ACTION_CLIPBOARD_EVENT));
}

export function peekActionClipboard(): MacroAction[] | null {
  return actionClipboard ? structuredClone(actionClipboard) : null;
}

export function writeActionClipboard(actions: MacroAction[]): void {
  actionClipboard = actions.length > 0 ? structuredClone(actions) : null;
  notifyActionClipboard();
}

export function hasActionClipboard(): boolean {
  return Boolean(actionClipboard?.length);
}

export function subscribeActionClipboard(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(ACTION_CLIPBOARD_EVENT, listener);
  return () => window.removeEventListener(ACTION_CLIPBOARD_EVENT, listener);
}

/** Accept hex / rgb(a) / hsl(a) for group swatches; else null. */
function cssColorOrFallback(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) {
    return s;
  }
  if (/^(rgb|hsl)a?\(\s*[\d.%\s,/]+\)$/i.test(s)) return s;
  return null;
}

/** Blazing-style nest rails: one color per depth.
 *  Mounted inside `.act-col--command` so `left` is relative to that cell
 *  (same origin as the command icon) — no pad/idx pixel guessing. */
const NEST_RAIL_COLORS = [
  "#E07070", // red
  "#E09850", // orange
  "#D4B84A", // yellow
  "#55A878", // green
  "#5A9FBF", // blue
  "#9A7BC8", // purple
  "#DF9A66", // copper
  "#C87880", // rose
] as const;

function nestRailColor(depth: number): string {
  return NEST_RAIL_COLORS[depth % NEST_RAIL_COLORS.length]!;
}

/** Ancestor rails — one bar per nesting level (Blazing multi-rail). */
function NestRails({ depth }: { depth: number }) {
  if (depth <= 0) return null;
  const n = Math.min(depth, 8);
  return (
    <span className="act-nest-rails" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className="act-nest-rail"
          style={
            {
              ["--nest-rail-level" as string]: i,
              background: nestRailColor(i),
            }
          }
        />
      ))}
    </span>
  );
}

/** Stem under expanded control icon → continuous into child rails. */
function NestStem({ depth }: { depth: number }) {
  return (
    <span
      className="act-nest-stem"
      aria-hidden
      style={
        {
          ["--nest-rail-level" as string]: depth,
          background: nestRailColor(depth),
        }
      }
    />
  );
}

function isEditableTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return (
    t.tagName === "INPUT" ||
    t.tagName === "TEXTAREA" ||
    t.tagName === "SELECT" ||
    t.isContentEditable
  );
}

function kindInsertItems(
  prefix: string,
  disabled: boolean,
  onPick: (kind: MacroAction["type"]) => void,
  t: TFunction,
): MenuItemDef[] {
  return [
    {
      id: `${prefix}-click`,
      label: t("macros.menu.add.click"),
      icon: <MousePointer2 size={14} />,
      disabled,
      onSelect: () => onPick("mouse.click"),
    },
    {
      id: `${prefix}-delay`,
      label: t("macros.menu.add.delay"),
      icon: <Clock size={14} />,
      disabled,
      onSelect: () => onPick("delay"),
    },
    {
      id: `${prefix}-if`,
      label: t("macros.menu.add.condition"),
      icon: <GitBranch size={14} />,
      disabled,
      onSelect: () => onPick("control.if"),
    },
  ];
}

type BranchKey = "then" | "else" | "body";

type DropEdge = {
  index: number;
  edge: "before" | "after";
  /** Nest into this branch of rows[index] (control.if / while). */
  intoBranch?: BranchKey;
};

type DragSession = {
  from: number;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
};

type DragGhost = {
  title: string;
  typeLabel: string;
  primary: string;
  tone: string;
  actionType: MacroAction["type"];
  indexLabel: string;
  offsetX: number;
  offsetY: number;
};

function padIndex(n: number): string {
  return String(n).padStart(2, "0");
}

type BranchSlotItem = {
  kind: "branch-slot";
  key: string;
  parentPath: ActionPath;
  branch: BranchKey;
  depth: number;
  count: number;
};

type ActionDisplayItem = {
  kind: "action";
  row: FlatRow;
  flatIndex: number;
};

type DisplayItem = ActionDisplayItem | BranchSlotItem;

const MemoBranchSlot = memo(function MemoBranchSlot({
  item,
  branchClass,
  label,
  addAria,
  locked,
  readOnly,
  disabled,
  t,
  onOpenBranchCtx,
  onAddToBranch,
}: {
  item: BranchSlotItem;
  branchClass: string;
  label: string;
  addAria: string;
  locked: boolean;
  readOnly: boolean;
  disabled: boolean;
  t: TFunction;
  onOpenBranchCtx: (item: BranchSlotItem, e: ReactMouseEvent) => void;
  onAddToBranch?: (
    parent: ActionPath,
    branch: BranchKey,
    kind: MacroAction["type"],
  ) => void;
}) {
  return (
    <li
      className={[
        "action-list-item",
        "action-list-branch-slot",
        "nested",
        branchClass,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ ["--nest-depth" as string]: item.depth }}
      data-nest-depth={item.depth > 0 ? Math.min(item.depth, 8) : undefined}
      data-branch-parent={pathKey(item.parentPath)}
      data-branch-key={item.branch}
      onContextMenu={
        !disabled
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpenBranchCtx(item, e);
            }
          : undefined
      }
    >
      <NestRails depth={item.depth} />
      <span className="action-list-branch-header">
        <span className="branch-dot" aria-hidden />
        <em className="branch-tag">{label}</em>
        {item.count > 0 ? (
          <span className="action-list-branch-count">{item.count}</span>
        ) : null}
        {onAddToBranch ? (
          <span
            className={
              readOnly
                ? "action-list-branch-slot-add-wrap is-inert"
                : "action-list-branch-slot-add-wrap"
            }
            aria-hidden={readOnly ? true : undefined}
          >
            <ActionPickerMenu
              label={addAria}
              disabled={locked || readOnly}
              items={buildActionAddMenu(
                (kind) => onAddToBranch(item.parentPath, item.branch, kind),
                t,
              )}
              triggerContent={<Plus size={14} aria-hidden />}
              triggerClassName="caster-btn caster-btn-ghost action-list-branch-slot-add"
            />
          </span>
        ) : null}
      </span>
    </li>
  );
});

type ActionRowProps = {
  row: FlatRow;
  flatIndex: number;
  selected: boolean;
  active: boolean;
  controlCollapsed: boolean;
  propsMounted: boolean;
  propsExpanded: boolean;
  isControlFlow: boolean;
  canDisclose: boolean;
  inlineEdit: boolean;
  canEdit: boolean;
  tone: string;
  typeLabel: string;
  valueLabel: string;
  noteValue: string;
  siblingIdx: number;
  locked: boolean;
  readOnly: boolean;
  disabled: boolean;
  isDragSource: boolean;
  inDragPath: boolean;
  isPulsing: boolean;
  hasError: boolean;
  t: TFunction;
  suppressClickRef: MutableRefObject<boolean>;
  marqueeGuardRef: MutableRefObject<boolean>;
  onSelectRow: (path: ActionPath, e: ReactMouseEvent) => void;
  onOpenRowCtx: (path: ActionPath, e: ReactMouseEvent) => void;
  onToggleCollapse: (path: ActionPath) => void;
  onToggleDisclosure: (rowKey: string, path: ActionPath) => void;
  onNoteChange: (path: ActionPath, action: MacroAction, note: string) => void;
  onActionChange: (path: ActionPath, action: MacroAction) => void;
  onDragHandlePointerDown: (flatIndex: number, e: ReactPointerEvent) => void;
  onAddToBranch?: (
    parent: ActionPath,
    branch: BranchKey,
    kind: MacroAction["type"],
  ) => void;
};

const ActionRow = memo(function ActionRow({
  row,
  flatIndex,
  selected,
  active,
  controlCollapsed,
  propsMounted,
  propsExpanded,
  isControlFlow,
  canDisclose,
  inlineEdit,
  canEdit,
  tone,
  typeLabel,
  valueLabel,
  noteValue,
  siblingIdx,
  locked,
  readOnly,
  disabled,
  isDragSource,
  inDragPath,
  isPulsing,
  hasError,
  t,
  suppressClickRef,
  marqueeGuardRef,
  onSelectRow,
  onOpenRowCtx,
  onToggleCollapse,
  onToggleDisclosure,
  onNoteChange,
  onActionChange,
  onDragHandlePointerDown,
  onAddToBranch,
}: ActionRowProps) {
  const rowKey = pathKey(row.path);
  return (
      <li
        data-action-path={rowKey}
        className={[
          "action-list-item",
          "action-list-item--linear",
          "action-list-item--listview",
          "has-hover-reveal",
          selected ? "selected" : "",
          active ? "active" : "",
          row.depth > 0 ? "nested" : "",
          row.branchLabel === "then" || row.branchLabel === "body"
            ? "branch-then"
            : "",
          row.branchLabel === "else" ? "branch-else" : "",
          isControlFlow ? "action-list-control-row" : "",
          controlCollapsed ? "is-collapsed" : "",
          propsMounted ? "is-props-open" : "",
          inlineEdit && selected ? "is-inline-edit" : "",
          !actionIsEnabled(row.action) ? "is-step-disabled" : "",
          row.action.breakpoint ? "has-breakpoint" : "",
          isPulsing ? "caster-motion-pulse-once" : "",
          hasError ? "has-error" : "",
          isDragSource ? "is-drag-source" : "",
          inDragPath ? "is-drag-gesture" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        style={{ ["--nest-depth" as string]: row.depth }}
        data-nest-depth={
          row.depth > 0 ? Math.min(row.depth, 8) : undefined
        }
        data-list-index={flatIndex}
        data-list-path={rowKey}
        data-action-id={row.action.id}
        data-tone={tone}
        role="row"
        aria-rowindex={flatIndex + 1}
        aria-selected={selected}
        onClick={(e) => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          const el = e.target as HTMLElement;
          if (el.closest(".row-ops")) return;
          if (el.closest("input, select, textarea, button, label")) {
            return;
          }
          onSelectRow(row.path, e);
        }}
        onContextMenu={
          !disabled
            ? (e) => {
                e.preventDefault();
                e.stopPropagation();
                onOpenRowCtx(row.path, e);
              }
            : undefined
        }
        {...(isControlFlow
          ? { "aria-expanded": !controlCollapsed }
          : canDisclose
            ? { "aria-expanded": propsExpanded }
            : {})}
      >
        <span
          className={[
            "act-drag-handle",
            locked || readOnly ? "is-inert" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          role="button"
          tabIndex={-1}
          aria-hidden={locked || readOnly ? true : undefined}
          aria-label={
            locked || readOnly
              ? undefined
              : t("macros.menu.list.dragHandle")
          }
          title={
            locked || readOnly
              ? undefined
              : t("macros.menu.list.dragHandle")
          }
          onClick={(e) => e.stopPropagation()}
          onPointerDown={
            locked || readOnly
              ? undefined
              : (ev) => onDragHandlePointerDown(flatIndex, ev)
          }
        >
          <span className="act-drag-dots" aria-hidden>
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
          </span>
        </span>
        <div className="action-list-item-main">
          <span className="idx">{padIndex(siblingIdx + 1)}</span>
          <span
            className={[
              "lbl",
              "act-type-cell",
              "act-col--command",
              canDisclose && canEdit
                ? "act-col--command-editable"
                : "",
              propsExpanded ? "is-open" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={(e) => {
              e.stopPropagation();
              if (suppressClickRef.current || marqueeGuardRef.current) {
                suppressClickRef.current = false;
                return;
              }
              onSelectRow(row.path, e);
              if (inlineEdit && canEdit) {
                window.requestAnimationFrame(() => {
                  const input = document.querySelector(
                    `[data-list-path="${CSS.escape(rowKey)}"] .act-col--value input`,
                  );
                  if (input instanceof HTMLInputElement) input.focus();
                });
                return;
              }
              if (!canEdit || !canDisclose) return;
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              onToggleDisclosure(rowKey, row.path);
            }}
          >
            <NestRails depth={row.depth} />
            {isControlFlow && !controlCollapsed ? (
              <NestStem depth={row.depth} />
            ) : null}
            {isControlFlow ? (
              <button
                type="button"
                className={[
                  "act-icon",
                  "act-nest-fold",
                  controlCollapsed ? "is-collapsed" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={
                  controlCollapsed
                    ? t("macros.params.expandBlock")
                    : t("macros.params.collapseBlock")
                }
                aria-expanded={!controlCollapsed}
                disabled={locked || readOnly}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCollapse(row.path);
                }}
              >
                <ActionTypeIcon type={row.action.type} />
              </button>
            ) : (
              <span className="act-icon" aria-hidden>
                <ActionTypeIcon type={row.action.type} />
              </span>
            )}
            <span className="act-type">{typeLabel}</span>
            {hasError ? (
              <AlertTriangle
                size={12}
                className="act-row-warn"
                aria-hidden
              />
            ) : null}
          </span>
          <div
            className={[
              "act-col",
              "act-col--value",
              canDisclose && canEdit
                ? "act-col--value-editable"
                : "",
              inlineEdit && selected ? "is-inline" : "",
              propsExpanded ? "is-open" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={(e) => {
              if (inlineEdit) {
                e.stopPropagation();
                onSelectRow(row.path, e);
                return;
              }
              if (!canEdit || !canDisclose) return;
              e.stopPropagation();
              if (suppressClickRef.current || marqueeGuardRef.current) {
                suppressClickRef.current = false;
                return;
              }
              onSelectRow(row.path, e);
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              onToggleDisclosure(rowKey, row.path);
            }}
          >
            {inlineEdit && selected && canEdit ? (
              <ActionInlineValue
                action={row.action}
                disabled={locked || readOnly}
                onChange={(next) => onActionChange(row.path, next)}
              />
            ) : row.action.type === "meta.group" ? (
              <span className="act-group-value">
                <span
                  className="act-group-swatch"
                  style={{
                    background:
                      cssColorOrFallback(row.action.color) ??
                      "var(--caster-text-muted)",
                  }}
                  aria-hidden
                />
                <span
                  className="act-params-summary"
                  title={
                    row.action.name.trim() ||
                    t("macros.action.title.metaGroup")
                  }
                >
                  {row.action.name.trim() ||
                    t("macros.action.title.metaGroup")}
                </span>
              </span>
            ) : row.action.type === "control.if" ||
              row.action.type === "control.while" ? (
              <span className="act-group-value">
                <span
                  className="act-group-swatch act-group-swatch--logic"
                  aria-hidden
                />
                <span
                  className="act-params-summary"
                  title={
                    actionListDetail(row.action, t) || undefined
                  }
                >
                  {actionListDetail(row.action, t) || "—"}
                </span>
              </span>
            ) : (
              <span className="act-params-summary" title={valueLabel}>
                {valueLabel}
              </span>
            )}
          </div>
          <span
            className="act-col act-col--code"
            title={actionListCode(row.action.type)}
          >
            {actionListCode(row.action.type)}
          </span>
          <div className="act-col act-col--comment">
            {canEdit ? (
              <input
                className="action-list-cell-input"
                disabled={locked || readOnly}
                value={noteValue}
                aria-label={t("macros.menu.list.headComment")}
                onChange={(e) => {
                  onNoteChange(row.path, row.action, e.target.value);
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : noteValue ? (
              <span className="act-params-summary" title={noteValue}>
                {noteValue}
              </span>
            ) : (
              <span className="act-xy-empty" aria-hidden>
                —
              </span>
            )}
          </div>
          <div
            className={[
              "row-ops",
              isControlFlow &&
              (row.action.type === "control.while" ||
                row.action.type === "meta.group")
                ? ""
                : "hover-reveal",
              readOnly ? "is-inert" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-hidden={readOnly ? true : undefined}
          >
            {isControlFlow &&
            onAddToBranch &&
            (row.action.type === "control.while" ||
              row.action.type === "meta.group") ? (
              <ActionPickerMenu
                label={t("macros.params.addToBranch")}
                disabled={locked || readOnly}
                items={buildActionAddMenu(
                  (kind) => onAddToBranch(row.path, "body", kind),
                  t,
                )}
                triggerContent={<Plus size={14} aria-hidden />}
                triggerClassName="icon-ghost action-list-parent-add"
              />
            ) : null}
            <button
              type="button"
              className="icon-ghost"
              disabled={locked || readOnly}
              tabIndex={readOnly ? -1 : undefined}
              title={t("macros.menu.list.moreTitle")}
              aria-label={t("macros.menu.list.moreTitle")}
              onClick={(e) => {
                e.stopPropagation();
                if (locked || readOnly) return;
                onOpenRowCtx(row.path, e);
              }}
            >
              <MoreHorizontal size={14} aria-hidden />
            </button>
          </div>
        </div>
        {isDragSource ? (
          <div className="action-list-drag-origin" aria-hidden>
            {t("macros.menu.list.dragOriginHint")}
          </div>
        ) : null}
      </li>
  );
});

/** True if `path` is strictly under a collapsed control.if / while. */
function isDescendantOfCollapsed(
  path: ActionPath,
  collapsed: Set<string>,
): boolean {
  if (collapsed.size === 0) return false;
  for (const key of collapsed) {
    const prefix = parsePathKey(key);
    if (!prefix) continue;
    if (path.length > prefix.length && pathHasPrefix(path, prefix)) {
      return true;
    }
  }
  return false;
}

function findLastUnderPrefix(rows: FlatRow[], prefix: ActionPath): number {
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    if (pathHasPrefix(rows[i]!.path, prefix)) last = i;
  }
  return last;
}

function findFirstUnderPrefix(rows: FlatRow[], prefix: ActionPath): number {
  for (let i = 0; i < rows.length; i++) {
    if (pathHasPrefix(rows[i]!.path, prefix)) return i;
  }
  return -1;
}

function makeSlot(
  parentPath: ActionPath,
  branch: BranchKey,
  depth: number,
  count: number,
): BranchSlotItem {
  return {
    kind: "branch-slot",
    key: `${pathKey(parentPath)}:${branch}`,
    parentPath,
    branch,
    depth,
    count,
  };
}

/**
 * Section headers (Alors / Sinon / Boucle) before each branch’s children.
 * Drag indices stay on FlatRow only — slots are display-only (but droppable).
 */
function buildDisplayItems(
  _actions: MacroAction[],
  rows: FlatRow[],
): DisplayItem[] {
  const before = new Map<number, BranchSlotItem[]>();
  const after = new Map<number, BranchSlotItem[]>();

  const pushBefore = (flatIndex: number, slot: BranchSlotItem) => {
    const list = before.get(flatIndex) ?? [];
    list.push(slot);
    before.set(flatIndex, list);
  };
  const pushAfter = (flatIndex: number, slot: BranchSlotItem) => {
    const list = after.get(flatIndex) ?? [];
    list.push(slot);
    after.set(flatIndex, list);
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const depth = row.depth + 1;

    if (row.action.type === "control.if") {
      const thenLen = row.action.then?.length ?? 0;
      const elseLen = row.action.else?.length ?? 0;
      const firstThen =
        thenLen > 0 ? findFirstUnderPrefix(rows, [...row.path, 0]) : -1;
      const firstElse =
        elseLen > 0 ? findFirstUnderPrefix(rows, [...row.path, 1]) : -1;

      if (firstThen >= 0) {
        pushBefore(firstThen, makeSlot(row.path, "then", depth, thenLen));
      } else {
        pushAfter(i, makeSlot(row.path, "then", depth, 0));
      }

      if (firstElse >= 0) {
        pushBefore(firstElse, makeSlot(row.path, "else", depth, elseLen));
      } else {
        const lastThen =
          thenLen > 0 ? findLastUnderPrefix(rows, [...row.path, 0]) : -1;
        pushAfter(
          lastThen >= 0 ? lastThen : i,
          makeSlot(row.path, "else", depth, 0),
        );
      }
    } else if (
      row.action.type === "control.while" ||
      row.action.type === "meta.group"
    ) {
      /* Body add lives on the parent row — no extra branch-slot line. */
    }
  }

  const items: DisplayItem[] = [];
  for (let i = 0; i < rows.length; i++) {
    for (const slot of before.get(i) ?? []) {
      items.push(slot);
    }
    items.push({ kind: "action", row: rows[i]!, flatIndex: i });
    for (const slot of after.get(i) ?? []) {
      items.push(slot);
    }
  }
  return items;
}

function parentPath(path: ActionPath): ActionPath {
  return path.slice(0, -1);
}

function siblingList(actions: MacroAction[], path: ActionPath): MacroAction[] {
  if (path.length <= 1) return actions;
  const branchPrefix = path.slice(0, -1);
  const branch = branchPrefix[branchPrefix.length - 1];
  const ifPath = branchPrefix.slice(0, -1);
  const parent = getAtPath(actions, ifPath);
  if (parent?.type === "control.if" && (branch === 0 || branch === 1)) {
    return branch === 0 ? (parent.then ?? []) : (parent.else ?? []);
  }
  if (parent?.type === "control.while" && branch === 0) {
    return parent.body ?? [];
  }
  if (parent?.type === "meta.group" && branch === 0) {
    return parent.actions ?? [];
  }
  return actions;
}

function branchKeyToIndex(branch: BranchKey): 0 | 1 {
  return branch === "else" ? 1 : 0;
}

function dropToReorderPaths(
  rows: FlatRow[],
  fromIndex: number,
  drop: DropEdge,
): { fromPath: ActionPath; toPath: ActionPath } | null {
  const fromPath = rows[fromIndex]?.path;
  const dropRow = rows[drop.index];
  const dropPath = dropRow?.path;
  if (!fromPath || !dropPath) return null;
  if (pathsEqual(fromPath, dropPath)) return null;
  if (isAncestorPath(fromPath, dropPath)) return null;

  const isControl =
    dropRow.action.type === "control.if" ||
    dropRow.action.type === "control.while" ||
    dropRow.action.type === "meta.group";

  // Explicit branch target (empty slot) or drop-after on if/while/group → nest.
  if (isControl && (drop.intoBranch != null || drop.edge === "after")) {
    const branch: BranchKey =
      drop.intoBranch ??
      (dropRow.action.type === "control.while" ||
      dropRow.action.type === "meta.group"
        ? "body"
        : "then");
    if (
      (dropRow.action.type === "control.while" ||
        dropRow.action.type === "meta.group") &&
      branch === "else"
    ) {
      return null;
    }
    if (dropRow.action.type === "control.if" && branch === "body") {
      return null;
    }
    const intoBranch: ActionPath = [
      ...dropPath,
      branchKeyToIndex(branch),
      0,
    ];
    if (isAncestorPath(fromPath, intoBranch)) return null;
    return { fromPath, toPath: intoBranch };
  }

  const fromParent = parentPath(fromPath);
  const dropParent = parentPath(dropPath);

  if (pathsEqual(fromParent, dropParent)) {
    const fromIdx = fromPath[fromPath.length - 1]!;
    let insertIdx = dropPath[dropPath.length - 1]!;
    if (drop.edge === "after") insertIdx += 1;
    let toIdx = insertIdx;
    if (fromIdx < insertIdx) toIdx = insertIdx - 1;
    if (toIdx === fromIdx) return null;
    return { fromPath, toPath: [...fromParent, toIdx] };
  }

  // Cross-parent: insert before/after the hit row in its sibling list.
  let insertIdx = dropPath[dropPath.length - 1]!;
  if (drop.edge === "after") insertIdx += 1;
  return { fromPath, toPath: [...dropParent, insertIdx] };
}

/** Branch slots via elementFromPoint; otherwise content-Y bands (scroll-safe). */
function resolveDropHit(
  clientX: number,
  clientY: number,
  fromIndex: number,
  rows: FlatRow[],
  prev: DropEdge | null,
  listEl: HTMLElement | null,
): DropEdge | null {
  if (!listEl || rows.length === 0) return null;
  const fromPath = rows[fromIndex]?.path;
  if (!fromPath) return null;

  const el = document.elementFromPoint(clientX, clientY);
  if (el instanceof Element) {
    const slot = el.closest(
      ".action-list-branch-slot[data-branch-parent][data-branch-key]",
    ) as HTMLElement | null;
    if (slot) {
      const parentKey = slot.getAttribute("data-branch-parent");
      const branchRaw = slot.getAttribute("data-branch-key");
      const branch: BranchKey | null =
        branchRaw === "then" || branchRaw === "else" || branchRaw === "body"
          ? branchRaw
          : null;
      if (parentKey != null && branch) {
        const parentFlat = rows.findIndex((r) => pathKey(r.path) === parentKey);
        if (parentFlat >= 0 && parentFlat !== fromIndex) {
          const hitPath = rows[parentFlat]?.path;
          if (hitPath && !isAncestorPath(fromPath, hitPath)) {
            return {
              index: parentFlat,
              edge: "after",
              intoBranch: branch,
            };
          }
        }
      }
    }
  }

  const hit: DropHit | null = hitTestDropContentY(
    clientY,
    fromIndex,
    rows.length,
    listEl,
    prev && prev.intoBranch == null ? prev : null,
  );
  if (!hit) return null;
  const hitPath = rows[hit.index]?.path;
  if (!hitPath || isAncestorPath(fromPath, hitPath)) return null;
  return hit;
}

/** Time-based edge scroll (px/s) so drag auto-scroll stays smooth. */
function autoScrollNearEdges(
  list: HTMLElement | null,
  clientY: number,
  dtMs: number,
): boolean {
  if (!list) return false;
  const scroller = getActionListScroller(list);
  if (!scroller) return false;
  const before = scroller.scrollTop;
  const rect = scroller.getBoundingClientRect();
  const dt = Math.min(32, Math.max(0, dtMs)) / 1000;
  if (dt <= 0) return false;

  const speedFor = (t: number) => {
    const eased = t * t;
    return (
      AUTO_SCROLL_MIN_PX_S +
      (AUTO_SCROLL_MAX_PX_S - AUTO_SCROLL_MIN_PX_S) * eased
    );
  };

  if (clientY < rect.top + AUTO_SCROLL_EDGE_PX) {
    const t = Math.min(
      1,
      Math.max(0, (rect.top + AUTO_SCROLL_EDGE_PX - clientY) / AUTO_SCROLL_EDGE_PX),
    );
    if (t > 0) scroller.scrollTop -= speedFor(t) * dt;
  } else if (clientY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
    const t = Math.min(
      1,
      Math.max(
        0,
        (clientY - (rect.bottom - AUTO_SCROLL_EDGE_PX)) / AUTO_SCROLL_EDGE_PX,
      ),
    );
    if (t > 0) scroller.scrollTop += speedFor(t) * dt;
  }
  return scroller.scrollTop !== before;
}

export function ActionList({
  actions,
  filterQuery = "",
  selectedPath,
  activePath,
  disabled,
  readOnly,
  confirmDeleteAction = true,
  onSelect,
  onReorder,
  onRemove,
  onRemoveMany,
  onDuplicate,
  onMove,
  onRunFrom,
  onRunUntil,
  onRunGroup,
  breakpointWhen,
  onBreakpointWhen,
  actionOnError,
  onActionOnError,
  actionRetryDelayMs,
  onActionRetryDelay,
  actionOnErrorGoto,
  onActionOnErrorGoto,
  actionMaxRetries,
  onActionMaxRetries,
  visibleColumns,
  onInsertBefore,
  onInsertAfter,
  onPasteAfter,
  onAddKind,
  onOpenAddMenu,
  onChangeAction,
  onAddToBranch,
  onEmptyAdd,
  onStartRecord,
  onApplyPreset,
  onApplyTemplate,
  onClearSelection,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  addMenuItems,
  issues = [],
  onFixIssue: _onFixIssue,
  pulsePathKey = null,
  followTail = false,
}: Props) {
  const t = useT();
  const [announce, setAnnounce] = useState("");
  const rows = useMemo(() => flattenTree(actions), [actions]);
  const followTailLenRef = useRef(rows.length);
  const issuesByPath = useMemo(() => {
    const map = new Map<string, ActionIssue[]>();
    for (const issue of issues) {
      const list = map.get(issue.pathKey) ?? [];
      list.push(issue);
      map.set(issue.pathKey, list);
    }
    return map;
  }, [issues]);
  const filterHaystackByPath = useMemo(
    () => buildActionFilterIndex(rows, t),
    [rows, t],
  );
  const displayItems = useMemo(() => {
    const items = buildDisplayItems(actions, rows);
    const needle = filterQuery.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => {
      if (item.kind !== "action") return true;
      return (filterHaystackByPath.get(pathKey(item.row.path)) ?? "").includes(
        needle,
      );
    });
  }, [actions, rows, filterQuery, filterHaystackByPath]);
  const locked = disabled || readOnly;
  /** Mounted floating action detail card. */
  const [disclosureKey, setDisclosureKey] = useState<string | null>(null);
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [detailCardPinned, setDetailCardPinned] = useState(false);
  const [detailCardPos, setDetailCardPos] = useState<{
    left: number;
    width: number;
    maxHeight: number;
    placeAbove: boolean;
    anchorTop: number;
    anchorBottom: number;
  } | null>(null);
  const disclosureSnapshotRef = useRef<MacroAction | null>(null);
  const disclosurePathRef = useRef<ActionPath | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  /** Prefer id over flatIndex so the origin placeholder stays on the right row. */
  const [dragFromId, setDragFromId] = useState<string | null>(null);
  const [ghost, setGhost] = useState<DragGhost | null>(null);
  const ghostElRef = useRef<HTMLDivElement | null>(null);
  const dropLineElRef = useRef<HTMLDivElement | null>(null);
  const dropPillElRef = useRef<HTMLDivElement | null>(null);
  const dropPillTextRef = useRef<HTMLSpanElement | null>(null);
  const ghostPosRef = useRef({ x: 0, y: 0, offsetX: 48, offsetY: 14 });
  const dropEdgeRef = useRef<DropEdge | null>(null);
  const dropLabelTRef = useRef(t);
  dropLabelTRef.current = t;

  function placeGhost(clientX: number, clientY: number) {
    const pos = ghostPosRef.current;
    pos.x = clientX;
    pos.y = clientY;
    const el = ghostElRef.current;
    if (!el) return;
    // Host-relative coords + overflow:hidden on the drag layer → cannot
    // escape above the grid into the insert rail / titlebar.
    const host = getActionListDragClipHost(listRef.current);
    const origin = host?.getBoundingClientRect();
    const ox = origin?.left ?? 0;
    const oy = origin?.top ?? 0;
    let left = clientX - ox - pos.offsetX;
    let top = clientY - oy - pos.offsetY;
    if (host) {
      const pad = 2;
      const gw = Math.max(1, el.offsetWidth || 220);
      const gh = Math.max(1, el.offsetHeight || 28);
      left = Math.min(host.clientWidth - gw - pad, Math.max(pad, left));
      top = Math.min(host.clientHeight - gh - pad, Math.max(pad, top));
    }
    el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    el.style.visibility = "visible";
  }

  /** Paint drop bar via DOM (no React re-render → no lag vs pointer). */
  function paintDropIndicator(hit: DropEdge | null) {
    const line = dropLineElRef.current;
    const pill = dropPillElRef.current;
    const pillText = dropPillTextRef.current;
    if (!line || !pill) return;
    if (!hit || hit.intoBranch) {
      line.style.visibility = "hidden";
      pill.style.visibility = "hidden";
      return;
    }
    const list = listRef.current;
    const rowEl = list?.querySelector(
      `.action-list-item[data-list-index="${hit.index}"]`,
    ) as HTMLElement | null;
    if (!list || !rowEl) {
      // During drag start the row can remount; keep the last painted seam.
      if (sessionRef.current?.active && line.style.visibility === "visible") {
        return;
      }
      line.style.visibility = "hidden";
      pill.style.visibility = "hidden";
      return;
    }
    const row = rowsRef.current[hit.index];
    const siblingIdx = row?.path[row.path.length - 1] ?? 0;
    const slotN = hit.edge === "before" ? siblingIdx + 1 : siblingIdx + 2;
    const depth = row?.depth ?? 0;
    const host = getActionListDragClipHost(list);
    const origin = host?.getBoundingClientRect();
    const ox = origin?.left ?? 0;
    const oy = origin?.top ?? 0;
    const listRect = list.getBoundingClientRect();
    const scroller = getActionListScroller(list);
    const sRect = (scroller ?? host ?? list).getBoundingClientRect();
    const head = list.querySelector(".action-list-head");
    const headBottom =
      head instanceof HTMLElement
        ? head.getBoundingClientRect().bottom
        : sRect.top;
    // Never paint in the sticky header / empty band above the first row.
    const minY = Math.max(sRect.top + 2, headBottom + 1);
    const maxY = sRect.bottom - 2;
    if (maxY <= minY) {
      line.style.visibility = "hidden";
      pill.style.visibility = "hidden";
      return;
    }
    const r = rowEl.getBoundingClientRect();
    const rawY = hit.edge === "before" ? r.top : r.bottom;
    if (rawY > maxY + 4) {
      line.style.visibility = "hidden";
      pill.style.visibility = "hidden";
      return;
    }
    const y = Math.min(maxY, Math.max(minY, rawY)) - oy;
    const left = Math.round(
      Math.max(sRect.left + 10, listRect.left + 10 + depth * 12) - ox,
    );
    const rightLimit = Math.min(listRect.right - 10, sRect.right - 10) - ox;
    const width = Math.round(Math.max(40, rightLimit - left));
    line.style.visibility = "visible";
    pill.style.visibility = "visible";
    line.style.left = `${left}px`;
    line.style.top = `${Math.round(y)}px`;
    line.style.width = `${width}px`;
    pill.style.left = `${left + width}px`;
    pill.style.top = `${Math.round(y)}px`;
    if (pillText) {
      pillText.textContent = dropLabelTRef.current("macros.menu.list.dropAt", {
        n: padIndex(slotN),
      });
    }
  }

  function syncBranchSlotDropDom(hit: DropEdge | null) {
    const list = listRef.current;
    if (!list) return;
    for (const el of list.querySelectorAll(
      ".action-list-branch-slot.is-drop-target",
    )) {
      el.classList.remove("is-drop-target");
    }
    if (!hit?.intoBranch) return;
    const parentPath = rowsRef.current[hit.index]?.path;
    if (!parentPath) return;
    const el = list.querySelector(
      `.action-list-branch-slot[data-branch-parent="${CSS.escape(pathKey(parentPath))}"][data-branch-key="${hit.intoBranch}"]`,
    );
    el?.classList.add("is-drop-target");
  }

  function commitDropEdge(hit: DropEdge | null) {
    const prev = dropEdgeRef.current;
    const same =
      (prev == null && hit == null) ||
      (prev != null &&
        hit != null &&
        prev.index === hit.index &&
        prev.edge === hit.edge &&
        prev.intoBranch === hit.intoBranch);
    dropEdgeRef.current = hit;
    if (!same) syncBranchSlotDropDom(hit);
    // Always repaint: scroll can move the seam under a sticky edge.
    paintDropIndicator(hit);
  }

  const [clipboardTick, setClipboardTick] = useState(0);
  const [multiKeys, setMultiKeys] = useState<Set<string>>(() => new Set());
  const [collapsedControls, setCollapsedControls] = useState<Set<string>>(
    () => new Set(),
  );
  const visibleItems = useMemo(() => {
    if (collapsedControls.size === 0) return displayItems;
    return displayItems.filter((item) => {
      if (item.kind === "branch-slot") {
        return (
          !collapsedControls.has(pathKey(item.parentPath)) &&
          !isDescendantOfCollapsed(item.parentPath, collapsedControls)
        );
      }
      return !isDescendantOfCollapsed(item.row.path, collapsedControls);
    });
  }, [displayItems, collapsedControls]);
  const [virtualRange, setVirtualRange] = useState({ start: 0, end: 80 });
  const multiAnchorRef = useRef<string | null>(null);

  const toggleControlCollapse = (controlPath: ActionPath) => {
    const key = pathKey(controlPath);
    setCollapsedControls((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const rowCtx = useContextMenuState();
  const emptyCtx = useContextMenuState();
  const branchCtx = useContextMenuState();
  const [ctxPath, setCtxPath] = useState<ActionPath | null>(null);
  const [ctxBranch, setCtxBranch] = useState<{
    parentPath: ActionPath;
    branch: BranchKey;
    count: number;
  } | null>(null);
  const sessionRef = useRef<DragSession | null>(null);
  const dragPtrRef = useRef({ x: 0, y: 0 });
  const dragScrollRafRef = useRef(0);
  const dragScrollLastTsRef = useRef(0);
  const rowsRef = useRef(rows);
  const listRef = useRef<HTMLUListElement>(null);
  // Disable windowing while dragging so DnD hit-tests see every row band.
  const virtualizeList = dragFrom == null && visibleItems.length > 80;
  useLayoutEffect(() => {
    if (!virtualizeList) {
      setVirtualRange((prev) =>
        prev.start === 0 && prev.end >= visibleItems.length
          ? prev
          : { start: 0, end: visibleItems.length },
      );
      return;
    }
    const list = listRef.current;
    const scroller = getActionListScroller(list);
    if (!list || !scroller) return;

    const update = () => {
      const head = list.querySelector(".action-list-head");
      const headH =
        head instanceof HTMLElement ? head.getBoundingClientRect().height : 28;
      const scrollerRect = scroller.getBoundingClientRect();
      const listTop =
        list.getBoundingClientRect().top -
        scrollerRect.top +
        scroller.scrollTop;
      const relTop = scroller.scrollTop - listTop - headH;
      const start = Math.max(
        0,
        Math.floor(relTop / ACTION_LIST_ROW_H) - ACTION_LIST_OVERSCAN,
      );
      const end = Math.min(
        visibleItems.length,
        Math.ceil((relTop + scroller.clientHeight) / ACTION_LIST_ROW_H) +
          ACTION_LIST_OVERSCAN,
      );
      setVirtualRange((prev) =>
        prev.start === start && prev.end === end ? prev : { start, end },
      );
    };

    update();
    scroller.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      scroller.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [virtualizeList, visibleItems.length]);
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorder);
  const onRemoveRef = useRef(onRemove);
  const onPasteAfterRef = useRef(onPasteAfter);
  const openBranchCtxRef = useRef<
    (item: BranchSlotItem, e: ReactMouseEvent) => void
  >(() => {});
  openBranchCtxRef.current = (item, e) => {
    setCtxBranch({
      parentPath: item.parentPath,
      branch: item.branch,
      count: item.count,
    });
    branchCtx.openFromEvent(e);
  };
  const onOpenBranchCtx = useCallback(
    (item: BranchSlotItem, e: ReactMouseEvent) =>
      openBranchCtxRef.current(item, e),
    [],
  );
  const marqueeSessionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  /** Ignore the click / clear that follows a Ctrl+drag marquee. */
  const marqueeGuardRef = useRef(false);
  const marqueeGuardTimerRef = useRef<number | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const onSelectRef = useRef(onSelect);
  rowsRef.current = rows;
  onReorderRef.current = onReorder;
  onRemoveRef.current = onRemove;
  onPasteAfterRef.current = onPasteAfter;
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!activePath) return;
    const key = pathKey(activePath);
    const el = listRef.current?.querySelector(
      `[data-list-path="${CSS.escape(key)}"]`,
    );
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [activePath]);

  useEffect(() => {
    const len = rows.length;
    if (!followTail) {
      followTailLenRef.current = len;
      return;
    }
    if (len <= followTailLenRef.current) {
      followTailLenRef.current = len;
      return;
    }
    followTailLenRef.current = len;
    const id = window.requestAnimationFrame(() => {
      const scroller = listRef.current?.closest(
        ".action-list-workspace-main",
      );
      if (scroller instanceof HTMLElement) {
        scroller.scrollTop = scroller.scrollHeight;
        return;
      }
      const last = rows[len - 1];
      if (!last) return;
      const el = listRef.current?.querySelector(
        `[data-list-path="${CSS.escape(pathKey(last.path))}"]`,
      );
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "end", behavior: "smooth" });
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [followTail, rows]);

  const updateDetailCardPosition = () => {
    if (!disclosureKey) {
      setDetailCardPos(null);
      return;
    }
    const cmd = listRef.current?.querySelector(
      `.action-list-item[data-list-path="${CSS.escape(disclosureKey)}"] .act-col--command`,
    );
    if (!(cmd instanceof HTMLElement)) {
      setDetailCardPos(null);
      return;
    }
    const r = cmd.getBoundingClientRect();
    const gap = 6;
    const path = parsePathKey(disclosureKey);
    const openAction = path ? getAtPath(actions, path) : null;
    const clickCard = openAction?.type === "mouse.click";
    const width = Math.round(
      Math.min(
        window.innerWidth - 16,
        clickCard ? 360 : Math.min(520, Math.max(440, r.width + 140)),
      ),
    );
    const spaceBelow = window.innerHeight - r.bottom - 8;
    const spaceAbove = r.top - 8;
    const placeAbove = spaceBelow < 320 && spaceAbove > spaceBelow;
    const maxHeight = Math.round(
      Math.max(
        280,
        Math.min(
          window.innerHeight - 24,
          placeAbove ? spaceAbove - gap : spaceBelow - gap,
        ),
      ),
    );
    let left = Math.round(r.left);
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - width - 8);
    }
    if (left < 8) left = 8;
    setDetailCardPos({
      left,
      width,
      maxHeight,
      placeAbove,
      anchorTop: Math.round(r.top),
      anchorBottom: Math.round(r.bottom),
    });
  };

  useLayoutEffect(() => {
    if (!disclosureKey) {
      setDetailCardPos(null);
      return;
    }
    updateDetailCardPosition();
  }, [disclosureKey, disclosureOpen, actions, rows]);

  useEffect(() => {
    if (!disclosureKey) return;
    const onReposition = () => updateDetailCardPosition();
    window.addEventListener("resize", onReposition);
    const scroller = getActionListScroller(listRef.current);
    scroller?.addEventListener("scroll", onReposition, { passive: true });
    return () => {
      window.removeEventListener("resize", onReposition);
      scroller?.removeEventListener("scroll", onReposition);
    };
  }, [disclosureKey]);

  useEffect(() => {
    if (!disclosureKey || !disclosureOpen) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (detailCardPinned) return;
      if (t.closest(".action-list-detail-card")) return;
      if (t.closest(".caster-context-menu")) return;
      /* Select / menus portaled to body — must stay above the card. */
      if (t.closest(".caster-menu-popover")) return;
      if (t.closest(".caster-select-menu")) return;
      if (
        disclosureKey &&
        t.closest(
          `.action-list-item[data-list-path="${CSS.escape(disclosureKey)}"] .act-col--command`,
        )
      ) {
        return;
      }
      commitDisclosure();
    }
    document.addEventListener("mousedown", onPointerDown, true);
    return () => document.removeEventListener("mousedown", onPointerDown, true);
  }, [disclosureKey, disclosureOpen, detailCardPinned]);

  function closeDisclosure() {
    if (!disclosureKey) return;
    setDisclosureOpen(false);
    setDisclosureKey(null);
    setDetailCardPos(null);
  }

  function commitDisclosure() {
    disclosureSnapshotRef.current = null;
    disclosurePathRef.current = null;
    closeDisclosure();
  }

  function cancelDisclosure() {
    const snap = disclosureSnapshotRef.current;
    const path = disclosurePathRef.current;
    if (snap && path && onChangeAction) {
      onChangeAction(path, structuredClone(snap));
    }
    disclosureSnapshotRef.current = null;
    disclosurePathRef.current = null;
    closeDisclosure();
  }

  function resetDisclosure() {
    const snap = disclosureSnapshotRef.current;
    const path = disclosurePathRef.current;
    if (snap && path && onChangeAction) {
      onChangeAction(path, structuredClone(snap));
    }
  }

  function forceOpenDisclosure(key: string, path: ActionPath) {
    const action = getAtPath(actions, path);
    if (action) {
      disclosureSnapshotRef.current = structuredClone(action);
      disclosurePathRef.current = path;
    } else {
      disclosureSnapshotRef.current = null;
      disclosurePathRef.current = null;
    }
    if (disclosureKey === key && disclosureOpen) return;
    setDisclosureKey(key);
    setDisclosureOpen(true);
  }

  useEffect(() => {
    if (!selectedPath) {
      if (marqueeGuardRef.current) return;
      setMultiKeys(new Set());
      multiAnchorRef.current = null;
      return;
    }
    const key = pathKey(selectedPath);
    setMultiKeys((prev) => {
      if (marqueeGuardRef.current && prev.size > 1) return prev;
      if (prev.size <= 1 && prev.has(key)) return prev;
      if (prev.has(key) && prev.size > 1) return prev;
      return new Set([key]);
    });
    if (!multiAnchorRef.current) multiAnchorRef.current = key;
  }, [selectedPath]);

  const selectRow = (
    path: ActionPath,
    e?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  ) => {
    if (suppressClickRef.current || marqueeGuardRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const key = pathKey(path);
    const ctrl = !!(e?.ctrlKey || e?.metaKey);
    const shift = !!e?.shiftKey;
    if (shift && multiAnchorRef.current) {
      const keys = rows.map((r) => pathKey(r.path));
      const a = keys.indexOf(multiAnchorRef.current);
      const b = keys.indexOf(key);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setMultiKeys(new Set(keys.slice(lo, hi + 1)));
        onSelect(path);
        return;
      }
    }
    if (ctrl) {
      setMultiKeys((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        if (next.size === 0) next.add(key);
        return next;
      });
      multiAnchorRef.current = key;
      onSelect(path);
      return;
    }
    multiAnchorRef.current = key;
    setMultiKeys(new Set([key]));
    onSelect(path);
    // Disclosure opens only via Détail click — close if selecting another row.
    if (disclosureKey && disclosureKey !== key) {
      closeDisclosure();
    }
  };

  const removeSelectedPaths = async () => {
    const paths = rows
      .filter((r) => multiKeys.has(pathKey(r.path)))
      .map((r) => r.path);
    if (paths.length === 0) return;
    if (confirmDeleteAction) {
      const ok = await confirmAction({
        title: t("macros.confirm.deleteActionTitle"),
        message:
          paths.length > 1
            ? t("macros.confirm.deleteActionsMessage", { n: paths.length })
            : t("macros.confirm.deleteActionMessage"),
        confirmLabel: t("automations.confirm.deleteConfirm"),
        danger: true,
      });
      if (!ok) return;
    }
    const n = paths.length;
    if (onRemoveMany && paths.length > 1) {
      onRemoveMany(paths);
    } else if (paths.length === 1) {
      onRemove(paths[0]!);
    } else {
      const sorted = [...paths].sort((a, b) => {
        if (a.length !== b.length) return b.length - a.length;
        for (let i = 0; i < a.length; i++) {
          if (a[i] !== b[i]) return (b[i] ?? 0) - (a[i] ?? 0);
        }
        return 0;
      });
      for (const p of sorted) onRemove(p);
    }
    setAnnounce(
      n > 1
        ? t("macros.announce.deletedMany", { n })
        : t("macros.announce.deleted"),
    );
    setMultiKeys(new Set());
    onClearSelection?.();
  };

  const copyPath = (path: ActionPath) => {
    const src = getAtPath(actions, path);
    if (!src) return;
    writeActionClipboard([src]);
    setClipboardTick((n) => n + 1);
  };

  const copySelectedPaths = () => {
    const paths = rows
      .filter((r) => multiKeys.has(pathKey(r.path)))
      .map((r) => r.path);
    if (paths.length === 0 && selectedPath) {
      copyPath(selectedPath);
      return;
    }
    const items: MacroAction[] = [];
    for (const p of paths) {
      const src = getAtPath(actions, p);
      if (src) items.push(structuredClone(src));
    }
    if (items.length === 0) return;
    writeActionClipboard(items);
    setClipboardTick((n) => n + 1);
  };

  const cutPath = (path: ActionPath) => {
    const src = getAtPath(actions, path);
    if (!src) return;
    writeActionClipboard([src]);
    setClipboardTick((n) => n + 1);
    onRemove(path);
  };

  const pasteAfterPath = (path: ActionPath) => {
    if (!actionClipboard?.length || !onPasteAfter) return;
    onPasteAfter(
      path,
      actionClipboard.length === 1
        ? structuredClone(actionClipboard[0]!)
        : structuredClone(actionClipboard),
    );
  };

  const ctxRowItems: MenuItemDef[] = useMemo(() => {
    if (!ctxPath) return [];
    const interactItems: MenuItemDef[] = [
      {
        id: "run-from",
        label: t("macros.menu.ctx.runFrom"),
        shortcut: t("macros.toolbar.playFromShortcut"),
        icon: <Play size={14} />,
        disabled: !onRunFrom,
        onSelect: () => onRunFrom?.(ctxPath),
      },
      {
        id: "run-until",
        label: t("macros.menu.ctx.runUntil"),
        icon: <Play size={14} />,
        disabled: !onRunUntil,
        onSelect: () => onRunUntil?.(ctxPath),
      },
      {
        id: "run-group",
        label: t("macros.menu.ctx.runGroup"),
        icon: <Play size={14} />,
        disabled: !onRunGroup,
        onSelect: () => onRunGroup?.(ctxPath),
      },
      {
        id: "copy",
        label: t("macros.menu.ctx.copy"),
        shortcut: t("macros.menu.ctx.copyShortcut"),
        icon: <Copy size={14} />,
        onSelect: () => copyPath(ctxPath),
      },
      { id: "sep-sel", label: "", separator: true },
      {
        id: "select",
        label: t("macros.menu.ctx.select"),
        icon: <MousePointerClick size={14} />,
        onSelect: () => onSelect(ctxPath),
      },
      {
        id: "clear-selection",
        label: t("macros.menu.ctx.deselect"),
        icon: <CircleDot size={14} />,
        disabled: !onClearSelection || !selectedPath,
        onSelect: () => onClearSelection?.(),
      },
    ];
    const ctxActionEarly = getAtPath(actions, ctxPath);
    const isControlFlowEarly =
      ctxActionEarly?.type === "control.if" ||
      ctxActionEarly?.type === "control.while" ||
      ctxActionEarly?.type === "meta.group";
    if (readOnly) {
      if (!isControlFlowEarly) return interactItems;
      const blockCollapsed = collapsedControls.has(pathKey(ctxPath));
      return [
        ...interactItems,
        {
          id: "fold-block",
          label: blockCollapsed
            ? t("macros.params.expandBlock")
            : t("macros.params.collapseBlock"),
          icon: <ChevronDown size={14} />,
          onSelect: () => toggleControlCollapse(ctxPath),
        },
      ];
    }

    const siblings = siblingList(actions, ctxPath);
    const idx = ctxPath[ctxPath.length - 1] ?? 0;
    const canUp = idx > 0;
    const canDown = idx < siblings.length - 1;
    const canInsert = !!(onInsertBefore || onInsertAfter);
    const addSub: MenuItemDef[] = [
      {
        id: "insert-before",
        label: t("macros.menu.ctx.insertBefore"),
        icon: <Plus size={14} />,
        disabled: !onInsertBefore,
        submenu: kindInsertItems(
          "before",
          !onInsertBefore,
          (kind) => {
            onInsertBefore?.(ctxPath, kind);
            setAnnounce(t("macros.announce.inserted"));
          },
          t,
        ),
      },
      {
        id: "insert-after",
        label: t("macros.menu.ctx.insertAfter"),
        icon: <Plus size={14} />,
        disabled: !onInsertAfter,
        submenu: kindInsertItems(
          "after",
          !onInsertAfter,
          (kind) => {
            onInsertAfter?.(ctxPath, kind);
            setAnnounce(t("macros.announce.inserted"));
          },
          t,
        ),
      },
    ];
    if (onOpenAddMenu) {
      addSub.push(
        { id: "sep-more", label: "", separator: true },
        {
          id: "add-picker",
          label: t("macros.menu.ctx.moreActions"),
          icon: <ListPlus size={14} />,
          onSelect: () => onOpenAddMenu(),
        },
      );
    }
    const ctxAction = getAtPath(actions, ctxPath);
    const isControlFlow =
      ctxAction?.type === "control.if" ||
      ctxAction?.type === "control.while" ||
      ctxAction?.type === "meta.group";
    const blockCollapsed = collapsedControls.has(pathKey(ctxPath));

    const items: MenuItemDef[] = [
      interactItems[0]!,
      interactItems[1]!,
      {
        id: "cut",
        label: t("macros.menu.ctx.cut"),
        shortcut: t("macros.menu.ctx.cutShortcut"),
        icon: <Scissors size={14} />,
        onSelect: () => cutPath(ctxPath),
      },
      {
        id: "paste",
        label: t("macros.menu.ctx.pasteAfter"),
        shortcut: t("macros.menu.ctx.pasteShortcut"),
        icon: <ClipboardPaste size={14} />,
        disabled: !onPasteAfter || !actionClipboard?.length,
        onSelect: () => pasteAfterPath(ctxPath),
      },
      {
        id: "duplicate",
        label: t("macros.menu.ctx.duplicate"),
        shortcut: t("macros.menu.ctx.duplicateShortcut"),
        icon: <Copy size={14} />,
        disabled: !onDuplicate,
        onSelect: () => onDuplicate?.(ctxPath),
      },
      {
        id: "move-up",
        label: t("macros.menu.ctx.moveUp"),
        shortcut: t("macros.menu.ctx.moveUpShortcut"),
        icon: <ArrowUp size={14} />,
        disabled: !onMove || !canUp,
        onSelect: () => onMove?.(ctxPath, -1),
      },
      {
        id: "move-down",
        label: t("macros.menu.ctx.moveDown"),
        shortcut: t("macros.menu.ctx.moveDownShortcut"),
        icon: <ArrowDown size={14} />,
        disabled: !onMove || !canDown,
        onSelect: () => onMove?.(ctxPath, 1),
      },
      {
        id: "ajout",
        label: t("macros.menu.ctx.addGroup"),
        icon: <Plus size={14} />,
        disabled: !canInsert && !onOpenAddMenu,
        submenu: addSub,
      },
    ];

    if (isControlFlow) {
      if (onAddToBranch && ctxAction) {
        const branches: Array<"then" | "else" | "body"> =
          ctxAction.type === "control.while" || ctxAction.type === "meta.group"
            ? ["body"]
            : ["then", "else"];
        const intoSubs: MenuItemDef[] = branches.map((branch) => {
          const addEntries = buildActionAddMenu(
            (kind) => onAddToBranch(ctxPath, branch, kind),
            t,
          );
          const addSub: MenuItemDef[] = [];
          for (const entry of addEntries) {
            if ("items" in entry) {
              addSub.push({
                id: `into-${branch}-${entry.id}`,
                label: entry.label,
                submenu: entry.items.map((item) => ({
                  id: `into-${branch}-${item.id}`,
                  label: item.label,
                  icon: item.icon,
                  onSelect: item.onSelect,
                })),
              });
            } else {
              addSub.push({
                id: `into-${branch}-${entry.id}`,
                label: entry.label,
                icon: entry.icon,
                onSelect: entry.onSelect,
              });
            }
          }
          return {
            id: `into-${branch}`,
            label: branchLabel(branch, t),
            icon: <GitBranch size={14} />,
            disabled: addSub.length === 0,
            submenu: addSub.length > 0 ? addSub : undefined,
          };
        });
        items.push({
          id: "add-into-branch",
          label: t("macros.params.addIntoBranch"),
          icon: <Plus size={14} />,
          submenu: intoSubs,
        });
      }
      items.push({
        id: "fold-block",
        label: blockCollapsed
          ? t("macros.params.expandBlock")
          : t("macros.params.collapseBlock"),
        icon: <ChevronDown size={14} />,
        onSelect: () => toggleControlCollapse(ctxPath),
      });
    }

    if (onChangeAction && ctxAction) {
      const stepOn = actionIsEnabled(ctxAction);
      items.push({
        id: "toggle-enabled",
        label: stepOn
          ? t("macros.menu.list.disableStep")
          : t("macros.menu.list.enableStep"),
        onSelect: () =>
          onChangeAction(ctxPath, {
            ...ctxAction,
            enabled: stepOn ? false : true,
          }),
      });
      const bpOn = !!ctxAction.breakpoint;
      items.push({
        id: "breakpoint",
        label: bpOn
          ? t("macros.menu.ctx.breakpointClear")
          : t("macros.menu.ctx.breakpoint"),
        onSelect: () =>
          onChangeAction(ctxPath, {
            ...ctxAction,
            breakpoint: bpOn ? undefined : true,
          }),
      });
    }

    items.push(
      {
        id: "undo",
        label: t("macros.toolbar.undo"),
        shortcut: t("macros.menu.ctx.undoShortcut"),
        icon: <Undo2 size={14} />,
        disabled: !onUndo || !canUndo,
        onSelect: () => onUndo?.(),
      },
      {
        id: "redo",
        label: t("macros.toolbar.redo"),
        shortcut: t("macros.menu.ctx.redoShortcut"),
        icon: <Redo2 size={14} />,
        disabled: !onRedo || !canRedo,
        onSelect: () => onRedo?.(),
      },
      interactItems[2]!,
      interactItems[3]!,
      interactItems[4]!,
      {
        id: "delete",
        label: t("macros.menu.ctx.delete"),
        shortcut: t("macros.menu.ctx.deleteShortcut"),
        icon: <Trash2 size={14} />,
        danger: true,
        onSelect: () => {
          onRemove(ctxPath);
          setAnnounce(t("macros.announce.deleted"));
        },
      },
    );
    return items;
  }, [
    actions,
    canRedo,
    canUndo,
    collapsedControls,
    ctxPath,
    onAddToBranch,
    onChangeAction,
    onClearSelection,
    onDuplicate,
    onInsertAfter,
    onInsertBefore,
    onMove,
    onOpenAddMenu,
    onPasteAfter,
    onRedo,
    onRemove,
    onRunFrom,
    onRunUntil,
    onRunGroup,
    onSelect,
    onUndo,
    readOnly,
    selectedPath,
    clipboardTick,
    t,
  ]);

  const branchCtxItems: MenuItemDef[] = useMemo(() => {
    if (!ctxBranch) return [];
    const { parentPath, branch, count } = ctxBranch;
    const parentKey = pathKey(parentPath);
    const blockCollapsed = collapsedControls.has(parentKey);
    const addEntries = onAddToBranch
      ? buildActionAddMenu(
          (kind) => onAddToBranch(parentPath, branch, kind),
          t,
        )
      : [];
    const addSub: MenuItemDef[] = [];
    for (const entry of addEntries) {
      if ("items" in entry) {
        addSub.push({
          id: `branch-add-${entry.id}`,
          label: entry.label,
          submenu: entry.items.map((item) => ({
            id: `branch-add-${item.id}`,
            label: item.label,
            icon: item.icon,
            onSelect: item.onSelect,
          })),
        });
      } else {
        addSub.push({
          id: `branch-add-${entry.id}`,
          label: entry.label,
          icon: entry.icon,
          onSelect: entry.onSelect,
        });
      }
    }

    const items: MenuItemDef[] = [
      {
        id: "branch-add",
        label: t("macros.params.addToBranch"),
        icon: <Plus size={14} />,
        disabled: readOnly || locked || !onAddToBranch || addSub.length === 0,
        submenu: addSub.length > 0 ? addSub : undefined,
      },
      {
        id: "branch-fold",
        label: blockCollapsed
          ? t("macros.params.expandBlock")
          : t("macros.params.collapseBlock"),
        icon: <ChevronDown size={14} />,
        onSelect: () => toggleControlCollapse(parentPath),
      },
    ];

    if (!readOnly && !locked && count > 0 && onChangeAction) {
      items.push(
        { id: "sep-clear", label: "", separator: true },
        {
          id: "branch-clear",
          label: t("macros.params.clearBranch"),
          icon: <Trash2 size={14} />,
          danger: true,
          onSelect: () => {
            const parent = getAtPath(actions, parentPath);
            if (!parent) return;
            if (parent.type === "control.if") {
              onChangeAction(parentPath, {
                ...parent,
                then: branch === "then" ? [] : parent.then,
                else: branch === "else" ? [] : parent.else,
              });
            } else if (parent.type === "control.while" && branch === "body") {
              onChangeAction(parentPath, { ...parent, body: [] });
            } else if (parent.type === "meta.group" && branch === "body") {
              onChangeAction(parentPath, { ...parent, actions: [] });
            }
          },
        },
      );
    }
    return items;
  }, [
    actions,
    collapsedControls,
    ctxBranch,
    locked,
    onAddToBranch,
    onChangeAction,
    readOnly,
    t,
  ]);

  const emptyMenuItems: MenuItemDef[] = useMemo(() => {
    const addSub: MenuItemDef[] = [
      {
        id: "add-click",
        label: t("macros.menu.add.click"),
        icon: <MousePointer2 size={14} />,
        onSelect: () => {
          onAddKind?.("mouse.click");
          setAnnounce(t("macros.announce.inserted"));
        },
      },
      {
        id: "add-delay",
        label: t("macros.menu.add.delay"),
        icon: <Clock size={14} />,
        onSelect: () => {
          onAddKind?.("delay");
          setAnnounce(t("macros.announce.inserted"));
        },
      },
      {
        id: "add-if",
        label: t("macros.menu.add.condition"),
        icon: <GitBranch size={14} />,
        onSelect: () => {
          onAddKind?.("control.if");
          setAnnounce(t("macros.announce.inserted"));
        },
      },
      { id: "sep-more", label: "", separator: true },
      {
        id: "add-picker",
        label: t("macros.menu.ctx.moreActions"),
        icon: <ListPlus size={14} />,
        onSelect: () => onOpenAddMenu?.(),
      },
    ];

    const items: MenuItemDef[] = [
      {
        id: "ajout",
        label: t("macros.menu.ctx.addGroup"),
        icon: <Plus size={14} />,
        submenu: addSub,
      },
    ];

    if (onStartRecord) {
      items.push({
        id: "record",
        label: t("macros.menu.empty.record"),
        icon: <CircleDot size={14} />,
        onSelect: () => onStartRecord(),
      });
    }

    if (onApplyPreset || onApplyTemplate) {
      const presetSub: MenuItemDef[] = [];
      if (onApplyPreset) {
        presetSub.push(
          {
            id: "preset-click-delay",
            label: t("macros.menu.empty.presetClickDelay"),
            icon: <MousePointer2 size={14} />,
            onSelect: () => onApplyPreset("click-delay"),
          },
          {
            id: "preset-process-echo",
            label: t("macros.menu.empty.presetProcessEcho"),
            icon: <LayoutTemplate size={14} />,
            onSelect: () => onApplyPreset("process-echo"),
          },
        );
      }
      if (onApplyTemplate) {
        for (const tid of MACRO_TEMPLATE_IDS) {
          presetSub.push({
            id: `tpl-${tid}`,
            label: t(templateLabelKey(tid)),
            icon: <LayoutTemplate size={14} />,
            onSelect: () => onApplyTemplate(tid),
          });
        }
      }
      items.push({
        id: "presets",
        label: t("macros.menu.empty.presets"),
        icon: <LayoutTemplate size={14} />,
        submenu: presetSub,
      });
    }

    items.push(
      {
        id: "undo",
        label: t("macros.toolbar.undo"),
        icon: <Undo2 size={14} />,
        disabled: !onUndo || !canUndo,
        onSelect: () => onUndo?.(),
      },
      {
        id: "redo",
        label: t("macros.toolbar.redo"),
        icon: <Redo2 size={14} />,
        disabled: !onRedo || !canRedo,
        onSelect: () => onRedo?.(),
      },
      { id: "sep-clear", label: "", separator: true },
      {
        id: "clear-selection",
        label: t("macros.menu.ctx.deselect"),
        icon: <CircleDot size={14} />,
        disabled: !onClearSelection || !selectedPath,
        onSelect: () => onClearSelection?.(),
      },
    );

    return items;
  }, [
    canRedo,
    canUndo,
    onAddKind,
    onApplyPreset,
    onApplyTemplate,
    onClearSelection,
    onOpenAddMenu,
    onRedo,
    onStartRecord,
    onUndo,
    selectedPath,
    t,
  ]);

  useEffect(() => {
    if (locked || readOnly) return;
    function onAddHotkey(e: KeyboardEvent) {
      if (isEditableTarget(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key !== "a" && e.key !== "A") return;
      if (!onOpenAddMenu) return;
      e.preventDefault();
      onOpenAddMenu();
    }
    window.addEventListener("keydown", onAddHotkey);
    return () => window.removeEventListener("keydown", onAddHotkey);
  }, [locked, onOpenAddMenu, readOnly]);

  useEffect(() => {
    function onDragEsc(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (dragFrom == null) return;
      e.preventDefault();
      clearDrag();
    }
    window.addEventListener("keydown", onDragEsc);
    return () => window.removeEventListener("keydown", onDragEsc);
  }, [dragFrom]);

  useEffect(() => {
    if (locked) return;
    function eventInMacroEditor(e: Event): boolean {
      const node =
        e.target instanceof Node
          ? e.target
          : document.activeElement instanceof Node
            ? document.activeElement
            : null;
      if (!node) return false;
      if (node instanceof Element && node.closest(".caster-library-pane")) {
        return false;
      }
      const list = listRef.current;
      if (!list) return false;
      const editor =
        list.closest(".caster-macro-editor") ??
        list.closest(".action-list-shell") ??
        list.closest(".caster-stage");
      return Boolean(editor?.contains(node));
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && disclosureKey) {
        e.preventDefault();
        cancelDisclosure();
        return;
      }
      if (isEditableTarget(e.target)) return;
      if (!eventInMacroEditor(e)) return;
      const mod = e.ctrlKey || e.metaKey;

      if (mod && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        const visible = rows.filter(
          (r) => !isDescendantOfCollapsed(r.path, collapsedControls),
        );
        if (visible.length === 0) return;
        const keys = visible.map((r) => pathKey(r.path));
        setMultiKeys(new Set(keys));
        multiAnchorRef.current = keys[0] ?? null;
        onSelectRef.current(visible[visible.length - 1]!.path);
        return;
      }

      if (multiKeys.size < 1) return;
      const primary =
        selectedPath ??
        rows.find((r) => multiKeys.has(pathKey(r.path)))?.path ??
        null;
      if (!primary) return;

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const visible = rows.filter(
          (r) => !isDescendantOfCollapsed(r.path, collapsedControls),
        );
        if (visible.length === 0) return;
        const curKey = pathKey(primary);
        let idx = visible.findIndex((r) => pathKey(r.path) === curKey);
        if (idx < 0) idx = 0;
        const nextIdx =
          e.key === "ArrowDown"
            ? Math.min(visible.length - 1, idx + 1)
            : Math.max(0, idx - 1);
        const nextPath = visible[nextIdx]!.path;
        selectRow(nextPath, { shiftKey: e.shiftKey });
        const el = listRef.current?.querySelector(
          `[data-list-path="${CSS.escape(pathKey(nextPath))}"]`,
        );
        if (el instanceof HTMLElement) {
          el.scrollIntoView({ block: "nearest" });
        }
        return;
      }

      if (e.key === "Enter") {
        const action = getAtPath(actions, primary);
        if (
          action?.type === "control.if" ||
          action?.type === "control.while" ||
          action?.type === "meta.group"
        ) {
          e.preventDefault();
          toggleControlCollapse(primary);
          return;
        }
        if (disclosureKey && disclosureOpen) {
          e.preventDefault();
          commitDisclosure();
        }
        return;
      }

      if (mod && (e.key === "c" || e.key === "C")) {
        e.preventDefault();
        copySelectedPaths();
        return;
      }
      if (mod && (e.key === "x" || e.key === "X")) {
        e.preventDefault();
        if (multiKeys.size > 1) {
          copySelectedPaths();
          void removeSelectedPaths();
          return;
        }
        const src = getAtPath(actions, primary);
        if (!src) return;
        actionClipboard = [structuredClone(src)];
        setClipboardTick((n) => n + 1);
        onRemoveRef.current(primary);
        return;
      }
      if (mod && (e.key === "v" || e.key === "V")) {
        if (!actionClipboard?.length || !onPasteAfterRef.current) return;
        e.preventDefault();
        onPasteAfterRef.current(
          primary,
          actionClipboard.length === 1
            ? structuredClone(actionClipboard[0]!)
            : structuredClone(actionClipboard),
        );
        return;
      }
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      e.preventDefault();
      void removeSelectedPaths();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    actions,
    collapsedControls,
    confirmDeleteAction,
    disclosureKey,
    disclosureOpen,
    locked,
    multiKeys,
    rows,
    selectedPath,
    t,
  ]);

  function stopDragScrollLoop() {
    if (dragScrollRafRef.current) {
      cancelAnimationFrame(dragScrollRafRef.current);
      dragScrollRafRef.current = 0;
    }
  }

  function startDragScrollLoop() {
    stopDragScrollLoop();
    dragScrollLastTsRef.current = performance.now();
    const tick = (now: number) => {
      dragScrollRafRef.current = 0;
      const session = sessionRef.current;
      if (!session?.active) return;
      const list = listRef.current;
      const { x, y } = dragPtrRef.current;
      const dt = now - dragScrollLastTsRef.current;
      dragScrollLastTsRef.current = now;
      if (list) {
        autoScrollNearEdges(list, y, dt);
        placeGhost(x, y);
        commitDropEdge(
          resolveDropHit(
            x,
            y,
            session.from,
            rowsRef.current,
            dropEdgeRef.current,
            list,
          ) ?? dropEdgeRef.current,
        );
      }
      dragScrollRafRef.current = requestAnimationFrame(tick);
    };
    dragScrollRafRef.current = requestAnimationFrame(tick);
  }

  function clearDrag() {
    stopDragScrollLoop();
    sessionRef.current = null;
    dropEdgeRef.current = null;
    paintDropIndicator(null);
    syncBranchSlotDropDom(null);
    ghostElRef.current = null;
    dropLineElRef.current = null;
    dropPillElRef.current = null;
    dropPillTextRef.current = null;
    setDragFrom(null);
    setDragFromId(null);
    setGhost(null);
    document.body.classList.remove("action-list-is-dragging");
  }

  function rectsIntersect(
    a: { left: number; top: number; right: number; bottom: number },
    b: DOMRect,
  ) {
    return !(
      b.right < a.left ||
      b.left > a.right ||
      b.bottom < a.top ||
      b.top > a.bottom
    );
  }

  function applyMarqueeSelection(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    opts?: { commitPrimary?: boolean },
  ) {
    const list = listRef.current;
    if (!list) return;
    const box = {
      left: Math.min(x0, x1),
      top: Math.min(y0, y1),
      right: Math.max(x0, x1),
      bottom: Math.max(y0, y1),
    };
    const keys: string[] = [];
    let lastPath: ActionPath | null = null;
    for (const el of list.querySelectorAll<HTMLElement>(
      ".action-list-item[data-list-path]",
    )) {
      if (!rectsIntersect(box, el.getBoundingClientRect())) continue;
      const key = el.getAttribute("data-list-path");
      if (!key) continue;
      keys.push(key);
      lastPath = parsePathKey(key);
    }
    if (keys.length === 0) return;
    setMultiKeys(new Set(keys));
    if (lastPath) {
      multiAnchorRef.current = pathKey(lastPath);
      if (opts?.commitPrimary !== false) {
        onSelectRef.current(lastPath);
      }
    }
  }

  function armMarqueeGuard() {
    marqueeGuardRef.current = true;
    suppressClickRef.current = true;
    if (marqueeGuardTimerRef.current != null) {
      window.clearTimeout(marqueeGuardTimerRef.current);
    }
    // Survive the synthetic click after pointerup (and bubbling clears).
    marqueeGuardTimerRef.current = window.setTimeout(() => {
      marqueeGuardRef.current = false;
      suppressClickRef.current = false;
      marqueeGuardTimerRef.current = null;
    }, 120);
  }

  function onListMarqueePointerDown(e: ReactPointerEvent) {
    if (locked || readOnly || disabled) return;
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey)) return;
    if (sessionRef.current || marqueeSessionRef.current) return;
    const el = e.target instanceof HTMLElement ? e.target : null;
    if (!el) return;
    if (
      el.closest(
        ".act-drag-handle, .row-ops, input, select, textarea, button, label, a, [role='button'], [role='menuitem']",
      )
    ) {
      return;
    }
    marqueeSessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    };
    const pointerId = e.pointerId;

    const onMove = (ev: PointerEvent) => {
      const s = marqueeSessionRef.current;
      if (!s || ev.pointerId !== pointerId) return;
      const dx = ev.clientX - s.startX;
      const dy = ev.clientY - s.startY;
      if (!s.active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        s.active = true;
        armMarqueeGuard();
        document.body.classList.add("action-list-is-marquee");
        try {
          listRef.current?.setPointerCapture(pointerId);
        } catch {
          /* ignore */
        }
      }
      const left = Math.min(s.startX, ev.clientX);
      const top = Math.min(s.startY, ev.clientY);
      const width = Math.abs(ev.clientX - s.startX);
      const height = Math.abs(ev.clientY - s.startY);
      setMarqueeBox({ left, top, width, height });
      applyMarqueeSelection(s.startX, s.startY, ev.clientX, ev.clientY, {
        commitPrimary: false,
      });
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const s = marqueeSessionRef.current;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      marqueeSessionRef.current = null;
      setMarqueeBox(null);
      document.body.classList.remove("action-list-is-marquee");
      try {
        listRef.current?.releasePointerCapture(pointerId);
      } catch {
        /* ignore */
      }
      if (s?.active) {
        armMarqueeGuard();
        applyMarqueeSelection(s.startX, s.startY, ev.clientX, ev.clientY, {
          commitPrimary: true,
        });
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  useLayoutEffect(() => {
    if (dragFrom == null || !ghost) return;
    placeGhost(ghostPosRef.current.x, ghostPosRef.current.y);
    paintDropIndicator(dropEdgeRef.current);
  }, [dragFrom, ghost]);

  function onHandlePointerDown(flatIndex: number, e: ReactPointerEvent) {
    if (locked || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const handleEl = e.currentTarget as HTMLElement;
    const pointerId = e.pointerId;
    sessionRef.current = {
      from: flatIndex,
      pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    };
    dragPtrRef.current = { x: e.clientX, y: e.clientY };

    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      /* ignore */
    }

    const detach = () => {
      try {
        if (handleEl.hasPointerCapture?.(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        /* ignore */
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    const onMove = (ev: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) return;
      dragPtrRef.current = { x: ev.clientX, y: ev.clientY };
      const dx = ev.clientX - session.startX;
      const dy = ev.clientY - session.startY;
      if (!session.active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        session.active = true;
        suppressClickRef.current = true;
        const row = rowsRef.current[session.from];
        setDragFrom(session.from);
        setDragFromId(row?.action.id ?? null);
        document.body.classList.add("action-list-is-dragging");
        const rowEl = listRef.current?.querySelector(
          `.action-list-item[data-list-index="${session.from}"]`,
        ) as HTMLElement | null;
        if (rowEl && row) {
          const siblings = siblingList(actions, row.path);
          const siblingIdx = row.path[row.path.length - 1]!;
          const cols = actionColumnSummaries(row.action, t);
          const ghostOffsetX = 72;
          const ghostOffsetY = 16;
          ghostPosRef.current = {
            x: ev.clientX,
            y: ev.clientY,
            offsetX: ghostOffsetX,
            offsetY: ghostOffsetY,
          };
          setGhost({
            title: actionTitleInList(siblings, siblingIdx, t),
            typeLabel: actionTitle(row.action.type, t),
            primary: cols.primary,
            tone: actionTone(row.action.type),
            actionType: row.action.type,
            indexLabel: padIndex(siblingIdx + 1),
            offsetX: ghostOffsetX,
            offsetY: ghostOffsetY,
          });
          requestAnimationFrame(() => placeGhost(ev.clientX, ev.clientY));
        }
        startDragScrollLoop();
      } else {
        ev.preventDefault();
        placeGhost(ev.clientX, ev.clientY);
      }
      // Continuous edge scroll runs on rAF; still refresh hit on move.
      const hit = resolveDropHit(
        ev.clientX,
        ev.clientY,
        session.from,
        rowsRef.current,
        dropEdgeRef.current,
        listRef.current,
      );
      // Keep the last seam if hit-testing briefly fails (reflow / header).
      commitDropEdge(hit ?? dropEdgeRef.current);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      detach();
      const session = sessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) {
        clearDrag();
        return;
      }

      const wasActive = session.active;
      const from = session.from;
      const currentRows = rowsRef.current;
      const hit = wasActive
        ? resolveDropHit(
            ev.clientX,
            ev.clientY,
            from,
            currentRows,
            dropEdgeRef.current,
            listRef.current,
          )
        : null;

      if (!wasActive || !hit) {
        clearDrag();
        return;
      }
      const paths = dropToReorderPaths(currentRows, from, hit);
      if (!paths) {
        clearDrag();
        return;
      }

      setCollapsedControls((prev) =>
        remapCollapsedAfterReorder(prev, paths.fromPath, paths.toPath),
      );
      clearDrag();
      onReorderRef.current(paths.fromPath, paths.toPath);
    };

    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const selectRowRef = useRef(selectRow);
  selectRowRef.current = selectRow;
  const onSelectRow = useCallback((path: ActionPath, e: ReactMouseEvent) => {
    selectRowRef.current(path, e);
  }, []);

  const openRowCtxRef = useRef<(path: ActionPath, e: ReactMouseEvent) => void>(
    () => {},
  );
  openRowCtxRef.current = (path, e) => {
    setCtxPath(path);
    rowCtx.openFromEvent(e);
  };
  const onOpenRowCtx = useCallback((path: ActionPath, e: ReactMouseEvent) => {
    openRowCtxRef.current(path, e);
  }, []);

  const toggleCollapseRef = useRef(toggleControlCollapse);
  toggleCollapseRef.current = toggleControlCollapse;
  const onToggleCollapse = useCallback((path: ActionPath) => {
    toggleCollapseRef.current(path);
  }, []);

  const toggleDisclosureRef = useRef<(rowKey: string, path: ActionPath) => void>(
    () => {},
  );
  toggleDisclosureRef.current = (rowKey, path) => {
    if (disclosureKey === rowKey) {
      closeDisclosure();
    } else {
      forceOpenDisclosure(rowKey, path);
    }
  };
  const onToggleDisclosure = useCallback(
    (rowKey: string, path: ActionPath) => {
      toggleDisclosureRef.current(rowKey, path);
    },
    [],
  );

  const onNoteChange = useCallback(
    (path: ActionPath, action: MacroAction, note: string) => {
      onChangeAction?.(path, { ...action, note: note || undefined });
    },
    [onChangeAction],
  );

  const dragHandleRef = useRef(onHandlePointerDown);
  dragHandleRef.current = onHandlePointerDown;
  const onDragHandlePointerDownStable = useCallback(
    (flatIndex: number, e: ReactPointerEvent) => {
      dragHandleRef.current(flatIndex, e);
    },
    [],
  );

  const clearSelectionIfBackground = (target: EventTarget | null) => {
    if (suppressClickRef.current || marqueeGuardRef.current) return;
    if (!onClearSelection || !selectedPath) return;
    const el = target instanceof HTMLElement ? target : null;
    if (!el) return;
    if (
      el.closest(
        ".action-list-item, .action-list-bulk, .action-list-empty, .caster-action-picker-root, .caster-dropdown-menu-root, .caster-menu-popover, .caster-context-menu, button, a, input, select, textarea, label, [role='button'], [role='menuitem'], [role='option']",
      )
    ) {
      return;
    }
    onClearSelection();
  };

  const actionRowCount = visibleItems.filter((i) => i.kind === "action").length;
  const windowStart = virtualizeList ? virtualRange.start : 0;
  const windowEnd = virtualizeList
    ? Math.min(visibleItems.length, virtualRange.end)
    : visibleItems.length;
  const windowedItems = virtualizeList
    ? visibleItems.slice(windowStart, windowEnd)
    : visibleItems;
  const topSpacerH = virtualizeList ? windowStart * ACTION_LIST_ROW_H : 0;
  const bottomSpacerH = virtualizeList
    ? Math.max(0, visibleItems.length - windowEnd) * ACTION_LIST_ROW_H
    : 0;

  return (
    <div
      className="action-list-shell"
      onClick={(e) => clearSelectionIfBackground(e.target)}
      onContextMenu={
        !readOnly && !locked
          ? (e) => {
              const t = e.target as HTMLElement;
              if (t.closest(".action-list-item")) return;
              e.preventDefault();
              emptyCtx.openFromEvent(e);
            }
          : undefined
      }
    >
      <div className="sr-only" role="status" aria-live="polite">
        {announce}
      </div>
      {marqueeBox
        ? createPortal(
            <div
              className="action-list-marquee"
              aria-hidden
              style={{
                left: marqueeBox.left,
                top: marqueeBox.top,
                width: marqueeBox.width,
                height: marqueeBox.height,
              }}
            />,
            document.body,
          )
        : null}
      {(() => {
        if (!disclosureKey || !onChangeAction || !detailCardPos) return null;
        const path = parsePathKey(disclosureKey);
        if (!path) return null;
        const action = getAtPath(actions, path);
        if (!action) return null;
        const portalParent =
          listRef.current?.closest(".caster-root") ?? document.body;
        const gap = 6;
        return createPortal(
          <ActionDetailCard
            action={action}
            open={disclosureOpen}
            disabled={locked || readOnly}
            onChange={(next) => onChangeAction(path, next)}
            breakpointWhen={breakpointWhen?.[action.id]}
            onBreakpointWhenChange={
              onBreakpointWhen
                ? (next) => onBreakpointWhen(action.id, next)
                : undefined
            }
            actionOnError={actionOnError?.[action.id]}
            onActionOnErrorChange={
              onActionOnError
                ? (next) => onActionOnError(action.id, next)
                : undefined
            }
            actionRetryDelayMs={actionRetryDelayMs?.[action.id]}
            onActionRetryDelayChange={
              onActionRetryDelay
                ? (next) => onActionRetryDelay(action.id, next)
                : undefined
            }
            actionOnErrorGoto={actionOnErrorGoto?.[action.id]}
            onActionOnErrorGotoChange={
              onActionOnErrorGoto
                ? (next) => onActionOnErrorGoto(action.id, next)
                : undefined
            }
            actionMaxRetries={actionMaxRetries?.[action.id]}
            onActionMaxRetriesChange={
              onActionMaxRetries
                ? (next) => onActionMaxRetries(action.id, next)
                : undefined
            }
            onApply={commitDisclosure}
            onReset={resetDisclosure}
            onCancel={cancelDisclosure}
            pinned={detailCardPinned}
            onPinnedChange={setDetailCardPinned}
            style={{
              position: "fixed",
              left: detailCardPos.left,
              width: detailCardPos.width,
              maxHeight: detailCardPos.maxHeight,
              zIndex: 12100,
              ...(detailCardPos.placeAbove
                ? {
                    top: "auto",
                    bottom:
                      window.innerHeight - detailCardPos.anchorTop + gap,
                  }
                : { top: detailCardPos.anchorBottom + gap, bottom: "auto" }),
            }}
          />,
          portalParent,
        );
      })()}
      <ul
        ref={listRef}
        role="grid"
        aria-rowcount={actionRowCount}
        aria-label={t("macros.menu.list.headCommand")}
        tabIndex={0}
        className={[
          "action-list",
          "action-list-dense",
          "action-list--listview",
          visibleColumns && !visibleColumns.includes("index")
            ? "hide-col-index"
            : "",
          visibleColumns && !visibleColumns.includes("command")
            ? "hide-col-command"
            : "",
          visibleColumns && !visibleColumns.includes("value")
            ? "hide-col-value"
            : "",
          visibleColumns && !visibleColumns.includes("code")
            ? "hide-col-code"
            : "",
          visibleColumns && !visibleColumns.includes("comment")
            ? "hide-col-comment"
            : "",
          dragFrom != null ? "is-dragging" : "",
          marqueeBox ? "is-marquee" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onPointerDown={onListMarqueePointerDown}
        onKeyDown={(e) => {
          if (isEditableTarget(e.target)) return;
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          const actionRows = visibleItems.filter(
            (i): i is Extract<typeof i, { kind: "action" }> =>
              i.kind === "action",
          );
          if (actionRows.length === 0) return;
          e.preventDefault();
          const curKey = selectedPath ? pathKey(selectedPath) : null;
          let idx = actionRows.findIndex((r) => pathKey(r.row.path) === curKey);
          if (e.key === "ArrowDown") {
            idx = idx < 0 ? 0 : Math.min(actionRows.length - 1, idx + 1);
          } else {
            idx = idx < 0 ? actionRows.length - 1 : Math.max(0, idx - 1);
          }
          const next = actionRows[idx];
          if (next) onSelect(next.row.path);
        }}
        onContextMenu={
          !readOnly && !locked
            ? (e) => {
                const t = e.target as HTMLElement;
                if (t.closest(".action-list-item")) return;
                e.preventDefault();
                emptyCtx.openFromEvent(e);
              }
            : undefined
        }
      >
        <li className="action-list-head" role="row" aria-hidden>
          <span className="act-col-head act-col-head--idx">
            {t("macros.menu.list.headIndex")}
          </span>
          <span className="act-col-head act-col-head--command">
            {t("macros.menu.list.headCommand")}
          </span>
          <span className="act-col-head act-col-head--value">
            {t("macros.menu.list.headValue")}
          </span>
          <span className="act-col-head act-col-head--code">
            {t("macros.menu.list.headCode")}
          </span>
          <span className="act-col-head act-col-head--comment">
            {t("macros.menu.list.headComment")}
          </span>
          <span className="act-col-head act-col-head--ops" />
        </li>
        {topSpacerH > 0 ? (
          <li
            className="action-list-virtual-spacer"
            aria-hidden
            style={{ height: topSpacerH }}
          />
        ) : null}
        {windowedItems.map((item) => {
          if (item.kind === "branch-slot") {
            const branchClass =
              item.branch === "else" ? "branch-else" : "branch-then";
            const label = branchLabel(item.branch, t);
            const addAria = t("macros.params.addToBranchNamed", {
              branch: label,
            });
            return (
              <MemoBranchSlot
                key={item.key}
                item={item}
                branchClass={branchClass}
                label={label}
                addAria={addAria}
                locked={Boolean(locked)}
                readOnly={Boolean(readOnly)}
                disabled={Boolean(disabled)}
                t={t}
                onOpenBranchCtx={onOpenBranchCtx}
                onAddToBranch={onAddToBranch}
              />
            );
          }

          const { row, flatIndex } = item;
          const isControlFlow =
            row.action.type === "control.if" ||
            row.action.type === "control.while" ||
            row.action.type === "meta.group";
          const controlCollapsed =
            isControlFlow && collapsedControls.has(pathKey(row.path));
          const siblings = siblingList(actions, row.path);
          const siblingIdx = row.path[row.path.length - 1]!;
          const dragEnd = dragGestureEndIndex(siblings, siblingIdx);
          const inDragPath = (() => {
            for (let s = 0; s < siblingIdx; s++) {
              const end = dragGestureEndIndex(siblings, s);
              if (end != null && siblingIdx <= end) return true;
            }
            return dragEnd != null;
          })();

          const tone = actionTone(row.action.type);
          const typeLabel = actionTitleInList(siblings, siblingIdx, t);
          const rowKey = pathKey(row.path);
          const valueLabel = actionListValueLabel(row.action, t);
          const rowIssues = issuesByPath.get(rowKey) ?? issuesForPath(issues, rowKey);
          const rowErrors = rowIssues.filter((i) => i.severity === "error");
          const canDisclose = actionHasDisclosure(row.action.type);
          const inlineEdit = actionHasInlineEdit(row.action.type);
          const propsMounted = disclosureKey === rowKey;
          const propsExpanded = propsMounted && disclosureOpen;
          const noteValue = row.action.note ?? "";
          const canEdit = Boolean(onChangeAction) && !locked && !readOnly;

          return (
            <ActionRow
              key={rowKey}
              row={row}
              flatIndex={flatIndex}
              selected={pathsEqual(selectedPath, row.path) || multiKeys.has(rowKey)}
              active={pathsEqual(activePath, row.path)}
              controlCollapsed={Boolean(controlCollapsed)}
              propsMounted={propsMounted}
              propsExpanded={propsExpanded}
              isControlFlow={isControlFlow}
              canDisclose={canDisclose}
              inlineEdit={inlineEdit}
              canEdit={canEdit}
              tone={tone}
              typeLabel={typeLabel}
              valueLabel={valueLabel}
              noteValue={noteValue}
              siblingIdx={siblingIdx}
              locked={Boolean(locked)}
              readOnly={Boolean(readOnly)}
              disabled={Boolean(disabled)}
              isDragSource={dragFromId != null && dragFromId === row.action.id}
              inDragPath={inDragPath}
              isPulsing={pulsePathKey === rowKey}
              hasError={rowErrors.length > 0}
              t={t}
              suppressClickRef={suppressClickRef}
              marqueeGuardRef={marqueeGuardRef}
              onSelectRow={onSelectRow}
              onOpenRowCtx={onOpenRowCtx}
              onToggleCollapse={onToggleCollapse}
              onToggleDisclosure={onToggleDisclosure}
              onNoteChange={onNoteChange}
              onActionChange={(path, next) => onChangeAction?.(path, next)}
              onDragHandlePointerDown={onDragHandlePointerDownStable}
              onAddToBranch={onAddToBranch}
            />
          );
        })}
        {bottomSpacerH > 0 ? (
          <li
            className="action-list-virtual-spacer"
            aria-hidden
            style={{ height: bottomSpacerH }}
          />
        ) : null}
        {rows.length === 0 ? (
          <li className="action-list-empty">
            <div className="caster-motion-empty action-list-empty-state">
              {!readOnly ? (
                <div className="action-list-empty-panel">
                  {onApplyTemplate ? (
                    <div className="action-list-empty-cols">
                      <div className="action-list-empty-section">
                        <p className="action-list-empty-section-label">
                          {t("macros.empty.clickerCol")}
                        </p>
                        <div className="action-list-empty-col-list">
                          {EMPTY_CLICKER_TEMPLATE_IDS.map((tid) => {
                            const Icon =
                              tid === "autoclicker"
                                ? Zap
                                : tid === "point-sequence"
                                  ? Crosshair
                                  : tid === "fixed-click"
                                    ? Target
                                    : tid === "circle-click"
                                      ? CircleDot
                                      : Repeat;
                            return (
                              <button
                                key={tid}
                                type="button"
                                className="caster-menu-item caster-menu-item--rich action-list-empty-card"
                                disabled={locked}
                                onClick={() => onApplyTemplate(tid)}
                              >
                                <span
                                  className="caster-menu-item-icon"
                                  aria-hidden
                                >
                                  <Icon size={14} />
                                </span>
                                <span className="caster-menu-item-text">
                                  <span className="caster-menu-item-label">
                                    {t(templateLabelKey(tid))}
                                  </span>
                                  <span className="caster-menu-item-desc">
                                    {t(templateHintKey(tid))}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="action-list-empty-section">
                        <p className="action-list-empty-section-label">
                          {t("macros.empty.macroCol")}
                        </p>
                        <div className="action-list-empty-col-list">
                          {EMPTY_MACRO_TEMPLATE_IDS.map(
                            (tid: MacroTemplateId) => {
                              const Icon =
                                tid === "paste-clipboard"
                                  ? ClipboardPaste
                                  : tid === "key-repeat"
                                    ? Keyboard
                                    : tid === "autofill"
                                      ? Type
                                      : tid === "window-focus"
                                        ? AppWindow
                                        : GitBranch;
                              return (
                                <button
                                  key={tid}
                                  type="button"
                                  className="caster-menu-item caster-menu-item--rich action-list-empty-card"
                                  disabled={locked}
                                  onClick={() => onApplyTemplate(tid)}
                                >
                                  <span
                                    className="caster-menu-item-icon"
                                    aria-hidden
                                  >
                                    <Icon size={14} />
                                  </span>
                                  <span className="caster-menu-item-text">
                                    <span className="caster-menu-item-label">
                                      {t(templateLabelKey(tid))}
                                    </span>
                                    <span className="caster-menu-item-desc">
                                      {t(templateHintKey(tid))}
                                    </span>
                                  </span>
                                </button>
                              );
                            },
                          )}
                        </div>
                      </div>
                    </div>
                  ) : null}
                  <div className="action-list-empty-footer">
                    {addMenuItems ? (
                      <ActionPickerMenu
                        label={t("macros.empty.noStepsCta")}
                        disabled={locked}
                        items={addMenuItems}
                        triggerClassName="caster-btn caster-btn-primary"
                        triggerContent={
                          <>
                            <Plus size={14} aria-hidden />
                            {t("macros.empty.noStepsCta")}
                          </>
                        }
                      />
                    ) : onEmptyAdd ? (
                      <button
                        type="button"
                        className="caster-btn caster-btn-primary"
                        disabled={locked}
                        onClick={onEmptyAdd}
                      >
                        <Plus size={14} aria-hidden />
                        {t("macros.empty.noStepsCta")}
                      </button>
                    ) : null}
                    {onStartRecord ? (
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        disabled={locked}
                        onClick={onStartRecord}
                      >
                        <CircleDot size={14} aria-hidden />
                        {t("macros.menu.empty.record")}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </li>
        ) : null}
      </ul>

      <ContextMenu
        open={rowCtx.open}
        x={rowCtx.x}
        y={rowCtx.y}
        items={ctxRowItems}
        onClose={rowCtx.close}
        onSelect={(id) => {
          findMenuItem(ctxRowItems, id)?.onSelect?.();
        }}
        ariaLabel={t("macros.menu.list.ctxAria")}
      />

      <ContextMenu
        open={emptyCtx.open}
        x={emptyCtx.x}
        y={emptyCtx.y}
        items={emptyMenuItems}
        onClose={emptyCtx.close}
        onSelect={(id) => {
          findMenuItem(emptyMenuItems, id)?.onSelect?.();
        }}
        ariaLabel={t("macros.menu.list.emptyCtxAria")}
      />

      <ContextMenu
        open={branchCtx.open}
        x={branchCtx.x}
        y={branchCtx.y}
        items={branchCtxItems}
        onClose={branchCtx.close}
        onSelect={(id) => {
          findMenuItem(branchCtxItems, id)?.onSelect?.();
        }}
        ariaLabel={t("macros.menu.list.branchCtxAria")}
      />

      {ghost && typeof document !== "undefined"
        ? createPortal(
            <div
              className="action-list-drag-layer"
              style={{
                position:
                  getActionListDragClipHost(listRef.current) != null
                    ? "absolute"
                    : "fixed",
                inset: 0,
                zIndex: 40,
                pointerEvents: "none",
                overflow: "hidden",
              }}
              aria-hidden
            >
              <div
                ref={dropLineElRef}
                className="action-list-drag-drop-line"
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: 0,
                  transform: "translateY(-50%)",
                  visibility: "hidden",
                }}
              />
              <div
                ref={dropPillElRef}
                className="action-list-drag-drop-pill"
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  transform: "translate(-100%, -50%)",
                  visibility: "hidden",
                }}
              >
                <ArrowLeft size={11} aria-hidden />
                <span ref={dropPillTextRef} />
              </div>
              <div
                ref={(node) => {
                  ghostElRef.current = node;
                  if (node) {
                    placeGhost(ghostPosRef.current.x, ghostPosRef.current.y);
                  }
                }}
                className="action-list-drag-ghost"
                data-tone={ghost.tone}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  zIndex: 2,
                  background: "#1b1b1e",
                  visibility: "hidden",
                  transform: "translate3d(0, 0, 0)",
                }}
              >
                <span className="act-drag-dots" aria-hidden>
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </span>
                <span className="idx">{ghost.indexLabel}</span>
                <span className="act-type-cell">
                  <span className="act-icon" aria-hidden>
                    <ActionTypeIcon type={ghost.actionType} />
                  </span>
                  <span className="act-type">{ghost.typeLabel}</span>
                </span>
                <span className="act-primary">
                  {ghost.primary || ghost.title}
                </span>
              </div>
            </div>,
            getActionListDragClipHost(listRef.current) ?? document.body,
          )
        : null}
    </div>
  );
}
