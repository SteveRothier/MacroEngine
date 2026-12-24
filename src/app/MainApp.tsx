import { useCallback, useEffect, useRef, useState, lazy, Suspense } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  type EngineStatus,
  type HotkeyBindings,
  vkLabel,
} from "../macros/types";
import {
  mergeAccueilPrefs,
  mergeAppearancePrefs,
  mergeAutomationPrefs,
  mergeConfirmationsPrefs,
  mergeShellPrefs,
  type AccueilPrefs,
  type AppearancePrefs,
  type AutomationPrefs,
  type ConfirmationsPrefs,
  type ShellPrefs,
} from "../settings/settingsTypes";
import {
  WorkspaceLibrary,
  type LibraryCreateRequest,
} from "../library/WorkspaceLibrary";
import { RunJournalDock } from "../runs/RunJournalDock";
import { useEngineLog } from "../runs/useEngineLog";
import { useZoneFeedbackToasts } from "../clicker/useZoneFeedbackToasts";
import { usePixelFeedbackToasts } from "../clicker/usePixelFeedbackToasts";
import {
  AppShell,
  ToastProvider,
  useToast,
  WindowTitleBar,
  type BarContextAction,
  type StatusBarState,
} from "../ui/shell";
import { TitleBarProvider, useTitleBarContext } from "../ui/shell/TitleBarContext";
import {
  ConfirmHost,
  confirmAction,
  PromptHost,
} from "../ui";
import { applyTheme, normalizeTheme, readStoredTheme, type ThemeMode } from "../theme";
import { LocaleProvider, useT } from "../i18n";
import { loadLastStudio, pushRecent, saveLastStudio } from "./recent";
import type { SettingsSection } from "./types";
import type { AppSettings } from "../clicker/clickerTypes";
import {
  loadMacroEditor,
  loadSettingsView,
  prefetchEditor,
} from "./lazyEditors";
import {
  activeDocTab,
  closeAllDocTabs,
  closeDocTab,
  loadWorkspace,
  openDocTab,
  openSettings,
  persistWorkspace,
  previewOpenDocEviction,
  renameDocTab,
  selectEmpty,
  setTabDirty,
  setTabLabel,
  tabsClosedBy,
  type DocTabKind,
  type WorkspaceState,
} from "./workspaces";
import { flushMacroEditor } from "../macros/macroEditorFlush";
import { dropEditorSession } from "../macros/macroEditorSessionCache";
import { RunSessionTimerProvider } from "./RunSessionTimerContext";

const MacroEditorView = lazy(async () => {
  const m = await loadMacroEditor();
  return { default: m.MacroEditorView };
});
const SettingsView = lazy(async () => {
  const m = await loadSettingsView();
  return { default: m.SettingsView };
});

function EditorSuspenseFallback() {
  return <div className="caster-editor-suspense" aria-busy="true" />;
}

const JOURNAL_OPEN_KEY = "caster-journal-open";
const LEGACY_JOURNAL_OPEN_KEY = "v2-journal-open";
const LIBRARY_WIDTH_KEY = "caster-library-width";
const IDLE_TIMER_LABEL = "00:00:00";

function readJournalOpen(): boolean {
  try {
    const raw =
      localStorage.getItem(JOURNAL_OPEN_KEY) ??
      localStorage.getItem(LEGACY_JOURNAL_OPEN_KEY);
    if (raw != null && localStorage.getItem(JOURNAL_OPEN_KEY) == null) {
      localStorage.setItem(JOURNAL_OPEN_KEY, raw);
    }
    return raw === "true";
  } catch {
    return false;
  }
}

function readLibraryWidth(): number {
  try {
    const raw = localStorage.getItem(LIBRARY_WIDTH_KEY);
    const n = raw ? Number(raw) : 250;
    if (!Number.isFinite(n)) return 250;
    return Math.max(190, Math.min(360, Math.round(n)));
  } catch {
    return 250;
  }
}

function formatSessionTimer(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

const DEFAULT_HOTKEYS: HotkeyBindings = {
  actionVk: 0x75,
  actionCtrl: false,
  actionAlt: false,
  actionShift: false,
  macroVk: 0x78,
  emergencyVk: 0x77,
};

function playFinishBeep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
    window.setTimeout(() => void ctx.close(), 200);
  } catch {
    /* ignore */
  }
}

export function MainApp() {
  const [uiLocalePref, setUiLocalePref] = useState(() => mergeShellPrefs().uiLocale);
  return (
    <LocaleProvider
      preference={uiLocalePref}
      onPreferenceChange={setUiLocalePref}
    >
      <TitleBarProvider>
        <ToastProvider>
          <MainAppInner onUiLocalePrefChange={setUiLocalePref} />
        </ToastProvider>
      </TitleBarProvider>
    </LocaleProvider>
  );
}

function MainAppInner({
  onUiLocalePrefChange,
}: {
  onUiLocalePrefChange: (pref: ShellPrefs["uiLocale"]) => void;
}) {
  const toast = useToast();
  const t = useT();
  const titleBarCtx = useTitleBarContext();
  const [shellPrefs, setShellPrefs] = useState<ShellPrefs>(() => mergeShellPrefs());
  const [automationPrefs, setAutomationPrefs] = useState<AutomationPrefs>(() =>
    mergeAutomationPrefs(),
  );
  const [accueilPrefs, setAccueilPrefs] = useState<AccueilPrefs>(() =>
    mergeAccueilPrefs(),
  );
  const [appearancePrefs, setAppearancePrefs] = useState<AppearancePrefs>(() =>
    mergeAppearancePrefs(),
  );
  const [confirmationsPrefs, setConfirmationsPrefs] = useState<ConfirmationsPrefs>(
    () => mergeConfirmationsPrefs(),
  );
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => loadWorkspace());
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const [hotkeys, setHotkeys] = useState<HotkeyBindings>(DEFAULT_HOTKEYS);
  const [status, setStatus] = useState<EngineStatus>({
    state: "idle",
    cancelled: false,
    message: null,
  });
  const prevEngineState = useRef(status.state);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("application");
  const [refreshKey, setRefreshKey] = useState(0);
  const { lines: journalLines, clear: clearJournal } = useEngineLog(
    shellPrefs.journalMaxLines,
  );
  useZoneFeedbackToasts();
  usePixelFeedbackToasts();
  const [journalOpen, setJournalOpen] = useState(readJournalOpen);
  const [libraryWidth, setLibraryWidth] = useState(readLibraryWidth);
  const [sessionElapsedMs, setSessionElapsedMs] = useState(0);
  const sessionStartedAt = useRef<number | null>(null);

  const running = status.state === "running" || status.state === "paused";
  const statusBarState: StatusBarState =
    status.state === "running"
      ? "running"
      : status.state === "paused"
        ? "paused"
        : status.state === "error"
          ? "error"
          : "idle";
  const activeDoc = activeDocTab(workspace);
  const applyStatus = useCallback((next: EngineStatus) => {
    setStatus((prev) =>
      prev.state === next.state &&
      prev.cancelled === next.cancelled &&
      prev.message === next.message &&
      prev.sessionKind === next.sessionKind &&
      prev.sessionName === next.sessionName
        ? prev
        : next,
    );
  }, []);
  const sessionTimerLabel =
    running || sessionElapsedMs > 0
      ? formatSessionTimer(sessionElapsedMs)
      : IDLE_TIMER_LABEL;
  const refresh = useCallback(async () => {
    const next = await invoke<EngineStatus>("get_engine_state");
    applyStatus(next);
  }, [applyStatus]);

  const bumpRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  const [libraryCreateRequest, setLibraryCreateRequest] =
    useState<LibraryCreateRequest | null>(null);
  const requestLibraryCreate = useCallback(
    (kind: LibraryCreateRequest["kind"]) => {
      setLibraryCreateRequest({ kind, nonce: Date.now() });
    },
    [],
  );
  useEffect(() => {
    if (status.state === "running") {
      if (sessionStartedAt.current == null) {
        sessionStartedAt.current = Date.now();
      }
      const tick = () => {
        const start = sessionStartedAt.current ?? Date.now();
        setSessionElapsedMs(Date.now() - start);
      };
      tick();
      const id = window.setInterval(tick, 1000);
      return () => window.clearInterval(id);
    }
    if (status.state === "paused") {
      return;
    }
    sessionStartedAt.current = null;
    setSessionElapsedMs(0);
  }, [status.state]);

  const onLibraryWidthChange = useCallback((w: number) => {
    setLibraryWidth(w);
    try {
      localStorage.setItem(LIBRARY_WIDTH_KEY, String(w));
    } catch {
      /* ignore */
    }
  }, []);

  const onThemeChange = useCallback((next: ThemeMode) => {
    setTheme(next);
    applyTheme(next);
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    persistWorkspace(workspace);
  }, [workspace]);

  useEffect(() => {
    void invoke("migrate_clickers_to_macros_cmd").then(() => bumpRefresh()).catch(() => {
      /* best-effort one-shot */
    });
  }, [bumpRefresh]);

  useEffect(() => {
    void refresh();
    let un: (() => void) | undefined;
    void listen("engine://status", () => void refresh()).then((fn) => {
      un = fn;
    });
    // Event-driven status; slow poll only as a safety net (was 400ms → all editors re-render).
    const t = window.setInterval(() => void refresh(), 3000);
    return () => {
      un?.();
      window.clearInterval(t);
    };
  }, [refresh]);

  useEffect(() => {
    void invoke("set_confirm_sensitive_actions", {
      on: confirmationsPrefs.confirmSensitiveActions,
    }).catch(() => undefined);
  }, [confirmationsPrefs.confirmSensitiveActions]);

  useEffect(() => {
    let un: (() => void) | undefined;
    void listen<{ name?: string }>("engine://need-sensitive-confirm", (e) => {
      const name = e.payload.name?.trim();
      if (!name) return;
      void (async () => {
        const ok = await confirmAction({
          title: t("macros.toast.confirmSensitiveTitle"),
          message: t("macros.toast.confirmSensitiveMessage"),
          confirmLabel: t("macros.toast.confirmSensitiveOk"),
          danger: true,
        });
        if (!ok) return;
        const { getActiveProfile, profileOwnsItem } = await import(
          "../profiles/profileStore"
        );
        const profile = getActiveProfile();
        const seedVars =
          profile &&
          (profile.macroIds.length === 0 ||
            profileOwnsItem(profile, "macro", name))
            ? profile.initialVars
            : undefined;
        try {
          const st = await invoke<EngineStatus>("launch_saved_macro", {
            name,
            confirmSensitive: true,
            seedVars,
          });
          applyStatus(st);
        } catch {
          /* toast handled by status */
        }
      })();
    }).then((fn) => {
      un = fn;
    });
    return () => un?.();
  }, [applyStatus, t]);

  useEffect(() => {
    const id = window.setInterval(() => {
      void (async () => {
        try {
          const exe = await invoke<string | null>("get_foreground_exe");
          if (!exe) return;
          const needle = exe.toLowerCase();
          const { listProfiles, getActiveProfileId, setActiveProfileId } =
            await import("../profiles/profileStore");
          const match = listProfiles().find(
            (p) =>
              p.autoActivate &&
              p.apps.some((a) => {
                const n = a.trim().toLowerCase();
                return n && (needle === n || needle.includes(n));
              }),
          );
          if (match && getActiveProfileId() !== match.id) {
            setActiveProfileId(match.id);
          }
        } catch {
          /* ignore */
        }
      })();
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    void invoke<AppSettings>("get_settings")
      .then((s) => {
        if (s.theme != null) {
          onThemeChange(normalizeTheme(s.theme));
        }
        if (typeof s.journalOpen === "boolean") setJournalOpen(s.journalOpen);
        const sh = mergeShellPrefs(s.shell);
        setShellPrefs(sh);
        onUiLocalePrefChange(sh.uiLocale);
        setAutomationPrefs(mergeAutomationPrefs(s.automation));
        setAccueilPrefs(mergeAccueilPrefs(s.accueil));
        setAppearancePrefs(mergeAppearancePrefs(s.appearance));
        setConfirmationsPrefs(mergeConfirmationsPrefs(s.confirmations));
        void invoke("set_confirm_sensitive_actions", {
          on: mergeConfirmationsPrefs(s.confirmations).confirmSensitiveActions,
        }).catch(() => undefined);
        if (!sh.restoreWorkspaceTabs) {
          setWorkspace((ws) => selectEmpty({ ...ws, tabs: [] }));
        } else if (sh.startupView === "lastDocument") {
          const last = loadLastStudio();
          if (last) {
            setWorkspace((ws) =>
              openDocTab(ws, last.kind, last.id, last.id),
            );
          }
        }
        // Re-fetch library after settings/IPC are confirmed ready (avoids
        // empty sidebar when the first home invoke raced the backend boot).
        bumpRefresh();
      })
      .catch(() => undefined);
    void invoke<HotkeyBindings>("get_hotkey_bindings")
      .then(setHotkeys)
      .catch(() => undefined);
  }, [bumpRefresh, onThemeChange]);

  const persistShell = useCallback(async (partial: Partial<AppSettings>) => {
    try {
      const current = await invoke<AppSettings>("get_settings");
      await invoke("save_app_settings", { settings: { ...current, ...partial } });
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const prev = prevEngineState.current;
    prevEngineState.current = status.state;
    const wasActive = prev === "running" || prev === "paused";
    if (wasActive && status.state === "idle") {
      if (shellPrefs.toastOnFinish) {
        toast.success(t("shell.sessionEnded"));
      }
      if (automationPrefs.soundOnFinish) {
        playFinishBeep();
      }
    }
    if (status.state === "error") {
      const msg = status.message ?? "";
      if (/ocr:\s*engine unavailable|ocr:\s*unsupported platform/i.test(msg)) {
        toast.error(t("macros.toast.ocrUnavailable"));
      }
    }
    if (prev !== "running" && status.state === "running" && automationPrefs.focusFollowsRun) {
      setJournalOpen(true);
      void persistShell({ journalOpen: true });
    }
  }, [
    automationPrefs.focusFollowsRun,
    automationPrefs.soundOnFinish,
    persistShell,
    shellPrefs.toastOnFinish,
    status.message,
    status.state,
    t,
    toast,
  ]);

  useEffect(() => {
    let un: (() => void) | undefined;
    void listen("app://confirm-quit", () => {
      void (async () => {
        const sessionActive = status.state === "running" || status.state === "paused";
        const dirtyTabs = workspace.tabs.filter((tab) => tab.dirty);
        let message: string | null = null;
        if (sessionActive && shellPrefs.confirmQuitIfRunning) {
          message = t("shell.quitMessage");
        } else if (dirtyTabs.length > 0 && shellPrefs.warnOnUnsavedQuit) {
          message = t("shell.quitUnsavedMessage");
        }
        if (!message) {
          void invoke("confirm_app_exit");
          return;
        }
        const ok = await confirmAction({
          title: t("shell.quitTitle"),
          message,
          confirmLabel: t("shell.quitConfirm"),
          danger: true,
        });
        if (ok) void invoke("confirm_app_exit");
      })();
    }).then((fn) => {
      un = fn;
    });
    return () => un?.();
  }, [
    shellPrefs.confirmQuitIfRunning,
    shellPrefs.warnOnUnsavedQuit,
    status.state,
    t,
    workspace.tabs,
  ]);

  const rememberLastRun = useCallback(
    async (kind: "macro" | "clicker", id: string) => {
      try {
        const current = await invoke<AppSettings>("get_settings");
        const nextShell = mergeShellPrefs({
          ...current.shell,
          ...(kind === "clicker"
            ? { lastClickerId: id }
            : { lastMacroId: id }),
        });
        setShellPrefs(nextShell);
        await invoke("save_app_settings", {
          settings: { ...current, shell: nextShell },
        });
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  const openDoc = useCallback(
    async (kind: DocTabKind, resourceId: string, label?: string) => {
      // Fusion: clicker presets open as macros (migrated / click.loop).
      const resolvedKind: DocTabKind = kind === "clicker" ? "macro" : kind;
      prefetchEditor(resolvedKind);
      // Switch keeps dirty panes mounted — only flush when LRU eviction unmounts one.
      const evicted = previewOpenDocEviction(
        workspaceRef.current,
        resolvedKind,
        resourceId,
      );
      if (evicted?.dirty) {
        await flushMacroEditor(evicted.resourceId);
      }
      if (evicted) {
        dropEditorSession(evicted.resourceId);
      }
      setWorkspace((ws) => {
        const next = openDocTab(
          ws,
          resolvedKind,
          resourceId,
          label ?? resourceId,
        );
        if (resolvedKind === "macro") {
          pushRecent({
            id: resourceId,
            kind: "macro",
            label: label ?? resourceId,
          });
          saveLastStudio({ id: resourceId, kind: "macro" });
          void rememberLastRun("macro", resourceId);
        }
        return next;
      });
    },
    [rememberLastRun],
  );

  const goSettings = useCallback((section: SettingsSection = "application") => {
    setSettingsSection(section);
    setWorkspace((ws) => openSettings(ws, section));
  }, []);

  const onTabClose = useCallback(
    async (tabId: string) => {
      const tab = workspace.tabs.find((t) => t.id === tabId);
      if (!tab) return;
      if (tab.dirty && confirmationsPrefs.closeDirtyTab) {
        const ok = await confirmAction({
          title: t("shell.closeTitle"),
          message: t("shell.closeDirty", { label: tab.label }),
          confirmLabel: t("shell.closeConfirm"),
          danger: true,
        });
        if (!ok) return;
      }
      setWorkspace((ws) => closeDocTab(ws, tabId));
    },
    [confirmationsPrefs.closeDirtyTab, t, workspace.tabs],
  );

  const applyBatchTabClose = useCallback(
    async (apply: (ws: WorkspaceState) => WorkspaceState) => {
      const closing = tabsClosedBy(workspace, apply(workspace));
      if (closing.length === 0) return;
      const dirty = closing.filter((t) => t.dirty);
      if (dirty.length > 0 && confirmationsPrefs.closeDirtyTab) {
        const message =
          dirty.length === 1
            ? t("shell.closeDirty", { label: dirty[0]!.label })
            : t("shell.closeDirtyMany", {
                n: dirty.length,
                names: dirty.map((tab) => tab.label).join(", "),
              });
        const ok = await confirmAction({
          title: t("shell.closeTitle"),
          message,
          confirmLabel: t("shell.closeConfirm"),
          danger: true,
        });
        if (!ok) return;
      }
      setWorkspace(apply);
    },
    [confirmationsPrefs.closeDirtyTab, t, workspace],
  );

  const onActiveDocDirtyChange = useCallback(
    (resourceId: string, dirty: boolean) => {
      setWorkspace((ws) => {
        const tab = ws.tabs.find((t) => t.resourceId === resourceId);
        if (!tab) return ws;
        return setTabDirty(ws, tab.id, dirty);
      });
    },
    [],
  );

  const activeDocTabId = activeDoc?.id;
  const onMacroRenamed = useCallback(
    (_from: string, to: string) => {
      if (!activeDocTabId) return;
      setWorkspace((ws) => renameDocTab(ws, activeDocTabId, to, to));
      bumpRefresh();
    },
    [activeDocTabId, bumpRefresh],
  );
  const onOpenMacroFromEditor = useCallback(
    (id: string, label?: string) => {
      void openDoc("macro", id, label ?? id);
    },
    [openDoc],
  );
  const onOpenProcessSettings = useCallback(() => {
    goSettings("security");
  }, [goSettings]);
  const editorHotkeyHint = `${vkLabel(hotkeys.macroVk)} · ${t("shell.exec.run")}`;

  const activeDocId = activeDoc?.id;
  const activeDocLabel = activeDoc?.label;
  const pageTitle = titleBarCtx?.pageTitle;

  useEffect(() => {
    if (!activeDocId || !pageTitle) return;
    const title = pageTitle.trim();
    if (!title || title === activeDocLabel) return;
    setWorkspace((ws) => setTabLabel(ws, activeDocId, title));
  }, [activeDocId, activeDocLabel, pageTitle]);

  const onCreateMacro = useCallback(() => {
    requestLibraryCreate("macro");
  }, [requestLibraryCreate]);

  const onBarContextAction = useCallback(
    async (action: BarContextAction) => {
      switch (action) {
        case "createMacro":
          await onCreateMacro();
          return;
        case "closeAll":
          await applyBatchTabClose(closeAllDocTabs);
          return;
      }
    },
    [applyBatchTabClose, onCreateMacro],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key === "w" && !e.shiftKey) {
        if (workspace.shellView.type !== "doc") return;
        e.preventDefault();
        void onTabClose(workspace.shellView.tabId);
        return;
      }

      if (e.key === "t" && !e.shiftKey) {
        e.preventDefault();
        void onCreateMacro();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCreateMacro, onTabClose, workspace.shellView]);

  const showSettings = workspace.shellView.type === "settings";
  const showEmpty =
    !showSettings &&
    (workspace.shellView.type === "empty" || workspace.tabs.length === 0);
  const activeLibKey = activeDoc
    ? `${activeDoc.kind}:${activeDoc.resourceId}`
    : null;
  const libraryRunningSession =
    running &&
    status.sessionName?.trim() &&
    (status.sessionKind === "macro" || status.sessionKind === "clicker")
      ? {
          kind: status.sessionKind,
          name: status.sessionName.trim(),
        }
      : null;

  const stageInner = (() => {
    const settingsPane = showSettings ? (
      <SettingsView
        section={
          workspace.shellView.type === "settings"
            ? (workspace.shellView.section ?? settingsSection)
            : settingsSection
        }
        onSectionChange={(s) => {
          setSettingsSection(s);
          setWorkspace((ws) => openSettings(ws, s));
        }}
        theme={theme}
        onThemeChange={onThemeChange}
        onHotkeysChange={setHotkeys}
        running={running}
        journalOpen={journalOpen}
        onJournalOpenChange={(v) => {
          setJournalOpen(v);
          void persistShell({ journalOpen: v });
        }}
        onShellPrefsChange={(prefs) => {
          setShellPrefs(prefs);
          onUiLocalePrefChange(prefs.uiLocale);
        }}
        onAutomationPrefsChange={setAutomationPrefs}
        onAccueilPrefsChange={setAccueilPrefs}
        onAppearancePrefsChange={setAppearancePrefs}
        onConfirmationsPrefsChange={setConfirmationsPrefs}
      />
    ) : null;

    const emptyPane = showEmpty ? (
      <div className="caster-stage-empty">
        <h2 className="caster-stage-empty-title">
          {t("shell.library.emptyTitle")}
        </h2>
        <p className="caster-stage-empty-lead">
          {t("shell.library.emptyLead")}
        </p>
        <div className="caster-stage-empty-actions">
          <button
            type="button"
            className="caster-btn caster-btn-primary"
            onClick={() => void onCreateMacro()}
          >
            {t("shell.newMacro")}
          </button>
        </div>
      </div>
    ) : null;

    // One stable editor instance — macro switches update props + session cache
    // so ActionInsertRail / titlebar / layout never remount.
    const showDoc =
      workspace.shellView.type === "doc" && activeDoc != null;
    const docPane = showDoc && activeDoc ? (
      <div className="caster-stage-doc is-visible" key="macro-editor-host">
        <MacroEditorView
          key="macro-editor-singleton"
          active
          macroId={activeDoc.resourceId}
          onDirtyChange={onActiveDocDirtyChange}
          automationPrefs={automationPrefs}
          confirmationsPrefs={confirmationsPrefs}
          appearancePrefs={appearancePrefs}
          onRenamed={onMacroRenamed}
          onOpenMacro={onOpenMacroFromEditor}
          engineState={status.state}
          onStatus={applyStatus}
          onOpenProcessSettings={onOpenProcessSettings}
          journalLines={journalLines}
          onClearJournal={clearJournal}
          statusState={statusBarState}
          statusLabel={status.sessionName ?? status.message ?? null}
          hotkeyHint={editorHotkeyHint}
        />
      </div>
    ) : null;

    return (
      <>
        {emptyPane}
        {settingsPane}
        {docPane}
      </>
    );
  })();

  const stage =
    showSettings || workspace.tabs.length > 0 || showEmpty ? (
      <Suspense fallback={<EditorSuspenseFallback />}>{stageInner}</Suspense>
    ) : null;

  return (
    <RunSessionTimerProvider value={sessionTimerLabel}>
      <AppShell
        density={appearancePrefs.density}
        accent={
          appearancePrefs.accent === "default" ||
          appearancePrefs.accent === "lavender"
            ? "copper"
            : appearancePrefs.accent
        }
        fontScale={appearancePrefs.fontScale}
        reduceMotion={appearancePrefs.reduceMotion}
        highContrast={!!appearancePrefs.highContrast}
        libraryWidth={libraryWidth}
        onLibraryWidthChange={onLibraryWidthChange}
        console={
          <RunJournalDock
            lines={journalLines}
            onClear={clearJournal}
            open={journalOpen}
            onOpenChange={(open) => {
              setJournalOpen(open);
              void persistShell({ journalOpen: open });
            }}
            panelSuppressed={activeDoc?.kind === "macro"}
            statusState={statusBarState}
            message={status.sessionName ?? status.message ?? null}
            hotkeyHint={`${vkLabel(hotkeys.macroVk)} · ${t("shell.exec.run")}`}
            timerLabel={sessionTimerLabel}
            preferredFilter={
              activeDoc?.kind === "macro"
                ? "macro"
                : activeDoc?.kind === "clicker"
                  ? "clicker"
                  : undefined
            }
            highlightNeedle={
              activeDoc?.kind === "macro"
                ? (status.sessionName ?? activeDoc.label ?? activeDoc.resourceId)
                : null
            }
            emptyCta={{
              label: t("runs.emptyCta"),
              onClick: () => {
                setJournalOpen(false);
                void persistShell({ journalOpen: false });
                setWorkspace((ws) => selectEmpty(ws));
              },
            }}
          />
        }
        library={
          <WorkspaceLibrary
            activeKey={activeLibKey}
            runningSession={libraryRunningSession}
            refreshKey={refreshKey}
            dirtyMacroId={
              workspace.tabs.find((t) => t.kind === "macro" && t.dirty)
                ?.resourceId ?? null
            }
            recentListMax={shellPrefs.recentListMax}
            confirmTrash={accueilPrefs.confirmTrash}
            confirmDeleteFolder={accueilPrefs.confirmDeleteFolder}
            confirmLaunchFromHome={automationPrefs.confirmLaunchFromHome}
            openOnSingleClick={true}
            createRequest={libraryCreateRequest}
            onOpen={(row) => void openDoc(row.kind, row.id, row.name)}
            onRefresh={bumpRefresh}
            onOpenSettings={(section) => {
              prefetchEditor("settings");
              goSettings(section ?? "application");
            }}
            onItemRenamed={(kind, id, newName) => {
              setWorkspace((ws) => {
                const tab = ws.tabs.find(
                  (t) => t.kind === kind && t.resourceId === id,
                );
                if (!tab) return ws;
                return renameDocTab(ws, tab.id, newName, newName);
              });
            }}
            onItemDeleted={(kind, id) => {
              setWorkspace((ws) => {
                const tab = ws.tabs.find(
                  (t) => t.kind === kind && t.resourceId === id,
                );
                if (!tab) return ws;
                return closeDocTab(ws, tab.id);
              });
            }}
          />
        }
        titleBar={
          <WindowTitleBar
            onBarContextAction={(action) => void onBarContextAction(action)}
          />
        }
      >
        {stage}
      </AppShell>
      <ConfirmHost />
      <PromptHost />
    </RunSessionTimerProvider>
  );
}
