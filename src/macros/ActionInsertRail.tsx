import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { pickScreenPointDetailed } from "../pick";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Circle,
  ClipboardPaste,
  Copy,
  Download,
  ListOrdered,
  Lock,
  LockOpen,
  Pause,
  Play,
  Redo2,
  Scissors,
  Search,
  Square,
  SquareX,
  Trash2,
  Undo2,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useT } from "../i18n";
import { DropdownMenu, Tooltip, type DropdownEntry } from "../ui/shell";
import type { MacroAction } from "./types";
import {
  INSERT_CATEGORIES,
  INSERT_CATEGORY_CLUSTERS,
  type InsertCategory,
} from "./actionInsertCatalog";
import type { RecordCapturePrefs } from "./recordCapturePrefs";

export type ActionInsertEditTools = {
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canCut?: boolean;
  canCopy?: boolean;
  canPaste?: boolean;
  onCut?: () => void;
  onCopy?: () => void;
  onPaste?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canDelete?: boolean;
  onDelete?: () => void;
  canClearSelection?: boolean;
  onClearSelection?: () => void;
  stepMode?: boolean;
  onStepModeChange?: (stepMode: boolean) => void;
  onImport?: () => void;
  canImport?: boolean;
  onExport?: () => void;
  canExport?: boolean;
  locked?: boolean;
  onLockChange?: (locked: boolean) => void;
  canLock?: boolean;
  recording?: boolean;
  recordPaused?: boolean;
  onStartRecord?: () => void;
  onPauseRecord?: () => void;
  onResumeRecord?: () => void;
  onStopRecord?: () => void;
  canRecord?: boolean;
  recordPrefs?: RecordCapturePrefs;
  onRecordPrefsChange?: (prefs: RecordCapturePrefs) => void;
  filterQuery?: string;
  onFilterChange?: (query: string) => void;
};

type Props = {
  disabled?: boolean;
  onInsert: (kind: MacroAction["type"]) => void;
  edit?: ActionInsertEditTools;
};

const MENU_GAP = 6;
const MENU_PAD = 8;

function placePanel(
  trigger: DOMRect,
  panel: DOMRect,
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = trigger.left;
  if (left + panel.width > vw - MENU_PAD) {
    left = trigger.right - panel.width;
  }
  left = Math.max(MENU_PAD, Math.min(left, vw - MENU_PAD - panel.width));

  let top = trigger.bottom + MENU_GAP;
  if (top + panel.height > vh - MENU_PAD) {
    const above = trigger.top - MENU_GAP - panel.height;
    if (above >= MENU_PAD) top = above;
    else top = Math.max(MENU_PAD, vh - MENU_PAD - panel.height);
  }
  return { top, left };
}

function ToolBtn({
  icon: Icon,
  label,
  disabled,
  danger,
  active,
  recording,
  pressed,
  onClick,
  children,
}: {
  icon?: LucideIcon;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  active?: boolean;
  recording?: boolean;
  pressed?: boolean;
  onClick?: () => void;
  children?: ReactNode;
}) {
  return (
    <Tooltip side="bottom" content={label}>
      <button
        type="button"
        className={[
          "action-insert-tool-btn",
          danger ? "action-insert-tool-btn--danger" : "",
          recording ? "action-insert-tool-btn--record" : "",
          active ? "is-active" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        disabled={disabled || !onClick}
        aria-label={label}
        aria-pressed={pressed}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onClick?.();
        }}
      >
        {children ??
          (Icon ? <Icon size={15} strokeWidth={1.5} aria-hidden /> : null)}
      </button>
    </Tooltip>
  );
}

function ToolGroup({
  children,
  tone,
}: {
  children: ReactNode;
  /** Major logic block separator (edit vs session). */
  tone?: "edit" | "session";
}) {
  return (
    <div
      className={[
        "action-insert-tool-group",
        tone ? `action-insert-tool-group--${tone}` : "",
      ]
        .filter(Boolean)
        .join(" ")}
      role="group"
    >
      {children}
    </div>
  );
}

function markSelected(selected: boolean): ReactNode {
  return selected ? (
    <Check size={14} strokeWidth={2} aria-hidden />
  ) : (
    <span className="action-insert-record-check-spacer" aria-hidden />
  );
}

function RecordCaptureSplit({
  disabled,
  prefs,
  onPrefsChange,
  onStart,
}: {
  disabled?: boolean;
  prefs?: RecordCapturePrefs;
  onPrefsChange?: (prefs: RecordCapturePrefs) => void;
  onStart?: () => void;
}) {
  const t = useT();
  const source = prefs?.source ?? "both";
  const ignoreMoves = prefs?.ignoreMouseMoves ?? true;
  const cleanup = prefs?.cleanup ?? true;
  const windowRelative = prefs?.windowRelative ?? false;
  const referenceRelative = prefs?.referenceRelative ?? false;
  const moveThresholdPx = prefs?.moveThresholdPx ?? 8;
  const roundCoordsPx = prefs?.roundCoordsPx ?? 0;
  const dropDelayBelowMs = prefs?.dropDelayBelowMs ?? 0;
  const sampleHz = prefs?.sampleHz ?? 0;

  const patch = (partial: Partial<RecordCapturePrefs>) => {
    if (!prefs || !onPrefsChange) return;
    onPrefsChange({ ...prefs, ...partial });
  };

  const items: DropdownEntry[] = [
    {
      id: "record-source",
      label: t("macros.toolbar.recordSource"),
      items: [
        {
          id: "src-both",
          label: t("macros.toolbar.recordBoth"),
          icon: markSelected(source === "both"),
          onSelect: () => patch({ source: "both" }),
        },
        {
          id: "src-mouse",
          label: t("macros.toolbar.recordMouseOnly"),
          icon: markSelected(source === "mouse"),
          onSelect: () => patch({ source: "mouse" }),
        },
        {
          id: "src-keyboard",
          label: t("macros.toolbar.recordKeyboardOnly"),
          icon: markSelected(source === "keyboard"),
          onSelect: () => patch({ source: "keyboard" }),
        },
      ],
    },
    {
      id: "record-moves",
      label: t("macros.toolbar.recordMoves"),
      items: [
        {
          id: "moves-ignore",
          label: t("macros.toolbar.recordIgnoreMoves"),
          icon: markSelected(ignoreMoves),
          onSelect: () => patch({ ignoreMouseMoves: true }),
        },
        {
          id: "moves-keep",
          label: t("macros.toolbar.recordKeepMoves"),
          icon: markSelected(!ignoreMoves),
          onSelect: () => patch({ ignoreMouseMoves: false }),
        },
      ],
    },
    {
      id: "record-cleanup",
      label: t("macros.toolbar.recordCleanup"),
      items: [
        {
          id: "cleanup-on",
          label: t("macros.toolbar.recordCleanupOn"),
          icon: markSelected(cleanup),
          onSelect: () => patch({ cleanup: true }),
        },
        {
          id: "cleanup-off",
          label: t("macros.toolbar.recordCleanupOff"),
          icon: markSelected(!cleanup),
          onSelect: () => patch({ cleanup: false }),
        },
      ],
    },
    {
      id: "record-relative",
      label: t("macros.toolbar.recordWindowRelative"),
      items: [
        {
          id: "rel-off",
          label: t("macros.toolbar.recordAbsolute"),
          icon: markSelected(!windowRelative && !referenceRelative),
          onSelect: () =>
            patch({ windowRelative: false, referenceRelative: false }),
        },
        {
          id: "rel-on",
          label: t("macros.toolbar.recordRelative"),
          icon: markSelected(windowRelative && !referenceRelative),
          onSelect: () =>
            patch({ windowRelative: true, referenceRelative: false }),
        },
        {
          id: "rel-ref",
          label: t("macros.toolbar.recordReference"),
          icon: markSelected(referenceRelative),
          onSelect: () => {
            void (async () => {
              const picked = await pickScreenPointDetailed();
              if (!picked.ok) return;
              patch({
                windowRelative: false,
                referenceRelative: true,
                refX: picked.point.x,
                refY: picked.point.y,
              });
            })();
          },
        },
      ],
    },
    {
      id: "record-round",
      label: t("macros.toolbar.recordRoundCoords"),
      items: [0, 1, 2, 5, 10].map((n) => ({
        id: `rnd-${n}`,
        label: n === 0 ? t("macros.toolbar.recordRoundOff") : `${n} px`,
        icon: markSelected(roundCoordsPx === n),
        onSelect: () => patch({ roundCoordsPx: n }),
      })),
    },
    {
      id: "record-drop",
      label: t("macros.toolbar.recordDropDelay"),
      items: [0, 20, 40, 80].map((n) => ({
        id: `drop-${n}`,
        label: n === 0 ? t("macros.toolbar.recordDropOff") : `${n} ms`,
        icon: markSelected(dropDelayBelowMs === n),
        onSelect: () => patch({ dropDelayBelowMs: n }),
      })),
    },
    {
      id: "record-sample",
      label: t("macros.toolbar.recordSampleHz"),
      items: [0, 30, 60, 120].map((n) => ({
        id: `hz-${n}`,
        label: n === 0 ? t("macros.toolbar.recordSampleOff") : `${n} Hz`,
        icon: markSelected(sampleHz === n),
        onSelect: () => patch({ sampleHz: n }),
      })),
    },
    {
      id: "record-threshold",
      label: t("macros.toolbar.recordMoveThreshold"),
      items: [4, 8, 16, 32].map((n) => ({
        id: `thr-${n}`,
        label: `${n} px`,
        icon: markSelected(moveThresholdPx === n),
        onSelect: () => patch({ moveThresholdPx: n }),
      })),
    },
  ];

  return (
    <div className="action-insert-record-split" role="group">
      <ToolBtn
        icon={Circle}
        label={t("macros.menu.add.record")}
        disabled={disabled}
        recording
        onClick={onStart}
      />
      <DropdownMenu
        ariaLabel={t("macros.toolbar.recordOptionsMenu")}
        align="end"
        disabled={disabled || !prefs || !onPrefsChange}
        stopTriggerPropagation
        triggerClassName="action-insert-tool-btn action-insert-tool-btn--record action-insert-record-chevron"
        items={items}
      >
        <ChevronDown size={12} strokeWidth={2} aria-hidden />
      </DropdownMenu>
    </div>
  );
}

function CategoryCluster({
  clusterId,
  categories,
  openId,
  disabled,
  panelId,
  onToggle,
  triggerRefs,
}: {
  clusterId: string;
  categories: InsertCategory[];
  openId: string | null;
  disabled?: boolean;
  panelId: string;
  onToggle: (id: string) => void;
  triggerRefs: MutableRefObject<Map<string, HTMLButtonElement>>;
}) {
  const t = useT();
  return (
    <div
      className={`action-insert-cat-cluster action-insert-cat-cluster--${clusterId}`}
      role="group"
      data-role="add"
    >
      {categories.map((cat) => {
        const label = t(cat.labelKey);
        const Icon = cat.icon;
        const expanded = openId === cat.id;
        return (
          <Tooltip key={cat.id} side="bottom" content={label}>
            <button
              type="button"
              ref={(el) => {
                if (el) triggerRefs.current.set(cat.id, el);
                else triggerRefs.current.delete(cat.id);
              }}
              className={[
                "action-insert-cat-btn",
                expanded ? "is-open" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={disabled}
              aria-label={label}
              aria-expanded={expanded}
              aria-haspopup="menu"
              aria-controls={expanded ? panelId : undefined}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onToggle(cat.id);
              }}
            >
              <Icon size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

export function ActionInsertRail({ disabled, onInsert, edit }: Props) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  const [coords, setCoords] = useState<CSSProperties | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const panelId = useId();

  const openCategory =
    openId == null
      ? null
      : INSERT_CATEGORIES.find((c) => c.id === openId) ?? null;
  const items = openCategory?.items ?? [];

  useEffect(() => {
    if (!openId) setActiveIdx(0);
  }, [openId]);

  useLayoutEffect(() => {
    if (!openId || !openCategory) {
      setCoords(null);
      return;
    }
    const trigger = triggerRefs.current.get(openId);
    const panel = panelRef.current;
    if (!trigger || !panel) return;

    const update = () => {
      const tr = trigger.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      const { top, left } = placePanel(tr, pr);
      setCoords({
        position: "fixed",
        top,
        left,
        right: "auto",
        zIndex: 80,
      });
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [openId, openCategory, items.length]);

  useEffect(() => {
    if (!openId) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        const id = openId;
        setOpenId(null);
        triggerRefs.current.get(id)?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [openId]);

  function toggle(id: string) {
    setOpenId((prev) => (prev === id ? null : id));
  }

  function pick(kind: MacroAction["type"]) {
    setOpenId(null);
    onInsert(kind);
  }

  function onPanelKeyDown(e: ReactKeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, Math.max(0, items.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = items[activeIdx];
      if (hit) pick(hit.kind);
    }
  }

  const panel =
    openCategory && openId
      ? createPortal(
          <div
            className="action-insert-flyout"
            id={panelId}
            role="menu"
            ref={panelRef}
            style={coords ?? { position: "fixed", visibility: "hidden" }}
            onKeyDown={onPanelKeyDown}
          >
            <div className="action-insert-flyout-grid">
              {items.map((item, idx) => {
                const label = t(item.labelKey);
                const Icon = item.icon;
                return (
                  <Tooltip key={item.kind} side="right" content={label}>
                    <button
                      type="button"
                      role="menuitem"
                      className={[
                        "action-insert-flyout-btn",
                        idx === activeIdx ? "is-active" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      disabled={disabled}
                      aria-label={label}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => pick(item.kind)}
                    >
                      <Icon size={15} strokeWidth={1.5} aria-hidden />
                      <span className="action-insert-flyout-label">{label}</span>
                    </button>
                  </Tooltip>
                );
              })}
            </div>
          </div>,
          document.body,
        )
      : null;

  const filterQuery = edit?.filterQuery ?? "";

  return (
    <div
      ref={rootRef}
      className="action-insert-palette action-insert-palette--categories action-insert-palette--toolstrip"
      role="toolbar"
      aria-orientation="horizontal"
      aria-label={t("macros.menu.add.railAria")}
    >
      <div className="action-insert-palette-main">
        {/* Ajout : interaction | environnement | système */}
        {INSERT_CATEGORY_CLUSTERS.map((cluster) => (
          <CategoryCluster
            key={cluster.id}
            clusterId={cluster.id}
            categories={cluster.categories}
            openId={openId}
            disabled={disabled}
            panelId={panelId}
            onToggle={toggle}
            triggerRefs={triggerRefs}
          />
        ))}
        {edit ? (
          <>
            {/* Édition liste */}
            <ToolGroup tone="edit">
              <ToolBtn
                icon={Undo2}
                label={t("macros.toolbar.undoTitle")}
                disabled={disabled || !edit.canUndo}
                onClick={edit.onUndo}
              />
              <ToolBtn
                icon={Redo2}
                label={t("macros.toolbar.redoTitle")}
                disabled={disabled || !edit.canRedo}
                onClick={edit.onRedo}
              />
              <ToolBtn
                icon={Scissors}
                label={t("macros.toolbar.cutSteps")}
                disabled={disabled || !edit.canCut}
                onClick={edit.onCut}
              />
              <ToolBtn
                icon={Copy}
                label={t("macros.toolbar.copySteps")}
                disabled={disabled || !edit.canCopy}
                onClick={edit.onCopy}
              />
              <ToolBtn
                icon={ClipboardPaste}
                label={t("macros.toolbar.pasteSteps")}
                disabled={disabled || !edit.canPaste}
                onClick={edit.onPaste}
              />
              <ToolBtn
                icon={ArrowDown}
                label={t("macros.menu.ctx.moveDown")}
                disabled={disabled || !edit.canMoveDown}
                onClick={edit.onMoveDown}
              />
              <ToolBtn
                icon={ArrowUp}
                label={t("macros.menu.ctx.moveUp")}
                disabled={disabled || !edit.canMoveUp}
                onClick={edit.onMoveUp}
              />
              {edit.onClearSelection ? (
                <ToolBtn
                  icon={SquareX}
                  label={t("macros.menu.ctx.deselect")}
                  disabled={disabled || !edit.canClearSelection}
                  onClick={edit.onClearSelection}
                />
              ) : null}
              <ToolBtn
                icon={Trash2}
                label={t("macros.toolbar.deleteStepsTitle")}
                disabled={disabled || !edit.canDelete}
                danger
                onClick={edit.onDelete}
              />
            </ToolGroup>
            {/* Session / fichier / capture */}
            <ToolGroup tone="session">
              <ToolBtn
                icon={ListOrdered}
                label={t("macros.toolbar.stepMode")}
                disabled={disabled || !edit.onStepModeChange}
                active={edit.stepMode}
                pressed={edit.stepMode}
                onClick={() => edit.onStepModeChange?.(!edit.stepMode)}
              />
              <ToolBtn
                icon={Upload}
                label={t("macros.menu.more.import")}
                disabled={disabled || !edit.canImport}
                onClick={edit.onImport}
              />
              <ToolBtn
                icon={Download}
                label={t("macros.menu.more.export")}
                disabled={disabled || !edit.canExport}
                onClick={edit.onExport}
              />
              <ToolBtn
                icon={edit.locked ? Lock : LockOpen}
                label={
                  edit.locked
                    ? t("macros.toolbar.unlockTitle")
                    : t("macros.toolbar.lockTitle")
                }
                /* Stay clickable while locked — otherwise unlock is unreachable. */
                disabled={!edit.canLock || !edit.onLockChange}
                active={edit.locked}
                pressed={edit.locked}
                onClick={() => edit.onLockChange?.(!edit.locked)}
              />
              {edit.recording ? (
                <>
                  <ToolBtn
                    icon={edit.recordPaused ? Play : Pause}
                    label={
                      edit.recordPaused
                        ? t("macros.toolbar.resumeCapture")
                        : t("macros.toolbar.pauseCapture")
                    }
                    disabled={!edit.onPauseRecord && !edit.onResumeRecord}
                    recording
                    onClick={() =>
                      edit.recordPaused
                        ? edit.onResumeRecord?.()
                        : edit.onPauseRecord?.()
                    }
                  />
                  <ToolBtn
                    icon={Square}
                    label={t("macros.toolbar.stopCapture")}
                    disabled={!edit.onStopRecord}
                    recording
                    onClick={edit.onStopRecord}
                  />
                </>
              ) : (
                <RecordCaptureSplit
                  disabled={!edit.canRecord || !edit.onStartRecord}
                  prefs={edit.recordPrefs}
                  onPrefsChange={edit.onRecordPrefsChange}
                  onStart={edit.onStartRecord}
                />
              )}
            </ToolGroup>
          </>
        ) : null}
      </div>
      {edit?.onFilterChange ? (
        <div className="action-insert-search">
          <label className="action-insert-search-field">
            <Search
              className="action-insert-search-icon"
              size={13}
              strokeWidth={1.5}
              aria-hidden
            />
            <input
              type="search"
              className="action-insert-search-input"
              value={filterQuery}
              disabled={disabled}
              placeholder={t("macros.menu.add.filterPlaceholder")}
              aria-label={t("macros.menu.add.filterPlaceholder")}
              onChange={(e) => edit.onFilterChange?.(e.target.value)}
            />
          </label>
        </div>
      ) : null}
      {panel}
    </div>
  );
}
