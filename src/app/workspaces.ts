import type { SettingsSection } from "./types";

const SETTINGS_SECTIONS: SettingsSection[] = [
  "application",
  "hotkeys",
  "security",
  "data",
  "profiles",
  "scheduler",
];

const LEGACY_SETTINGS_SECTIONS: Record<string, SettingsSection> = {
  accueil: "application",
  general: "application",
  appearance: "application",
  process: "security",
  displays: "security",
  maintenance: "data",
};

export function normalizeSettingsSection(section: unknown): SettingsSection {
  if (typeof section !== "string") return "application";
  if ((SETTINGS_SECTIONS as string[]).includes(section)) {
    return section as SettingsSection;
  }
  return LEGACY_SETTINGS_SECTIONS[section] ?? "application";
}

export type DocTabKind = "macro" | "clicker"; // clicker kept for persisted workspace remap

export type DocTab = {
  id: string;
  kind: DocTabKind;
  resourceId: string;
  label: string;
  dirty?: boolean;
  pinned?: boolean;
};

export type ShellView =
  | { type: "empty" }
  | { type: "doc"; tabId: string }
  | { type: "settings"; section?: SettingsSection; returnTabId?: string | null };

export type WorkspaceState = {
  tabs: DocTab[];
  shellView: ShellView;
};

const STORAGE_KEY = "caster-workspace-tabs";
const LEGACY_STORAGE_KEY = "v2-workspace-tabs";

/** Session keep-alive cap for mounted MacroEditorView panes (no tab bar UX). */
export const MAX_MOUNTED_DOCS = 5;

function readStorageRaw(): string | null {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ??
      localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw && !localStorage.getItem(STORAGE_KEY)) {
      localStorage.setItem(STORAGE_KEY, raw);
    }
    return raw;
  } catch {
    return null;
  }
}

type Persisted = {
  tabs: DocTab[];
  activeTabId: string | null;
  shellView: ShellView["type"] | "home" | "library";
  settingsSection?: SettingsSection;
};

export function docTabId(kind: DocTabKind, resourceId: string): string {
  return `${kind}:${resourceId}`;
}

export function parseDocTabId(
  id: string,
): { kind: DocTabKind; resourceId: string } | null {
  const i = id.indexOf(":");
  if (i <= 0) return null;
  const kind = id.slice(0, i);
  if (kind !== "macro" && kind !== "clicker") return null;
  return { kind, resourceId: id.slice(i + 1) };
}

export function sortTabsForDisplay(tabs: DocTab[]): DocTab[] {
  const pinned = tabs.filter((t) => t.pinned);
  const rest = tabs.filter((t) => !t.pinned);
  return [...pinned, ...rest];
}

export function initialWorkspace(): WorkspaceState {
  return {
    tabs: [],
    shellView: { type: "empty" },
  };
}

function singleOpenTab(
  tabs: DocTab[],
  preferId: string | null | undefined,
): DocTab[] {
  if (tabs.length <= 1) return tabs;
  const keep =
    (preferId && tabs.find((t) => t.id === preferId)) ||
    tabs[tabs.length - 1]!;
  return [{ ...keep, pinned: undefined }];
}

export function loadWorkspace(): WorkspaceState {
  try {
    const raw = readStorageRaw();
    if (!raw) return initialWorkspace();
    const data = JSON.parse(raw) as Persisted;
    let tabs = Array.isArray(data.tabs) ? data.tabs.filter(isValidTab) : [];
    // Fusion: remapper les onglets clicker → macro (même resourceId après migrate).
    tabs = tabs.map((t) => {
      if (t.kind !== "clicker") return t;
      const id = docTabId("macro", t.resourceId);
      return { ...t, kind: "macro" as const, id };
    });
    const preferId =
      typeof data.activeTabId === "string"
        ? data.activeTabId.replace(/^clicker:/, "macro:")
        : null;
    tabs = singleOpenTab(tabs, preferId);
    if (data.shellView === "settings") {
      const returnTabId =
        preferId && preferId !== "home" && tabs.some((t) => t.id === preferId)
          ? preferId
          : tabs[0]?.id ?? null;
      return {
        tabs,
        shellView: {
          type: "settings",
          section: normalizeSettingsSection(data.settingsSection),
          returnTabId,
        },
      };
    }
    if (
      data.shellView === "doc" &&
      preferId &&
      tabs.some((t) => t.id === preferId)
    ) {
      return { tabs, shellView: { type: "doc", tabId: preferId } };
    }
    // Legacy home/library → empty (library is always visible as sidebar)
    if (tabs.length > 0) {
      return {
        tabs,
        shellView: { type: "doc", tabId: tabs[0]!.id },
      };
    }
    return { tabs, shellView: { type: "empty" } };
  } catch {
    return initialWorkspace();
  }
}

function isValidTab(t: DocTab): t is DocTab {
  return (
    typeof t.id === "string" &&
    (t.kind === "macro" || t.kind === "clicker") &&
    typeof t.resourceId === "string" &&
    typeof t.label === "string"
  );
}

export function persistWorkspace(state: WorkspaceState): void {
  try {
    // LRU keep-alive is session-only — persist the active doc only (single-doc UX).
    const active = activeDocTab(state);
    const tabs = active
      ? [
          {
            id: active.id,
            kind: active.kind,
            resourceId: active.resourceId,
            label: active.label,
            pinned: active.pinned || undefined,
          },
        ]
      : [];
    const payload: Persisted = {
      tabs,
      activeTabId: active?.id ?? null,
      shellView: state.shellView.type,
      settingsSection:
        state.shellView.type === "settings"
          ? state.shellView.section
          : undefined,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

/**
 * Pick a tab to evict when opening a new doc would exceed MAX_MOUNTED_DOCS.
 * Prefers oldest non-dirty, non-kept tab (tabs ordered oldest → MRU).
 */
export function pickLruEviction(
  tabs: DocTab[],
  keepId: string,
): DocTab | null {
  const candidates = tabs.filter((t) => t.id !== keepId && !t.pinned);
  if (candidates.length === 0) return null;
  const clean = candidates.find((t) => !t.dirty);
  return clean ?? candidates[0] ?? null;
}

/** Tab that would be unmounted when opening a doc not already in the LRU. */
export function previewOpenDocEviction(
  state: WorkspaceState,
  kind: DocTabKind,
  resourceId: string,
): DocTab | null {
  const id = docTabId(kind, resourceId);
  if (state.tabs.some((t) => t.id === id)) return null;
  if (state.tabs.length < MAX_MOUNTED_DOCS) return null;
  return pickLruEviction(state.tabs, id);
}

/**
 * Session LRU keep-alive: keep up to MAX_MOUNTED_DOCS editors mounted.
 * Tabs ordered oldest → MRU (active moved to end). No visible tab bar.
 */
export function openDocTab(
  state: WorkspaceState,
  kind: DocTabKind,
  resourceId: string,
  label: string,
): WorkspaceState {
  const id = docTabId(kind, resourceId);
  const exists = state.tabs.find((t) => t.id === id);
  const tab: DocTab = exists
    ? { ...exists, label, pinned: undefined }
    : { id, kind, resourceId, label, dirty: false };

  let tabs = exists
    ? [...state.tabs.filter((t) => t.id !== id), tab]
    : [...state.tabs, tab];

  while (tabs.length > MAX_MOUNTED_DOCS) {
    const victim = pickLruEviction(tabs, id);
    if (!victim) break;
    tabs = tabs.filter((t) => t.id !== victim.id);
  }

  return {
    tabs,
    shellView: { type: "doc", tabId: id },
  };
}

export function selectEmpty(state: WorkspaceState): WorkspaceState {
  return { ...state, shellView: { type: "empty" } };
}

export function selectDocTab(
  state: WorkspaceState,
  tabId: string,
): WorkspaceState {
  if (!state.tabs.some((t) => t.id === tabId)) return state;
  return { ...state, shellView: { type: "doc", tabId } };
}

export function openSettings(
  state: WorkspaceState,
  section: SettingsSection = "application",
): WorkspaceState {
  return {
    ...state,
    shellView: {
      type: "settings",
      section: normalizeSettingsSection(section),
      returnTabId: titleBarActiveTabId(state),
    },
  };
}

function resolveShellAfterClose(
  state: WorkspaceState,
  tabs: DocTab[],
  closedTabId: string,
): ShellView {
  if (state.shellView.type !== "doc" || state.shellView.tabId !== closedTabId) {
    return state.shellView;
  }
  const idx = state.tabs.findIndex((t) => t.id === closedTabId);
  const next = tabs[idx] ?? tabs[idx - 1] ?? tabs[0];
  return next ? { type: "doc", tabId: next.id } : { type: "empty" };
}

export function closeDocTab(
  state: WorkspaceState,
  tabId: string,
): WorkspaceState {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab || tab.pinned) return state;
  const idx = state.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return state;
  const tabs = state.tabs.filter((t) => t.id !== tabId);
  return { tabs, shellView: resolveShellAfterClose(state, tabs, tabId) };
}

export function closeOtherDocTabs(
  state: WorkspaceState,
  keepTabId: string,
): WorkspaceState {
  if (!state.tabs.some((t) => t.id === keepTabId)) return state;
  const tabs = state.tabs.filter((t) => t.id === keepTabId || t.pinned);
  let shellView = state.shellView;
  if (state.shellView.type === "doc") {
    const activeTabId = state.shellView.tabId;
    if (!tabs.some((t) => t.id === activeTabId)) {
      shellView = { type: "doc", tabId: keepTabId };
    }
  }
  return { tabs, shellView };
}

export function closeDocTabsToRight(
  state: WorkspaceState,
  fromTabId: string,
): WorkspaceState {
  const idx = state.tabs.findIndex((t) => t.id === fromTabId);
  if (idx < 0) return state;
  const tabs = state.tabs.filter((t, i) => i <= idx || t.pinned);
  let shellView = state.shellView;
  if (state.shellView.type === "doc") {
    const activeId = state.shellView.tabId;
    if (!tabs.some((t) => t.id === activeId)) {
      shellView = { type: "doc", tabId: fromTabId };
    }
  }
  return { tabs, shellView };
}

export function closeAllDocTabs(state: WorkspaceState): WorkspaceState {
  const tabs = state.tabs.filter((t) => t.pinned);
  if (tabs.length === state.tabs.length && state.shellView.type === "empty") {
    return state;
  }
  let shellView: ShellView = { type: "empty" };
  if (state.shellView.type === "doc") {
    const activeTabId = state.shellView.tabId;
    const active = state.tabs.find((t) => t.id === activeTabId);
    if (active?.pinned) {
      shellView = { type: "doc", tabId: active.id };
    } else if (tabs.length > 0) {
      shellView = { type: "doc", tabId: tabs[tabs.length - 1]!.id };
    }
  }
  return { tabs, shellView };
}

export function tabsClosedBy(
  before: WorkspaceState,
  after: WorkspaceState,
): DocTab[] {
  const afterIds = new Set(after.tabs.map((t) => t.id));
  return before.tabs.filter((t) => !afterIds.has(t.id));
}

export function toggleTabPin(
  state: WorkspaceState,
  tabId: string,
): WorkspaceState {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return state;
  const pinned = !tab.pinned;
  const updated = { ...tab, pinned };
  const rest = state.tabs.filter((t) => t.id !== tabId);
  if (pinned) {
    let insertAt = 0;
    for (let i = rest.length - 1; i >= 0; i--) {
      if (rest[i]!.pinned) {
        insertAt = i + 1;
        break;
      }
    }
    rest.splice(insertAt, 0, updated);
  } else {
    const insertAt = rest.findIndex((t) => !t.pinned);
    rest.splice(insertAt >= 0 ? insertAt : rest.length, 0, updated);
  }
  return { ...state, tabs: rest };
}

export function reorderDocTabs(
  state: WorkspaceState,
  fromTabId: string,
  insertBeforeTabId: string | null,
): WorkspaceState {
  const from = state.tabs.find((t) => t.id === fromTabId);
  if (!from) return state;
  const pinGroup = Boolean(from.pinned);

  if (insertBeforeTabId != null) {
    const before = state.tabs.find((t) => t.id === insertBeforeTabId);
    if (!before || Boolean(before.pinned) !== pinGroup) return state;
    if (fromTabId === insertBeforeTabId) return state;
  }

  const tabs = [...state.tabs];
  const fromIdx = tabs.findIndex((t) => t.id === fromTabId);
  if (fromIdx < 0) return state;

  let insertAt: number;
  if (insertBeforeTabId == null) {
    let lastInGroup = -1;
    for (let i = 0; i < tabs.length; i++) {
      if (Boolean(tabs[i]!.pinned) === pinGroup) lastInGroup = i;
    }
    insertAt = lastInGroup + 1;
  } else {
    insertAt = tabs.findIndex((t) => t.id === insertBeforeTabId);
    if (insertAt < 0) return state;
  }

  if (fromIdx === insertAt || fromIdx + 1 === insertAt) return state;

  const [item] = tabs.splice(fromIdx, 1);
  const adjusted = fromIdx < insertAt ? insertAt - 1 : insertAt;
  tabs.splice(adjusted, 0, item!);
  return { ...state, tabs };
}

export function renameDocTab(
  state: WorkspaceState,
  tabId: string,
  newResourceId: string,
  newLabel: string,
): WorkspaceState {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return state;
  const newId = docTabId(tab.kind, newResourceId);
  let shellView = state.shellView;
  if (state.shellView.type === "doc" && state.shellView.tabId === tabId) {
    shellView = { type: "doc", tabId: newId };
  }
  return {
    ...state,
    shellView,
    tabs: state.tabs.map((t) =>
      t.id === tabId
        ? { ...t, id: newId, resourceId: newResourceId, label: newLabel }
        : t,
    ),
  };
}

export function nextDocTabId(
  state: WorkspaceState,
  currentId: string | null,
): string | null {
  const ordered = sortTabsForDisplay(state.tabs);
  if (ordered.length === 0) return null;
  if (!currentId) return ordered[0]!.id;
  const idx = ordered.findIndex((t) => t.id === currentId);
  if (idx < 0) return ordered[0]!.id;
  return ordered[(idx + 1) % ordered.length]!.id;
}

export function prevDocTabId(
  state: WorkspaceState,
  currentId: string | null,
): string | null {
  const ordered = sortTabsForDisplay(state.tabs);
  if (ordered.length === 0) return null;
  if (!currentId) return ordered[ordered.length - 1]!.id;
  const idx = ordered.findIndex((t) => t.id === currentId);
  if (idx < 0) return ordered[ordered.length - 1]!.id;
  return ordered[(idx - 1 + ordered.length) % ordered.length]!.id;
}

export function setTabDirty(
  state: WorkspaceState,
  tabId: string,
  dirty: boolean,
): WorkspaceState {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab || Boolean(tab.dirty) === dirty) return state;
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, dirty } : t)),
  };
}

export function setTabLabel(
  state: WorkspaceState,
  tabId: string,
  label: string,
): WorkspaceState {
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab || tab.label === label) return state;
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, label } : t)),
  };
}

export function activeDocTab(state: WorkspaceState): DocTab | null {
  const view = state.shellView;
  if (view.type !== "doc") return null;
  return state.tabs.find((t) => t.id === view.tabId) ?? null;
}

export function titleBarActiveTabId(state: WorkspaceState): string | null {
  if (state.shellView.type === "doc") return state.shellView.tabId;
  return null;
}

export function titleBarHighlightTabId(state: WorkspaceState): string | null {
  if (state.shellView.type === "settings") {
    const id = state.shellView.returnTabId ?? null;
    if (id && state.tabs.some((t) => t.id === id)) return id;
    return null;
  }
  return titleBarActiveTabId(state);
}
