import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CircleDot,
  ClipboardPaste,
  Clock,
  Copy,
  GitBranch,
  LayoutTemplate,
  Keyboard,
  ListPlus,
  MoreHorizontal,
  MousePointer2,
  MousePointerClick,
  ChevronDown,
  Play,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
  Variable,
  Workflow,
  Wrench,
  X,
} from "lucide-react";
import { confirmAction } from "../ui";
import {
  ActionPickerMenu,
  ContextMenu,
  InspectorChromeProvider,
  Tooltip,
  findMenuItem,
  useContextMenuState,
  usePrefersReducedMotion,
  type ActionPickerEntry,
  type MenuItemDef,
} from "../ui/shell";
import { useT, type TFunction } from "../i18n";
import { buildActionAddMenu } from "./actionFactory";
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
  actionDetail,
  actionHasDisclosure,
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
import { ActionParamCells } from "./ActionParamCells";
import { ActionProps } from "./ActionProps";
import { ControlFlowAdvancedProps } from "./ControlFlowAdvancedProps";
import {
  pathHasPrefix,
  parsePathKey,
  remapCollapsedAfterReorder,
} from "./collapseRemap";

function ActionToneIcon({
  tone,
}: {
  tone: string;
}) {
  const size = 14;
  switch (tone) {
    case "mouse":
      return <MousePointerClick size={size} aria-hidden />;
    case "wait":
      return <Clock size={size} aria-hidden />;
    case "key":
      return <Keyboard size={size} aria-hidden />;
    case "logic":
      return <GitBranch size={size} aria-hidden />;
    case "data":
      return <Variable size={size} aria-hidden />;
    case "system":
      return <Workflow size={size} aria-hidden />;
    case "run":
      return <Play size={size} aria-hidden />;
    default:
      return <CircleDot size={size} aria-hidden />;
  }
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
  addMenuOpen?: boolean;
  onAddMenuOpenChange?: (open: boolean) => void;
  /** Authoring validation issues keyed by path. */
  issues?: ActionIssue[];
  onFixIssue?: (
    issue: ActionIssue,
    fix?: import("./validateMacroActions").ActionIssueFix,
  ) => void;
  /** Briefly pulse this path after a quick-fix. */
  pulsePathKey?: string | null;
};

const DRAG_THRESHOLD_PX = 6;
const EDGE_HYSTERESIS_PX = 12;
const FLIP_MS = 200;
/** Extra hit area past the last row so dropping at end is easy. */
const LIST_END_SLACK_PX = 64;
/** On the last row, "after" starts earlier (top 28% = before, rest = after). */
const LAST_ROW_AFTER_RATIO = 0.28;
const AUTO_SCROLL_EDGE_PX = 48;
const AUTO_SCROLL_MAX_PX = 18;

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
  indexLabel: string;
  offsetX: number;
  offsetY: number;
};

/** Drop line + pill painted in the same top layer as the ghost (viewport coords). */
type DropPaint = {
  left: number;
  width: number;
  y: number;
  slotN: number;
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
    } else if (row.action.type === "control.while") {
      const bodyLen = row.action.body?.length ?? 0;
      const firstBody =
        bodyLen > 0 ? findFirstUnderPrefix(rows, [...row.path, 0]) : -1;
      if (firstBody >= 0) {
        pushBefore(firstBody, makeSlot(row.path, "body", depth, bodyLen));
      } else {
        pushAfter(i, makeSlot(row.path, "body", depth, 0));
      }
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
    dropRow.action.type === "control.while";

  // Explicit branch target (empty slot) or drop-after on if/while → nest.
  if (isControl && (drop.intoBranch != null || drop.edge === "after")) {
    const branch: BranchKey =
      drop.intoBranch ??
      (dropRow.action.type === "control.while" ? "body" : "then");
    if (dropRow.action.type === "control.while" && branch === "else") {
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

/** Closest action row by Y when the pointer sits in a gap / margin (anti-flicker). */
function nearestActionRowAtY(
  listEl: HTMLElement,
  y: number,
): HTMLElement | null {
  const nodes = listEl.querySelectorAll<HTMLElement>(
    ".action-list-item[data-list-index]",
  );
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const node of nodes) {
    const rect = node.getBoundingClientRect();
    const mid = rect.top + rect.height / 2;
    const dist =
      y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    const score = dist === 0 ? Math.abs(y - mid) * 0.01 : dist;
    if (score < bestDist) {
      bestDist = score;
      best = node;
    }
  }
  return best;
}

function hitTestListDrop(
  x: number,
  y: number,
  fromIndex: number,
  rows: FlatRow[],
  prev: DropEdge | null,
  listEl: HTMLElement | null,
): DropEdge | null {
  if (rows.length === 0) return null;
  const lastIndex = rows.length - 1;
  const fromPath = rows[fromIndex]?.path;
  if (!fromPath) return null;

  const el = document.elementFromPoint(x, y);

  // Empty branch slot (+ then/else/body) → nest into that branch.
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

  let row =
    el instanceof Element
      ? (el.closest(".action-list-item[data-list-index]") as HTMLElement | null)
      : null;

  // Gaps / margins / list padding: resolve nearest row instead of clearing
  // the drop target (that was the main DnD flicker between actions).
  if (!row && listEl) {
    const listRect = listEl.getBoundingClientRect();
    const inListX =
      x >= listRect.left - 8 && x <= listRect.right + 8;
    const inListY =
      y >= listRect.top - LIST_END_SLACK_PX &&
      y <= listRect.bottom + LIST_END_SLACK_PX;
    if (inListX && inListY) {
      row = nearestActionRowAtY(listEl, y);
    }
  }

  if (!row) {
    // Sticky: keep last slot while briefly leaving the list.
    return prev && prev.intoBranch == null ? prev : null;
  }

  if (!(row instanceof HTMLElement)) return null;
  const raw = row.getAttribute("data-list-index");
  if (raw == null) return null;
  let index = Number(raw);
  if (!Number.isFinite(index) || index < 0 || index >= rows.length) return null;

  // Over the drag source: aim at the nearest neighbor gap, keep prev if none.
  if (index === fromIndex) {
    if (prev && prev.intoBranch == null) return prev;
    const rect = row.getBoundingClientRect();
    if (y < rect.top + rect.height / 2 && index > 0) {
      index = index - 1;
    } else if (index < lastIndex) {
      index = index + 1;
    } else if (index > 0) {
      index = index - 1;
    } else {
      return null;
    }
  }

  const hitPath = rows[index]?.path;
  if (!hitPath) return null;
  if (isAncestorPath(fromPath, hitPath)) return null;

  const targetRow =
    row.getAttribute("data-list-index") === String(index)
      ? row
      : (listEl?.querySelector(
          `.action-list-item[data-list-index="${index}"]`,
        ) as HTMLElement | null);
  if (!targetRow) return prev && prev.intoBranch == null ? prev : null;
  const rect = targetRow.getBoundingClientRect();

  const isLast = index === lastIndex;
  const splitY = isLast
    ? rect.top + rect.height * LAST_ROW_AFTER_RATIO
    : rect.top + rect.height / 2;

  // One insertion slot between two rows: fold "before i" → "after i-1"
  // so we never show two different drop targets for the same gap.
  const preferBefore = y < splitY;
  let edge: "before" | "after" = preferBefore ? "before" : "after";
  let targetIndex = index;

  if (edge === "before" && index > 0) {
    targetIndex = index - 1;
    edge = "after";
  }

  // Hysteresis: stick to previous slot near the midpoint / shared gap.
  if (prev && prev.intoBranch == null && Math.abs(y - splitY) < EDGE_HYSTERESIS_PX) {
    const sameSlot =
      (prev.index === targetIndex && prev.edge === edge) ||
      (preferBefore &&
        index > 0 &&
        prev.edge === "after" &&
        prev.index === index - 1) ||
      (!preferBefore && prev.edge === "after" && prev.index === index);
    if (sameSlot) {
      return { index: prev.index, edge: prev.edge };
    }
  }

  if (targetIndex === fromIndex) {
    return prev && prev.intoBranch == null ? prev : null;
  }
  return { index: targetIndex, edge };
}

function autoScrollNearEdges(list: HTMLElement | null, clientY: number) {
  if (!list) return;
  const rect = list.getBoundingClientRect();
  if (clientY < rect.top + AUTO_SCROLL_EDGE_PX) {
    const t = 1 - (clientY - rect.top) / AUTO_SCROLL_EDGE_PX;
    list.scrollTop -= Math.ceil(AUTO_SCROLL_MAX_PX * Math.min(1, Math.max(0, t)));
  } else if (clientY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
    const t = 1 - (rect.bottom - clientY) / AUTO_SCROLL_EDGE_PX;
    list.scrollTop += Math.ceil(AUTO_SCROLL_MAX_PX * Math.min(1, Math.max(0, t)));
  }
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
  onDuplicateMany,
  onMove,
  onMoveMany,
  onRunFrom,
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
  addMenuOpen,
  onAddMenuOpenChange,
  issues = [],
  onFixIssue,
  pulsePathKey = null,
}: Props) {
  const t = useT();
  const [announce, setAnnounce] = useState("");
  const rows: FlatRow[] = flattenTree(actions);
  const issuesByPath = useMemo(() => {
    const map = new Map<string, ActionIssue[]>();
    for (const issue of issues) {
      const list = map.get(issue.pathKey) ?? [];
      list.push(issue);
      map.set(issue.pathKey, list);
    }
    return map;
  }, [issues]);
  const displayItems = useMemo(() => {
    const items = buildDisplayItems(actions, rows);
    const needle = filterQuery.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => {
      if (item.kind !== "action") return true;
      const a = item.row.action;
      const hay = [a.type, a.note ?? "", actionDetail(a, t), actionTitle(a.type, t)]
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
  }, [actions, rows, filterQuery, t]);
  const locked = disabled || readOnly;
  const reducedMotion = usePrefersReducedMotion();
  /** Mounted advanced panel (may be closing for exit animation). */
  const [disclosureKey, setDisclosureKey] = useState<string | null>(null);
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const disclosureCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const disclosureSnapshotRef = useRef<MacroAction | null>(null);
  const disclosurePathRef = useRef<ActionPath | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropEdge, setDropEdge] = useState<DropEdge | null>(null);
  const [ghost, setGhost] = useState<DragGhost | null>(null);
  const [dropPaint, setDropPaint] = useState<DropPaint | null>(null);
  const ghostElRef = useRef<HTMLDivElement | null>(null);
  const dropLineElRef = useRef<HTMLDivElement | null>(null);
  const dropPillElRef = useRef<HTMLDivElement | null>(null);
  const ghostPosRef = useRef({ x: 0, y: 0, offsetX: 48, offsetY: 14 });
  const dropPaintRef = useRef<DropPaint | null>(null);

  function placeGhost(clientX: number, clientY: number) {
    const pos = ghostPosRef.current;
    pos.x = clientX;
    pos.y = clientY;
    const el = ghostElRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${clientX - pos.offsetX}px, ${clientY - pos.offsetY}px, 0)`;
  }

  function measureDropPaint(hit: DropEdge | null): DropPaint | null {
    if (!hit) return null;
    const list = listRef.current;
    if (!list) return null;
    const rowEl = list.querySelector(
      `.action-list-item[data-list-index="${hit.index}"]`,
    ) as HTMLElement | null;
    if (!rowEl) return null;
    const row = rowsRef.current[hit.index];
    if (!row) return null;
    const siblingIdx = row.path[row.path.length - 1]!;
    const slotN =
      hit.edge === "before" ? siblingIdx + 1 : siblingIdx + 2;
    const listRect = list.getBoundingClientRect();
    const rowRect = rowEl.getBoundingClientRect();
    const y = hit.edge === "before" ? rowRect.top : rowRect.bottom;
    return {
      left: Math.round(listRect.left + 10),
      width: Math.round(Math.max(40, listRect.width - 20)),
      y: Math.round(y),
      slotN,
    };
  }

  function applyDropPaintDom(paint: DropPaint | null) {
    const line = dropLineElRef.current;
    const pill = dropPillElRef.current;
    if (!line || !pill) return;
    if (!paint) {
      line.style.visibility = "hidden";
      pill.style.visibility = "hidden";
      return;
    }
    line.style.visibility = "visible";
    pill.style.visibility = "visible";
    line.style.left = `${paint.left}px`;
    line.style.top = `${paint.y}px`;
    line.style.width = `${paint.width}px`;
    pill.style.left = `${paint.left + paint.width}px`;
    pill.style.top = `${paint.y}px`;
  }

  function syncDropPaint(hit: DropEdge | null) {
    const next = measureDropPaint(hit);
    const prev = dropPaintRef.current;
    const geomSame =
      (prev == null && next == null) ||
      (prev != null &&
        next != null &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.y === next.y);
    const slotSame = prev?.slotN === next?.slotN;
    const presenceSame = (prev == null) === (next == null);
    if (geomSame && slotSame && presenceSame) return;
    dropPaintRef.current = next;
    // Geometry via DOM (no remount flicker); React only when slot label / presence changes.
    if (!geomSame || !presenceSame) applyDropPaintDom(next);
    if (!slotSame || !presenceSame) setDropPaint(next);
  }
  const [clipboardTick, setClipboardTick] = useState(0);
  const [multiKeys, setMultiKeys] = useState<Set<string>>(() => new Set());
  const [collapsedControls, setCollapsedControls] = useState<Set<string>>(
    () => new Set(),
  );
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
  const dropEdgeRef = useRef<DropEdge | null>(null);
  const rowsRef = useRef(rows);
  const listRef = useRef<HTMLUListElement>(null);
  const suppressClickRef = useRef(false);
  const onReorderRef = useRef(onReorder);
  const onRemoveRef = useRef(onRemove);
  const onPasteAfterRef = useRef(onPasteAfter);
  const pendingFlipRef = useRef<Map<string, DOMRect> | null>(null);
  rowsRef.current = rows;
  onReorderRef.current = onReorder;
  onRemoveRef.current = onRemove;
  onPasteAfterRef.current = onPasteAfter;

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
    return () => {
      if (disclosureCloseTimer.current) {
        clearTimeout(disclosureCloseTimer.current);
      }
    };
  }, []);

  // Mount closed, then open on next paint so CSS max-height/opacity can animate.
  useLayoutEffect(() => {
    if (!disclosureKey || disclosureOpen || reducedMotion) {
      if (disclosureKey && reducedMotion && !disclosureOpen) {
        setDisclosureOpen(true);
      }
      return;
    }
    const id = window.requestAnimationFrame(() => setDisclosureOpen(true));
    return () => window.cancelAnimationFrame(id);
  }, [disclosureKey, disclosureOpen, reducedMotion]);

  useEffect(() => {
    if (!disclosureKey || !disclosureOpen) return;
    const id = window.setTimeout(() => {
      const panel = listRef.current?.querySelector(
        `.action-list-inline-props[data-props-path="${CSS.escape(disclosureKey)}"]`,
      );
      if (!(panel instanceof HTMLElement)) return;
      panel.scrollIntoView({
        block: "nearest",
        behavior: reducedMotion ? "auto" : "smooth",
      });
    }, reducedMotion ? 0 : 40);
    return () => window.clearTimeout(id);
  }, [disclosureKey, disclosureOpen, reducedMotion]);

  function closeDisclosure() {
    if (!disclosureKey) return;
    if (disclosureCloseTimer.current) {
      clearTimeout(disclosureCloseTimer.current);
      disclosureCloseTimer.current = null;
    }
    setDisclosureOpen(false);
    if (reducedMotion) {
      setDisclosureKey(null);
      return;
    }
    disclosureCloseTimer.current = setTimeout(() => {
      setDisclosureKey(null);
      disclosureCloseTimer.current = null;
    }, 230);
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

  function forceOpenDisclosure(key: string, path: ActionPath) {
    if (disclosureCloseTimer.current) {
      clearTimeout(disclosureCloseTimer.current);
      disclosureCloseTimer.current = null;
    }
    const action = getAtPath(actions, path);
    if (action) {
      disclosureSnapshotRef.current = structuredClone(action);
      disclosurePathRef.current = path;
    } else {
      disclosureSnapshotRef.current = null;
      disclosurePathRef.current = null;
    }
    if (disclosureKey === key && disclosureOpen) return;
    setDisclosureOpen(false);
    setDisclosureKey(key);
  }

  useEffect(() => {
    if (!selectedPath) {
      setMultiKeys(new Set());
      multiAnchorRef.current = null;
      return;
    }
    const key = pathKey(selectedPath);
    setMultiKeys((prev) => {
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
    if (suppressClickRef.current) {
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
    const action = getAtPath(actions, path);
    if (action && actionHasDisclosure(action.type)) {
      forceOpenDisclosure(key, path);
    } else {
      disclosureSnapshotRef.current = null;
      disclosurePathRef.current = null;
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
      ctxActionEarly?.type === "control.while";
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
      ctxAction?.type === "control.if" || ctxAction?.type === "control.while";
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
          ctxAction.type === "control.while"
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
        presetSub.push(
          {
            id: "tpl-repeat-click",
            label: t("macros.menu.empty.templateRepeatClick"),
            icon: <MousePointer2 size={14} />,
            onSelect: () => onApplyTemplate("repeat-click"),
          },
          {
            id: "tpl-paste",
            label: t("macros.menu.empty.templatePaste"),
            icon: <ClipboardPaste size={14} />,
            onSelect: () => onApplyTemplate("paste-clipboard"),
          },
          {
            id: "tpl-pixel",
            label: t("macros.menu.empty.templatePixelLoop"),
            icon: <CircleDot size={14} />,
            onSelect: () => onApplyTemplate("pixel-loop"),
          },
        );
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
      if (!onOpenAddMenu && !onAddMenuOpenChange) return;
      e.preventDefault();
      onOpenAddMenu?.();
      onAddMenuOpenChange?.(true);
    }
    window.addEventListener("keydown", onAddHotkey);
    return () => window.removeEventListener("keydown", onAddHotkey);
  }, [locked, onAddMenuOpenChange, onOpenAddMenu, readOnly]);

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
    if (locked || multiKeys.size < 1) return;
    function onKey(e: KeyboardEvent) {
      if (isEditableTarget(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const primary =
        selectedPath ??
        rows.find((r) => multiKeys.has(pathKey(r.path)))?.path ??
        null;
      if (!primary) return;

      if (e.key === "Escape" && disclosureKey) {
        e.preventDefault();
        cancelDisclosure();
        return;
      }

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
          action?.type === "control.while"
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

  function clearDrag() {
    sessionRef.current = null;
    dropEdgeRef.current = null;
    ghostElRef.current = null;
    dropLineElRef.current = null;
    dropPillElRef.current = null;
    dropPaintRef.current = null;
    setDragFrom(null);
    setDropEdge(null);
    setGhost(null);
    setDropPaint(null);
    document.body.classList.remove("action-list-is-dragging");
  }

  useLayoutEffect(() => {
    if (!ghost) return;
    applyDropPaintDom(dropPaintRef.current);
  }, [ghost, dropPaint]);

  function appReduceMotion(): boolean {
    const root = document.querySelector(".caster-root");
    return root?.getAttribute("data-reduce-motion") === "true";
  }

  /** FLIP by stable action id (path keys change on reorder). */
  function captureRowRects(): Map<string, DOMRect> {
    const map = new Map<string, DOMRect>();
    const list = listRef.current;
    if (!list) return map;
    for (const el of list.querySelectorAll<HTMLElement>(
      ".action-list-item[data-action-id]",
    )) {
      const id = el.getAttribute("data-action-id");
      if (id) map.set(id, el.getBoundingClientRect());
    }
    return map;
  }

  useLayoutEffect(() => {
    const before = pendingFlipRef.current;
    if (!before || appReduceMotion()) {
      pendingFlipRef.current = null;
      return;
    }
    pendingFlipRef.current = null;
    const list = listRef.current;
    if (!list) return;
    for (const el of list.querySelectorAll<HTMLElement>(
      ".action-list-item[data-action-id]",
    )) {
      const id = el.getAttribute("data-action-id");
      if (!id) continue;
      const prev = before.get(id);
      if (!prev) continue;
      const next = el.getBoundingClientRect();
      const dy = prev.top - next.top;
      if (Math.abs(dy) < 0.5) continue;
      el.animate(
        [
          { transform: `translateY(${dy}px)` },
          { transform: "translateY(0)" },
        ],
        {
          duration: FLIP_MS,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        },
      );
    }
  }, [actions]);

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
      handleEl.removeEventListener("pointermove", onMove);
      handleEl.removeEventListener("pointerup", onUp);
      handleEl.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    const onMove = (ev: PointerEvent) => {
      const session = sessionRef.current;
      if (!session || ev.pointerId !== session.pointerId) return;
      const dx = ev.clientX - session.startX;
      const dy = ev.clientY - session.startY;
      if (!session.active) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        session.active = true;
        suppressClickRef.current = true;
        setDragFrom(session.from);
        document.body.classList.add("action-list-is-dragging");
        const rowEl = listRef.current?.querySelector(
          `.action-list-item[data-list-index="${session.from}"]`,
        ) as HTMLElement | null;
        const row = rowsRef.current[session.from];
        if (rowEl && row) {
          const siblings = siblingList(actions, row.path);
          const siblingIdx = row.path[row.path.length - 1]!;
          const cols = actionColumnSummaries(row.action, t);
          // Ancrage au centre du fantôme pour qu’il ne s’aligne pas sur les
          // colonnes de la ligne (sinon le texte à droite paraît « collé »).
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
            indexLabel: padIndex(siblingIdx + 1),
            offsetX: ghostOffsetX,
            offsetY: ghostOffsetY,
          });
          requestAnimationFrame(() => placeGhost(ev.clientX, ev.clientY));
        }
      } else {
        ev.preventDefault();
        placeGhost(ev.clientX, ev.clientY);
      }
      autoScrollNearEdges(listRef.current, ev.clientY);
      const hit = hitTestListDrop(
        ev.clientX,
        ev.clientY,
        session.from,
        rowsRef.current,
        dropEdgeRef.current,
        listRef.current,
      );
      const prev = dropEdgeRef.current;
      const same =
        (prev == null && hit == null) ||
        (prev != null &&
          hit != null &&
          prev.index === hit.index &&
          prev.edge === hit.edge &&
          prev.intoBranch === hit.intoBranch);
      dropEdgeRef.current = hit;
      if (!same) setDropEdge(hit);
      // Always remeasure: list may have scrolled under a stable drop edge.
      syncDropPaint(hit);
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
        ? hitTestListDrop(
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

      // Only motion kept: FLIP slide of rows after reorder (+ ghost follow while dragging).
      if (!appReduceMotion()) pendingFlipRef.current = captureRowRects();
      setCollapsedControls((prev) =>
        remapCollapsedAfterReorder(prev, paths.fromPath, paths.toPath),
      );
      clearDrag();
      onReorderRef.current(paths.fromPath, paths.toPath);
    };

    handleEl.addEventListener("pointermove", onMove);
    handleEl.addEventListener("pointerup", onUp);
    handleEl.addEventListener("pointercancel", onUp);
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const dragFromPath =
    dragFrom != null ? (rows[dragFrom]?.path ?? null) : null;

  const clearSelectionIfBackground = (target: EventTarget | null) => {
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

  const actionRowCount = displayItems.filter((i) => i.kind === "action").length;

  const scaleSelectedDelays = () => {
    if (!onChangeAction) return;
    let n = 0;
    for (const row of rows) {
      if (!multiKeys.has(pathKey(row.path))) continue;
      if (row.action.type !== "delay") continue;
      onChangeAction(row.path, {
        ...row.action,
        ms: Math.max(0, Math.round(row.action.ms * 2)),
      });
      n += 1;
    }
    if (n > 0) setAnnounce(t("macros.bulk.scaleDelays"));
  };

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
      <ul
        ref={listRef}
        role="grid"
        aria-rowcount={actionRowCount}
        aria-label={t("macros.menu.list.headAction")}
        tabIndex={0}
        className={[
          "action-list",
          "action-list-dense",
          dragFrom != null ? "is-dragging" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onKeyDown={(e) => {
          if (isEditableTarget(e.target)) return;
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          const actionRows = displayItems.filter(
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
        {rows.length > 0 ? (
          <li className="action-list-head action-list-head--inline" aria-hidden>
            <span />
            <span>{t("macros.menu.list.headIndex")}</span>
            <span className="lbl">{t("macros.menu.list.headAction")}</span>
            <span className="act-col act-col--primary">
              {t("macros.menu.list.headPrimary")}
            </span>
            <span className="act-col act-col--detail">
              {t("macros.menu.list.headDetail")}
            </span>
            <span />
          </li>
        ) : null}
        {displayItems.map((item) => {
          if (item.kind === "branch-slot") {
            if (
              collapsedControls.has(pathKey(item.parentPath)) ||
              isDescendantOfCollapsed(item.parentPath, collapsedControls)
            ) {
              return null;
            }
            const branchClass =
              item.branch === "else" ? "branch-else" : "branch-then";
            const label = branchLabel(item.branch, t);
            const addAria = t("macros.params.addToBranchNamed", {
              branch: label,
            });
            const parentFlat = rows.findIndex((r) =>
              pathsEqual(r.path, item.parentPath),
            );
            const slotDropTarget =
              dragFromPath != null &&
              parentFlat >= 0 &&
              dropEdge != null &&
              dropEdge.index === parentFlat &&
              dropEdge.edge === "after" &&
              dropEdge.intoBranch === item.branch &&
              !isAncestorPath(dragFromPath, item.parentPath);
            return (
              <li
                key={item.key}
                className={[
                  "action-list-item",
                  "action-list-branch-slot",
                  "nested",
                  branchClass,
                  slotDropTarget ? "is-drop-target" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{ ["--nest-depth" as string]: item.depth }}
                data-branch-parent={pathKey(item.parentPath)}
                data-branch-key={item.branch}
                onContextMenu={
                  !disabled
                    ? (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setCtxBranch({
                          parentPath: item.parentPath,
                          branch: item.branch,
                          count: item.count,
                        });
                        branchCtx.openFromEvent(e);
                      }
                    : undefined
                }
              >
                <span className="action-list-branch-header">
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
                          (kind) =>
                            onAddToBranch(item.parentPath, item.branch, kind),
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
          }

          const { row, flatIndex } = item;
          if (isDescendantOfCollapsed(row.path, collapsedControls)) {
            return null;
          }
          const isControlFlow =
            row.action.type === "control.if" ||
            row.action.type === "control.while";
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
          const typeLabel = actionTitle(row.action.type, t);
          const rowKey = pathKey(row.path);
          const canDisclose = actionHasDisclosure(row.action.type);
          const propsExpanded =
            disclosureKey === rowKey && disclosureOpen;
          const propsMounted = disclosureKey === rowKey;
          const rowIssues = issuesByPath.get(rowKey) ?? issuesForPath(issues, rowKey);
          const rowErrors = rowIssues.filter((i) => i.severity === "error");

          return (
              <li
                key={rowKey}
                data-action-path={rowKey}
                className={[
                  "action-list-item",
                  "action-list-item--linear",
                  "action-list-item--inline-edit",
                  "has-hover-reveal",
                  pathsEqual(selectedPath, row.path) ||
                  multiKeys.has(rowKey)
                    ? "selected"
                    : "",
                  pathsEqual(activePath, row.path) ? "active" : "",
                  row.depth > 0 ? "nested" : "",
                  row.branchLabel === "then" || row.branchLabel === "body"
                    ? "branch-then"
                    : "",
                  row.branchLabel === "else" ? "branch-else" : "",
                  isControlFlow ? "action-list-control-row" : "",
                  controlCollapsed ? "is-collapsed" : "",
                  propsMounted ? "is-props-open" : "",
                  !actionIsEnabled(row.action) ? "is-step-disabled" : "",
                  row.action.breakpoint ? "has-breakpoint" : "",
                  pulsePathKey === rowKey ? "caster-motion-pulse-once" : "",
                  rowErrors.length > 0 ? "has-error" : "",
                  dragFrom === flatIndex ? "is-drag-source" : "",
                  inDragPath ? "is-drag-gesture" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                style={{ ["--nest-depth" as string]: row.depth }}
                data-list-index={flatIndex}
                data-list-path={rowKey}
                data-action-id={row.action.id}
                data-tone={tone}
                role="row"
                aria-rowindex={flatIndex + 1}
                aria-selected={
                  pathsEqual(selectedPath, row.path) || multiKeys.has(rowKey)
                }
                onClick={(e) => {
                  if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                  }
                  const el = e.target as HTMLElement;
                  if (el.closest(".row-ops")) return;
                  if (el.closest(".action-list-inline-props")) return;
                  // Block only real controls inside the edit layer (summary
                  // clicks still select / disclose like Linear rows).
                  if (
                    el.closest(
                      ".act-params-editors input, .act-params-editors select, .act-params-editors textarea, .act-params-editors button, .act-params-editors label.action-cell-mod, .act-params-editors .action-cell-btn, .act-params-editors .caster-condition-field, .act-params-editors .caster-condition-swatch, .act-params-editors .caster-select-trigger",
                    )
                  ) {
                    return;
                  }
                  if (isControlFlow) {
                    toggleControlCollapse(row.path);
                  }
                  selectRow(row.path, e);
                }}
                onContextMenu={
                  !disabled
                    ? (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setCtxPath(row.path);
                        rowCtx.openFromEvent(e);
                      }
                    : undefined
                }
                {...(isControlFlow
                  ? {
                      "aria-expanded": !controlCollapsed,
                    }
                  : canDisclose
                    ? { "aria-expanded": propsExpanded }
                    : {})}
              >
                <div className="action-list-item-main">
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
                        : (ev) => onHandlePointerDown(flatIndex, ev)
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
                  <span className="idx">{padIndex(siblingIdx + 1)}</span>
                  <span className="lbl act-type-cell">
                    <span className="act-icon" aria-hidden>
                      <ActionToneIcon tone={tone} />
                    </span>
                    <span className="act-type">{typeLabel}</span>
                  </span>
                  {onChangeAction ? (
                    <ActionParamCells
                      action={row.action}
                      disabled={locked || readOnly}
                      summaryOnly
                      hasError={rowErrors.length > 0}
                      onChange={(next) => onChangeAction(row.path, next)}
                      onActivate={() => selectRow(row.path)}
                    />
                  ) : (
                    (() => {
                      const cols = actionColumnSummaries(row.action, t);
                      return (
                        <>
                          <div className="act-col act-col--primary">
                            <span className="act-params-summary">
                              {cols.primary}
                            </span>
                          </div>
                          <div className="act-col act-col--detail">
                            {cols.detail && cols.detail !== "delay-bar" ? (
                              <span className="act-params-summary">
                                {cols.detail}
                              </span>
                            ) : null}
                          </div>
                        </>
                      );
                    })()
                  )}
                  <div
                    className={[
                      "row-ops",
                      "hover-reveal",
                      readOnly ? "is-inert" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-hidden={readOnly ? true : undefined}
                  >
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
                        setCtxPath(row.path);
                        rowCtx.openFromEvent(e);
                      }}
                    >
                      <MoreHorizontal size={14} aria-hidden />
                    </button>
                  </div>
                  {isControlFlow ? (
                    <span
                      className="action-list-control-fold-hit"
                      aria-hidden
                    />
                  ) : null}
                </div>
                {dragFrom === flatIndex ? (
                  <div className="action-list-drag-origin" aria-hidden>
                    {t("macros.menu.list.dragOriginHint")}
                  </div>
                ) : null}
                {rowErrors.length > 0 ? (
                  <div className="action-list-row-errors">
                    {rowErrors.map((issue) => (
                      <div key={issue.id} className="action-list-row-error">
                        <AlertTriangle size={13} aria-hidden />
                        <span className="action-list-row-error-msg">
                          {t(issue.messageKey, issue.messageParams)}
                        </span>
                        {(issue.fixes?.length
                          ? issue.fixes
                          : issue.fix
                            ? [issue.fix]
                            : []
                        ).map((fix) =>
                          onFixIssue ? (
                            <button
                              key={fix.labelKey}
                              type="button"
                              className="caster-btn caster-btn-ghost action-list-row-error-fix"
                              onClick={(e) => {
                                e.stopPropagation();
                                void onFixIssue(issue, fix);
                              }}
                            >
                              <Wrench size={12} aria-hidden />
                              {t(fix.labelKey, fix.labelParams)}
                            </button>
                          ) : null,
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
                {propsMounted && onChangeAction ? (
                  <div
                    className={[
                      "action-list-inline-props",
                      disclosureOpen ? "is-open" : "is-closing",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    data-props-path={rowKey}
                  >
                    <div className="action-list-inline-props-clip">
                      <div className="caster-inline-props">
                        <InspectorChromeProvider variant="plain">
                          {row.action.type === "control.while" ? (
                            <ControlFlowAdvancedProps
                              action={row.action}
                              disabled={locked || readOnly}
                              onChange={(next) =>
                                onChangeAction(row.path, next)
                              }
                            />
                          ) : (
                            <ActionProps
                              action={row.action}
                              disabled={locked || readOnly}
                              onChange={(next) =>
                                onChangeAction(row.path, next)
                              }
                              onDuplicate={
                                onDuplicate
                                  ? () => onDuplicate(row.path)
                                  : undefined
                              }
                              onDelete={() => {
                                onRemove(row.path);
                                setAnnounce(t("macros.announce.deleted"));
                                disclosureSnapshotRef.current = null;
                                disclosurePathRef.current = null;
                                closeDisclosure();
                              }}
                              onCommit={commitDisclosure}
                              onCancel={cancelDisclosure}
                            />
                          )}
                        </InspectorChromeProvider>
                      </div>
                    </div>
                  </div>
                ) : null}
              </li>
          );
        })}
        {rows.length === 0 ? (
          <li className="action-list-empty">
            <div className="caster-empty-state caster-motion-empty action-list-empty-state">
              <strong>{t("macros.empty.noStepsTitle")}</strong>
              <p>{t("macros.empty.noStepsLead")}</p>
              {!readOnly ? (
                <div className="action-list-empty-actions">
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
                  {onApplyPreset ? (
                    <button
                      type="button"
                      className="caster-btn caster-btn-ghost"
                      disabled={locked}
                      onClick={() => onApplyPreset("click-delay")}
                    >
                      <LayoutTemplate size={14} aria-hidden />
                      {t("macros.menu.empty.presetClickDelay")}
                    </button>
                  ) : null}
                  {onApplyTemplate ? (
                    <>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        disabled={locked}
                        onClick={() => onApplyTemplate("repeat-click")}
                      >
                        <MousePointer2 size={14} aria-hidden />
                        {t("macros.menu.empty.templateRepeatClick")}
                      </button>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        disabled={locked}
                        onClick={() => onApplyTemplate("paste-clipboard")}
                      >
                        <ClipboardPaste size={14} aria-hidden />
                        {t("macros.menu.empty.templatePaste")}
                      </button>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        disabled={locked}
                        onClick={() => onApplyTemplate("pixel-loop")}
                      >
                        <CircleDot size={14} aria-hidden />
                        {t("macros.menu.empty.templatePixelLoop")}
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </li>
        ) : null}
        {rows.length > 0 ? (
          <li
            className={[
              "action-list-add-row",
              readOnly || !addMenuItems ? "is-inert" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-hidden={readOnly || !addMenuItems ? true : undefined}
          >
            {addMenuItems ? (
              <ActionPickerMenu
                label={t("macros.menu.list.addAtPosition", {
                  n: actions.length + 1,
                })}
                disabled={locked || readOnly}
                items={addMenuItems}
                open={readOnly ? false : addMenuOpen}
                onOpenChange={readOnly ? undefined : onAddMenuOpenChange}
                triggerClassName="caster-btn caster-action-list-add-btn"
              />
            ) : (
              <span className="caster-action-list-add-btn-spacer" />
            )}
          </li>
        ) : null}
      </ul>

      {!readOnly && !locked && multiKeys.size > 1 ? (
        <div className="action-list-bulk" role="toolbar" aria-label={t("macros.bulk.aria")}>
          <span className="action-list-bulk-count">
            {t("macros.bulk.selected", { n: multiKeys.size })}
          </span>
          <div className="action-list-bulk-actions">
            {onMove || onMoveMany ? (
              <>
                <Tooltip content={t("macros.bulk.moveUp")} side="top">
                  <button
                    type="button"
                    className="action-list-bulk-btn"
                    aria-label={t("macros.bulk.moveUp")}
                    onClick={() => {
                      const paths = rows
                        .filter((r) => multiKeys.has(pathKey(r.path)))
                        .map((r) => r.path);
                      if (onMoveMany) {
                        onMoveMany(paths, -1);
                        return;
                      }
                      for (const p of paths) onMove?.(p, -1);
                    }}
                  >
                    <ArrowUp size={13} aria-hidden />
                  </button>
                </Tooltip>
                <Tooltip content={t("macros.bulk.moveDown")} side="top">
                  <button
                    type="button"
                    className="action-list-bulk-btn"
                    aria-label={t("macros.bulk.moveDown")}
                    onClick={() => {
                      const paths = rows
                        .filter((r) => multiKeys.has(pathKey(r.path)))
                        .map((r) => r.path);
                      if (onMoveMany) {
                        onMoveMany(paths, 1);
                        return;
                      }
                      for (const p of [...paths].reverse()) onMove?.(p, 1);
                    }}
                  >
                    <ArrowDown size={13} aria-hidden />
                  </button>
                </Tooltip>
              </>
            ) : null}
            {onDuplicate || onDuplicateMany ? (
              <Tooltip content={t("macros.bulk.duplicate")} side="top">
                <button
                  type="button"
                  className="action-list-bulk-btn"
                  aria-label={t("macros.bulk.duplicate")}
                  onClick={() => {
                    const paths = rows
                      .filter((r) => multiKeys.has(pathKey(r.path)))
                      .map((r) => r.path);
                    if (onDuplicateMany) {
                      onDuplicateMany(paths);
                    } else {
                      for (const p of [...paths].reverse()) onDuplicate?.(p);
                    }
                    setMultiKeys(new Set());
                  }}
                >
                  <Copy size={13} aria-hidden />
                </button>
              </Tooltip>
            ) : null}
            {onChangeAction ? (
              <Tooltip content={t("macros.bulk.scaleDelaysTitle")} side="top">
                <button
                  type="button"
                  className="action-list-bulk-btn"
                  aria-label={t("macros.bulk.scaleDelays")}
                  onClick={scaleSelectedDelays}
                >
                  <Clock size={13} aria-hidden />
                  <Copy size={13} aria-hidden />
                </button>
              </Tooltip>
            ) : null}
            <Tooltip content={t("macros.bulk.delete")} side="top">
              <button
                type="button"
                className="action-list-bulk-btn is-danger"
                aria-label={t("macros.bulk.delete")}
                onClick={() => void removeSelectedPaths()}
              >
                <Trash2 size={13} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip content={t("macros.bulk.clear")} side="top">
              <button
                type="button"
                className="action-list-bulk-btn"
                aria-label={t("macros.bulk.clear")}
                onClick={() => {
                  setMultiKeys(new Set());
                  onClearSelection?.();
                }}
              >
                <X size={14} aria-hidden />
              </button>
            </Tooltip>
          </div>
        </div>
      ) : null}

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
                position: "fixed",
                inset: 0,
                zIndex: 2147483646,
                pointerEvents: "none",
                overflow: "visible",
              }}
              aria-hidden
            >
              <div
                ref={dropLineElRef}
                className="action-list-drag-drop-line"
                style={{
                  position: "absolute",
                  left: dropPaint?.left ?? 0,
                  top: dropPaint?.y ?? 0,
                  width: dropPaint?.width ?? 0,
                  transform: "translateY(-50%)",
                  visibility: dropPaint ? "visible" : "hidden",
                }}
              />
              <div
                ref={dropPillElRef}
                className="action-list-drag-drop-pill"
                style={{
                  position: "absolute",
                  left: dropPaint
                    ? dropPaint.left + dropPaint.width
                    : 0,
                  top: dropPaint?.y ?? 0,
                  transform: "translate(-100%, -50%)",
                  visibility: dropPaint ? "visible" : "hidden",
                }}
              >
                <ArrowLeft size={11} aria-hidden />
                {t("macros.menu.list.dropAt", {
                  n: padIndex(dropPaint?.slotN ?? 1),
                })}
              </div>
              <div
                ref={ghostElRef}
                className="action-list-drag-ghost"
                data-tone={ghost.tone}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  zIndex: 2,
                  background: "#1b1b1e",
                  transform: `translate3d(${ghostPosRef.current.x - ghost.offsetX}px, ${ghostPosRef.current.y - ghost.offsetY}px, 0)`,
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
                    <ActionToneIcon tone={ghost.tone} />
                  </span>
                  <span className="act-type">{ghost.typeLabel}</span>
                </span>
                <span className="act-primary">
                  {ghost.primary || ghost.title}
                </span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
