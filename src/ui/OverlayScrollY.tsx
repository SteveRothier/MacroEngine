import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  type UIEvent,
} from "react";

type Props = {
  className?: string;
  scrollerClassName?: string;
  children: ReactNode;
  scrollRef?: RefObject<HTMLDivElement | null>;
};

type ThumbState = { top: number; height: number; visible: boolean };

/**
 * Full-width scroller: native bar is webkit-hidden so content uses the
 * whole card (equal L/R). A floating thumb mirrors scroll position.
 */
export function OverlayScrollY({
  className,
  scrollerClassName,
  children,
  scrollRef,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const localRef = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<ThumbState>({
    top: 0,
    height: 0,
    visible: false,
  });
  const dragging = useRef<{ startY: number; startTop: number } | null>(null);

  const setScrollerRef = useCallback(
    (node: HTMLDivElement | null) => {
      localRef.current = node;
      if (scrollRef) {
        (scrollRef as { current: HTMLDivElement | null }).current = node;
      }
    },
    [scrollRef],
  );

  const syncThumb = useCallback(() => {
    const el = localRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 1) {
      setThumb((prev) =>
        prev.visible ? { top: 0, height: 0, visible: false } : prev,
      );
      return;
    }
    const track = clientHeight;
    const height = Math.max(24, (clientHeight / scrollHeight) * track);
    const maxTop = track - height;
    const top =
      maxTop <= 0
        ? 0
        : (scrollTop / (scrollHeight - clientHeight)) * maxTop;
    setThumb((prev) => {
      if (
        prev.visible &&
        Math.abs(prev.top - top) < 0.5 &&
        Math.abs(prev.height - height) < 0.5
      ) {
        return prev;
      }
      return { top, height, visible: true };
    });
  }, []);

  useLayoutEffect(() => {
    const el = localRef.current;
    if (!el) return;
    syncThumb();
    const ro = new ResizeObserver(() => syncThumb());
    ro.observe(el);
    if (hostRef.current) ro.observe(hostRef.current);
    for (const child of el.children) {
      if (child instanceof HTMLElement) ro.observe(child);
    }
    return () => ro.disconnect();
  }, [syncThumb, children]);

  const onScroll = useCallback(
    (_e: UIEvent<HTMLDivElement>) => {
      if (dragging.current) return;
      syncThumb();
    },
    [syncThumb],
  );

  const onThumbPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const el = localRef.current;
      if (!el) return;
      dragging.current = { startY: e.clientY, startTop: thumb.top };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [thumb.top],
  );

  const onThumbPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const el = localRef.current;
      const drag = dragging.current;
      if (!el || !drag) return;
      const track = el.clientHeight;
      const height = thumb.height;
      const maxTop = Math.max(0, track - height);
      const nextTop = Math.min(
        maxTop,
        Math.max(0, drag.startTop + (e.clientY - drag.startY)),
      );
      const maxScroll = el.scrollHeight - el.clientHeight;
      el.scrollTop = maxTop <= 0 ? 0 : (nextTop / maxTop) * maxScroll;
      setThumb((prev) => ({ ...prev, top: nextTop }));
    },
    [thumb.height],
  );

  const onThumbPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      dragging.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    },
    [],
  );

  return (
    <div
      ref={hostRef}
      className={["caster-overlay-scroll-host", className]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="caster-overlay-scroll-clip">
        <div
          ref={setScrollerRef}
          className={[
            "caster-overlay-scroll",
            scrollerClassName ?? "action-list-workspace-main",
          ]
            .filter(Boolean)
            .join(" ")}
          onScroll={onScroll}
        >
          {children}
        </div>
      </div>
      <div
        className="caster-overlay-scroll-track"
        aria-hidden
        style={{ opacity: thumb.visible ? 1 : 0 }}
      >
        <div
          className="caster-overlay-scroll-thumb"
          style={{
            top: thumb.top,
            height: Math.max(thumb.height, 1),
            pointerEvents: thumb.visible ? "auto" : "none",
          }}
          onPointerDown={onThumbPointerDown}
          onPointerMove={onThumbPointerMove}
          onPointerUp={onThumbPointerUp}
          onPointerCancel={onThumbPointerUp}
        />
      </div>
    </div>
  );
}
