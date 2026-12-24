import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { confirmAction } from "../../ui";
import { OverlayScrollY } from "../../ui/OverlayScrollY";
import { useToast } from "../../ui/shell";
import {
  ActionList,
  hasActionClipboard,
  peekActionClipboard,
  subscribeActionClipboard,
  writeActionClipboard,
} from "../ActionList";
import { ActionInsertRail } from "../ActionInsertRail";
import { buildActionAddMenu, makeAction } from "../actionFactory";
import {
  loadRecordCapturePrefs,
  recordPrefsToStartArgs,
  saveRecordCapturePrefs,
  type RecordCapturePrefs,
} from "../recordCapturePrefs";
import {
  MacroEditorTabPanel,
  MacroEditorTabs,
  type MacroEditorTabId,
  type MacroSettingsTabId,
} from "../MacroEditorTabs";
import { MacroMetaBar } from "../MacroMetaBar";
import { MacroJournalPreview } from "../MacroJournalPreview";
import { MacroEditorBottomPanel } from "../MacroEditorBottomPanel";
import {
  AhkImportPreviewDialog,
  type AhkImportPreview,
} from "../AhkImportPreviewDialog";
import { MacroSettingsPanel } from "../MacroSettingsPanel";
import { MacroValidationBanner } from "../MacroValidationBanner";
import { RuntimeVarsPanel } from "../RuntimeVarsPanel";
import { registerMacroEditorFlush } from "../macroEditorFlush";
import {
  stashEditorSession,
  takeEditorSession,
  type EditorSessionSnapshot,
} from "../macroEditorSessionCache";
import {
  finishRunRecord,
  noteActionFailed,
  noteStepEnd,
  noteStepStart,
  startRunRecord,
} from "../runHistory";
import {
  confirmSensitiveLaunch,
  seedVarsForMacro,
} from "../launchGuards";
import { RecordReviewDialog } from "../RecordReviewDialog";
import {
  mergeAppearancePrefs,
  mergeAutomationPrefs,
  mergeConfirmationsPrefs,
  type AppearancePrefs,
  type AutomationPrefs,
  type ConfirmationsPrefs,
} from "../../settings/settingsTypes";
import { EditorPane } from "../../ui/shell";
import { X } from "lucide-react";
import { setLibraryItemTags } from "../../library/libraryItemTags";
import {
  buildTemplateActions,
  type MacroTemplateId,
} from "../macroTemplates";
import {
  CommandPalette,
  useCommandPaletteHotkey,
} from "../../ui/shell/CommandPalette";
import {
  appendChild,
  duplicateAtPath,
  duplicateManyAtPaths,
  emptyMacro,
  flattenTree,
  sanitizeMacroDocument,
  getAtPath,
  insertAtPath,
  moveInParent,
  moveManyInParent,
  pasteAfterAtPath,
  pasteManyAfterAtPath,
  removeAtPath,
  removeManyAtPaths,
  reorderAtPath,
  triggerHotkeyLabel,
  updateAtPath,
  type ActionPath,
  type EngineStatus,
  type MacroAction,
  type MacroDocument,
} from "../types";
import {
  applyAllIssueFixes,
  applyIssueFix,
  hasBlockingIssues,
  validateMacroActions,
  type ActionIssue,
  type ActionIssueFix,
} from "../validateMacroActions";
import { pickScreenPointDetailed } from "../../pick";
import {
  FALLBACK_SCREEN_GEOM,
  type ScreenGeomDto,
} from "../../clicker/clickerTypes";
import { MacroTitleBarTools } from "./MacroTitleBarTools";
import { useTitleBarSlot } from "../../ui/shell/TitleBarContext";
import { useT, type TFunction } from "../../i18n";
import {
  DEFAULT_PROCESS_FILTER,
  type ProcessFilter,
  type ProcessFilterPreset,
  withLocalEnabled,
} from "../../process";

const MacroLabPanel = lazy(() =>
  import("../lab/MacroLabPanel").then((m) => ({ default: m.MacroLabPanel })),
);

const AUTOSAVE_MS = 600;
const SET_MACRO_MS = 300;
const HISTORY_MAX = 50;

type HistoryEntry = {
  doc: MacroDocument;
  selectedPath: ActionPath | null;
};

function cloneDoc(doc: MacroDocument): MacroDocument {
  return structuredClone(doc);
}

type Props = {
  macroId: string;
  onBack?: () => void;
  onDirtyChange?: (id: string, dirty: boolean) => void;
  /** Called after a successful library rename (id changed). */
  onRenamed?: (from: string, to: string) => void;
  /** Open another macro (duplicate / import). */
  onOpenMacro?: (macroId: string, label?: string) => void;
  engineState: string;
  onStatus: (s: EngineStatus) => void;
  /** Open global process filter settings (Sécurité). */
  onOpenProcessSettings?: () => void;
  journalLines?: import("../../runs/useEngineLog").JournalLine[];
  onClearJournal?: () => void;
  /** When false (keep-mounted but hidden), ignore global shortcuts / titlebar. */
  active?: boolean;
  automationPrefs?: AutomationPrefs;
  confirmationsPrefs?: ConfirmationsPrefs;
  appearancePrefs?: AppearancePrefs;
  /** Fused into MacroEditorBottomPanel (hides shell journal footer). */
  statusState?: import("../../ui/shell").StatusBarState;
  statusLabel?: string | null;
  hotkeyHint?: string | null;
};

async function uniqueMacroId(base: string): Promise<string> {
  const existing = await invoke<string[]>("list_saved_macros");
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base} ${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error("name collision");
}

function saveErrorMessage(e: unknown, t: TFunction): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m;
  }
  return t("macros.toast.saveFailed");
}

function errMessage(e: unknown, fallback: string): string {
  if (typeof e === "string" && e.trim()) return e;
  if (e && typeof e === "object" && "message" in e) {
    const m = (e as { message?: unknown }).message;
    if (typeof m === "string" && m.trim()) return m;
  }
  return fallback;
}

function isOcrUnavailableMessage(msg: string): boolean {
  return /ocr:\s*engine unavailable|ocr:\s*unsupported platform/i.test(msg);
}

function MacroEditorViewImpl({
  macroId,
  onBack: _onBack,
  onDirtyChange,
  onRenamed,
  onOpenMacro,
  onStatus,
  engineState,
  onOpenProcessSettings,
  journalLines = [],
  onClearJournal,
  active = true,
  automationPrefs: automationPrefsProp,
  confirmationsPrefs: confirmationsPrefsProp,
  appearancePrefs: appearancePrefsProp,
  statusState = "idle",
  statusLabel = null,
  hotkeyHint = null,
}: Props) {
  const t = useT();
  const [automationPrefs, setAutomationPrefs] = useState(() =>
    mergeAutomationPrefs(automationPrefsProp),
  );
  const [confirmationsPrefs, setConfirmationsPrefs] = useState(() =>
    mergeConfirmationsPrefs(confirmationsPrefsProp),
  );
  const [appearancePrefs, setAppearancePrefs] = useState(() =>
    mergeAppearancePrefs(appearancePrefsProp),
  );
  const toast = useToast();
  const [doc, setDoc] = useState<MacroDocument>(() => emptyMacro(macroId));
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [selectedPath, setSelectedPath] = useState<ActionPath | null>(null);
  const [activePath, setActivePath] = useState<ActionPath | null>(null);
  const [locked, setLocked] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordPaused, setRecordPaused] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const [stepMode, setStepMode] = useState(false);
  const stepModeRef = useRef(false);
  stepModeRef.current = stepMode;
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  activeRunIdRef.current = activeRunId;
  const [historyTick, setHistoryTick] = useState(0);
  const bumpHistory = useCallback(() => setHistoryTick((n) => n + 1), []);
  const [journalFocusToken, setJournalFocusToken] = useState(0);
  const focusJournalPanel = useCallback(() => {
    setJournalFocusToken((n) => n + 1);
  }, []);
  const [clipboardTick, setClipboardTick] = useState(0);

  useEffect(() => subscribeActionClipboard(() => setClipboardTick((n) => n + 1)), []);
  const [, setRecordCount] = useState(0);
  const [recordPrefs, setRecordPrefs] = useState<RecordCapturePrefs>(() =>
    loadRecordCapturePrefs(),
  );
  const [recordReview, setRecordReview] = useState<MacroAction[] | null>(null);
  const recordFinalDocRef = useRef<MacroDocument | null>(null);
  const recordPrefsRef = useRef(recordPrefs);
  recordPrefsRef.current = recordPrefs;
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [globalProcessFilter, setGlobalProcessFilter] = useState<ProcessFilter>(
    DEFAULT_PROCESS_FILTER,
  );
  const [processFilterPresets, setProcessFilterPresets] = useState<
    ProcessFilterPreset[]
  >([]);
  const [ahkPreview, setAhkPreview] = useState<AhkImportPreview | null>(null);
  const [ahkPendingDoc, setAhkPendingDoc] = useState<MacroDocument | null>(
    null,
  );
  const [ahkBusy, setAhkBusy] = useState(false);
  const baselineRef = useRef("");
  const hydratedRef = useRef(false);
  const loadFailedRef = useRef(false);
  const autosaveTimer = useRef<number | null>(null);
  const setMacroTimer = useRef<number | null>(null);
  const lastSetMacroJsonRef = useRef<string | null>(null);
  const docRef = useRef(doc);
  const macroIdRef = useRef(macroId);
  const lockedRef = useRef(locked);
  const dirtyRef = useRef(dirty);
  const recordingRef = useRef(false);
  const recordBaseActionsRef = useRef<MacroAction[]>([]);
  const recordPreviewCountRef = useRef(-1);
  const updateDocRef = useRef<(
    next: MacroDocument,
    opts?: { skipHistory?: boolean },
  ) => void>(() => {});
  const selectedPathRef = useRef(selectedPath);
  const pastRef = useRef<HistoryEntry[]>([]);
  const futureRef = useRef<HistoryEntry[]>([]);
  const loadGenRef = useRef(0);
  /** Last macroId whose session is live in this instance (for soft-switch stash). */
  const sessionMacroIdRef = useRef<string | null>(null);

  const activeRef = useRef(active);
  docRef.current = doc;
  macroIdRef.current = macroId;
  lockedRef.current = locked;
  dirtyRef.current = dirty;
  recordingRef.current = recording;
  selectedPathRef.current = selectedPath;
  activeRef.current = active;

  const editorLocked = locked || recording;
  const [screenGeom, setScreenGeom] =
    useState<ScreenGeomDto>(FALLBACK_SCREEN_GEOM);
  const [pulsePathKey, setPulsePathKey] = useState<string | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    void invoke<ScreenGeomDto>("get_screen_geom")
      .then(setScreenGeom)
      .catch(() => setScreenGeom(FALLBACK_SCREEN_GEOM));
  }, []);

  const focusValidationBanner = useCallback(() => {
    document
      .querySelector("[data-macro-validation-banner]")
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  useEffect(() => {
    setAutomationPrefs(mergeAutomationPrefs(automationPrefsProp));
  }, [automationPrefsProp]);

  useEffect(() => {
    setConfirmationsPrefs(mergeConfirmationsPrefs(confirmationsPrefsProp));
  }, [confirmationsPrefsProp]);
  useEffect(() => {
    setAppearancePrefs(mergeAppearancePrefs(appearancePrefsProp));
  }, [appearancePrefsProp]);

  useEffect(() => {
    void invoke<{
      processFilter?: ProcessFilter;
      processFilterPresets?: ProcessFilterPreset[];
      automation?: AutomationPrefs;
      confirmations?: ConfirmationsPrefs;
    }>("get_settings")
      .then((s) => {
        setGlobalProcessFilter(s.processFilter ?? DEFAULT_PROCESS_FILTER);
        setProcessFilterPresets(s.processFilterPresets ?? []);
        if (!automationPrefsProp) {
          setAutomationPrefs(mergeAutomationPrefs(s.automation));
        }
        if (!confirmationsPrefsProp) {
          setConfirmationsPrefs(mergeConfirmationsPrefs(s.confirmations));
        }
      })
      .catch(() => {
        setGlobalProcessFilter(DEFAULT_PROCESS_FILTER);
        setProcessFilterPresets([]);
      });
    // Load once on mount — MainApp already supplies automation/confirmations props.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot settings hydrate
  }, []);

  const persistGlobalProcessFilter = useCallback(async (next: ProcessFilter) => {
    setGlobalProcessFilter(next);
    try {
      const current = await invoke<Record<string, unknown>>("get_settings");
      await invoke("save_app_settings", {
        settings: { ...current, processFilter: next },
      });
    } catch {
      /* ignore */
    }
  }, []);

  const persistProcessFilterPresets = useCallback(
    async (next: ProcessFilterPreset[]) => {
      setProcessFilterPresets(next);
      try {
        const current = await invoke<Record<string, unknown>>("get_settings");
        await invoke("save_app_settings", {
          settings: { ...current, processFilterPresets: next },
        });
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(pastRef.current.length > 0);
    setCanRedo(futureRef.current.length > 0);
  }, []);

  const seqScrollRef = useRef<HTMLDivElement | null>(null);
  const listFilterRef = useRef("");
  const dryRunRef = useRef(dryRun);
  dryRunRef.current = dryRun;

  const applySessionSnapshot = useCallback(
    (snap: EditorSessionSnapshot) => {
      setDoc(snap.doc);
      docRef.current = snap.doc;
      lastSetMacroJsonRef.current = null;
      setDirty(snap.dirty);
      dirtyRef.current = snap.dirty;
      baselineRef.current = snap.baseline;
      setSelectedPath(snap.selectedPath);
      setActivePath(null);
      setLocked(snap.locked);
      lockedRef.current = snap.locked;
      setListFilter(snap.listFilter);
      setStepMode(snap.stepMode);
      setDryRun(snap.dryRun);
      pastRef.current = snap.past;
      futureRef.current = snap.future;
      loadFailedRef.current = snap.loadFailed;
      hydratedRef.current = true;
      setHydrated(true);
      setLoading(false);
      syncHistoryFlags();
      requestAnimationFrame(() => {
        const el = seqScrollRef.current;
        if (el) el.scrollTop = snap.listScrollTop ?? 0;
      });
    },
    [syncHistoryFlags],
  );

  const captureSessionSnapshot = useCallback((): EditorSessionSnapshot => {
    return {
      doc: docRef.current,
      dirty: dirtyRef.current,
      baseline: baselineRef.current,
      selectedPath: selectedPathRef.current,
      locked: lockedRef.current,
      listFilter: listFilterRef.current,
      listScrollTop: seqScrollRef.current?.scrollTop ?? 0,
      stepMode: stepModeRef.current,
      dryRun: dryRunRef.current,
      past: pastRef.current,
      future: futureRef.current,
      loadFailed: loadFailedRef.current,
    };
  }, []);

  // Soft macro switch: stash/restore session so chrome (rail, titlebar) never unmounts.
  useEffect(() => {
    let cancelled = false;
    const loadId = ++loadGenRef.current;
    const prevId = sessionMacroIdRef.current;
    if (prevId && prevId !== macroId && hydratedRef.current) {
      stashEditorSession(prevId, captureSessionSnapshot());
    }
    sessionMacroIdRef.current = macroId;

    const cached = takeEditorSession(macroId);
    if (cached) {
      applySessionSnapshot(cached);
      if (activeRef.current && !cached.loadFailed && !cached.locked) {
        void invoke("set_macro", { doc: cached.doc }).catch(() => {});
      }
      return () => {
        cancelled = true;
      };
    }

    loadFailedRef.current = false;
    // Keep chrome mounted after first hydrate — only blank on cold first open.
    if (!hydratedRef.current) {
      setHydrated(false);
    }
    setLoading(true);
    void (async () => {
      try {
        const loaded = sanitizeMacroDocument(
          await invoke<MacroDocument>("load_saved_macro", {
            name: macroId,
          }),
        );
        if (cancelled || loadId !== loadGenRef.current) return;
        setDoc(loaded);
        lastSetMacroJsonRef.current = null;
        baselineRef.current = JSON.stringify(loaded);
        hydratedRef.current = true;
        setHydrated(true);
        setDirty(false);
        setSelectedPath(null);
        setActivePath(null);
        pastRef.current = [];
        futureRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        setListFilter("");
        requestAnimationFrame(() => {
          if (seqScrollRef.current) seqScrollRef.current.scrollTop = 0;
        });
      } catch {
        if (!cancelled && loadId === loadGenRef.current) {
          loadFailedRef.current = true;
          const empty = emptyMacro(macroId);
          setDoc(empty);
          baselineRef.current = JSON.stringify(empty);
          hydratedRef.current = true;
          setHydrated(true);
          setDirty(false);
          toast.error(t("macros.toast.loadFailed"));
        }
      } finally {
        if (loadId === loadGenRef.current) setLoading(false);
      }
      if (cancelled || loadId !== loadGenRef.current) return;
      try {
        const lib = await invoke<{ name: string; locked?: boolean }[]>(
          "list_macro_library",
        );
        if (!cancelled && loadId === loadGenRef.current) {
          setLocked(Boolean(lib.find((m) => m.name === macroId)?.locked));
        }
      } catch {
        if (!cancelled && loadId === loadGenRef.current) setLocked(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // captureSessionSnapshot / applySessionSnapshot intentionally omitted —
    // switch is driven only by macroId; refs hold latest editor state.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- soft switch on macroId
  }, [macroId, toast, t]);

  useEffect(() => {
    onDirtyChange?.(macroId, dirty);
  }, [dirty, macroId, onDirtyChange]);

  const flushSetMacro = useCallback(() => {
    if (setMacroTimer.current != null) {
      window.clearTimeout(setMacroTimer.current);
      setMacroTimer.current = null;
    }
    // Only the visible editor may own the engine's live macro.
    if (!activeRef.current) return;
    if (!hydratedRef.current || loadFailedRef.current || lockedRef.current) {
      return;
    }
    const payload = docRef.current;
    const json = JSON.stringify(payload);
    if (lastSetMacroJsonRef.current === json) return;
    lastSetMacroJsonRef.current = json;
    void invoke("set_macro", { doc: payload }).catch(() => {});
  }, []);

  const scheduleSetMacro = useCallback(() => {
    if (lockedRef.current || !activeRef.current) return;
    if (setMacroTimer.current != null) {
      window.clearTimeout(setMacroTimer.current);
    }
    setMacroTimer.current = window.setTimeout(() => {
      setMacroTimer.current = null;
      flushSetMacro();
    }, SET_MACRO_MS);
  }, [flushSetMacro]);

  const persistNow = useCallback(
    async (nextDoc: MacroDocument, id: string) => {
      if (!hydratedRef.current || loadFailedRef.current) return;
      try {
        flushSetMacro();
        await invoke("save_saved_macro", { id, doc: nextDoc });
        baselineRef.current = JSON.stringify(nextDoc);
        setDirty(false);
      } catch (e) {
        toast.error(saveErrorMessage(e, t));
        throw e;
      }
    },
    [flushSetMacro, toast, t],
  );

  const flushAutosave = useCallback(async () => {
    if (autosaveTimer.current != null) {
      window.clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    if (
      hydratedRef.current &&
      !loadFailedRef.current &&
      dirtyRef.current &&
      !lockedRef.current
    ) {
      await persistNow(docRef.current, macroIdRef.current);
    }
  }, [persistNow]);

  useEffect(() => {
    return registerMacroEditorFlush(macroId, flushAutosave);
  }, [macroId, flushAutosave]);

  // Regain visibility → push this doc into the engine (background panes stay silent).
  useEffect(() => {
    if (!active) return;
    flushSetMacro();
  }, [active, flushSetMacro]);

  useEffect(() => {
    if (!hydratedRef.current || loadFailedRef.current) return;
    if (!dirty || locked || loading || recording) return;
    if (autosaveTimer.current != null) {
      window.clearTimeout(autosaveTimer.current);
    }
    autosaveTimer.current = window.setTimeout(() => {
      autosaveTimer.current = null;
      if (
        !hydratedRef.current ||
        loadFailedRef.current ||
        lockedRef.current ||
        !dirtyRef.current
      ) {
        return;
      }
      void persistNow(docRef.current, macroIdRef.current);
    }, AUTOSAVE_MS);
    return () => {
      if (autosaveTimer.current != null) {
        window.clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
      }
    };
  }, [dirty, locked, loading, recording, doc, persistNow]);

  // Flush to disk when the window loses focus — named hotkeys reload from file.
  useEffect(() => {
    const flush = () => {
      flushSetMacro();
      if (
        !hydratedRef.current ||
        loadFailedRef.current ||
        lockedRef.current ||
        !dirtyRef.current
      ) {
        return;
      }
      void flushAutosave();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("blur", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flushAutosave, flushSetMacro]);

  useEffect(() => {
    return () => {
      if (autosaveTimer.current != null) {
        window.clearTimeout(autosaveTimer.current);
        autosaveTimer.current = null;
      }
      if (setMacroTimer.current != null) {
        window.clearTimeout(setMacroTimer.current);
        setMacroTimer.current = null;
      }
      if (
        !hydratedRef.current ||
        loadFailedRef.current ||
        !dirtyRef.current ||
        lockedRef.current
      ) {
        return;
      }
      const payload = docRef.current;
      void invoke("save_saved_macro", {
        id: macroIdRef.current,
        doc: payload,
      }).catch(() => {});
    };
  }, []);

  const applyLiveRecordPreview = useCallback(async (countHint?: number) => {
    if (!recordingRef.current) return;
    try {
      const recorded = await invoke<MacroAction[]>("get_record_actions");
      const count =
        typeof countHint === "number" ? countHint : recorded.length;
      setRecordCount(count);
      if (count === recordPreviewCountRef.current) return;
      recordPreviewCountRef.current = count;
      updateDocRef.current(
        {
          ...docRef.current,
          actions: [...recordBaseActionsRef.current, ...recorded],
        },
        { skipHistory: true },
      );
    } catch {
      /* ignore — session may have ended */
    }
  }, []);

  const syncRecordState = useCallback(async () => {
    try {
      const rec = await invoke<{
        recording: boolean;
        paused?: boolean;
        actionCount?: number;
      }>("get_record_state");
      const wasRecording = recordingRef.current;
      setRecording(rec.recording);
      recordingRef.current = rec.recording;
      setRecordPaused(!!rec.paused);
      if (rec.recording) {
        if (!wasRecording && recordPreviewCountRef.current < 0) {
          const n = rec.actionCount ?? 0;
          const actions = docRef.current.actions;
          recordBaseActionsRef.current =
            n > 0 && actions.length >= n
              ? actions.slice(0, actions.length - n)
              : [...actions];
        }
        if (typeof rec.actionCount === "number") {
          setRecordCount(rec.actionCount);
        }
        await applyLiveRecordPreview(rec.actionCount);
      } else if (wasRecording) {
        recordPreviewCountRef.current = -1;
      }
    } catch {
      /* ignore */
    }
  }, [applyLiveRecordPreview]);

  useEffect(() => {
    if (!active) return;
    void syncRecordState();
  }, [active, engineState, syncRecordState]);

  // Poll only while this tab is focused and a capture is live — idle multi-tabs
  // previously burned N×2 IPC/s via get_record_state.
  useEffect(() => {
    if (!active || !recording) return;
    const id = window.setInterval(() => void syncRecordState(), 500);
    return () => window.clearInterval(id);
  }, [active, recording, syncRecordState]);

  useEffect(() => {
    let cancelled = false;
    let unAction: (() => void) | undefined;
    let unFinished: (() => void) | undefined;
    let unFailed: (() => void) | undefined;
    let unRecord: (() => void) | undefined;
    let unEnv: (() => void) | undefined;
    const lastConditionRef = { current: null as string | null };

    void (async () => {
      const actionUn = await listen<{
        index: number;
        path?: number[];
        repeat: number;
      }>("engine://action", (e) => {
        if (!activeRef.current) return;
        const path = e.payload.path ?? [e.payload.index];
        setActivePath(path);
        const runId = activeRunIdRef.current;
        if (runId) {
          noteStepStart(runId, path);
          bumpHistory();
        }
      });
      if (cancelled) {
        actionUn();
        return;
      }
      unAction = actionUn;

      const failedUn = await listen<{
        actionId: string;
        path: number[];
        errorKind: string;
        message: string;
        timestampMs: number;
      }>("engine://action-failed", (e) => {
        if (!activeRef.current) return;
        const runId = activeRunIdRef.current;
        if (runId) {
          noteActionFailed(runId, {
            actionId: e.payload.actionId,
            path: e.payload.path ?? [],
            errorKind: e.payload.errorKind,
            message: e.payload.message,
            timestampMs: e.payload.timestampMs,
          });
          bumpHistory();
        }
      });
      const finishedUn = await listen<{
        index: number;
        path?: number[];
        ok?: boolean;
        durationMs?: number;
        detail?: string;
      }>("engine://action-finished", (e) => {
        if (!activeRef.current) return;
        const path = e.payload.path ?? [e.payload.index];
        setActivePath(path);
        const runId = activeRunIdRef.current;
        if (runId) {
          noteStepEnd(
            runId,
            path,
            e.payload.ok !== false,
            e.payload.durationMs,
            e.payload.detail,
            lastConditionRef.current ?? undefined,
          );
          bumpHistory();
        }
      });
      const envUn = await listen<{ condition?: string | null }>(
        "engine://env",
        (e) => {
          lastConditionRef.current = e.payload.condition ?? null;
        },
      );
      if (cancelled) {
        failedUn();
        finishedUn();
        envUn();
        return;
      }
      unEnv = envUn;
      unFailed = failedUn;
      if (cancelled) {
        finishedUn();
        return;
      }
      unFinished = finishedUn;

      const recordUn = await listen<{ count: number }>("engine://record", (e) => {
        if (!activeRef.current) return;
        setRecordCount(e.payload.count);
        setRecording(true);
        recordingRef.current = true;
        void applyLiveRecordPreview(e.payload.count);
      });
      if (cancelled) {
        recordUn();
        return;
      }
      unRecord = recordUn;
    })();

    return () => {
      cancelled = true;
      unAction?.();
      unFinished?.();
      unFailed?.();
      unRecord?.();
      unEnv?.();
    };
  }, [applyLiveRecordPreview, bumpHistory]);

  useEffect(() => {
    if (engineState !== "running" && engineState !== "paused") {
      setActivePath(null);
      if (activeRunIdRef.current) {
        finishRunRecord(
          activeRunIdRef.current,
          journalLines.map((l) => l.text),
        );
        bumpHistory();
        setActiveRunId(null);
      }
    }
  }, [engineState, bumpHistory, journalLines]);

  const updateDoc = useCallback(
    (
      next: MacroDocument,
      opts?: { skipHistory?: boolean; compareBaseline?: boolean },
    ) => {
      // Ignore edits while the first load is in flight — emptyMacro is not dirty.
      if (!hydratedRef.current) return;
      if (!opts?.skipHistory && !lockedRef.current) {
        pastRef.current = [
          ...pastRef.current,
          {
            doc: cloneDoc(docRef.current),
            selectedPath: selectedPathRef.current
              ? [...selectedPathRef.current]
              : null,
          },
        ].slice(-HISTORY_MAX);
        futureRef.current = [];
        syncHistoryFlags();
      }
      setDoc(next);
      // Incremental dirty on edits; stringify only on undo/redo (rare).
      if (opts?.compareBaseline) {
        setDirty(JSON.stringify(next) !== baselineRef.current);
      } else {
        setDirty(true);
      }
      scheduleSetMacro();
    },
    [scheduleSetMacro, syncHistoryFlags],
  );
  updateDocRef.current = updateDoc;

  const undo = useCallback(() => {
    if (lockedRef.current || pastRef.current.length === 0) return;
    const prev = pastRef.current[pastRef.current.length - 1]!;
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [
      ...futureRef.current,
      {
        doc: cloneDoc(docRef.current),
        selectedPath: selectedPathRef.current
          ? [...selectedPathRef.current]
          : null,
      },
    ].slice(-HISTORY_MAX);
    syncHistoryFlags();
    setSelectedPath(prev.selectedPath);
    selectedPathRef.current = prev.selectedPath;
    updateDoc(prev.doc, { skipHistory: true, compareBaseline: true });
  }, [syncHistoryFlags, updateDoc]);

  const redo = useCallback(() => {
    if (lockedRef.current || futureRef.current.length === 0) return;
    const next = futureRef.current[futureRef.current.length - 1]!;
    futureRef.current = futureRef.current.slice(0, -1);
    pastRef.current = [
      ...pastRef.current,
      {
        doc: cloneDoc(docRef.current),
        selectedPath: selectedPathRef.current
          ? [...selectedPathRef.current]
          : null,
      },
    ].slice(-HISTORY_MAX);
    syncHistoryFlags();
    setSelectedPath(next.selectedPath);
    selectedPathRef.current = next.selectedPath;
    updateDoc(next.doc, { skipHistory: true, compareBaseline: true });
  }, [syncHistoryFlags, updateDoc]);

  useEffect(() => {
    if (!active) return;
    function onKey(e: KeyboardEvent) {
      if (lockedRef.current || recording) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.tagName === "INPUT" ||
          t.tagName === "TEXTAREA" ||
          t.isContentEditable)
      ) {
        return;
      }
      if (e.key === "z" || e.key === "Z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (e.key === "y" || e.key === "Y") {
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, recording, redo, undo]);

  const commitRename = useCallback(
    async (rawName: string) => {
      if (lockedRef.current || recording) return;
      const from = macroIdRef.current;
      const trimmed = rawName.trim();
      if (!trimmed || trimmed === from) {
        updateDoc({ ...docRef.current, name: from });
        return;
      }
      try {
        if (dirtyRef.current) {
          await persistNow({ ...docRef.current, name: from }, from);
        }
        const renamed = await invoke<MacroDocument>("rename_saved_macro", {
          from,
          to: trimmed,
        });
        setDoc(renamed);
        baselineRef.current = JSON.stringify(renamed);
        setDirty(false);
        onRenamed?.(from, renamed.name);
      } catch (e) {
        updateDoc({ ...docRef.current, name: from });
        toast.error(errMessage(e, t("shell.renameFailed")));
      }
    },
    [onRenamed, persistNow, recording, t, toast, updateDoc],
  );

  const applyRecordedDoc = useCallback(
    (next: MacroDocument) => {
      setDoc(next);
      baselineRef.current = JSON.stringify(next);
      setDirty(false);
      setSelectedPath(null);
    },
    [],
  );

  const prepareLaunch = useCallback(
    async (dry: boolean) => {
      const confirmed = await confirmSensitiveLaunch({
        dryRun: dry,
        confirmPref: confirmationsPrefs.confirmSensitiveActions,
        actions: docRef.current.actions,
        title: t("macros.toast.confirmSensitiveTitle"),
        message: t("macros.toast.confirmSensitiveMessage"),
        confirmLabel: t("macros.toast.confirmSensitiveOk"),
      });
      if (!confirmed) return null;
      return {
        seedVars: seedVarsForMacro(macroIdRef.current),
        confirmSensitive: !dry && confirmationsPrefs.confirmSensitiveActions,
      };
    },
    [confirmationsPrefs.confirmSensitiveActions, t],
  );

  const onPlay = useCallback(async () => {
    if (recording) return;
    const issues = validateMacroActions(docRef.current.actions, {
      screen: {
        x: screenGeom.x,
        y: screenGeom.y,
        width: screenGeom.width,
        height: screenGeom.height,
      },
    });
    if (hasBlockingIssues(issues)) {
      toast.error(t("macros.validation.blockedRun"));
      focusValidationBanner();
      return;
    }
    try {
      if (automationPrefs.autoSaveBeforeRun && !lockedRef.current) {
        await flushAutosave();
      }
      const launch = await prepareLaunch(dryRun);
      if (!launch) return;
      const st = await invoke<EngineStatus>("launch_saved_macro", {
        name: macroIdRef.current,
        dryRun,
        step: stepModeRef.current,
        seedVars: launch.seedVars,
        confirmSensitive: launch.confirmSensitive,
      });
      onStatus(st);
      const run = startRunRecord(macroIdRef.current, dryRun);
      setActiveRunId(run.id);
      bumpHistory();
      toast.success(
        dryRun
          ? t("macros.toast.dryRunStarted")
          : t("macros.toast.testStarted"),
      );
      if (dryRun) {
        setLabOpen(true);
        focusJournalPanel();
      }
    } catch (e) {
      const msg = errMessage(e, t("macros.toast.testFailed"));
      toast.error(
        isOcrUnavailableMessage(msg) ? t("macros.toast.ocrUnavailable") : msg,
      );
    }
  }, [
    automationPrefs.autoSaveBeforeRun,
    bumpHistory,
    dryRun,
    prepareLaunch,
    stepMode,
    flushAutosave,
    focusValidationBanner,
    focusJournalPanel,
    onStatus,
    recording,
    screenGeom,
    t,
    toast,
  ]);

  const onStopSession = useCallback(async () => {
    try {
      const st = await invoke<EngineStatus>("emergency_stop");
      onStatus(st);
      toast.info(t("shell.sessionStopped"));
    } catch {
      try {
        const st = await invoke<EngineStatus>("request_cancel");
        onStatus(st);
        toast.info(t("shell.cancelRequested"));
      } catch (e) {
        toast.error(errMessage(e, t("shell.cannotStop")));
      }
    }
  }, [onStatus, t, toast]);

  const onResumeSession = useCallback(async () => {
    try {
      const cmd = stepModeRef.current ? "macro_debug_step" : "resume_macro";
      const st = await invoke<EngineStatus>(cmd);
      onStatus(st);
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.resumeFailed")));
    }
  }, [onStatus, t, toast]);

  const launchDebug = useCallback(
    async (opts: { untilPath?: ActionPath; groupPath?: ActionPath }) => {
      if (recording) return;
      try {
        if (automationPrefs.autoSaveBeforeRun && !lockedRef.current) {
          await flushAutosave();
        }
        const running =
          engineState === "running" || engineState === "paused";
        if (running && opts.untilPath) {
          const st = await invoke<EngineStatus>("macro_debug_run_until", {
            path: opts.untilPath,
          });
          onStatus(st);
          return;
        }
        if (running && opts.groupPath) {
          const st = await invoke<EngineStatus>("macro_debug_run_group", {
            path: opts.groupPath,
          });
          onStatus(st);
          return;
        }
        const launch = await prepareLaunch(dryRun);
        if (!launch) return;
        const st = await invoke<EngineStatus>("launch_saved_macro", {
          name: macroIdRef.current,
          dryRun,
          untilPath: opts.untilPath,
          groupPath: opts.groupPath,
          seedVars: launch.seedVars,
          confirmSensitive: launch.confirmSensitive,
        });
        onStatus(st);
        const run = startRunRecord(macroIdRef.current, dryRun);
        setActiveRunId(run.id);
        bumpHistory();
      } catch (e) {
        toast.error(errMessage(e, t("macros.toast.testFailed")));
      }
    },
    [
      automationPrefs.autoSaveBeforeRun,
      bumpHistory,
      dryRun,
      engineState,
      flushAutosave,
      onStatus,
      prepareLaunch,
      recording,
      t,
      toast,
    ],
  );

  const onDebugStep = useCallback(async () => {
    try {
      if (engineState === "paused") {
        const st = await invoke<EngineStatus>("macro_debug_step");
        onStatus(st);
        return;
      }
      if (engineState !== "running") {
        const launch = await prepareLaunch(dryRun);
        if (!launch) return;
        const st = await invoke<EngineStatus>("launch_saved_macro", {
          name: macroIdRef.current,
          dryRun,
          step: true,
          seedVars: launch.seedVars,
          confirmSensitive: launch.confirmSensitive,
        });
        onStatus(st);
        const run = startRunRecord(macroIdRef.current, dryRun);
        setActiveRunId(run.id);
        bumpHistory();
      }
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.testFailed")));
    }
  }, [bumpHistory, dryRun, engineState, onStatus, prepareLaunch, t, toast]);

  const onRunFrom = useCallback(
    async (path: ActionPath) => {
      if (recording) return;
      if (!path.length) {
        if (automationPrefs.runFromRequiresSelection) {
          toast.error(t("macros.toast.selectStepToTest"));
        }
        return;
      }
      const issues = validateMacroActions(docRef.current.actions, {
        screen: {
          x: screenGeom.x,
          y: screenGeom.y,
          width: screenGeom.width,
          height: screenGeom.height,
        },
      });
      if (hasBlockingIssues(issues)) {
        toast.error(t("macros.validation.blockedRun"));
        focusValidationBanner();
        return;
      }
      try {
        if (automationPrefs.autoSaveBeforeRun && !lockedRef.current) {
          await flushAutosave();
        }
        const launch = await prepareLaunch(dryRun);
        if (!launch) return;
        const st = await invoke<EngineStatus>("launch_saved_macro", {
          name: macroIdRef.current,
          fromPath: path,
          dryRun,
          seedVars: launch.seedVars,
          confirmSensitive: launch.confirmSensitive,
        });
        onStatus(st);
        const run = startRunRecord(macroIdRef.current, dryRun);
        setActiveRunId(run.id);
        bumpHistory();
        toast.success(
          dryRun
            ? t("macros.toast.dryRunStarted")
            : t("macros.toast.testFromStepStarted"),
        );
        if (dryRun) {
          setLabOpen(true);
          focusJournalPanel();
        }
      } catch (e) {
        const msg = errMessage(e, t("macros.toast.testFromStepFailed"));
        if (/from_path|hors limites|branche manquante/i.test(msg)) {
          toast.error(t("macros.toast.invalidStepPath"));
        } else if (isOcrUnavailableMessage(msg)) {
          toast.error(t("macros.toast.ocrUnavailable"));
        } else {
          toast.error(msg);
        }
      }
    },
    [
      bumpHistory,
      dryRun,
      focusJournalPanel,
      automationPrefs.autoSaveBeforeRun,
      automationPrefs.runFromRequiresSelection,
      flushAutosave,
      focusValidationBanner,
      onStatus,
      prepareLaunch,
      recording,
      screenGeom,
      t,
      toast,
    ],
  );

  useEffect(() => {
    if (!active) return;
    function onKey(e: KeyboardEvent) {
      if (recording) return;
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return;
      if (e.key !== "Enter" && e.code !== "Enter") return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.isContentEditable)
      ) {
        return;
      }
      const path = selectedPathRef.current;
      if (!path) {
        toast.info(t("macros.toast.selectStepHint"));
        return;
      }
      e.preventDefault();
      void onRunFrom(path);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, onRunFrom, recording, t, toast]);

  const onStartRecord = useCallback(async () => {
    if (locked || recording) return;
    try {
      await flushAutosave();
      await invoke("set_macro", { doc: docRef.current });
      recordBaseActionsRef.current = [...docRef.current.actions];
      recordPreviewCountRef.current = -1;
      recordingRef.current = true;
      await invoke("start_record", {
        args: recordPrefsToStartArgs(recordPrefsRef.current),
      });
      setRecording(true);
      setRecordPaused(false);
      setRecordCount(0);
      setActivePath(null);
      toast.success(t("macros.toast.captureStarted"));
    } catch (e) {
      recordingRef.current = false;
      recordPreviewCountRef.current = -1;
      setRecording(false);
      toast.error(errMessage(e, t("macros.toast.captureStartFailed")));
      await syncRecordState();
    }
  }, [flushAutosave, locked, recording, syncRecordState, t, toast]);

  const onApplyPreset = useCallback(
    async (name: string) => {
      if (lockedRef.current || recording) return;
      try {
        const loaded = sanitizeMacroDocument(
          await invoke<MacroDocument>("load_preset_macro", {
            name,
          }),
        );
        const next: MacroDocument = {
          ...docRef.current,
          actions: loaded.actions,
          repeatCount: loaded.repeatCount,
          schemaVersion: loaded.schemaVersion ?? docRef.current.schemaVersion,
        };
        updateDoc(next);
        setSelectedPath(null);
        toast.success(t("macros.toast.presetApplied", { name }));
      } catch (e) {
        toast.error(errMessage(e, t("macros.toast.presetNotFound")));
      }
    },
    [recording, t, toast, updateDoc],
  );

  const onPauseRecord = useCallback(async () => {
    try {
      const rec = await invoke<{ paused?: boolean; actionCount?: number }>(
        "pause_record",
      );
      setRecordPaused(!!rec.paused);
      if (typeof rec.actionCount === "number") setRecordCount(rec.actionCount);
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.capturePauseFailed")));
    }
  }, [t, toast]);

  const onResumeRecord = useCallback(async () => {
    try {
      const rec = await invoke<{ paused?: boolean; actionCount?: number }>(
        "resume_record",
      );
      setRecordPaused(!!rec.paused);
      if (typeof rec.actionCount === "number") setRecordCount(rec.actionCount);
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.captureResumeFailed")));
    }
  }, [t, toast]);

  const onStopRecord = useCallback(async () => {
    try {
      const next = sanitizeMacroDocument(
        await invoke<MacroDocument>("stop_record"),
      );
      recordingRef.current = false;
      recordPreviewCountRef.current = -1;
      setRecording(false);
      setRecordPaused(false);
      const recorded = next.actions.slice(recordBaseActionsRef.current.length);
      const preview = {
        ...docRef.current,
        actions: [...recordBaseActionsRef.current, ...recorded],
      };
      applyRecordedDoc(preview);
      recordFinalDocRef.current = next;
      setRecordReview(recorded);
    } catch (e) {
      recordingRef.current = false;
      recordPreviewCountRef.current = -1;
      setRecording(false);
      toast.error(errMessage(e, t("macros.toast.captureAlreadyStopped")));
      await syncRecordState();
      try {
        const loaded = await invoke<MacroDocument | null>("get_macro");
        if (loaded) {
          applyRecordedDoc(loaded);
          void persistNow(loaded, macroIdRef.current).catch(() => {});
        }
      } catch {
        /* ignore */
      }
    }
  }, [applyRecordedDoc, persistNow, syncRecordState, t, toast]);

  const addAction = useCallback(
    (kind: MacroAction["type"]) => {
      if (editorLocked) return;
      const action = makeAction(kind, t);
      const next = { ...doc, actions: [...doc.actions, action] };
      updateDoc(next);
      setSelectedPath([next.actions.length - 1]);
    },
    [doc, editorLocked, t, updateDoc],
  );

  const addToBranchAt = useCallback(
    (
      path: ActionPath,
      branch: "then" | "else" | "body",
      kind: MacroAction["type"],
    ) => {
      if (editorLocked) return;
      const action = makeAction(kind, t);
      const parent = getAtPath(doc.actions, path);
      let childIndex = 0;
      if (parent?.type === "control.if") {
        childIndex =
          branch === "else"
            ? (parent.else?.length ?? 0)
            : (parent.then?.length ?? 0);
      } else if (parent?.type === "control.while" && branch === "body") {
        childIndex = parent.body?.length ?? 0;
      } else if (parent?.type === "meta.group" && branch === "body") {
        childIndex = parent.actions?.length ?? 0;
      }
      const branchIdx = branch === "else" ? 1 : 0;
      updateDoc({
        ...doc,
        actions: appendChild(doc.actions, path, branch, action),
      });
      setSelectedPath([...path, branchIdx, childIndex]);
    },
    [doc, editorLocked, t, updateDoc],
  );

  const onRemove = useCallback(
    (path: ActionPath) => {
      updateDoc({ ...doc, actions: removeAtPath(doc.actions, path) });
      setSelectedPath(null);
    },
    [doc, updateDoc],
  );

  const onRemoveMany = useCallback(
    (paths: ActionPath[]) => {
      if (editorLocked || paths.length === 0) return;
      updateDoc({
        ...doc,
        actions: removeManyAtPaths(doc.actions, paths),
      });
      setSelectedPath(null);
    },
    [doc, editorLocked, updateDoc],
  );

  const onDuplicate = useCallback(
    (path: ActionPath) => {
      if (editorLocked) return;
      const result = duplicateAtPath(doc.actions, path);
      if (!result) return;
      updateDoc({ ...doc, actions: result.actions });
      setSelectedPath(result.newPath);
    },
    [doc, editorLocked, updateDoc],
  );

  const onDuplicateMany = useCallback(
    (paths: ActionPath[]) => {
      if (editorLocked || paths.length === 0) return;
      const result = duplicateManyAtPaths(doc.actions, paths);
      updateDoc({ ...doc, actions: result.actions });
      if (result.lastPath) setSelectedPath(result.lastPath);
    },
    [doc, editorLocked, updateDoc],
  );

  const onMove = useCallback(
    (path: ActionPath, dir: -1 | 1) => {
      if (editorLocked) return;
      const next = moveInParent(doc.actions, path, dir);
      if (!next) return;
      const leaf = path[path.length - 1]!;
      updateDoc({ ...doc, actions: next });
      setSelectedPath([...path.slice(0, -1), leaf + dir]);
    },
    [doc, editorLocked, updateDoc],
  );

  const onMoveMany = useCallback(
    (paths: ActionPath[], dir: -1 | 1) => {
      if (editorLocked || paths.length === 0) return;
      const next = moveManyInParent(doc.actions, paths, dir);
      if (!next) return;
      updateDoc({ ...doc, actions: next });
      const parent = paths[0]!.slice(0, -1);
      const indices = paths
        .filter(
          (p) =>
            p.length === parent.length + 1 &&
            parent.every((seg, i) => p[i] === seg),
        )
        .map((p) => p[p.length - 1]!);
      if (indices.length > 0) {
        const min = Math.min(...indices);
        setSelectedPath([...parent, min + dir]);
      }
    },
    [doc, editorLocked, updateDoc],
  );

  const onInsertAfter = useCallback(
    (path: ActionPath, kind: MacroAction["type"]) => {
      if (editorLocked) return;
      const leaf = path[path.length - 1]!;
      const insertPath: ActionPath = [...path.slice(0, -1), leaf + 1];
      const action = makeAction(kind, t);
      const actions = insertAtPath(doc.actions, insertPath, action);
      updateDoc({ ...doc, actions });
      setSelectedPath(insertPath);
    },
    [doc, editorLocked, t, updateDoc],
  );

  const onInsertBefore = useCallback(
    (path: ActionPath, kind: MacroAction["type"]) => {
      if (editorLocked) return;
      const leaf = path[path.length - 1]!;
      const insertPath: ActionPath = [...path.slice(0, -1), leaf];
      const action = makeAction(kind, t);
      const actions = insertAtPath(doc.actions, insertPath, action);
      updateDoc({ ...doc, actions });
      setSelectedPath(insertPath);
    },
    [doc, editorLocked, t, updateDoc],
  );

  const onPasteAfter = useCallback(
    (path: ActionPath, action: MacroAction | MacroAction[]) => {
      if (editorLocked) return;
      const batch = Array.isArray(action) ? action : [action];
      const result =
        batch.length === 1
          ? pasteAfterAtPath(doc.actions, path, batch[0]!)
          : pasteManyAfterAtPath(doc.actions, path, batch);
      if (!result) return;
      updateDoc({ ...doc, actions: result.actions });
      setSelectedPath(result.newPath);
    },
    [doc, editorLocked, updateDoc],
  );

  const onCopySteps = useCallback(() => {
    if (editorLocked) return;
    if (!selectedPath) {
      toast.info(t("macros.toolbar.copyStepsEmpty"));
      return;
    }
    const src = getAtPath(doc.actions, selectedPath);
    if (!src) {
      toast.info(t("macros.toolbar.copyStepsEmpty"));
      return;
    }
    writeActionClipboard([src]);
    setClipboardTick((n) => n + 1);
    toast.success(t("macros.toolbar.copyStepsDone"));
  }, [doc.actions, editorLocked, selectedPath, t, toast]);

  const onCutSteps = useCallback(() => {
    if (editorLocked) return;
    if (!selectedPath) {
      toast.info(t("macros.toolbar.copyStepsEmpty"));
      return;
    }
    const src = getAtPath(doc.actions, selectedPath);
    if (!src) {
      toast.info(t("macros.toolbar.copyStepsEmpty"));
      return;
    }
    writeActionClipboard([src]);
    setClipboardTick((n) => n + 1);
    onRemove(selectedPath);
    toast.success(t("macros.toolbar.cutStepsDone"));
  }, [doc.actions, editorLocked, onRemove, selectedPath, t, toast]);

  const onDeleteSteps = useCallback(async () => {
    if (editorLocked || !selectedPath) return;
    if (confirmationsPrefs.deleteAction) {
      const ok = await confirmAction({
        title: t("macros.confirm.deleteActionTitle"),
        message: t("macros.confirm.deleteActionMessage"),
        confirmLabel: t("automations.confirm.deleteConfirm"),
        cancelLabel: t("common.cancel"),
        danger: true,
      });
      if (!ok) return;
    }
    onRemove(selectedPath);
  }, [
    confirmationsPrefs.deleteAction,
    editorLocked,
    onRemove,
    selectedPath,
    t,
  ]);

  const onMoveUp = useCallback(() => {
    if (!selectedPath) return;
    onMove(selectedPath, -1);
  }, [onMove, selectedPath]);

  const onMoveDown = useCallback(() => {
    if (!selectedPath) return;
    onMove(selectedPath, 1);
  }, [onMove, selectedPath]);

  const canMoveUp = useMemo(
    () =>
      Boolean(
        selectedPath && moveInParent(doc.actions, selectedPath, -1) != null,
      ),
    [doc.actions, selectedPath],
  );

  const canMoveDown = useMemo(
    () =>
      Boolean(
        selectedPath && moveInParent(doc.actions, selectedPath, 1) != null,
      ),
    [doc.actions, selectedPath],
  );

  const onPasteSteps = useCallback(() => {
    if (editorLocked) return;
    const clip = peekActionClipboard();
    if (!clip?.length) {
      toast.info(t("macros.toolbar.pasteStepsEmpty"));
      return;
    }
    if (doc.actions.length === 0) {
      updateDoc({ ...doc, actions: structuredClone(clip) });
      setSelectedPath([0]);
      toast.success(t("macros.toolbar.pasteStepsDone"));
      return;
    }
    const anchor: ActionPath = selectedPath ?? [doc.actions.length - 1];
    onPasteAfter(anchor, clip);
    toast.success(t("macros.toolbar.pasteStepsDone"));
  }, [
    doc,
    editorLocked,
    onPasteAfter,
    selectedPath,
    t,
    toast,
    updateDoc,
  ]);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [labOpen, setLabOpen] = useState(() => {
    try {
      return localStorage.getItem("caster.macro.labOpen") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("caster.macro.labOpen", labOpen ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [labOpen]);
  const [settingsTab, setSettingsTab] =
    useState<MacroSettingsTabId>("activation");
  const [listFilter, setListFilter] = useState("");
  listFilterRef.current = listFilter;
  const editorTab: MacroEditorTabId = settingsOpen ? settingsTab : "macro";

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable)
      ) {
        return;
      }
      setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsOpen]);

  const validationIssues = useMemo(
    () =>
      validateMacroActions(doc.actions, {
        screen: {
          x: screenGeom.x,
          y: screenGeom.y,
          width: screenGeom.width,
          height: screenGeom.height,
        },
      }),
    [doc.actions, screenGeom],
  );
  const blockingValidation = hasBlockingIssues(validationIssues);
  const actionCount = useMemo(
    () => flattenTree(doc.actions).length,
    [doc.actions],
  );
  const hotkeyLabel = useMemo(() => {
    if (doc.trigger.type !== "hotkey") return null;
    return triggerHotkeyLabel(doc.trigger);
  }, [doc.trigger]);

  const focusIssueRow = useCallback((issue: ActionIssue) => {
    setSelectedPath(issue.path);
    requestAnimationFrame(() => {
      const el = document.querySelector(
        `[data-action-path="${CSS.escape(issue.pathKey)}"]`,
      );
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }, []);

  const pulseRow = useCallback((key: string) => {
    if (pulseTimerRef.current != null) {
      window.clearTimeout(pulseTimerRef.current);
    }
    setPulsePathKey(key);
    pulseTimerRef.current = window.setTimeout(() => {
      setPulsePathKey(null);
      pulseTimerRef.current = null;
    }, 560);
  }, []);

  const onFixIssue = useCallback(
    async (issue: ActionIssue, fix?: ActionIssueFix) => {
      if (editorLocked) return;
      const chosen = fix ?? issue.fix;
      if (!chosen) return;
      if (chosen.kind === "recapture") {
        focusIssueRow(issue);
        const result = await pickScreenPointDetailed();
        if (!result.ok) return;
        const { x, y } = result.point;
        const current = getAtPath(docRef.current.actions, issue.path);
        if (!current) return;
        let nextAction: MacroAction = current;
        if (current.type === "mouse.drag") {
          if (issue.id.endsWith(":from")) {
            nextAction = { ...current, x1: x, y1: y };
          } else if (issue.id.endsWith(":to")) {
            nextAction = { ...current, x2: x, y2: y };
          }
        } else if ("x" in current && "y" in current) {
          nextAction = { ...current, x, y } as MacroAction;
        }
        const nextActions = updateAtPath(
          docRef.current.actions,
          issue.path,
          nextAction,
        );
        updateDoc({ ...docRef.current, actions: nextActions });
        pulseRow(issue.pathKey);
        return;
      }
      const nextActions = applyIssueFix(docRef.current.actions, issue, chosen);
      updateDoc({ ...docRef.current, actions: nextActions });
      focusIssueRow(issue);
      pulseRow(issue.pathKey);
    },
    [editorLocked, focusIssueRow, pulseRow, updateDoc],
  );

  const onFixAllIssues = useCallback(() => {
    if (editorLocked) return;
    const nextActions = applyAllIssueFixes(
      docRef.current.actions,
      validationIssues,
    );
    updateDoc({ ...docRef.current, actions: nextActions });
  }, [editorLocked, updateDoc, validationIssues]);

  useCommandPaletteHotkey(() => {
    if (active !== false) setPaletteOpen(true);
  });

  const restoreEngineMacro = useCallback(async () => {
    await invoke<MacroDocument>("load_saved_macro", {
      name: macroIdRef.current,
    });
  }, []);

  const onExportMacro = useCallback(async () => {
    if (recording) return;
    try {
      if (!lockedRef.current) {
        await flushAutosave();
      }
      await restoreEngineMacro();
      const path = await save({
        filters: [
          { name: t("macros.library.dialogFilter"), extensions: ["json"] },
          { name: "AutoHotkey", extensions: ["ahk"] },
        ],
        defaultPath: `${macroIdRef.current.replace(/\s+/g, "-").toLowerCase()}.json`,
      });
      if (!path) return;
      if (path.toLowerCase().endsWith(".ahk")) {
        const result = await invoke<{
          exportedCount: number;
          warnings: { actionId: string; message: string }[];
        }>("export_ahk_path", { path });
        toast.success(
          t("macros.toast.ahkExported", {
            n: result.exportedCount,
            w: result.warnings.length,
          }),
        );
        return;
      }
      await invoke("export_macro_path", { path });
      toast.success(t("macros.toast.exported"));
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.exportFailed")));
    }
  }, [flushAutosave, recording, restoreEngineMacro, t, toast]);

  const onImportMacro = useCallback(async () => {
    if (lockedRef.current || recording) return;
    try {
      await flushAutosave();
      const path = await open({
        multiple: false,
        filters: [
          {
            name: t("macros.library.dialogFilter"),
            extensions: ["json", "ahk"],
          },
          { name: "AutoHotkey", extensions: ["ahk"] },
        ],
      });
      if (!path || Array.isArray(path)) return;
      const lower = path.toLowerCase();
      if (lower.endsWith(".ahk")) {
        type AhkResult = {
          document: MacroDocument;
          warnings: AhkImportPreview["warnings"];
          actionCount: number;
        };
        const result = await invoke<AhkResult>("import_ahk_path", { path });
        const doc = sanitizeMacroDocument(result.document);
        setAhkPendingDoc(doc);
        setAhkPreview({
          actionCount: result.actionCount,
          warnings: result.warnings ?? [],
          name: doc.name || "AHK",
        });
        return;
      }
      const imported = sanitizeMacroDocument(
        await invoke<MacroDocument>("import_macro_path", {
          path,
        }),
      );
      const base = (imported.name || "macro").trim() || "macro";
      const id = await uniqueMacroId(base);
      const toSave: MacroDocument = { ...imported, name: id };
      await invoke("save_saved_macro", { id, doc: toSave });
      await restoreEngineMacro();
      toast.success(t("macros.toast.imported", { name: id }));
      onOpenMacro?.(id, id);
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.importFailed")));
    }
  }, [flushAutosave, onOpenMacro, recording, restoreEngineMacro, t, toast]);

  const confirmAhkImport = useCallback(async () => {
    if (!ahkPendingDoc) return;
    setAhkBusy(true);
    try {
      const base = (ahkPendingDoc.name || "macro").trim() || "macro";
      const id = await uniqueMacroId(base);
      const toSave: MacroDocument = { ...ahkPendingDoc, name: id };
      await invoke("save_saved_macro", { id, doc: toSave });
      await restoreEngineMacro();
      setAhkPreview(null);
      setAhkPendingDoc(null);
      toast.success(t("macros.toast.imported", { name: id }));
      onOpenMacro?.(id, id);
    } catch (e) {
      toast.error(errMessage(e, t("macros.toast.importFailed")));
    } finally {
      setAhkBusy(false);
    }
  }, [ahkPendingDoc, onOpenMacro, restoreEngineMacro, t, toast]);

  const titleBarPortal = useTitleBarSlot(
    doc.name || macroId,
    <MacroTitleBarTools
      meta={
        <MacroMetaBar
          doc={doc}
          locked={editorLocked || loading}
          dirty={dirty}
          onChange={updateDoc}
          onNameCommit={(name) => void commitRename(name)}
          engineState={engineState}
          actionCount={actionCount}
        />
      }
      loading={loading}
      engineState={engineState}
      recording={recording}
      onPlay={() => void onPlay()}
      playBlocked={blockingValidation}
      playBlockedReason={t("macros.validation.blockedRun")}
      runHotkeyLabel={hotkeyLabel}
      onResume={() => void onResumeSession()}
      onStop={() => void onStopSession()}
      dryRun={dryRun}
      onDryRunChange={(next) => {
        setDryRun(next);
        toast.info(
          next ? t("macros.toolbar.dryRunOn") : t("macros.toolbar.dryRunOff"),
        );
      }}
      settingsOpen={settingsOpen}
      onOpenSettings={() => setSettingsOpen((v) => !v)}
    />,
    { active, slotId: "macro-editor" },
  );

  return (
    <div
      className="caster-page caster-macro-editor"
      aria-busy={loading || undefined}
    >
      {titleBarPortal}
      <div className="caster-editor-layout caster-editor-layout--full">
        <div className="caster-seq-panel caster-seq-panel--list-first">
          <div
            className={[
              "caster-seq-scroll",
              loading && hydrated ? "is-soft-loading" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={(e) => {
              const el = e.target as HTMLElement;
              if (
                el.closest(
                  ".action-list-item, .action-list-bulk, .action-list-empty, .action-list-shell, .action-insert-palette, .caster-action-picker-root, .caster-dropdown-menu-root, .caster-menu-popover, .caster-context-menu, .caster-display-popover, .caster-macro-settings-drawer, button, a, input, select, textarea, label, [role='button']",
                )
              ) {
                return;
              }
              setSelectedPath(null);
            }}
            onContextMenu={
              editorLocked
                ? undefined
                : (e) => {
                    const el = e.target as HTMLElement;
                    if (el.closest(".action-list-item")) return;
                    if (el.closest(".caster-context-menu")) return;
                    if (!el.closest(".action-list")) {
                      e.preventDefault();
                    }
                  }
            }
          >
            {!hydrated ? (
              <div
                className="caster-seq-loading"
                aria-busy="true"
                aria-live="polite"
              />
            ) : (
              <div className="action-list-workspace">
                <ActionInsertRail
                  disabled={editorLocked}
                  onInsert={(kind) => addAction(kind)}
                  edit={{
                    canUndo,
                    canRedo,
                    onUndo: editorLocked ? undefined : undo,
                    onRedo: editorLocked ? undefined : redo,
                    canCut: Boolean(selectedPath),
                    canCopy: Boolean(selectedPath),
                    canPaste: clipboardTick >= 0 && hasActionClipboard(),
                    onCut: onCutSteps,
                    onCopy: onCopySteps,
                    onPaste: onPasteSteps,
                    canMoveUp,
                    canMoveDown,
                    onMoveUp,
                    onMoveDown,
                    canDelete: Boolean(selectedPath),
                    onDelete: () => void onDeleteSteps(),
                    canClearSelection: Boolean(selectedPath),
                    onClearSelection: () => setSelectedPath(null),
                    stepMode,
                    onStepModeChange: setStepMode,
                    onImport: () => void onImportMacro(),
                    canImport: !editorLocked && !recording && !loading,
                    onExport: () => void onExportMacro(),
                    canExport: !recording && !loading,
                    locked,
                    canLock: !loading,
                    onLockChange: (nextLocked) => {
                      void (async () => {
                        try {
                          await invoke("set_library_item_locked_cmd", {
                            kind: "macro",
                            id: macroId,
                            locked: nextLocked,
                          });
                          setLocked(nextLocked);
                          toast.success(
                            nextLocked
                              ? t("automations.toast.locked")
                              : t("automations.toast.unlocked"),
                          );
                        } catch (e) {
                          toast.error(
                            typeof e === "string"
                              ? e
                              : t("automations.toast.lockFail"),
                          );
                        }
                      })();
                    },
                    recording,
                    recordPaused,
                    canRecord: !locked && !loading,
                    onStartRecord: () => void onStartRecord(),
                    onPauseRecord: () => void onPauseRecord(),
                    onResumeRecord: () => void onResumeRecord(),
                    onStopRecord: () => void onStopRecord(),
                    recordPrefs,
                    onRecordPrefsChange: (next) => {
                      setRecordPrefs(next);
                      saveRecordCapturePrefs(next);
                    },
                    filterQuery: listFilter,
                    onFilterChange: setListFilter,
                  }}
                />
                <OverlayScrollY
                  scrollRef={seqScrollRef}
                  className="action-list-workspace-main"
                >
                  <MacroValidationBanner
                    issues={validationIssues}
                    onSelectIssue={focusIssueRow}
                    onFixIssue={onFixIssue}
                    onFixAll={onFixAllIssues}
                  />
                  <div className="action-list-workspace-split">
                    <div className="action-list-workspace-list">
                      <ActionList
                        actions={doc.actions}
                        filterQuery={listFilter}
                        selectedPath={selectedPath}
                        activePath={activePath}
                        followTail={recording}
                        readOnly={editorLocked}
                        confirmDeleteAction={confirmationsPrefs.deleteAction}
                        issues={validationIssues}
                        onFixIssue={onFixIssue}
                        pulsePathKey={pulsePathKey}
                        onSelect={(path) => setSelectedPath(path)}
                        onReorder={(from, to) => {
                          const next = reorderAtPath(doc.actions, from, to);
                          if (next) updateDoc({ ...doc, actions: next });
                        }}
                        onRemove={onRemove}
                        onRemoveMany={onRemoveMany}
                        onDuplicate={onDuplicate}
                        onDuplicateMany={onDuplicateMany}
                        onMove={onMove}
                        onMoveMany={onMoveMany}
                        onRunFrom={
                          recording ? undefined : (path) => void onRunFrom(path)
                        }
                        onRunUntil={
                          recording
                            ? undefined
                            : (path) => void launchDebug({ untilPath: path })
                        }
                        onRunGroup={
                          recording
                            ? undefined
                            : (path) => void launchDebug({ groupPath: path })
                        }
                        breakpointWhen={doc.breakpointWhen}
                        onBreakpointWhen={(actionId, next) => {
                          const map = { ...(doc.breakpointWhen ?? {}) };
                          if (!next) delete map[actionId];
                          else map[actionId] = next;
                          updateDoc({
                            ...doc,
                            breakpointWhen:
                              Object.keys(map).length > 0 ? map : undefined,
                          });
                        }}
                        actionOnError={doc.actionOnError}
                        onActionOnError={(actionId, next) => {
                          const map = { ...(doc.actionOnError ?? {}) };
                          if (!next) delete map[actionId];
                          else map[actionId] = next;
                          updateDoc({
                            ...doc,
                            actionOnError:
                              Object.keys(map).length > 0 ? map : undefined,
                          });
                        }}
                        visibleColumns={appearancePrefs.visibleColumns}
                        actionOnErrorGoto={doc.actionOnErrorGoto}
                        onActionOnErrorGoto={(actionId, next) => {
                          const map = { ...(doc.actionOnErrorGoto ?? {}) };
                          if (!next) delete map[actionId];
                          else map[actionId] = next;
                          updateDoc({
                            ...doc,
                            actionOnErrorGoto:
                              Object.keys(map).length > 0 ? map : undefined,
                          });
                        }}
                        actionMaxRetries={doc.actionMaxRetries}
                        onActionMaxRetries={(actionId, next) => {
                          const map = { ...(doc.actionMaxRetries ?? {}) };
                          if (next == null) delete map[actionId];
                          else map[actionId] = next;
                          updateDoc({
                            ...doc,
                            actionMaxRetries:
                              Object.keys(map).length > 0 ? map : undefined,
                          });
                        }}
                        actionRetryDelayMs={doc.actionRetryDelayMs}
                        onActionRetryDelay={(actionId, next) => {
                          const map = { ...(doc.actionRetryDelayMs ?? {}) };
                          if (next == null) delete map[actionId];
                          else map[actionId] = next;
                          updateDoc({
                            ...doc,
                            actionRetryDelayMs:
                              Object.keys(map).length > 0 ? map : undefined,
                          });
                        }}
                        onInsertBefore={onInsertBefore}
                        onInsertAfter={onInsertAfter}
                        onPasteAfter={onPasteAfter}
                        onAddKind={addAction}
                        onOpenAddMenu={() => {
                          if (editorLocked) return;
                          setPaletteOpen(true);
                        }}
                        onEmptyAdd={() => addAction("mouse.click")}
                        addMenuItems={buildActionAddMenu(addAction, t)}
                        onStartRecord={
                          recording ? undefined : () => void onStartRecord()
                        }
                        onApplyPreset={(name) => void onApplyPreset(name)}
                        onApplyTemplate={(id) => {
                          if (editorLocked || recording) return;
                          const built = buildTemplateActions(
                            id as MacroTemplateId,
                          );
                          if (!built.length) return;
                          updateDoc({
                            ...docRef.current,
                            actions: [...docRef.current.actions, ...built],
                          });
                          toast.success(t("macros.announce.inserted"));
                        }}
                        onClearSelection={() => setSelectedPath(null)}
                        onUndo={editorLocked ? undefined : undo}
                        onRedo={editorLocked ? undefined : redo}
                        canUndo={canUndo}
                        canRedo={canRedo}
                        onChangeAction={(path, a) =>
                          updateDoc({
                            ...doc,
                            actions: updateAtPath(doc.actions, path, a),
                          })
                        }
                        onAddToBranch={addToBranchAt}
                      />
                    </div>
                    {labOpen ? (
                      <Suspense fallback={null}>
                        <MacroLabPanel
                          actions={doc.actions}
                          geom={screenGeom}
                          macroId={macroId}
                          activePath={activePath}
                          selectedPath={selectedPath}
                          running={
                            engineState === "running" ||
                            engineState === "paused"
                          }
                          dryRun={dryRun}
                          onRunSelected={
                            selectedPath
                              ? () => void onRunFrom(selectedPath)
                              : undefined
                          }
                          open={labOpen}
                          onOpenChange={setLabOpen}
                          onSelectPath={(path) => setSelectedPath(path)}
                          onChangeAction={
                            editorLocked
                              ? undefined
                              : (path, a) =>
                                  updateDoc({
                                    ...doc,
                                    actions: updateAtPath(
                                      doc.actions,
                                      path,
                                      a,
                                    ),
                                  })
                          }
                        />
                      </Suspense>
                    ) : null}
                  </div>
                </OverlayScrollY>
              </div>
            )}
          </div>
          {hydrated ? (
            <MacroEditorBottomPanel
              actions={doc.actions}
              issues={validationIssues}
              running={
                engineState === "running" || engineState === "paused"
              }
              macroId={macroId}
              historyTick={historyTick}
              activeRunId={activeRunId}
              journalLines={journalLines}
              onClearJournal={onClearJournal}
              journalHighlight={doc.name || macroId}
              journalFocusToken={journalFocusToken}
              onSelectIssue={focusIssueRow}
              onSelectPath={(path) => setSelectedPath(path)}
              statusState={statusState}
              statusLabel={statusLabel}
              hotkeyHint={hotkeyHint}
              paused={engineState === "paused"}
              selectedPath={selectedPath}
              visibleTabs={appearancePrefs.bottomTabs}
              onDebugStep={() => void onDebugStep()}
              onDebugResume={() => void onResumeSession()}
              onDebugUntil={
                selectedPath
                  ? () => void launchDebug({ untilPath: selectedPath })
                  : undefined
              }
              onDebugGroup={
                selectedPath
                  ? () => void launchDebug({ groupPath: selectedPath })
                  : undefined
              }
              onDebugSkip={
                selectedPath
                  ? () => {
                      const action = getAtPath(docRef.current.actions, selectedPath);
                      if (!action) return;
                      void invoke("macro_debug_skip_action", { id: action.id });
                    }
                  : undefined
              }
            />
          ) : null}
          {settingsOpen ? (
            <aside
              className="caster-macro-settings-drawer"
              aria-label={t("macros.settings.title")}
            >
              <div className="caster-macro-settings-drawer-head">
                <MacroEditorTabs
                  value={settingsTab}
                  onChange={(id) => {
                    if (id === "macro") return;
                    setSettingsTab(id);
                  }}
                  settingsOnly
                />
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost caster-macro-settings-drawer-close"
                  aria-label={t("macros.settings.close")}
                  title={t("macros.settings.close")}
                  onClick={() => setSettingsOpen(false)}
                >
                  <X size={14} aria-hidden />
                </button>
              </div>
              <div className="caster-macro-settings-drawer-body">
                <MacroEditorTabPanel id="activation" active={editorTab}>
                  <EditorPane narrow>
                    <MacroSettingsPanel
                      section="activation"
                      doc={doc}
                      macroId={macroId}
                      locked={editorLocked || loading}
                      onChange={updateDoc}
                      onError={(msg) => toast.error(msg)}
                      processFilter={globalProcessFilter}
                      processFilterMode={doc.processFilter ?? "off"}
                      onProcessFilterModeChange={(mode) => {
                        const cur = docRef.current;
                        updateDoc({
                          ...cur,
                          processFilter: mode,
                          ...(mode === "local"
                            ? {
                                localProcessFilter: withLocalEnabled(
                                  cur.localProcessFilter ??
                                    DEFAULT_PROCESS_FILTER,
                                ),
                              }
                            : {}),
                        });
                      }}
                      localProcessFilter={
                        doc.localProcessFilter ?? DEFAULT_PROCESS_FILTER
                      }
                      onLocalProcessFilterChange={(localProcessFilter) =>
                        updateDoc({ ...docRef.current, localProcessFilter })
                      }
                      onOpenProcessSettings={onOpenProcessSettings}
                      onGlobalProcessFilterChange={(next) => {
                        void persistGlobalProcessFilter(next);
                      }}
                      processFilterPresets={processFilterPresets}
                      onProcessFilterPresetsChange={(next) => {
                        void persistProcessFilterPresets(next);
                      }}
                    />
                  </EditorPane>
                </MacroEditorTabPanel>
                <MacroEditorTabPanel id="scope" active={editorTab}>
                  <EditorPane narrow>
                    <MacroSettingsPanel
                      section="scope"
                      doc={doc}
                      macroId={macroId}
                      locked={editorLocked || loading}
                      onChange={updateDoc}
                      onError={(msg) => toast.error(msg)}
                      processFilter={globalProcessFilter}
                      processFilterMode={doc.processFilter ?? "off"}
                      onProcessFilterModeChange={(mode) => {
                        const cur = docRef.current;
                        updateDoc({
                          ...cur,
                          processFilter: mode,
                          ...(mode === "local"
                            ? {
                                localProcessFilter: withLocalEnabled(
                                  cur.localProcessFilter ??
                                    DEFAULT_PROCESS_FILTER,
                                ),
                              }
                            : {}),
                        });
                      }}
                      localProcessFilter={
                        doc.localProcessFilter ?? DEFAULT_PROCESS_FILTER
                      }
                      onLocalProcessFilterChange={(localProcessFilter) =>
                        updateDoc({ ...docRef.current, localProcessFilter })
                      }
                      onOpenProcessSettings={onOpenProcessSettings}
                      onGlobalProcessFilterChange={(next) => {
                        void persistGlobalProcessFilter(next);
                      }}
                      processFilterPresets={processFilterPresets}
                      onProcessFilterPresetsChange={(next) => {
                        void persistProcessFilterPresets(next);
                      }}
                    />
                  </EditorPane>
                </MacroEditorTabPanel>
                <MacroEditorTabPanel id="properties" active={editorTab}>
                  <EditorPane narrow>
                    <label className="caster-field">
                      <span>{t("macros.editorTabs.tags")}</span>
                      <input
                        type="text"
                        className="caster-macro-settings-input"
                        disabled={editorLocked}
                        value={(doc.tags ?? []).join(", ")}
                        placeholder={t("macros.editorTabs.tagsHint")}
                        onChange={(e) => {
                          const tags = e.target.value
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean);
                          updateDoc({ ...docRef.current, tags });
                          setLibraryItemTags(macroId, tags);
                        }}
                      />
                    </label>
                    <label className="caster-field">
                      <span>{t("macros.editorTabs.speed")}</span>
                      <input
                        type="range"
                        min={0.25}
                        max={4}
                        step={0.25}
                        disabled={editorLocked}
                        value={doc.delayScale ?? 1}
                        aria-label={t("macros.editorTabs.speed")}
                        onChange={(e) =>
                          updateDoc({
                            ...docRef.current,
                            delayScale: Number(e.target.value) || 1,
                          })
                        }
                      />
                      <span className="caster-macro-tab-speed-val">
                        {(doc.delayScale ?? 1).toFixed(2)}×
                      </span>
                    </label>
                    <RuntimeVarsPanel actions={doc.actions} />
                    <MacroSettingsPanel
                      section="properties"
                      doc={doc}
                      macroId={macroId}
                      locked={editorLocked || loading}
                      onChange={updateDoc}
                      onError={(msg) => toast.error(msg)}
                      processFilter={globalProcessFilter}
                      processFilterMode={doc.processFilter ?? "off"}
                      onProcessFilterModeChange={(mode) => {
                        const cur = docRef.current;
                        updateDoc({
                          ...cur,
                          processFilter: mode,
                          ...(mode === "local"
                            ? {
                                localProcessFilter: withLocalEnabled(
                                  cur.localProcessFilter ??
                                    DEFAULT_PROCESS_FILTER,
                                ),
                              }
                            : {}),
                        });
                      }}
                      localProcessFilter={
                        doc.localProcessFilter ?? DEFAULT_PROCESS_FILTER
                      }
                      onLocalProcessFilterChange={(localProcessFilter) =>
                        updateDoc({ ...docRef.current, localProcessFilter })
                      }
                      onOpenProcessSettings={onOpenProcessSettings}
                      onGlobalProcessFilterChange={(next) => {
                        void persistGlobalProcessFilter(next);
                      }}
                      processFilterPresets={processFilterPresets}
                      onProcessFilterPresetsChange={(next) => {
                        void persistProcessFilterPresets(next);
                      }}
                    />
                  </EditorPane>
                </MacroEditorTabPanel>
                <MacroEditorTabPanel id="journal" active={editorTab}>
                  <EditorPane narrow>
                    <MacroJournalPreview
                      lines={journalLines}
                      onClear={onClearJournal ?? (() => undefined)}
                      highlightNeedle={doc.name || macroId}
                    />
                    <RuntimeVarsPanel actions={doc.actions} live />
                  </EditorPane>
                </MacroEditorTabPanel>
              </div>
            </aside>
          ) : null}
        </div>
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onInsertAction={
          editorLocked || recording
            ? undefined
            : (action) => {
                const path = selectedPath;
                if (path) onInsertAfter(path, action.type);
                else addAction(action.type);
              }
        }
      />
      {recordReview ? (
        <RecordReviewDialog
          actions={recordReview}
          onCancel={() => {
            const restored = {
              ...docRef.current,
              actions: [...recordBaseActionsRef.current],
            };
            applyRecordedDoc(restored);
            void persistNow(restored, macroIdRef.current).catch(() => {});
            setRecordReview(null);
            recordFinalDocRef.current = null;
            toast.success(t("macros.toast.captureDiscarded"));
          }}
          onConfirm={(edited) => {
            const next = {
              ...(recordFinalDocRef.current ?? docRef.current),
              actions: [...recordBaseActionsRef.current, ...edited],
            };
            applyRecordedDoc(next);
            void persistNow(next, macroIdRef.current).catch(() => {});
            setRecordReview(null);
            recordFinalDocRef.current = null;
            toast.success(t("macros.toast.captureApplied"));
          }}
        />
      ) : null}
      <AhkImportPreviewDialog
        open={ahkPreview != null}
        preview={ahkPreview}
        busy={ahkBusy}
        onCancel={() => {
          setAhkPreview(null);
          setAhkPendingDoc(null);
        }}
        onConfirm={() => void confirmAhkImport()}
      />
    </div>
  );
}

export const MacroEditorView = memo(MacroEditorViewImpl);
