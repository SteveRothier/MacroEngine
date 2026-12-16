import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { useT } from "../../i18n";

export type ActionPickerItem = {
  id: string;
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  hint?: string;
};

export type ActionPickerGroup = {
  id: string;
  label: string;
  items: ActionPickerItem[];
};

export type ActionPickerEntry = ActionPickerItem | ActionPickerGroup;

type Props = {
  label?: string;
  disabled?: boolean;
  items: ActionPickerEntry[];
  /** Extra class on the trigger button */
  triggerClassName?: string;
  /** Icon-only (or custom) trigger; `label` stays the accessible name */
  triggerContent?: ReactNode;
  /** Native `title` on icon triggers (disable when wrapping with Tooltip). */
  nativeTitle?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function isGroup(entry: ActionPickerEntry): entry is ActionPickerGroup {
  return "items" in entry;
}

const MENU_GAP = 10;
const MENU_PAD = 8;

function placeMenu(
  trigger: DOMRect,
  menu: DOMRect,
): { top: number; left: number; origin: string } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = trigger.left;
  if (left + menu.width > vw - MENU_PAD) {
    left = trigger.right - menu.width;
  }
  left = Math.max(MENU_PAD, Math.min(left, vw - MENU_PAD - menu.width));

  let top = trigger.bottom + MENU_GAP;
  let origin = "top left";
  if (top + menu.height > vh - MENU_PAD) {
    const above = trigger.top - MENU_GAP - menu.height;
    if (above >= MENU_PAD) {
      top = above;
      origin = "bottom left";
    } else {
      top = Math.max(MENU_PAD, vh - MENU_PAD - menu.height);
    }
  }
  if (left + menu.width / 2 < trigger.left + trigger.width / 2) {
    origin = origin.replace("left", "right");
  }
  return { top, left, origin };
}

function normalizeGroups(entries: ActionPickerEntry[]): ActionPickerGroup[] {
  const groups: ActionPickerGroup[] = [];
  const loose: ActionPickerItem[] = [];
  for (const entry of entries) {
    if (isGroup(entry)) groups.push(entry);
    else loose.push(entry);
  }
  if (loose.length > 0) {
    groups.push({ id: "__loose", label: "", items: loose });
  }
  return groups;
}

export function ActionPickerMenu({
  label,
  disabled,
  items,
  triggerClassName,
  triggerContent,
  nativeTitle = true,
  open: openProp,
  onOpenChange,
}: Props) {
  const t = useT();
  const triggerLabel = label ?? t("macros.toolbar.add");
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const controlled = openProp !== undefined;
  const open = controlled ? Boolean(openProp) : uncontrolledOpen;
  const setOpen = (next: boolean | ((v: boolean) => boolean)) => {
    const value = typeof next === "function" ? next(open) : next;
    if (!controlled) setUncontrolledOpen(value);
    onOpenChange?.(value);
  };
  const [query, setQuery] = useState("");
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<CSSProperties | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuId = useId();

  const groups = useMemo(() => normalizeGroups(items), [items]);
  const isFiltering = query.trim().length > 0;

  const visibleItems = useMemo(() => {
    if (isFiltering) {
      const q = query.trim().toLowerCase();
      return groups.flatMap((g) =>
        g.items.filter((item) => {
          const hay = `${g.label} ${item.label} ${item.hint ?? ""}`.toLowerCase();
          return hay.includes(q);
        }),
      );
    }
    const gid = activeGroupId ?? groups[0]?.id ?? null;
    const group = groups.find((g) => g.id === gid) ?? groups[0];
    return group?.items ?? [];
  }, [groups, activeGroupId, isFiltering, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIdx(0);
      setActiveGroupId(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || groups.length === 0) return;
    if (activeGroupId == null || !groups.some((g) => g.id === activeGroupId)) {
      setActiveGroupId(groups[0]!.id);
    }
  }, [open, groups, activeGroupId]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, activeGroupId]);

  useEffect(() => {
    if (!open || visibleItems.length === 0) return;
    const el = gridRef.current?.querySelector<HTMLElement>(
      `[data-picker-idx="${activeIdx}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open, visibleItems.length]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;

    const update = () => {
      const tr = trigger.getBoundingClientRect();
      const m = panel.getBoundingClientRect();
      const { top, left, origin } = placeMenu(tr, m);
      setCoords({
        position: "fixed",
        top,
        left,
        right: "auto",
        transformOrigin: origin,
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
  }, [open, visibleItems.length, query, activeGroupId, isFiltering]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function pick(item: ActionPickerItem) {
    setOpen(false);
    item.onSelect();
  }

  function onPanelKeyDown(e: ReactKeyboardEvent) {
    const max = Math.max(0, visibleItems.length - 1);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, max));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = visibleItems[activeIdx];
      if (hit) pick(hit);
    }
  }

  const currentGroupId = activeGroupId ?? groups[0]?.id ?? null;

  const panel = open
    ? createPortal(
        <div
          className="caster-menu-popover caster-action-picker caster-action-picker--split"
          id={menuId}
          role="menu"
          ref={panelRef}
          style={coords ?? { position: "fixed", visibility: "hidden" }}
          onKeyDown={onPanelKeyDown}
        >
          <div className="caster-action-picker-search">
            <Search
              size={14}
              className="caster-action-picker-search-icon"
              aria-hidden
            />
            <input
              ref={inputRef}
              type="search"
              className="caster-action-picker-input"
              placeholder={t("shell.filterActions")}
              value={query}
              aria-label={t("shell.filterActionsAria")}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onPanelKeyDown}
            />
          </div>

          <div
            className={[
              "caster-action-picker-body",
              isFiltering ? "is-filtering" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {!isFiltering && groups.length > 1 ? (
              <nav
                className="caster-action-picker-rail"
                aria-label={t("shell.filterActionsAria")}
              >
                {groups.map((group) => {
                  const IconNode = group.items[0]?.icon;
                  const selected = group.id === currentGroupId;
                  return (
                    <button
                      key={group.id}
                      type="button"
                      title={group.label || group.id}
                      className={[
                        "caster-action-picker-rail-btn",
                        selected ? "is-selected" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      aria-current={selected ? "true" : undefined}
                      onClick={() => setActiveGroupId(group.id)}
                    >
                      <span className="caster-action-picker-rail-icon" aria-hidden>
                        {IconNode ?? null}
                      </span>
                      <span className="caster-action-picker-rail-label">
                        {group.label || group.id}
                      </span>
                    </button>
                  );
                })}
              </nav>
            ) : null}

            <div className="caster-action-picker-pane" ref={gridRef}>
              {visibleItems.length === 0 ? (
                <p className="caster-action-picker-empty">
                  {t("shell.noActions")}
                </p>
              ) : (
                <div className="caster-action-picker-grid">
                  {visibleItems.map((item, idx) => (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      role="menuitem"
                      data-picker-idx={idx}
                      title={item.hint ? `${item.label} · ${item.hint}` : item.label}
                      className={[
                        "caster-action-picker-tile",
                        idx === activeIdx ? "is-active" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => pick(item)}
                    >
                      <span className="caster-action-picker-tile-icon" aria-hidden>
                        {item.icon ?? null}
                      </span>
                      <span className="caster-action-picker-tile-text">
                        <span className="caster-action-picker-tile-label">
                          {item.label}
                        </span>
                        {item.hint ? (
                          <span className="caster-action-picker-tile-hint">
                            {item.hint}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div className="caster-action-picker-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={
          triggerClassName ??
          "caster-btn caster-btn-ghost caster-action-picker-trigger"
        }
        disabled={disabled}
        aria-label={triggerContent != null ? triggerLabel : undefined}
        title={
          triggerContent != null && nativeTitle ? triggerLabel : undefined
        }
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        {triggerContent ?? triggerLabel}
      </button>
      {panel}
    </div>
  );
}
