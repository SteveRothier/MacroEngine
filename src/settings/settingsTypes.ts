import type { UiLocalePref } from "../i18n/locales";

/** Nested app preference groups (mirrored from engine `AppSettings`). */

export type StartupView = "home" | "lastDocument";
export type UiDensity = "comfortable" | "compact";
export type AccentTheme = "copper" | "lavender" | "default" | "blue" | "teal";
export type UiLocale = UiLocalePref;

export type WindowBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Library confirmations + visibility prefs (legacy name `accueil`). */
export type AccueilPrefs = {
  rememberCollapsedSections: boolean;
  openOnSingleClick: boolean;
  confirmTrash: boolean;
  confirmDeleteFolder: boolean;
  syncLibrarySortOnReorder: boolean;
  dragThresholdPx: number;
};

export type ShellPrefs = {
  startupView: StartupView;
  restoreWorkspaceTabs: boolean;
  /** Launch hidden in tray when started with Windows (not minimize-to-tray). */
  startInTray: boolean;
  recentListMax: number;
  warnOnUnsavedQuit: boolean;
  alwaysOnTop: boolean;
  confirmQuitIfRunning: boolean;
  goHomeAfterEmergency: boolean;
  toastOnFinish: boolean;
  trayRelaunchLast: boolean;
  rememberWindowBounds: boolean;
  windowBounds: WindowBounds | null;
  uiLocale: UiLocale;
  lastClickerId: string | null;
  lastMacroId: string | null;
  /** Max retained journal lines (40–500, default 80). */
  journalMaxLines: number;
};

export type AutomationPrefs = {
  confirmLaunchFromHome: boolean;
  confirmStopSession: boolean;
  autoSaveBeforeRun: boolean;
  runFromRequiresSelection: boolean;
  focusFollowsRun: boolean;
  soundOnFinish: boolean;
};

export type ConfirmationsPrefs = {
  deleteAction: boolean;
  closeDirtyTab: boolean;
  resetClicker: boolean;
  confirmSensitiveActions: boolean;
};

export type ActionListColumn = "index" | "command" | "value" | "code" | "comment";

export type AppearancePrefs = {
  density: UiDensity;
  reduceMotion: boolean;
  fontScale: number;
  accent: AccentTheme;
  highContrast?: boolean;
  visibleColumns?: ActionListColumn[];
  bottomTabs?: string[];
};

export const DEFAULT_ACCUEIL_PREFS: AccueilPrefs = {
  rememberCollapsedSections: true,
  openOnSingleClick: true,
  confirmTrash: true,
  confirmDeleteFolder: true,
  syncLibrarySortOnReorder: true,
  dragThresholdPx: 6,
};

export const DEFAULT_SHELL_PREFS: ShellPrefs = {
  startupView: "lastDocument",
  restoreWorkspaceTabs: true,
  startInTray: false,
  recentListMax: 12,
  warnOnUnsavedQuit: true,
  alwaysOnTop: false,
  confirmQuitIfRunning: true,
  goHomeAfterEmergency: false,
  toastOnFinish: true,
  trayRelaunchLast: true,
  rememberWindowBounds: true,
  windowBounds: null,
  uiLocale: "system",
  lastClickerId: null,
  lastMacroId: null,
  journalMaxLines: 80,
};

export const DEFAULT_AUTOMATION_PREFS: AutomationPrefs = {
  confirmLaunchFromHome: false,
  confirmStopSession: false,
  autoSaveBeforeRun: true,
  runFromRequiresSelection: true,
  focusFollowsRun: false,
  soundOnFinish: false,
};

export const DEFAULT_CONFIRMATIONS_PREFS: ConfirmationsPrefs = {
  deleteAction: true,
  closeDirtyTab: true,
  resetClicker: true,
  confirmSensitiveActions: true,
};

export const DEFAULT_APPEARANCE_PREFS: AppearancePrefs = {
  density: "compact",
  reduceMotion: false,
  fontScale: 1,
  accent: "blue",
  highContrast: false,
  visibleColumns: ["index", "command", "value", "code", "comment"],
  bottomTabs: ["journal", "variables", "timeline", "compare", "tests", "errors", "perf"],
};

export function mergeAccueilPrefs(
  partial?: Partial<AccueilPrefs> | null,
): AccueilPrefs {
  const merged = { ...DEFAULT_ACCUEIL_PREFS, ...partial };
  // Drop legacy Accueil-only fields still present in older settings.json.
  const legacy = merged as AccueilPrefs & {
    doubleClickDelayMs?: number;
    defaultSortBy?: unknown;
    defaultSortDir?: unknown;
    defaultFilter?: unknown;
    accueilLayout?: unknown;
    showScriptsInAll?: unknown;
    showModulesInAll?: unknown;
    hideScriptLanguages?: unknown;
  };
  delete legacy.doubleClickDelayMs;
  delete legacy.defaultSortBy;
  delete legacy.defaultSortDir;
  delete legacy.defaultFilter;
  delete legacy.accueilLayout;
  delete legacy.showScriptsInAll;
  delete legacy.showModulesInAll;
  delete legacy.hideScriptLanguages;
  return merged;
}

export function mergeShellPrefs(partial?: Partial<ShellPrefs> | null): ShellPrefs {
  const legacy = partial as
    | (Partial<ShellPrefs> & { minimizeToTray?: boolean })
    | null
    | undefined;
  const merged = { ...DEFAULT_SHELL_PREFS, ...partial };
  if (legacy && legacy.startInTray === undefined && typeof legacy.minimizeToTray === "boolean") {
    merged.startInTray = legacy.minimizeToTray;
  }
  delete (merged as ShellPrefs & { minimizeToTray?: boolean }).minimizeToTray;
  if (partial && "windowBounds" in partial) {
    merged.windowBounds = partial.windowBounds ?? null;
  }
  const n = Number(merged.journalMaxLines);
  merged.journalMaxLines = Number.isFinite(n)
    ? Math.min(500, Math.max(40, Math.round(n)))
    : DEFAULT_SHELL_PREFS.journalMaxLines;
  const recent = Number(merged.recentListMax);
  merged.recentListMax = Number.isFinite(recent)
    ? Math.min(50, Math.max(1, Math.round(recent)))
    : DEFAULT_SHELL_PREFS.recentListMax;
  delete (merged as ShellPrefs & { lastScriptId?: unknown }).lastScriptId;
  return merged;
}

export function mergeAutomationPrefs(
  partial?: Partial<AutomationPrefs> | null,
): AutomationPrefs {
  return { ...DEFAULT_AUTOMATION_PREFS, ...partial };
}

export function mergeConfirmationsPrefs(
  partial?: Partial<ConfirmationsPrefs> | null,
): ConfirmationsPrefs {
  const merged = { ...DEFAULT_CONFIRMATIONS_PREFS, ...partial };
  // Drop legacy purgeTrash (soft-trash removed).
  delete (merged as ConfirmationsPrefs & { purgeTrash?: unknown }).purgeTrash;
  return merged;
}

export function mergeAppearancePrefs(
  partial?: Partial<AppearancePrefs> | null,
): AppearancePrefs {
  const merged = { ...DEFAULT_APPEARANCE_PREFS, ...partial };
  const accent = merged.accent as string;
  if (
    accent !== "copper" &&
    accent !== "lavender" &&
    accent !== "default" &&
    accent !== "blue" &&
    accent !== "teal"
  ) {
    merged.accent = "blue";
  }
  const cols = DEFAULT_APPEARANCE_PREFS.visibleColumns ?? [];
  const incomingCols = Array.isArray(merged.visibleColumns)
    ? merged.visibleColumns.filter((c): c is ActionListColumn =>
        cols.includes(c),
      )
    : cols;
  merged.visibleColumns = incomingCols.length > 0 ? incomingCols : cols;
  const tabs = DEFAULT_APPEARANCE_PREFS.bottomTabs ?? [];
  const incomingTabs = Array.isArray(merged.bottomTabs)
    ? merged.bottomTabs.filter((t) => tabs.includes(t))
    : tabs;
  merged.bottomTabs = incomingTabs.length > 0 ? incomingTabs : tabs;
  return merged;
}
