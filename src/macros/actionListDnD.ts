/**
 * Action-list DnD helpers: scrollport lookup + content-Y hit testing.
 * Drop feedback is an in-flow marker (no portal geometry / FLIP).
 */

export type DropHit = {
  index: number;
  edge: "before" | "after";
  intoBranch?: "then" | "else" | "body";
};

/** Real scrollport for the action list (not the `<ul>` / overlay host). */
export function getActionListScroller(
  list: HTMLElement | null,
): HTMLElement | null {
  if (!list) return null;
  const overlay = list.closest(".caster-overlay-scroll");
  if (overlay instanceof HTMLElement) return overlay;
  let el: HTMLElement | null = list.parentElement;
  while (el) {
    if (el.classList.contains("caster-overlay-scroll-host")) {
      el = el.parentElement;
      continue;
    }
    const style = window.getComputedStyle(el);
    const oy = style.overflowY;
    if (
      (oy === "auto" || oy === "scroll" || style.overflow === "auto" || style.overflow === "scroll") &&
      el.scrollHeight > el.clientHeight + 1
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

/** Card that clips drag chrome (overlay host, else workspace). */
export function getActionListDragClipHost(
  list: HTMLElement | null,
): HTMLElement | null {
  if (!list) return null;
  const host = list.closest(".caster-overlay-scroll-host");
  if (host instanceof HTMLElement) return host;
  const main = list.closest(".action-list-workspace-main");
  if (main instanceof HTMLElement) return main;
  return list.closest(".action-list-workspace");
}

function contentTopInScroller(
  el: HTMLElement,
  scroller: HTMLElement,
  scrollerRect: DOMRect,
): number {
  return (
    el.getBoundingClientRect().top - scrollerRect.top + scroller.scrollTop
  );
}

/**
 * Hit-test in scroll-content coordinates — correct at top/mid/bottom of long lists.
 * Skips the drag-source row for targeting.
 */
export function hitTestDropContentY(
  clientY: number,
  fromIndex: number,
  rowCount: number,
  listEl: HTMLElement,
  prev: DropHit | null,
): DropHit | null {
  if (rowCount < 1) return null;
  const scroller = getActionListScroller(listEl) ?? listEl;
  const scrollerRect = scroller.getBoundingClientRect();
  const yContent = scroller.scrollTop + (clientY - scrollerRect.top);

  type RowBand = { index: number; top: number; bottom: number; mid: number };
  const bands: RowBand[] = [];

  for (const node of listEl.querySelectorAll<HTMLElement>(
    ".action-list-item[data-list-index]",
  )) {
    if (node.classList.contains("action-list-drop-marker")) continue;
    const index = Number(node.getAttribute("data-list-index"));
    if (!Number.isFinite(index) || index < 0 || index >= rowCount) continue;
    if (index === fromIndex) continue;
    const top = contentTopInScroller(node, scroller, scrollerRect);
    const h = Math.max(1, node.getBoundingClientRect().height);
    bands.push({ index, top, bottom: top + h, mid: top + h / 2 });
  }

  bands.sort((a, b) => a.top - b.top);
  if (bands.length === 0) {
    return prev && prev.intoBranch == null ? prev : null;
  }

  const first = bands[0]!;
  const last = bands[bands.length - 1]!;

  let index: number;
  let edge: "before" | "after";

  if (yContent < first.top) {
    index = first.index;
    edge = "before";
  } else if (yContent >= last.bottom) {
    index = last.index;
    edge = "after";
  } else {
    const band =
      bands.find((b) => yContent >= b.top && yContent < b.bottom) ?? null;
    if (!band) {
      let best = bands[0]!;
      let bestDist = Infinity;
      for (const b of bands) {
        const dist =
          yContent < b.top
            ? b.top - yContent
            : yContent > b.bottom
              ? yContent - b.bottom
              : 0;
        if (dist < bestDist) {
          bestDist = dist;
          best = b;
        }
      }
      index = best.index;
      edge = yContent < best.mid ? "before" : "after";
    } else {
      index = band.index;
      edge = yContent < band.mid ? "before" : "after";
    }
  }

  if (edge === "before" && index > 0) {
    const prevIdx = index - 1;
    if (prevIdx !== fromIndex) {
      return { index: prevIdx, edge: "after" };
    }
  }

  if (index === fromIndex) {
    return prev && prev.intoBranch == null ? prev : null;
  }

  return { index, edge };
}
