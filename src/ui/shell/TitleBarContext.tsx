import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

type TitleBarState = {
  pageTitle?: string;
};

type TitleBarDispatch = {
  setPageTitle: (title?: string) => void;
};

const TitleBarStateContext = createContext<TitleBarState | null>(null);
const TitleBarDispatchContext = createContext<TitleBarDispatch | null>(null);

/* -------------------------------------------------------------------------- */
/* Toolbar / chrome slots — store externe (évite createPortal + hosts détachés) */
/* -------------------------------------------------------------------------- */

type SlotMap = Map<string, ReactNode>;

function createSlotStore() {
  let slots: SlotMap = new Map();
  let snapshot: ReactNode = null;
  const listeners = new Set<() => void>();

  const recompute = () => {
    // Dernier slot actif gagne (un seul éditeur visible à la fois).
    let last: ReactNode = null;
    for (const node of slots.values()) last = node;
    snapshot = last;
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return snapshot;
    },
    set(key: string, node: ReactNode) {
      slots = new Map(slots);
      slots.set(key, node);
      recompute();
      listeners.forEach((l) => l());
    },
    clear(key: string) {
      if (!slots.has(key)) return;
      slots = new Map(slots);
      slots.delete(key);
      recompute();
      listeners.forEach((l) => l());
    },
  };
}

const toolbarStore = createSlotStore();
const chromeStore = createSlotStore();

export function TitleBarToolbarOutlet() {
  const node = useSyncExternalStore(
    toolbarStore.subscribe,
    toolbarStore.getSnapshot,
    () => null,
  );
  return <>{node}</>;
}

export function TitleBarChromeOutlet() {
  const node = useSyncExternalStore(
    chromeStore.subscribe,
    chromeStore.getSnapshot,
    () => null,
  );
  return <>{node}</>;
}

export function TitleBarProvider({ children }: { children: ReactNode }) {
  const [pageTitle, setPageTitleState] = useState<string | undefined>();

  const setPageTitle = useCallback((title?: string) => {
    setPageTitleState((prev) => (prev === title ? prev : title));
  }, []);

  const state = useMemo(() => ({ pageTitle }), [pageTitle]);
  const dispatch = useMemo(() => ({ setPageTitle }), [setPageTitle]);

  return (
    <TitleBarDispatchContext.Provider value={dispatch}>
      <TitleBarStateContext.Provider value={state}>
        {children}
      </TitleBarStateContext.Provider>
    </TitleBarDispatchContext.Provider>
  );
}

export function useTitleBarContext() {
  const state = useContext(TitleBarStateContext);
  const dispatch = useContext(TitleBarDispatchContext);
  if (!state || !dispatch) return null;
  return { ...state, ...dispatch };
}

export function useTitleBarDispatch() {
  return useContext(TitleBarDispatchContext);
}

let slotSeq = 0;

/**
 * Titre page + chrome (nom) + toolbar éditeur via outlets titlebar.
 * Pass `active: false` when the editor is keep-mounted but hidden —
 * inactive panes do NOT clear the slot (avoids titlebar unmount flash).
 * Use a shared `slotId` (e.g. "macro-editor") so the active pane overwrites
 * the same entry without a null gap.
 */
export function useTitleBarSlot(
  pageTitle: string | undefined,
  toolbar: ReactNode,
  opts?: { active?: boolean; chrome?: ReactNode; slotId?: string },
) {
  const active = opts?.active !== false;
  const chrome = opts?.chrome;
  const dispatch = useContext(TitleBarDispatchContext);
  const slotKeyRef = useRef<string | null>(null);
  if (slotKeyRef.current == null) {
    slotKeyRef.current = opts?.slotId ?? `tb-${++slotSeq}`;
  }
  const slotKey = slotKeyRef.current;

  useEffect(() => {
    if (!dispatch || !active) return;
    dispatch.setPageTitle(pageTitle);
  }, [dispatch, pageTitle, active]);

  useLayoutEffect(() => {
    // Sticky: hidden keep-alive panes leave the outlet populated;
    // the newly active pane overwrites the same slotKey.
    if (!active) return;
    toolbarStore.set(slotKey, toolbar);
  });

  useLayoutEffect(() => {
    if (!active) return;
    if (chrome == null) {
      chromeStore.clear(slotKey);
      return;
    }
    chromeStore.set(slotKey, chrome);
  });

  useLayoutEffect(() => {
    return () => {
      toolbarStore.clear(slotKey);
      chromeStore.clear(slotKey);
      dispatch?.setPageTitle(undefined);
    };
  }, [slotKey, dispatch]);

  return null;
}
