import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { AutomationFolderOption, AutomationRow } from "../automations/types";
import { computeFolderReorderIds } from "./libFolderOrder";
import {
  beginLibHitCache,
  endLibHitCache,
  resolveFolderDropHit,
  resolveItemDropHit,
  sortFolderRows,
  sortSiblingFolders,
  type DropHit,
  type LibDropIndicator,
} from "./libDropHit";
import { folderNavKey, rowDomKey, UNFILED_ID } from "./libTree";

export type { LibDropIndicator } from "./libDropHit";

const LIB_DRAG_THRESHOLD_PX = 6;
const AUTO_SCROLL_EDGE_PX = 64;
const AUTO_SCROLL_MIN_PX_S = 140;
const AUTO_SCROLL_MAX_PX_S = 880;
const GHOST_OFFSET_X = 10;
const GHOST_OFFSET_Y = 12;

export type LibDragGhost =
  | { type: "item"; kind: AutomationRow["kind"]; name: string }
  | { type: "folder"; name: string };

export type LibDragChrome = {
  ghost: HTMLDivElement | null;
  line: HTMLDivElement | null;
  pill: HTMLDivElement | null;
};

type DragSession =
  | {
      kind: "item";
      row: AutomationRow;
      pointerId: number;
      startX: number;
      startY: number;
      sourceEl: HTMLElement;
    }
  | {
      kind: "folder";
      folder: AutomationFolderOption;
      pointerId: number;
      startX: number;
      startY: number;
      sourceEl: HTMLElement;
    };

type Options = {
  foldersRef: MutableRefObject<AutomationFolderOption[]>;
  rowsRef: MutableRefObject<AutomationRow[]>;
  onMoveItem: (
    row: AutomationRow,
    folder: AutomationFolderOption | null,
    beforeId?: string | null,
    beforeKind?: AutomationRow["kind"] | null,
  ) => void | Promise<void>;
  onMoveFolder: (
    folder: AutomationFolderOption,
    parentId: string | null,
    beforeFolderId: string | null,
  ) => void | Promise<void>;
  onOpen: (row: AutomationRow) => void;
};

function libHost(): HTMLElement | null {
  const el = document.querySelector(".caster-workspace-library");
  return el instanceof HTMLElement ? el : null;
}

function libScroller(): HTMLElement | null {
  const overlay = document.querySelector(
    ".caster-workspace-library .caster-overlay-scroll",
  );
  if (overlay instanceof HTMLElement) return overlay;
  const el = document.querySelector(".caster-lib-tree");
  return el instanceof HTMLElement ? el : null;
}

function autoScrollNearEdges(clientY: number, dtMs: number): boolean {
  const scroller = libScroller();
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

function navRowForKey(key: string, clientY: number): HTMLElement | null {
  const nodes = document.querySelectorAll(
    `[data-nav-key="${CSS.escape(key)}"]`,
  );
  let best: HTMLElement | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    if (!(node instanceof HTMLElement)) continue;
    const r = node.getBoundingClientRect();
    const mid = (r.top + r.bottom) / 2;
    const dist = Math.abs(mid - clientY);
    if (dist < bestDist) {
      bestDist = dist;
      best = node;
    }
  }
  return best;
}

function clearLibDropDom() {
  const root = document.querySelector(".caster-workspace-library");
  if (!root) return;
  for (const el of root.querySelectorAll(".is-drop-target")) {
    el.classList.remove("is-drop-target");
  }
}

function applyLibDropTarget(nextTarget: string | null) {
  clearLibDropDom();
  if (!nextTarget) return;
  if (nextTarget === UNFILED_ID) {
    document
      .querySelector(`.caster-lib-unfiled[data-folder-drop-id="${UNFILED_ID}"]`)
      ?.classList.add("is-drop-target");
    return;
  }
  document
    .querySelector(
      `.caster-lib-nav-row--folder[data-nav-key="${CSS.escape(folderNavKey(nextTarget))}"]`,
    )
    ?.classList.add("is-drop-target");
}

export function useLibPointerDnd({
  foldersRef,
  rowsRef,
  onMoveItem,
  onMoveFolder,
  onOpen,
}: Options) {
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragGhost, setDragGhost] = useState<LibDragGhost | null>(null);
  const chromeRef = useRef<LibDragChrome>({
    ghost: null,
    line: null,
    pill: null,
  });
  const ghostPosRef = useRef({ x: 0, y: 0 });
  const dragPtrRef = useRef({ x: 0, y: 0 });
  const dragScrollRafRef = useRef(0);
  const dragScrollLastTsRef = useRef(0);
  const dragSessionRef = useRef<DragSession | null>(null);
  const dragArmedRef = useRef(false);
  const dropHitRef = useRef<DropHit | null>(null);
  const dropTargetRef = useRef<string | null>(null);
  const dropIndicatorRef = useRef<LibDropIndicator | null>(null);
  const suppressClickRef = useRef(false);
  const gestureIdRef = useRef(0);
  const onMoveItemRef = useRef(onMoveItem);
  const onMoveFolderRef = useRef(onMoveFolder);
  onMoveItemRef.current = onMoveItem;
  onMoveFolderRef.current = onMoveFolder;

  const placeGhost = useCallback((clientX: number, clientY: number) => {
    ghostPosRef.current = { x: clientX, y: clientY };
    const el = chromeRef.current.ghost;
    if (!el) return;
    const host = libHost();
    const origin = host?.getBoundingClientRect();
    const ox = origin?.left ?? 0;
    const oy = origin?.top ?? 0;
    let left = clientX - ox - GHOST_OFFSET_X;
    let top = clientY - oy - GHOST_OFFSET_Y;
    const clip = libScroller() ?? host;
    if (host && clip) {
      const pad = 4;
      const gw = Math.max(1, el.offsetWidth || 120);
      const gh = Math.max(1, el.offsetHeight || 26);
      const clipRect = clip.getBoundingClientRect();
      const minL = clipRect.left - ox + pad;
      const minT = clipRect.top - oy + pad;
      const maxL = clipRect.right - ox - gw - pad;
      const maxT = clipRect.bottom - oy - gh - pad;
      left = Math.min(Math.max(minL, left), Math.max(minL, maxL));
      top = Math.min(Math.max(minT, top), Math.max(minT, maxT));
    }
    el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    el.style.visibility = "visible";
  }, []);

  const hideDropLine = useCallback(() => {
    const { line, pill } = chromeRef.current;
    if (line) line.style.visibility = "hidden";
    if (pill) {
      pill.style.visibility = "hidden";
      pill.style.transform = "translate(0, -50%)";
    }
  }, []);

  const paintDropIndicator = useCallback(
    (hit: DropHit | null) => {
      const { line, pill } = chromeRef.current;
      if (!line || !pill) return;
      if (!hit || hit.cancel) {
        hideDropLine();
        return;
      }

      const indicator = hit.indicator;

      if (!indicator) {
        const unfiledDrop =
          (hit.mode === "item" && hit.targetId === UNFILED_ID) ||
          (hit.mode === "folder" &&
            hit.nestIntoId == null &&
            hit.parentId == null);
        if (!unfiledDrop) {
          hideDropLine();
          return;
        }
        const lane = document.querySelector(".caster-lib-unfiled");
        if (!(lane instanceof HTMLElement)) {
          hideDropLine();
          return;
        }
        const host = libHost();
        const origin = host?.getBoundingClientRect();
        const ox = origin?.left ?? 0;
        const oy = origin?.top ?? 0;
        const scroller = libScroller();
        const sRect = (scroller ?? host)?.getBoundingClientRect();
        if (!sRect) {
          hideDropLine();
          return;
        }
        const items = lane.querySelectorAll<HTMLElement>(
          ".caster-lib-item[data-nav-key]",
        );
        const last = items.length > 0 ? items[items.length - 1] : null;
        const laneRect = lane.getBoundingClientRect();
        const anchor = last?.getBoundingClientRect() ?? laneRect;
        const rawY = last ? anchor.bottom : laneRect.top + 14;
        const minY = sRect.top + 2;
        const maxY = sRect.bottom - 2;
        const y = Math.min(maxY, Math.max(minY, rawY)) - oy;
        const rowLeft = anchor.left - ox;
        const rowRight = anchor.right - ox;
        const scrollLeft = sRect.left - ox;
        const scrollRight = sRect.right - ox;
        const arrow = 16;
        const pillLeft = Math.round(
          Math.max(scrollLeft + 2, Math.min(rowLeft + 2, rowRight - arrow - 2)),
        );
        const left = Math.round(Math.max(rowLeft + 8, pillLeft + arrow + 6));
        const rightLimit = Math.min(rowRight - 8, scrollRight - 4);
        const width = Math.round(Math.max(24, rightLimit - left));
        line.style.visibility = "visible";
        pill.style.visibility = "visible";
        line.style.left = `${left}px`;
        line.style.top = `${Math.round(y)}px`;
        line.style.width = `${width}px`;
        pill.style.left = `${pillLeft}px`;
        pill.style.top = `${Math.round(y)}px`;
        return;
      }

      const rowEl = navRowForKey(indicator.key, dragPtrRef.current.y);
      if (!(rowEl instanceof HTMLElement)) {
        if (dragArmedRef.current && line.style.visibility === "visible") return;
        hideDropLine();
        return;
      }

      const host = libHost();
      const origin = host?.getBoundingClientRect();
      const ox = origin?.left ?? 0;
      const oy = origin?.top ?? 0;
      const scroller = libScroller();
      const sRect = (scroller ?? host)?.getBoundingClientRect();
      if (!sRect) {
        hideDropLine();
        return;
      }
      const minY = sRect.top + 2;
      const maxY = sRect.bottom - 2;
      if (maxY <= minY) {
        hideDropLine();
        return;
      }
      const r = rowEl.getBoundingClientRect();
      const rawY = indicator.edge === "before" ? r.top : r.bottom;
      if (rawY > maxY + 4 || rawY < minY - 4) {
        hideDropLine();
        return;
      }
      const y = Math.min(maxY, Math.max(minY, rawY)) - oy;
      const rowLeft = r.left - ox;
      const rowRight = r.right - ox;
      const scrollLeft = sRect.left - ox;
      const scrollRight = sRect.right - ox;
      const arrow = 16;
      const pillLeft = Math.round(
        Math.max(scrollLeft + 2, Math.min(rowLeft + 2, rowRight - arrow - 2)),
      );
      const left = Math.round(
        Math.max(rowLeft + 8, pillLeft + arrow + 6),
      );
      const rightLimit = Math.min(rowRight - 8, scrollRight - 4);
      const width = Math.round(Math.max(24, rightLimit - left));
      line.style.visibility = "visible";
      pill.style.visibility = "visible";
      line.style.left = `${left}px`;
      line.style.top = `${Math.round(y)}px`;
      line.style.width = `${width}px`;
      pill.style.visibility = "visible";
      pill.style.transform = "translate(0, -50%)";
      pill.style.left = `${pillLeft}px`;
      pill.style.top = `${Math.round(y)}px`;
    },
    [hideDropLine],
  );

  const stopDragScrollLoop = useCallback(() => {
    if (dragScrollRafRef.current) {
      cancelAnimationFrame(dragScrollRafRef.current);
      dragScrollRafRef.current = 0;
    }
  }, []);

  const clearLibDrag = useCallback(
    (opts?: { suppressClick?: boolean }) => {
      const suppress = opts?.suppressClick === true || dragArmedRef.current;
      gestureIdRef.current += 1;
      stopDragScrollLoop();
      dragSessionRef.current = null;
      dragArmedRef.current = false;
      dropHitRef.current = null;
      dropTargetRef.current = null;
      dropIndicatorRef.current = null;
      endLibHitCache();
      clearLibDropDom();
      hideDropLine();
      setDraggingKey(null);
      setDragGhost(null);
      if (suppress) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 350);
      }
    },
    [hideDropLine, stopDragScrollLoop],
  );

  const setDragChrome = useCallback(
    (patch: Partial<LibDragChrome>) => {
      chromeRef.current = { ...chromeRef.current, ...patch };
      if (patch.ghost) {
        const { x, y } = ghostPosRef.current;
        placeGhost(x, y);
      }
      if (patch.line || patch.pill) {
        paintDropIndicator(dropHitRef.current);
      }
    },
    [paintDropIndicator, placeGhost],
  );

  const shouldSuppressClick = useCallback(() => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return true;
    }
    return false;
  }, []);

  const resolveHit = useCallback(
    (clientX: number, clientY: number, dragKey: string) => {
      const s = dragSessionRef.current;
      if (!s) return null;
      return s.kind === "item"
        ? resolveItemDropHit(
            clientX,
            clientY,
            dragKey,
            rowsRef.current,
            s.sourceEl,
          )
        : resolveFolderDropHit(
            clientX,
            clientY,
            s.folder,
            foldersRef.current,
            s.sourceEl,
          );
    },
    [foldersRef, rowsRef],
  );

  const syncDropPaint = useCallback(
    (hit: DropHit | null) => {
      if (!hit || hit.cancel) {
        if (dropTargetRef.current != null || dropIndicatorRef.current != null) {
          dropTargetRef.current = null;
          dropIndicatorRef.current = null;
          applyLibDropTarget(null);
        }
        paintDropIndicator(hit);
        return;
      }
      let nextTarget: string | null = null;
      if (hit.mode === "item") {
        nextTarget = hit.indicator == null ? hit.targetId : null;
      } else if (hit.nestIntoId) {
        nextTarget = hit.nestIntoId;
      } else if (
        hit.parentId == null &&
        hit.indicator == null &&
        hit.beforeFolderId == null
      ) {
        nextTarget = UNFILED_ID;
      }
      const nextInd = hit.indicator;
      const sameTarget = dropTargetRef.current === nextTarget;
      dropTargetRef.current = nextTarget;
      dropIndicatorRef.current = nextInd;
      if (!sameTarget) applyLibDropTarget(nextTarget);
      paintDropIndicator(hit);
    },
    [paintDropIndicator],
  );

  const startDragScrollLoop = useCallback(
    (dragKey: string) => {
      stopDragScrollLoop();
      dragScrollLastTsRef.current = performance.now();
      const tick = (now: number) => {
        dragScrollRafRef.current = 0;
        if (!dragArmedRef.current) return;
        const { x, y } = dragPtrRef.current;
        const dt = now - dragScrollLastTsRef.current;
        dragScrollLastTsRef.current = now;
        autoScrollNearEdges(y, dt);
        placeGhost(x, y);
        const hit = resolveHit(x, y, dragKey) ?? dropHitRef.current;
        dropHitRef.current = hit;
        syncDropPaint(hit);
        dragScrollRafRef.current = requestAnimationFrame(tick);
      };
      dragScrollRafRef.current = requestAnimationFrame(tick);
    },
    [placeGhost, resolveHit, stopDragScrollLoop, syncDropPaint],
  );

  const beginPointerGesture = useCallback(
    (session: DragSession, target: HTMLElement, dragKey: string) => {
      clearLibDrag();
      const pointerId = session.pointerId;
      const gestureId = gestureIdRef.current;
      dragSessionRef.current = session;
      dragPtrRef.current = { x: session.startX, y: session.startY };

      try {
        target.setPointerCapture(pointerId);
      } catch {
        /* ignore */
      }

      const detach = () => {
        try {
          if (target.hasPointerCapture?.(pointerId)) {
            target.releasePointerCapture(pointerId);
          }
        } catch {
          /* ignore */
        }
        window.removeEventListener("pointermove", onMoveListener);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
      };

      const onMoveListener = (ev: PointerEvent) => {
        if (gestureIdRef.current !== gestureId) return;
        const s = dragSessionRef.current;
        if (!s || ev.pointerId !== s.pointerId) return;
        dragPtrRef.current = { x: ev.clientX, y: ev.clientY };
        if (!dragArmedRef.current) {
          const dist = Math.hypot(ev.clientX - s.startX, ev.clientY - s.startY);
          if (dist < LIB_DRAG_THRESHOLD_PX) return;
          dragArmedRef.current = true;
          ev.preventDefault();
          beginLibHitCache();
          ghostPosRef.current = { x: ev.clientX, y: ev.clientY };
          setDraggingKey(dragKey);
          setDragGhost(
            s.kind === "item"
              ? { type: "item", kind: s.row.kind, name: s.row.name }
              : { type: "folder", name: s.folder.name },
          );
          placeGhost(ev.clientX, ev.clientY);
          startDragScrollLoop(dragKey);
        } else {
          ev.preventDefault();
          placeGhost(ev.clientX, ev.clientY);
        }

        const hit = resolveHit(ev.clientX, ev.clientY, dragKey);
        dropHitRef.current = hit;
        syncDropPaint(hit);
      };

      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        if (gestureIdRef.current !== gestureId) return;
        detach();

        const s = dragSessionRef.current;
        const armed = dragArmedRef.current;
        const hit = dropHitRef.current;
        if (!armed || !s || !hit || hit.cancel) {
          clearLibDrag({ suppressClick: armed });
          return;
        }

        if (s.kind === "item" && hit.mode === "item") {
          const nextFolderId =
            hit.targetId === UNFILED_ID ? null : hit.targetId;
          const folder =
            nextFolderId == null
              ? null
              : (foldersRef.current.find((f) => f.id === nextFolderId) ?? null);

          if (hit.targetId !== UNFILED_ID && folder == null) {
            clearLibDrag({ suppressClick: true });
            return;
          }

          const live =
            rowsRef.current.find((r) => rowDomKey(r) === dragKey) ?? s.row;
          const beforeId = hit.beforeId;
          const beforeKind = hit.beforeKind;
          const sameFolder = (live.folderId ?? null) === nextFolderId;
          const visual = sortFolderRows(rowsRef.current, nextFolderId);
          const dragKeyLive = rowDomKey(live);

          let commit = false;
          if (!sameFolder) {
            commit = true;
          } else if (
            beforeId != null &&
            beforeKind != null &&
            !(beforeId === live.id && beforeKind === live.kind)
          ) {
            const fromIdx = visual.findIndex(
              (r) => rowDomKey(r) === dragKeyLive,
            );
            const beforeIdx = visual.findIndex(
              (r) => r.id === beforeId && r.kind === beforeKind,
            );
            commit = !(
              fromIdx >= 0 &&
              beforeIdx >= 0 &&
              fromIdx + 1 === beforeIdx
            );
          } else if (beforeId == null) {
            const last = visual[visual.length - 1];
            commit = Boolean(last && rowDomKey(last) !== dragKeyLive);
          }

          clearLibDrag({ suppressClick: true });
          if (commit) {
            void onMoveItemRef.current(live, folder, beforeId, beforeKind);
          }
          return;
        }

        if (s.kind === "folder" && hit.mode === "folder") {
          const live =
            foldersRef.current.find((f) => f.id === s.folder.id) ?? s.folder;
          const parentId = hit.nestIntoId ?? hit.parentId;
          const beforeFolderId = hit.nestIntoId ? null : hit.beforeFolderId;
          const sameParent = (live.parentId ?? null) === parentId;
          const siblings = sortSiblingFolders(foldersRef.current, parentId);
          let commit = false;
          if (!sameParent) {
            commit = true;
          } else if (beforeFolderId != null && beforeFolderId !== live.id) {
            const fromIdx = siblings.findIndex((f) => f.id === live.id);
            const beforeIdx = siblings.findIndex((f) => f.id === beforeFolderId);
            commit = !(
              fromIdx >= 0 &&
              beforeIdx >= 0 &&
              fromIdx + 1 === beforeIdx
            );
          } else if (beforeFolderId == null) {
            const last = siblings[siblings.length - 1];
            commit = Boolean(last && last.id !== live.id);
          }

          if (
            commit &&
            !computeFolderReorderIds(
              foldersRef.current,
              live.id,
              parentId,
              beforeFolderId,
            )
          ) {
            commit = false;
          }

          clearLibDrag({ suppressClick: true });
          if (commit) {
            void onMoveFolderRef.current(live, parentId, beforeFolderId);
          }
        } else {
          clearLibDrag({ suppressClick: true });
        }
      };

      window.addEventListener("pointermove", onMoveListener, {
        passive: false,
      });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    },
    [
      clearLibDrag,
      foldersRef,
      placeGhost,
      resolveHit,
      rowsRef,
      startDragScrollLoop,
      syncDropPaint,
    ],
  );

  const onItemPointerDown = useCallback(
    (row: AutomationRow, e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      beginPointerGesture(
        {
          kind: "item",
          row,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          sourceEl: e.currentTarget as HTMLElement,
        },
        e.currentTarget as HTMLElement,
        rowDomKey(row),
      );
    },
    [beginPointerGesture],
  );

  const onFolderPointerDown = useCallback(
    (folder: AutomationFolderOption, e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      beginPointerGesture(
        {
          kind: "folder",
          folder,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          sourceEl: e.currentTarget as HTMLElement,
        },
        e.currentTarget as HTMLElement,
        folderNavKey(folder.id),
      );
    },
    [beginPointerGesture],
  );

  useEffect(() => () => clearLibDrag(), [clearLibDrag]);

  useEffect(() => {
    const on = Boolean(draggingKey);
    document.body.classList.toggle("is-lib-dragging", on);
    return () => document.body.classList.remove("is-lib-dragging");
  }, [draggingKey]);

  useLayoutEffect(() => {
    if (!draggingKey) return;
    applyLibDropTarget(dropTargetRef.current);
    const { x, y } = ghostPosRef.current;
    placeGhost(x, y);
    paintDropIndicator(dropHitRef.current);
  }, [draggingKey, paintDropIndicator, placeGhost]);

  useEffect(() => {
    if (!draggingKey) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      clearLibDrag({ suppressClick: true });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [draggingKey, clearLibDrag]);

  const openRow = useCallback(
    (row: AutomationRow) => {
      if (shouldSuppressClick()) return;
      onOpen(row);
    },
    [onOpen, shouldSuppressClick],
  );

  return {
    dropTarget: null as string | null,
    dropIndicator: null as LibDropIndicator | null,
    draggingKey,
    dragGhost,
    setDragChrome,
    onItemPointerDown,
    onFolderPointerDown,
    openRow,
    shouldSuppressClick,
  };
}
