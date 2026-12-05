import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  formatKeyChord,
  vkLabel,
  type HotkeyBindings,
} from "../macros/types";
import type { LibraryFolder, LibraryIndexDto } from "../library/types";
import type { QuickAccess, RecentEntry, RecentRunStatus } from "../quickAccess";
import { useLocale, useT, type TFunction } from "../i18n";
import type {
  AutomationFilter,
  AutomationFolderOption,
  AutomationKindFilter,
  AutomationRow,
  AutomationStatus,
  FilterCounts,
} from "./types";
import {
  lastRunLabelMap,
  lastRunStatusMap,
  lastRunTooltipMap,
  rowKey,
} from "./relativeTime";
import {
  applyHotkeyConflicts,
  parseTriggerChord,
  type HotkeyChordKey,
} from "./hotkeyConflicts";

function rowEditorStatus(
  locked: boolean,
  dirty: boolean,
  lastRun: RecentRunStatus | undefined,
): AutomationStatus {
  if (locked) return "locked";
  if (dirty) return "attention";
  if (lastRun === "error") return "failed";
  return "healthy";
}

type MacroSummary = {
  name: string;
  actionCount: number;
  triggerKey?: string | null;
  triggerMods?: { ctrl?: boolean; alt?: boolean; shift?: boolean } | null;
  triggerType?: string | null;
  scheduleHour?: number | null;
  scheduleMinute?: number | null;
  scheduleWeekdays?: number | null;
  foregroundExe?: string | null;
  foregroundMatch?: string | null;
  windowTitle?: string | null;
  folderId?: string | null;
  locked?: boolean;
};

type ClickerSummary = {
  name: string;
  cps: number;
  mode: string;
  triggerType?: string | null;
  triggerKey?: string | null;
  triggerMods?: { ctrl?: boolean; alt?: boolean; shift?: boolean } | null;
  scheduleHour?: number | null;
  scheduleMinute?: number | null;
  foregroundExe?: string | null;
  windowTitle?: string | null;
};

function folderName(
  folders: LibraryFolder[],
  id: string | null,
  t: TFunction,
): string {
  if (!id) return t("common.empty");
  return folders.find((f) => f.id === id)?.name ?? t("common.empty");
}

function toFolderOptions(folders: LibraryFolder[]): AutomationFolderOption[] {
  const seen = new Set<string>();
  const out: AutomationFolderOption[] = [];
  for (const f of folders) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    out.push({
      id: f.id,
      name: f.name,
      sortOrder: f.sortOrder ?? 0,
      parentId: f.parentId ?? null,
      linkedExe: f.linkedExe ?? null,
    });
  }
  out.sort(
    (a, b) =>
      (a.sortOrder ?? 0) - (b.sortOrder ?? 0) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
      a.id.localeCompare(b.id),
  );
  return out;
}

/** Depth-first preorder of folders for Accueil sections (max depth 3). */
export function flattenFolderTree(
  folders: AutomationFolderOption[],
): { folder: AutomationFolderOption; depth: number }[] {
  const byParent = new Map<string | null, AutomationFolderOption[]>();
  for (const f of folders) {
    const key = f.parentId ?? null;
    const list = byParent.get(key) ?? [];
    list.push(f);
    byParent.set(key, list);
  }
  const out: { folder: AutomationFolderOption; depth: number }[] = [];
  function walk(parentId: string | null, depth: number) {
    if (depth > 2) return;
    const kids = byParent.get(parentId) ?? [];
    for (const f of kids) {
      out.push({ folder: f, depth });
      walk(f.id, depth + 1);
    }
  }
  walk(null, 0);
  return out;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.min(99, Math.floor(n)))).padStart(2, "0");
}

function macroTriggerLabel(m: MacroSummary, t: TFunction): string {
  const kind = m.triggerType ?? (m.triggerKey ? "hotkey" : "manual");
  if (kind === "schedule") {
    return t("automations.trigger.schedule", {
      hh: pad2(m.scheduleHour ?? 0),
      mm: pad2(m.scheduleMinute ?? 0),
    });
  }
  if (kind === "foreground_process") {
    return t("automations.trigger.foreground", {
      exe: (m.foregroundExe ?? "").trim() || "…",
    });
  }
  if (kind === "window_title") {
    return t("automations.trigger.windowTitle", {
      title: (m.windowTitle ?? "").trim() || "…",
    });
  }
  if (kind === "file_watch") return t("automations.trigger.fileWatch");
  if (kind === "clipboard") return t("automations.trigger.clipboard");
  if (kind === "idle") return t("automations.trigger.idle");
  if (kind === "pixel") return t("automations.trigger.pixel");
  const key = m.triggerKey?.trim();
  if (!key || key === "0") return t("automations.trigger.manual");
  const n = Number(key);
  if (!Number.isNaN(n) && n > 0) {
    return formatKeyChord(vkLabel(n), m.triggerMods ?? undefined);
  }
  return key;
}

function clickerPresetTriggerLabel(
  c: ClickerSummary | undefined,
  hotkeys: HotkeyBindings | null,
  t: TFunction,
): string {
  if (c) {
    const kind = c.triggerType ?? (c.triggerKey ? "hotkey" : "manual");
    if (kind === "schedule") {
      return t("automations.trigger.schedule", {
        hh: pad2(c.scheduleHour ?? 0),
        mm: pad2(c.scheduleMinute ?? 0),
      });
    }
    if (kind === "foreground_process") {
      return t("automations.trigger.foreground", {
        exe: (c.foregroundExe ?? "").trim() || "…",
      });
    }
    if (kind === "window_title") {
      return t("automations.trigger.windowTitle", {
        title: (c.windowTitle ?? "").trim() || "…",
      });
    }
    if (kind === "file_watch") return t("automations.trigger.fileWatch");
    if (kind === "clipboard") return t("automations.trigger.clipboard");
    if (kind === "idle") return t("automations.trigger.idle");
    if (kind === "pixel") return t("automations.trigger.pixel");
    const key = c.triggerKey?.trim();
    if (key && key !== "0") {
      const n = Number(key);
      if (!Number.isNaN(n) && n > 0) {
        return formatKeyChord(vkLabel(n), c.triggerMods ?? undefined);
      }
      return key;
    }
    if (kind === "manual") return t("automations.trigger.manual");
  }
  if (!hotkeys) return "F6";
  const parts: string[] = [];
  if (hotkeys.actionCtrl) parts.push("Ctrl");
  if (hotkeys.actionAlt) parts.push("Alt");
  if (hotkeys.actionShift) parts.push("Shift");
  parts.push(vkLabel(hotkeys.actionVk));
  return parts.join("+");
}

/** Survives AutomationsTable remount within the same JS session. */
type HomeSnapshot = {
  rows: AutomationRow[];
  recentOrder: string[];
  folders: AutomationFolderOption[];
  hotkeys: HotkeyBindings | null;
};

let lastHomeSnapshot: HomeSnapshot | null = null;

export function useUnifiedAutomations(options: {
  dirtyMacroId?: string | null;
  dirtyClickerId?: string | null;
  refreshKey?: number;
  query?: string;
  filter?: AutomationFilter;
  kindFilter?: AutomationKindFilter;
  setQuery?: (q: string) => void;
  /** Cap for Accueil « Récents » filter (1–50). */
  recentListMax?: number;
  /** When true, refresh relative lastRun labels on a timer. */
  active?: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const [rows, setRows] = useState<AutomationRow[]>(
    () => lastHomeSnapshot?.rows ?? [],
  );
  const [recentOrder, setRecentOrder] = useState<string[]>(
    () => lastHomeSnapshot?.recentOrder ?? [],
  );
  const [folders, setFolders] = useState<AutomationFolderOption[]>(
    () => lastHomeSnapshot?.folders ?? [],
  );
  const [loading, setLoading] = useState(() => lastHomeSnapshot == null);
  const [internalQuery, setInternalQuery] = useState("");
  const query = options.query ?? internalQuery;
  const filter = options.filter ?? "all";
  const kindFilter = options.kindFilter ?? "all";
  const setQuery = options.setQuery ?? setInternalQuery;
  const recentListMax = Math.min(
    50,
    Math.max(1, options.recentListMax ?? 12),
  );
  const cappedRecentOrder = useMemo(
    () => recentOrder.slice(0, recentListMax),
    [recentOrder, recentListMax],
  );
  const [hotkeys, setHotkeys] = useState<HotkeyBindings | null>(
    () => lastHomeSnapshot?.hotkeys ?? null,
  );
  const hasLoadedRef = useRef(lastHomeSnapshot != null);
  const homeLoadGenRef = useRef(0);
  const recentEntriesRef = useRef<RecentEntry[]>([]);
  const [loadError, setLoadError] = useState(false);

  const applyHomePayload = useCallback(
    (home: {
      macros?: LibraryIndexDto | null;
      clickers?: LibraryIndexDto | null;
      macroSummaries?: MacroSummary[] | null;
      clickerSummaries?: ClickerSummary[] | null;
      quickAccess?: QuickAccess | null;
      hotkeys?: HotkeyBindings | null;
    }) => {
      const macroIndex = home.macros ?? { folders: [], items: [] };
      const clickerIndex = home.clickers ?? { folders: [], items: [] };
      const macros = home.macroSummaries ?? [];
      const clickers = home.clickerSummaries ?? [];
      const qa = home.quickAccess ?? {
        favorites: { macros: [], clickerPresets: [] },
        recent: [],
      };
      const hk = home.hotkeys ?? null;
      setHotkeys(hk);
      const favMacros = qa.favorites?.macros ?? [];
      const favClickers = qa.favorites?.clickerPresets ?? [];
      const recent = (Array.isArray(qa.recent) ? qa.recent : []).filter(
        (r) => r.kind === "macro" || r.kind === "clicker",
      );
      const nextRecent = recent.map((r) => rowKey(r.kind, r.id));
      setRecentOrder(nextRecent);
      recentEntriesRef.current = recent;
      const runLabels = lastRunLabelMap(recent, t, locale);
      const runTooltips = lastRunTooltipMap(recent, t, locale);
      const runStatuses = lastRunStatusMap(recent);
      const runAt = new Map<string, number>();
      for (const r of recent) {
        const k = rowKey(r.kind, r.id);
        if (!runAt.has(k) && Number.isFinite(r.at) && r.at > 0) {
          runAt.set(k, r.at);
        }
      }
      const allFolders = [
        ...(macroIndex.folders ?? []),
        ...(clickerIndex.folders ?? []),
      ];
      const nextFolders = toFolderOptions(allFolders);
      setFolders(nextFolders);

      const macroMap = new Map(macros.map((m) => [m.name, m]));
      const clickerMap = new Map(clickers.map((c) => [c.name, c]));
      const empty = t("common.empty");

      const next: AutomationRow[] = [];
      const chords = new Map<string, HotkeyChordKey | null>();

      for (const it of macroIndex.items ?? []) {
        const enabled = it.enabled !== false;
        const m = macroMap.get(it.id);
        chords.set(
          `macro:${it.id}`,
          parseTriggerChord(m?.triggerKey, m?.triggerMods),
        );
        next.push({
          id: it.id,
          name: it.name,
          kind: "macro",
          triggerLabel: m
            ? macroTriggerLabel(m, t)
            : t("automations.trigger.manual"),
          folderLabel: folderName(allFolders, it.folderId ?? null, t),
          folderId: it.folderId ?? null,
          status: rowEditorStatus(
            !!it.locked,
            false,
            runStatuses.get(rowKey("macro", it.id)),
          ),
          lastRunLabel: runLabels.get(rowKey("macro", it.id)) ?? empty,
          lastRunTooltip: runTooltips.get(rowKey("macro", it.id)),
          lastRunAt: runAt.get(rowKey("macro", it.id)),
          favorite: favMacros.includes(it.id),
          locked: it.locked,
          enabled,
          icon: it.icon ?? null,
          dirty: false,
          meta: m
            ? t("automations.row.metaActions", { count: m.actionCount })
            : undefined,
          previewActionCount: m?.actionCount,
          sortOrder: it.sortOrder ?? 0,
        });
      }

      for (const it of clickerIndex.items ?? []) {
        const enabled = it.enabled !== false;
        const c = clickerMap.get(it.id);
        chords.set(
          `clicker:${it.id}`,
          parseTriggerChord(c?.triggerKey, c?.triggerMods),
        );
        next.push({
          id: it.id,
          name: it.name,
          kind: "clicker",
          triggerLabel: clickerPresetTriggerLabel(c, hk, t),
          folderLabel: folderName(allFolders, it.folderId ?? null, t),
          folderId: it.folderId ?? null,
          status: rowEditorStatus(
            !!it.locked,
            false,
            runStatuses.get(rowKey("clicker", it.id)),
          ),
          lastRunLabel: runLabels.get(rowKey("clicker", it.id)) ?? empty,
          lastRunTooltip: runTooltips.get(rowKey("clicker", it.id)),
          lastRunAt: runAt.get(rowKey("clicker", it.id)),
          favorite: favClickers.includes(it.id),
          locked: it.locked,
          enabled,
          icon: it.icon ?? null,
          dirty: false,
          meta: c
            ? t("automations.row.metaCps", { cps: c.cps.toFixed(0) })
            : undefined,
          previewCps: c?.cps,
          previewMode: c?.mode,
          sortOrder: it.sortOrder ?? 0,
        });
      }

      const withConflicts = applyHotkeyConflicts(next, chords, hk);
      setRows(withConflicts);
      hasLoadedRef.current = true;
      setLoadError(false);
      lastHomeSnapshot = {
        rows: withConflicts,
        recentOrder: nextRecent,
        folders: nextFolders,
        hotkeys: hk,
      };
    },
    [t, locale],
  );

  const loadHomeFallback = useCallback(async () => {
    const emptyIndex = {
      folders: [] as LibraryIndexDto["folders"],
      items: [] as LibraryIndexDto["items"],
    };
    const [
      macros,
      clickers,
      macroSummaries,
      clickerSummaries,
      quickAccess,
      hotkeys,
    ] = await Promise.all([
      invoke<LibraryIndexDto>("get_library_index_cmd", { kind: "macro" }).catch(
        () => emptyIndex,
      ),
      invoke<LibraryIndexDto>("get_library_index_cmd", { kind: "clicker" }).catch(
        () => emptyIndex,
      ),
      invoke<MacroSummary[]>("list_macro_library").catch(() => []),
      invoke<ClickerSummary[]>("list_clicker_library").catch(() => []),
      invoke<QuickAccess>("get_quick_access").catch(() => ({
        favorites: { macros: [], clickerPresets: [] },
        recent: [],
      })),
      invoke<HotkeyBindings>("get_hotkey_bindings").catch(() => null),
    ]);
    applyHomePayload({
      macros,
      clickers,
      macroSummaries,
      clickerSummaries,
      quickAccess,
      hotkeys,
    });
  }, [applyHomePayload]);

  const refresh = useCallback(async (opts?: { silent?: boolean; retried?: boolean }) => {
    const silent = opts?.silent === true || hasLoadedRef.current;
    if (!silent) setLoading(true);
    const loadId = ++homeLoadGenRef.current;
    const HOME_TIMEOUT_MS = 12_000;
    let timeoutId: number | undefined;
    try {
      const home = await Promise.race([
        invoke<{
          macros: LibraryIndexDto;
          clickers: LibraryIndexDto;
          macroSummaries: MacroSummary[];
          clickerSummaries: ClickerSummary[];
          quickAccess: QuickAccess;
          hotkeys: HotkeyBindings;
        }>("get_automations_home_cmd"),
        new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(
            () => reject(new Error("home_timeout")),
            HOME_TIMEOUT_MS,
          );
        }),
      ]);
      if (loadId !== homeLoadGenRef.current) return;
      applyHomePayload(home);
    } catch (err) {
      if (loadId !== homeLoadGenRef.current) return;
      console.error("[caster] automations home load failed", err);
      // Keep prior rows / cache — never wipe to EmptyState on timeout/error.
      if (lastHomeSnapshot) {
        setRows(lastHomeSnapshot.rows);
        setRecentOrder(lastHomeSnapshot.recentOrder);
        setFolders(lastHomeSnapshot.folders);
        setHotkeys(lastHomeSnapshot.hotkeys);
        hasLoadedRef.current = true;
        setLoadError(false);
      } else if (!opts?.retried) {
        try {
          await loadHomeFallback();
        } catch (fallbackErr) {
          console.error("[caster] automations home fallback failed", fallbackErr);
          setLoadError(true);
        }
      } else {
        setLoadError(true);
      }
    } finally {
      if (timeoutId != null) window.clearTimeout(timeoutId);
      // Always clear loading for the current generation (silent retry included).
      if (loadId === homeLoadGenRef.current) setLoading(false);
    }
  }, [applyHomePayload, loadHomeFallback]);

  useEffect(() => {
    // refreshKey bumps (sidebar / post-DnD) must stay silent once loaded —
    // a loading skeleton mid-session breaks subsequent Accueil DnD gestures.
    void refresh({ silent: hasLoadedRef.current });
  }, [refresh, options.refreshKey]);

  // Refresh relative lastRun labels while Accueil is visible (~45s).
  useEffect(() => {
    if (!options.active) return;
    const tick = () => {
      const entries = recentEntriesRef.current;
      if (entries.length === 0) return;
      const runLabels = lastRunLabelMap(entries, t, locale);
      const runTooltips = lastRunTooltipMap(entries, t, locale);
      setRows((prev) => {
        let changed = false;
        const next = prev.map((r) => {
          const k = rowKey(r.kind, r.id);
          const label = runLabels.get(k);
          if (!label) return r;
          const tip = runTooltips.get(k);
          if (r.lastRunLabel === label && r.lastRunTooltip === tip) return r;
          changed = true;
          return { ...r, lastRunLabel: label, lastRunTooltip: tip };
        });
        return changed ? next : prev;
      });
    };
    const id = window.setInterval(tick, 45_000);
    return () => window.clearInterval(id);
  }, [options.active, t, locale]);

  // Overlay dirty flags locally — do not refetch home IPC on every tab dirty flip.
  const rowsWithDirty = useMemo(() => {
    const dm = options.dirtyMacroId ?? null;
    const dc = options.dirtyClickerId ?? null;
    if (!dm && !dc) return rows;
    return rows.map((r) => {
      const dirty =
        (r.kind === "macro" && r.id === dm) ||
        (r.kind === "clicker" && r.id === dc);
      if (!dirty) return r;
      if (r.locked) return { ...r, dirty: true };
      return { ...r, dirty: true, status: "attention" as const };
    });
  }, [
    rows,
    options.dirtyMacroId,
    options.dirtyClickerId,
  ]);

  const counts: FilterCounts = useMemo(() => {
    const recentSet = new Set(cappedRecentOrder);
    const active = rowsWithDirty;
    return {
      all: active.length,
      favorites: active.filter((r) => r.favorite).length,
      recent: active.filter((r) => recentSet.has(rowKey(r.kind, r.id))).length,
      macro: active.filter((r) => r.kind === "macro").length,
      clicker: active.filter((r) => r.kind === "clicker").length,
    };
  }, [rowsWithDirty, cappedRecentOrder]);

  const filtered = useMemo(() => {
    let list = rowsWithDirty;
    if (filter === "favorites") {
      list = list.filter((r) => r.favorite);
    } else if (filter === "recent") {
      const order = new Map(
        cappedRecentOrder.map((key, index) => [key, index]),
      );
      list = list
        .filter((r) => order.has(rowKey(r.kind, r.id)))
        .sort(
          (a, b) =>
            (order.get(rowKey(a.kind, a.id)) ?? 0) -
            (order.get(rowKey(b.kind, b.id)) ?? 0),
        );
    }
    if (kindFilter !== "all") {
      list = list.filter((r) => r.kind === kindFilter);
    }
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.triggerLabel.toLowerCase().includes(q) ||
        r.folderLabel.toLowerCase().includes(q) ||
        (r.meta?.toLowerCase().includes(q) ?? false),
    );
  }, [rowsWithDirty, query, filter, kindFilter, cappedRecentOrder]);

  const captureSnapshot = useCallback(
    () => ({ rows, folders }),
    [rows, folders],
  );

  const applyLocalMove = useCallback(
    (patch: {
      rows?: AutomationRow[];
      folders?: AutomationFolderOption[];
    }) => {
      if (patch.rows) setRows(patch.rows);
      if (patch.folders) setFolders(patch.folders);
    },
    [],
  );

  const replaceAutomationsSnapshot = useCallback(
    (snap: { rows: AutomationRow[]; folders: AutomationFolderOption[] }) => {
      setRows(snap.rows);
      setFolders(snap.folders);
    },
    [],
  );

  return {
    rows: filtered,
    allRows: rowsWithDirty,
    folders,
    counts,
    loading,
    loadError,
    query,
    filter,
    setQuery,
    refresh,
    hotkeys,
    /** Capped recent keys (`kind:id`) for the Récents section. */
    recentOrder: cappedRecentOrder,
    captureSnapshot,
    applyLocalMove,
    replaceAutomationsSnapshot,
  };
}
