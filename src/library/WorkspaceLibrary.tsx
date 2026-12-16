import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  CalendarClock,
  Clock,
  ExternalLink,
  Folder,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  LayoutTemplate,
  Layers,
  Link2,
  MousePointer2,
  Package,
  PackagePlus,
  PenLine,
  Plus,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useLocale, useT } from "../i18n";
import type { SettingsSection } from "../app/types";
import { profileOwnsItem } from "../profiles/profileStore";
import { useProfiles } from "../profiles/useProfiles";
import { useUnifiedAutomations } from "../automations/useUnifiedAutomations";
import { buildAutomationRowMenuItems } from "../automations/automationRowMenuItems";
import { automationRowMenuIcons } from "../automations/automationRowMenuIcons";
import type {
  AutomationFolderOption,
  AutomationKindFilter,
  AutomationRow,
} from "../automations/types";
import {
  ContextMenu,
  DropdownMenu,
  findMenuItem,
  Tooltip,
  useContextMenuState,
  useToast,
  type MenuItemDef,
} from "../ui/shell";
import {
  BoundLibItem,
  KindIcon,
  LibDraftFolderRow,
  LibDraftItemRow,
  LibTreeFolder,
  type LibTreeFolderHandlers,
} from "./LibTreeNodes";
import {
  buildLibTree,
  buildNavigationEntries,
  cx,
  DRAFT_FOLDER_KEY,
  DRAFT_ITEM_KEY,
  filterBrowseRows,
  folderNavKey,
  matchesLibraryQuery,
  rowDomKey,
  sortRowsByRecentOrder,
  UNFILED_ID,
  type LibScope,
  type LibTreeNode,
} from "./libTree";
import { folderAncestorIds } from "./libFolderOrder";
import {
  loadExpandedFolderIds,
  saveExpandedFolderIds,
} from "./libExpandedPersist";
import { useLibPointerDnd } from "./useLibPointerDnd";
import { useLibraryMutations } from "./useLibraryMutations";
import { libraryEmptyForBrowse, libraryEmptyForScope } from "./libraryEmpty";
import { pickAndImportLibraryFile } from "../automations/libraryFileIo";
import {
  commitPackZipImport,
  exportPackZip,
  pickAndPeekPackZip,
} from "../packs/packIo";
import {
  formatRevisionLabel,
  listItemRevisions,
  restoreItemRevision,
} from "./revisionIo";
import { RevisionCompareDialog } from "./RevisionCompareDialog";
import { confirmAction } from "../ui";
import { LIB_ICON_ACCENTS } from "./libIconAccent";
import { libraryItemMatchesTag } from "./libraryItemTags";
import { MacroClickerGuide } from "../automations/MacroClickerGuide";
import {
  MACRO_TEMPLATE_IDS,
  templateLabelKey,
} from "../macros/macroTemplates";
import {
  CLICKER_TEMPLATE_IDS,
  clickerTemplateLabel,
} from "../clicker/clickerTemplates";

export type LibraryCreateRequest = {
  kind: AutomationRow["kind"] | "folder";
  /** Bump to re-trigger the same kind. */
  nonce: number;
};

export type LibraryRunningSession = {
  kind: AutomationRow["kind"];
  /** Engine session name (macro title or clicker preset id/name). */
  name: string;
};

export type WorkspaceLibraryProps = {
  activeKey: string | null;
  /** Live engine session — matched to a row by id or name. */
  runningSession?: LibraryRunningSession | null;
  refreshKey?: number;
  dirtyMacroId?: string | null;
  dirtyClickerId?: string | null;
  recentListMax?: number;
  confirmTrash?: boolean;
  confirmDeleteFolder?: boolean;
  confirmLaunchFromHome?: boolean;
  openOnSingleClick?: boolean;
  /** External create (stage empty, Ctrl+N, tab bar) → inline draft in the tree. */
  createRequest?: LibraryCreateRequest | null;
  onOpen: (row: AutomationRow) => void;
  onCreateMacro?: () => void;
  onCreateClicker?: () => void;
  onRefresh?: () => void;
  onItemRenamed?: (
    kind: AutomationRow["kind"],
    id: string,
    newName: string,
  ) => void;
  onItemDeleted?: (kind: AutomationRow["kind"], id: string) => void;
  onOpenSettings?: (section?: SettingsSection) => void;
};

function buildFolderMenuItems(
  folder: AutomationFolderOption,
  t: (key: string, params?: Record<string, string | number>) => string,
  actions: {
    renameFolder: (folder: AutomationFolderOption) => void;
    setFolderLinkedExe: (folder: AutomationFolderOption) => void;
    createFolder: (parentId: string | null) => void;
    createItem: (
      kind: AutomationRow["kind"],
      folderId: string | null,
    ) => void;
    deleteFolder: (folder: AutomationFolderOption) => void;
  },
): MenuItemDef[] {
  return [
    {
      id: "rename-folder",
      label: t("automations.menu.empty.renameFolder"),
      icon: <PenLine size={14} aria-hidden />,
      onSelect: () => void actions.renameFolder(folder),
    },
    {
      id: "link-exe",
      label: folder.linkedExe
        ? t("automations.menu.empty.linkedExeOn", { exe: folder.linkedExe })
        : t("automations.menu.empty.linkedExe"),
      icon: <Link2 size={14} aria-hidden />,
      onSelect: () => void actions.setFolderLinkedExe(folder),
    },
    {
      id: "new-subfolder",
      label: t("automations.menu.empty.newFolder"),
      icon: <FolderPlus size={14} aria-hidden />,
      onSelect: () => void actions.createFolder(folder.id),
    },
    { id: "sep-create-in", label: "", separator: true },
    {
      id: "new-macro-in",
      label: t("automations.create.macro"),
      icon: <Link2 size={14} aria-hidden />,
      onSelect: () => void actions.createItem("macro", folder.id),
    },
    {
      id: "new-clicker-in",
      label: t("automations.create.clicker"),
      icon: <MousePointer2 size={14} aria-hidden />,
      onSelect: () => void actions.createItem("clicker", folder.id),
    },
    { id: "sep-f", label: "", separator: true },
    {
      id: "delete-folder",
      label: t("automations.confirm.deleteFolderTitle"),
      icon: <Trash2 size={14} aria-hidden />,
      danger: true,
      onSelect: () => void actions.deleteFolder(folder),
    },
  ];
}

export function WorkspaceLibrary({
  activeKey,
  runningSession = null,
  refreshKey,
  dirtyMacroId,
  dirtyClickerId,
  recentListMax = 12,
  confirmTrash = true,
  confirmDeleteFolder = true,
  confirmLaunchFromHome = false,
  openOnSingleClick = true,
  createRequest = null,
  onOpen,
  onRefresh,
  onItemRenamed,
  onItemDeleted,
  onOpenSettings,
}: WorkspaceLibraryProps) {
  const t = useT();
  const { locale } = useLocale();
  const toast = useToast();
  const { activeProfile } = useProfiles();
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [scope, setScope] = useState<LibScope>("all");
  const [kindFilter, setKindFilter] = useState<AutomationKindFilter>("all");
  const searchVisible = searchOpen || query.length > 0;
  const runningLabel = t("shell.library.runningActive");

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      setSearchOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!searchVisible) return;
    const id = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, [searchVisible]);

  /** Folders start collapsed; ids present here are expanded (persisted). */
  const [expanded, setExpanded] = useState<Set<string>>(loadExpandedFolderIds);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  /** Multi-selection (items only), values are `rowDomKey`. */
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const selectedKeysRef = useRef(selectedKeys);
  selectedKeysRef.current = selectedKeys;
  const selectionAnchorRef = useRef<string | null>(null);
  const prevFocusKeyRef = useRef<string | null>(null);
  const curFocusKeyRef = useRef<string | null>(null);
  const clearSelection = useCallback(() => {
    setSelectedKeys((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);
  const libRootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (curFocusKeyRef.current !== focusKey) {
      prevFocusKeyRef.current = curFocusKeyRef.current;
      curFocusKeyRef.current = focusKey;
    }
  }, [focusKey]);
  /** Click outside the library clears multi-selection. */
  useEffect(() => {
    if (selectedKeys.size === 0) return;
    const onPointerDown = (e: PointerEvent) => {
      const root = libRootRef.current;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      clearSelection();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [clearSelection, selectedKeys.size]);
  const [ctxItems, setCtxItems] = useState<MenuItemDef[]>([]);
  const [compareTarget, setCompareTarget] = useState<{
    row: AutomationRow;
    revisionId?: string;
  } | null>(null);
  const ctxMenu = useContextMenuState();
  const foldersRef = useRef<AutomationFolderOption[]>([]);
  const rowsRef = useRef<AutomationRow[]>([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftFolder, setDraftFolder] = useState<{
    parentId: string | null;
  } | null>(null);
  const [draftRemountKey, setDraftRemountKey] = useState(0);
  const [draftItem, setDraftItem] = useState<{
    kind: AutomationRow["kind"];
    folderId: string | null;
  } | null>(null);
  const [draftItemRemountKey, setDraftItemRemountKey] = useState(0);
  const moveRowRef = useRef<
    (
      row: AutomationRow,
      folder: AutomationFolderOption | null,
      beforeId?: string | null,
      beforeKind?: AutomationRow["kind"] | null,
    ) => Promise<void>
  >(async () => {});
  const moveFolderRef = useRef<
    (
      folder: AutomationFolderOption,
      parentId: string | null,
      beforeFolderId: string | null,
    ) => Promise<void>
  >(async () => {});

  const {
    allRows,
    folders,
    loading,
    loadError,
    refresh,
    captureSnapshot,
    applyLocalMove,
    replaceAutomationsSnapshot,
    recentOrder,
  } = useUnifiedAutomations({
    dirtyMacroId,
    dirtyClickerId,
    refreshKey,
    query,
    filter: "all",
    kindFilter,
    recentListMax,
    active: true,
  });
  foldersRef.current = folders;
  rowsRef.current = allRows;

  useEffect(() => {
    saveExpandedFolderIds(expanded);
  }, [expanded]);

  /** Drop expanded ids for folders that no longer exist (skip until folders load). */
  useEffect(() => {
    if (folders.length === 0) return;
    const valid = new Set(folders.map((f) => f.id));
    setExpanded((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [folders]);

  const bump = useCallback(() => {
    void refresh({ silent: true });
    onRefresh?.();
  }, [onRefresh, refresh]);

  const {
    dropTarget,
    dropIndicator,
    draggingKey,
    dragGhost,
    setDragCursorNode,
    onItemPointerDown,
    onFolderPointerDown,
    openRow: openRowFromDnd,
    shouldSuppressClick,
  } = useLibPointerDnd({
      foldersRef,
      rowsRef,
      onMoveItem: (row, folder, beforeId, beforeKind) =>
        moveRowRef.current(row, folder, beforeId, beforeKind),
      onMoveFolder: (folder, parentId, beforeFolderId) =>
        moveFolderRef.current(folder, parentId, beforeFolderId),
      onOpen,
    });

  const openRow = useCallback(
    (row: AutomationRow) => {
      setFocusKey(rowDomKey(row));
      openRowFromDnd(row);
    },
    [openRowFromDnd],
  );

  useEffect(() => {
    if (draggingKey) {
      clearSelection();
      setEditingKey(null);
      setDraftFolder(null);
      setDraftItem(null);
    }
  }, [clearSelection, draggingKey]);

  const toggleExpanded = useCallback((id: string) => {
    if (shouldSuppressClick()) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [shouldSuppressClick]);

  const q = query.trim().toLowerCase();
  const matchQuery = useCallback(
    (r: AutomationRow) =>
      matchesLibraryQuery(r, q) ||
      (q.length > 0 && libraryItemMatchesTag(r.id, q)),
    [q],
  );

  const runningKey = useMemo(() => {
    if (!runningSession) return null;
    const row = allRows.find(
      (r) =>
        r.kind === runningSession.kind &&
        (r.id === runningSession.name || r.name === runningSession.name),
    );
    return row ? rowDomKey(row) : null;
  }, [allRows, runningSession]);

  const activeBrowse = useMemo(
    () => filterBrowseRows(allRows, kindFilter),
    [allRows, kindFilter],
  );

  const favorites = useMemo(
    () => activeBrowse.filter((r) => r.favorite),
    [activeBrowse],
  );


  const { folders: folderTree, unfiled: unfiledRows } = useMemo(
    () =>
      buildLibTree(
        folders,
        allRows.filter(
          (r) => kindFilter === "all" || r.kind === kindFilter,
        ),
        matchQuery,
        Boolean(q),
      ),
    [folders, kindFilter, matchQuery, q, allRows],
  );

  const isNodeOpen = useCallback(
    (node: LibTreeNode) => {
      if (q) return node.items.length > 0 || node.children.length > 0;
      return expanded.has(node.id);
    },
    [expanded, q],
  );

  const favVisible = useMemo(
    () => favorites.filter(matchQuery),
    [favorites, matchQuery],
  );
  const recentVisible = useMemo(
    () => sortRowsByRecentOrder(activeBrowse, recentOrder).filter(matchQuery),
    [activeBrowse, matchQuery, recentOrder],
  );
  const profileVisible = useMemo(
    () =>
      activeBrowse
        .filter((r) => profileOwnsItem(activeProfile, r.kind, r.id))
        .filter(matchQuery),
    [activeBrowse, activeProfile, matchQuery],
  );
  const navEntries = useMemo(
    () =>
      buildNavigationEntries({
        scope,
        favVisible,
        recentVisible,
        profileVisible,
        folderTree,
        unfiledRows,
        isNodeOpen,
      }),
    [
      favVisible,
      folderTree,
      isNodeOpen,
      profileVisible,
      recentVisible,
      scope,
      unfiledRows,
    ],
  );

  useEffect(() => {
    if (scope === "profile" && !activeProfile) setScope("all");
  }, [activeProfile, scope]);

  /** Expand ancestors + scroll the active document into the tree. */
  const syncedActiveKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeKey) {
      syncedActiveKeyRef.current = null;
      return;
    }
    if (syncedActiveKeyRef.current === activeKey) return;
    syncedActiveKeyRef.current = activeKey;

    const row = allRows.find((r) => rowDomKey(r) === activeKey);
    if (row?.folderId) {
      const toOpen = [
        row.folderId,
        ...folderAncestorIds(folders, row.folderId),
      ];
      setExpanded((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const id of toOpen) {
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    const scrollToActive = () => {
      const root = libRootRef.current;
      if (!root || !activeKey) return;
      const el = root.querySelector(
        `[data-nav-key="${CSS.escape(activeKey)}"]`,
      );
      el?.scrollIntoView({ block: "nearest" });
    };
    requestAnimationFrame(() => requestAnimationFrame(scrollToActive));
  }, [activeKey, allRows, folders]);

  const {
    commitCreateFolder,
    commitCreateItem,
    createMacroFromTemplate,
    createClickerFromTemplate,
    startFolderRename,
    applyFolderRename,
    renameFolder,
    setFolderLinkedExe,
    deleteFolder,
    startRowRename,
    applyRowRename,
    renameRow,
    duplicateRow,
    toggleFavorite,
    setItemIcon,
    setLocked,
    deleteRow,
    deleteRows,
    moveRow,
    moveFolder,
    launchRow,
    revealRow,
    convertRow,
  } = useLibraryMutations({
    t,
    toast,
    bump,
    onOpen,
    onRefresh,
    onItemRenamed,
    onItemDeleted,
    confirmTrash,
    confirmDeleteFolder,
    confirmLaunchFromHome,
    captureSnapshot,
    applyLocalMove,
    replaceAutomationsSnapshot,
    setEditingKey,
  });
  moveRowRef.current = moveRow;
  moveFolderRef.current = moveFolder;

  /** Visible items (navEntries), in display order. */
  const visibleItemRows = useMemo(
    () => navEntries.flatMap((e) => (e.type === "item" ? [e.row] : [])),
    [navEntries],
  );

  /** Drop selected keys that are no longer visible (filter / collapse / delete). */
  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const visible = new Set(visibleItemRows.map(rowDomKey));
      let changed = false;
      const next = new Set<string>();
      for (const k of prev) {
        if (visible.has(k)) next.add(k);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [visibleItemRows]);

  const selectedRows = useMemo(
    () => visibleItemRows.filter((r) => selectedKeys.has(rowDomKey(r))),
    [selectedKeys, visibleItemRows],
  );

  const activateRow = useCallback(
    (row: AutomationRow, e: MouseEvent) => {
      if (shouldSuppressClick()) return;
      const key = rowDomKey(row);
      if (e.ctrlKey || e.metaKey) {
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
        selectionAnchorRef.current = key;
        return;
      }
      if (e.shiftKey) {
        const itemKeys = visibleItemRows.map(rowDomKey);
        // Focus already moved to the clicked row on pointer down → use the previous one.
        const anchorCandidates = [
          selectionAnchorRef.current,
          focusKey !== key ? focusKey : prevFocusKeyRef.current,
          activeKey,
        ];
        const anchor =
          anchorCandidates.find((k) => k && itemKeys.includes(k)) ?? key;
        const a = itemKeys.indexOf(anchor);
        const b = itemKeys.indexOf(key);
        if (a < 0 || b < 0) return;
        const [from, to] = a <= b ? [a, b] : [b, a];
        setSelectedKeys(new Set(itemKeys.slice(from, to + 1)));
        selectionAnchorRef.current = anchor;
        return;
      }
      selectionAnchorRef.current = key;
      if (openOnSingleClick) {
        clearSelection();
        openRow(row);
        return;
      }
      // Select mode: first click selects; click again on the same sole
      // selection opens (Explorer-like). Double-click also opens via LibItem.
      const selected = selectedKeysRef.current;
      const alreadySolo = selected.size === 1 && selected.has(key);
      if (alreadySolo) {
        clearSelection();
        openRow(row);
        return;
      }
      setSelectedKeys(new Set([key]));
      setFocusKey(key);
    },
    [
      activeKey,
      clearSelection,
      focusKey,
      openOnSingleClick,
      openRow,
      shouldSuppressClick,
      visibleItemRows,
    ],
  );

  const importLibraryFile = useCallback(async () => {
    try {
      const result = await pickAndImportLibraryFile({
        t,
        confirmZip: async () =>
          confirmAction({
            title: t("automations.io.zipConfirmTitle"),
            message: t("automations.io.zipConfirmMessage"),
            confirmLabel: t("automations.io.zipConfirm"),
            danger: true,
          }),
      });
      if (result.type === "cancel") return;
      if (result.type === "zip") {
        toast.success(t("automations.io.importZipOk"));
        bump();
        onRefresh?.();
        return;
      }
      toast.success(
        t("automations.io.importOk", { name: result.item.name }),
      );
      bump();
      onRefresh?.();
      onOpen({
        kind: result.item.kind,
        id: result.item.id,
        name: result.item.name,
        triggerLabel: "",
        folderLabel: "—",
        folderId: null,
        status: "healthy",
        lastRunLabel: "—",
        favorite: false,
        locked: false,
        dirty: false,
        sortOrder: 0,
      });
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : t("automations.io.importFail"),
      );
    }
  }, [bump, onOpen, onRefresh, t, toast]);

  const exportSelectionAsPack = useCallback(async () => {
    const macros = selectedRows
      .filter((r) => r.kind === "macro")
      .map((r) => r.id);
    const clickers = selectedRows
      .filter((r) => r.kind === "clicker")
      .map((r) => r.id);
    if (macros.length === 0 && clickers.length === 0) return;
    try {
      const name =
        selectedRows.length === 1
          ? selectedRows[0]!.name
          : `Pack (${selectedRows.length})`;
      const result = await exportPackZip({
        name,
        macroIds: macros,
        clickerIds: clickers,
      });
      if (!result.ok) return;
      toast.success(t("automations.io.packExportOk"));
    } catch {
      toast.error(t("automations.io.packExportFail"));
    }
  }, [selectedRows, t, toast]);

  const importPackFile = useCallback(async () => {
    try {
      const knownMacroIds = new Set(
        allRows.filter((r) => r.kind === "macro").map((r) => r.id),
      );
      const knownClickerIds = new Set(
        allRows.filter((r) => r.kind === "clicker").map((r) => r.id),
      );
      const picked = await pickAndPeekPackZip({
        knownMacroIds,
        knownClickerIds,
      });
      if (picked.status === "cancel") return;
      if (picked.status === "invalid") {
        toast.error(t("automations.io.packImportFail"));
        return;
      }
      const { preview, path } = picked;
      const missingParts = [
        ...preview.missingMacros,
        ...preview.missingClickers,
      ];
      const remapParts = [
        ...Object.entries(preview.remappedMacros).map(
          ([from, to]) => `${from}→${to}`,
        ),
        ...Object.entries(preview.remappedClickers).map(
          ([from, to]) => `${from}→${to}`,
        ),
      ];
      const missing =
        missingParts.length > 0
          ? t("automations.io.packImportMissing", {
              list: missingParts.slice(0, 6).join(", "),
            })
          : "";
      const remap =
        remapParts.length > 0
          ? t("automations.io.packImportRemap", {
              list: remapParts.slice(0, 6).join(", "),
            })
          : "";
      const ok = await confirmAction({
        title: t("automations.io.packImportTitle"),
        message: t("automations.io.packImportMessage", {
          name: preview.name,
          macros: preview.macroIds.length,
          clickers: preview.clickerIds.length,
          missing,
          remap,
        }),
        confirmLabel: t("automations.io.packImportConfirm"),
      });
      if (!ok) return;
      const committed = await commitPackZipImport(path, false);
      if (!committed) {
        toast.error(t("automations.io.packImportFail"));
        return;
      }
      bump();
      onRefresh?.();
      toast.success(t("automations.io.packImportOk"));
    } catch {
      toast.error(t("automations.io.packImportFail"));
    }
  }, [allRows, bump, onRefresh, t, toast]);

  const openSelected = useCallback(() => {
    const MAX_OPEN = 12;
    for (const row of selectedRows.slice(0, MAX_OPEN)) onOpen(row);
  }, [onOpen, selectedRows]);

  const moveSelected = useCallback(
    async (folder: AutomationFolderOption | null) => {
      const rows = selectedRows.filter(
        (r) => !r.locked && (r.folderId ?? null) !== (folder?.id ?? null),
      );
      clearSelection();
      for (const row of rows) {
        await moveRowRef.current(row, folder);
      }
    },
    [clearSelection, selectedRows],
  );

  const deleteSelected = useCallback(async () => {
    const ok = await deleteRows(selectedRows);
    if (ok) clearSelection();
  }, [clearSelection, deleteRows, selectedRows]);

  const clearDraftFolder = useCallback(() => {
    setDraftFolder(null);
    setEditingKey((key) => (key === DRAFT_FOLDER_KEY ? null : key));
  }, []);

  const clearDraftItem = useCallback(() => {
    setDraftItem(null);
    setEditingKey((key) => (key === DRAFT_ITEM_KEY ? null : key));
  }, []);

  const startCreateFolder = useCallback((parentId: string | null) => {
    clearSelection();
    setDraftItem(null);
    if (parentId) {
      setExpanded((prev) => {
        if (prev.has(parentId)) return prev;
        const next = new Set(prev);
        next.add(parentId);
        return next;
      });
    }
    setDraftFolder({ parentId });
    setDraftRemountKey((n) => n + 1);
    setEditingKey(DRAFT_FOLDER_KEY);
    setFocusKey(DRAFT_FOLDER_KEY);
  }, [clearSelection]);

  const startCreateItem = useCallback(
    (kind: AutomationRow["kind"], folderId: string | null) => {
      clearSelection();
      setDraftFolder(null);
      if (folderId) {
        setExpanded((prev) => {
          if (prev.has(folderId)) return prev;
          const next = new Set(prev);
          next.add(folderId);
          return next;
        });
      }
      setDraftItem({ kind, folderId });
      setDraftItemRemountKey((n) => n + 1);
      setEditingKey(DRAFT_ITEM_KEY);
      setFocusKey(DRAFT_ITEM_KEY);
    },
    [clearSelection],
  );

  const onCommitDraftFolder = useCallback(
    async (raw: string) => {
      if (!draftFolder) return;
      const name = raw.trim();
      if (!name) {
        clearDraftFolder();
        return;
      }
      const focus = await commitCreateFolder(draftFolder.parentId, name);
      if (focus) {
        clearDraftFolder();
        setFocusKey(focus);
        return;
      }
      setEditingKey(DRAFT_FOLDER_KEY);
      setDraftRemountKey((n) => n + 1);
    },
    [clearDraftFolder, commitCreateFolder, draftFolder],
  );

  const onCommitDraftItem = useCallback(
    async (raw: string) => {
      if (!draftItem) return;
      const name = raw.trim();
      if (!name) {
        clearDraftItem();
        return;
      }
      const focus = await commitCreateItem(
        draftItem.kind,
        name,
        draftItem.folderId,
      );
      if (focus) {
        clearDraftItem();
        setFocusKey(focus);
        return;
      }
      setEditingKey(DRAFT_ITEM_KEY);
      setDraftItemRemountKey((n) => n + 1);
    },
    [clearDraftItem, commitCreateItem, draftItem],
  );

  const createRequestNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!createRequest) return;
    if (createRequestNonceRef.current === createRequest.nonce) return;
    createRequestNonceRef.current = createRequest.nonce;
    if (createRequest.kind === "folder") {
      startCreateFolder(null);
      return;
    }
    startCreateItem(createRequest.kind, null);
  }, [createRequest, startCreateFolder, startCreateItem]);

  const focusedFolder = useMemo(() => {
    if (!focusKey?.startsWith("folder:")) return null;
    const id = focusKey.slice("folder:".length);
    if (id === "__draft__") return null;
    return folders.find((f) => f.id === id) ?? null;
  }, [focusKey, folders]);

  const draftAriaLabel = t("automations.confirm.createFolderTitle");
  const draftFolderInitialName = t("automations.folder.create");
  const draftItemAriaLabel =
    draftItem?.kind === "clicker"
      ? t("automations.create.clicker")
      : t("automations.create.macro");
  const draftItemInitialName =
    draftItem?.kind === "clicker"
      ? t("shell.newClicker")
      : t("shell.newMacro");

  const createMenuItems: MenuItemDef[] = [
    {
      id: "folder",
      label: focusedFolder
        ? t("automations.folder.createChild")
        : t("automations.folder.create"),
      icon: <FolderPlus size={14} aria-hidden />,
      onSelect: () => startCreateFolder(focusedFolder?.id ?? null),
    },
    { id: "sep-create", label: "", separator: true },
    {
      id: "macro",
      label: t("automations.create.macro"),
      icon: <Link2 size={14} aria-hidden />,
      onSelect: () =>
        startCreateItem("macro", focusedFolder?.id ?? null),
    },
    {
      id: "clicker",
      label: t("automations.create.clicker"),
      icon: <MousePointer2 size={14} aria-hidden />,
      onSelect: () =>
        startCreateItem("clicker", focusedFolder?.id ?? null),
    },
    {
      id: "from-template",
      label: t("macros.menu.empty.fromTemplate"),
      icon: <LayoutTemplate size={14} aria-hidden />,
      submenu: MACRO_TEMPLATE_IDS.map((tid) => ({
        id: `tpl-${tid}`,
        label: t(templateLabelKey(tid)),
        icon: <LayoutTemplate size={14} aria-hidden />,
        onSelect: () =>
          void createMacroFromTemplate(tid, focusedFolder?.id ?? null),
      })),
    },
    {
      id: "from-clicker-template",
      label: t("automations.create.fromClickerTemplate"),
      icon: <MousePointer2 size={14} aria-hidden />,
      submenu: CLICKER_TEMPLATE_IDS.map((tid) => ({
        id: `ctpl-${tid}`,
        label: clickerTemplateLabel(t, tid),
        icon: <MousePointer2 size={14} aria-hidden />,
        onSelect: () =>
          void createClickerFromTemplate(tid, focusedFolder?.id ?? null),
      })),
    },
    { id: "sep-pack", label: "", separator: true },
    {
      id: "import-pack",
      label: t("automations.io.packImport"),
      icon: <PackagePlus size={14} aria-hidden />,
      onSelect: () => void importPackFile(),
    },
    { id: "sep-show", label: "", separator: true },
    {
      id: "show",
      label: t("automations.menu.empty.showFilters"),
      icon: <LayoutGrid size={14} aria-hidden />,
      submenu: [
        {
          id: "show-all",
          label: t("automations.filter.kindAll"),
          icon: <LayoutGrid size={14} aria-hidden />,
          onSelect: () => selectKind("all"),
        },
        {
          id: "show-macro",
          label: t("automations.filter.kindMacro"),
          icon: <Link2 size={14} aria-hidden />,
          onSelect: () => selectKind("macro"),
        },
        {
          id: "show-clicker",
          label: t("automations.filter.kindClicker"),
          icon: <MousePointer2 size={14} aria-hidden />,
          onSelect: () => selectKind("clicker"),
        },
        {
          id: "show-favorites",
          label: t("automations.filter.favorites"),
          icon: <Star size={14} aria-hidden />,
          onSelect: () => selectScope("favorites"),
        },
        {
          id: "show-recent",
          label: t("automations.filter.recent"),
          icon: <Clock size={14} aria-hidden />,
          onSelect: () => selectScope("recent"),
        },
        ...(activeProfile
          ? [
              {
                id: "show-profile",
                label: t("profiles.libFilter"),
                icon: <Layers size={14} aria-hidden />,
                onSelect: () => selectScope("profile"),
              },
            ]
          : []),
      ],
    },
  ];

  const iconAccentLabelKeys = {
    amber: "automations.menu.row.iconColorAmber",
    coral: "automations.menu.row.iconColorCoral",
    mint: "automations.menu.row.iconColorMint",
    sky: "automations.menu.row.iconColorSky",
    violet: "automations.menu.row.iconColorViolet",
    rose: "automations.menu.row.iconColorRose",
  } as const;
  const iconAccentOptions = LIB_ICON_ACCENTS.map((id) => ({
    id,
    label: t(iconAccentLabelKeys[id]),
  }));

  function openItemMenu(e: MouseEvent, row: AutomationRow) {
    e.preventDefault();
    e.stopPropagation();
    const x = e.clientX;
    const y = e.clientY;
    void (async () => {
      let historyItems: { id: string; label: string }[] = [];
      try {
        const revs = await listItemRevisions(row.kind, row.id);
        historyItems = revs.map((r) => ({
          id: r.id,
          label: formatRevisionLabel(r.savedAt, locale),
        }));
      } catch {
        historyItems = [];
      }
      const items = buildAutomationRowMenuItems(row, t, {
        onOpen: () => onOpen(row),
        onLaunch: () => void launchRow(row),
        onRename: () => void renameRow(row),
        onDuplicate: () => void duplicateRow(row),
        onToggleFavorite: () => void toggleFavorite(row),
        onSetIconAccent: (accent) => void setItemIcon(row, accent),
        iconAccentOptions,
        onLock: () => void setLocked(row, true),
        onUnlock: () => void setLocked(row, false),
        onReveal: () => void revealRow(row),
        historyItems,
        onCompareRevisions: (revisionId) => {
          setCompareTarget({ row, revisionId });
        },
        onRestoreRevision: (revisionId) => {
          void (async () => {
            const ok = await confirmAction({
              title: t("automations.menu.row.history"),
              message: t("automations.menu.row.historyRestore"),
              confirmLabel: t("automations.menu.row.historyRestoreConfirm"),
            });
            if (!ok) return;
            try {
              await restoreItemRevision(row.kind, row.id, revisionId);
              bump();
              onRefresh?.();
              onOpen(row);
              toast.success(t("automations.menu.row.historyRestoreOk"));
            } catch {
              toast.error(t("automations.menu.row.historyRestoreFail"));
            }
          })();
        },
        moveFolders: folders,
        onMoveToFolder: (folder) => void moveRow(row, folder),
        onConvertTo: (toKind) => void convertRow(row, toKind),
        onDelete: () => void deleteRow(row),
        icons: automationRowMenuIcons(),
      });
      setCtxItems(items);
      ctxMenu.openAt(x, y);
    })();
  }

  function openFolderMenu(e: MouseEvent, folder: AutomationFolderOption) {
    e.preventDefault();
    e.stopPropagation();
    setCtxItems(
      buildFolderMenuItems(folder, t, {
        renameFolder,
        setFolderLinkedExe,
        createFolder: startCreateFolder,
        createItem: (kind, folderId) => startCreateItem(kind, folderId),
        deleteFolder,
      }),
    );
    ctxMenu.openFromEvent(e);
  }

  const selectionMoveItems: MenuItemDef[] = [
    {
      id: "move-root",
      label: t("automations.menu.row.noFolder"),
      icon: <Folder size={14} aria-hidden />,
      onSelect: () => void moveSelected(null),
    },
    ...folders.map((f) => ({
      id: `move-${f.id}`,
      label: f.name,
      icon: <Folder size={14} aria-hidden />,
      onSelect: () => void moveSelected(f),
    })),
  ];

  const profileBadgeFor = useCallback(
    (row: AutomationRow) =>
      profileOwnsItem(activeProfile, row.kind, row.id)
        ? t("profiles.libBadge")
        : null,
    [activeProfile, t],
  );

  const treeHandlers: LibTreeFolderHandlers = {
    onToggle: toggleExpanded,
    onFolderContextMenu: openFolderMenu,
    onFolderPointerDown,
    onStartFolderRename: startFolderRename,
    onCommitFolderRename: applyFolderRename,
    onCancelRename: () => setEditingKey(null),
    onFocusFolder: (f) => setFocusKey(folderNavKey(f.id)),
    onOpenItem: openRow,
    onActivateItem: activateRow,
    openOnSingleClick,
    onItemContextMenu: openItemMenu,
    onItemPointerDown,
    onStartItemRename: startRowRename,
    onCommitItemRename: applyRowRename,
    onFocusItem: (r) => setFocusKey(rowDomKey(r)),
    profileBadgeFor,
  };

  function openEmptyMenu(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setCtxItems(createMenuItems);
    ctxMenu.openFromEvent(e);
  }

  function selectKind(next: AutomationKindFilter) {
    setKindFilter(next);
    setScope("all");
  }

  function selectScope(next: Exclude<LibScope, "all">) {
    setScope((cur) => (cur === next ? "all" : next));
    setKindFilter("all");
  }

  function moveFocus(delta: number) {
    if (navEntries.length === 0) return;
    const idx = focusKey
      ? navEntries.findIndex((e) => e.key === focusKey)
      : -1;
    const next =
      navEntries[
        Math.max(0, Math.min(navEntries.length - 1, (idx < 0 ? 0 : idx) + delta))
      ];
    if (!next) return;
    setFocusKey(next.key);
    selectionAnchorRef.current = null;
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-nav-key="${CSS.escape(next.key)}"]`)
        ?.focus({ preventScroll: false });
    });
  }

  function resolveNavKey(): string | null {
    if (focusKey) return focusKey;
    const activeEl = document.activeElement;
    if (activeEl instanceof HTMLElement) {
      const fromDom = activeEl.closest("[data-nav-key]")?.getAttribute("data-nav-key");
      if (fromDom) return fromDom;
    }
    return activeKey;
  }

  function onTreeKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (editingKey) return;
    if (e.key === "Escape" && selectedKeys.size > 0) {
      e.preventDefault();
      clearSelection();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveFocus(1);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      moveFocus(-1);
      return;
    }
    const navKey = resolveNavKey();
    if (!navKey) return;
    const entry = navEntries.find((n) => n.key === navKey);
    if (!entry) return;
    if (navKey !== focusKey) setFocusKey(navKey);
    if (e.key === "ArrowRight" && entry.type === "folder") {
      e.preventDefault();
      if (!isNodeOpen(entry.node)) toggleExpanded(entry.node.id);
      return;
    }
    if (e.key === "ArrowLeft" && entry.type === "folder") {
      e.preventDefault();
      if (isNodeOpen(entry.node)) toggleExpanded(entry.node.id);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (entry.type === "folder") toggleExpanded(entry.node.id);
      else onOpen(entry.row);
      return;
    }
    if (e.key === "F2") {
      e.preventDefault();
      if (entry.type === "folder") startFolderRename(entry.node.folder);
      else if (!entry.row.locked) startRowRename(entry.row);
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (entry.type === "folder") void deleteFolder(entry.node.folder);
      else if (!entry.row.locked) void deleteRow(entry.row);
    }
  }

  const emptyForScopeList = () =>
    libraryEmptyForScope({
      t,
      query,
      scope,
      onClearSearch: () => setQuery(""),
      onSeeAll: () => selectKind("all"),
    });

  const emptyForBrowse = () =>
    libraryEmptyForBrowse({
      t,
      query,
      kindFilter,
      allRowsLength: allRows.length,
      onClearSearch: () => setQuery(""),
      onClearKind: () => selectKind("all"),
      onCreateMacro: () => startCreateItem("macro", null),
      onCreateClicker: () => startCreateItem("clicker", null),
      onImport: () => void importLibraryFile(),
    });

  function renderItemList(list: AutomationRow[]) {
    if (list.length === 0) {
      return emptyForScopeList();
    }
    return list.map((row) => (
      <BoundLibItem
        key={`${row.kind}:${row.id}`}
        row={row}
        activeKey={activeKey}
        runningKey={runningKey}
        runningLabel={runningLabel}
        focusKey={focusKey}
        draggingKey={draggingKey}
        dropIndicator={dropIndicator}
        editingKey={editingKey}
        profileBadge={profileBadgeFor(row)}
        selectedKeys={selectedKeys}
        openOnSingleClick={openOnSingleClick}
        onOpen={openRow}
        onActivate={activateRow}
        onContextMenu={openItemMenu}
        onPointerDown={onItemPointerDown}
        onStartRename={startRowRename}
        onCommitRename={applyRowRename}
        onCancelRename={() => setEditingKey(null)}
        onFocusRow={(r) => setFocusKey(rowDomKey(r))}
      />
    ));
  }

  function onLibraryPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (selectedKeys.size === 0) return;
    const el = e.target;
    if (!(el instanceof Element)) return;
    if (
      el.closest(
        ".caster-lib-item, .caster-lib-selection-dock, [data-item-draft], [data-folder-draft]",
      )
    ) {
      return;
    }
    clearSelection();
  }

  return (
    <div
      ref={libRootRef}
      className={cx(
        "caster-workspace-library",
        draggingKey && "is-lib-dragging",
      )}
      onContextMenu={openEmptyMenu}
      onPointerDown={onLibraryPointerDown}
    >
      <MacroClickerGuide />
      <div className="caster-lib-chrome">
        <div className="caster-lib-chrome-head">
          {searchVisible ? (
            <label className="caster-lib-search caster-lib-search--inline">
              <Search size={12} aria-hidden className="caster-lib-search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setQuery("");
                    setSearchOpen(false);
                  }
                }}
                onBlur={() => {
                  if (!query) setSearchOpen(false);
                }}
                placeholder={t("automations.search.placeholder")}
                aria-label={t("automations.search.aria")}
              />
              {query ? (
                <button
                  type="button"
                  className="caster-lib-chip caster-lib-chip--clear"
                  aria-label={t("automations.empty.clearSearch")}
                  onClick={() => {
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                >
                  <X size={12} aria-hidden />
                </button>
              ) : null}
            </label>
          ) : (
            <span className="caster-lib-chrome-title">
              {t("shell.library.title")}
            </span>
          )}
          <div className="caster-lib-chrome-actions">
            <Tooltip content={t("shell.library.searchToggle")} side="bottom">
              <button
                type="button"
                className={cx(
                  "caster-lib-chip",
                  "caster-lib-chip--ghost",
                  searchVisible && "is-active",
                )}
                aria-pressed={searchVisible}
                aria-label={t("shell.library.searchToggle")}
                onClick={() => {
                  if (searchVisible) {
                    setQuery("");
                    setSearchOpen(false);
                    return;
                  }
                  setSearchOpen(true);
                }}
              >
                <Search size={15} aria-hidden strokeWidth={1.75} />
              </button>
            </Tooltip>
            <DropdownMenu
              label={t("automations.create.label")}
              ariaLabel={t("automations.create.aria")}
              align="end"
              triggerClassName="caster-lib-chip caster-lib-chip--ghost"
              items={createMenuItems}
            >
              <Plus size={15} aria-hidden strokeWidth={1.75} />
            </DropdownMenu>
          </div>
        </div>
      </div>

      <div
        className="caster-lib-tree"
        role="tree"
        tabIndex={0}
        aria-busy={loading || undefined}
        aria-label={t("shell.library.aria")}
        onKeyDown={onTreeKeyDown}
      >
        <div className="caster-lib-tree-root">
          {loading && allRows.length === 0 ? (
            <div className="caster-lib-empty" aria-busy="true">
              <p className="caster-lib-empty-title">
                {t("automations.empty.loadingTitle")}
              </p>
              <p className="caster-lib-empty-lead">
                {t("automations.empty.loadingLead")}
              </p>
            </div>
          ) : loadError && allRows.length === 0 ? (
            <div className="caster-lib-empty">
              <p className="caster-lib-empty-title">
                {t("automations.empty.loadFailedTitle")}
              </p>
              <p className="caster-lib-empty-lead">
                {t("automations.empty.loadFailedLead")}
              </p>
              <button
                type="button"
                className="caster-lib-empty-action"
                onClick={() => void refresh({ silent: false })}
              >
                {t("automations.empty.retry")}
              </button>
            </div>
          ) : scope === "favorites" ? (
            renderItemList(favVisible)
          ) : scope === "recent" ? (
            renderItemList(recentVisible)
          ) : scope === "profile" ? (
            renderItemList(profileVisible)
          ) : folderTree.length === 0 &&
            unfiledRows.length === 0 &&
            !draftFolder &&
            !draftItem ? (
            emptyForBrowse()
          ) : (
            <>
              {favVisible.length > 0 ? (
                <section
                  className="caster-lib-section"
                  aria-label={t("automations.sections.favorites")}
                >
                  <h3 className="caster-lib-section-label">
                    {t("automations.sections.favorites")}
                  </h3>
                  {favVisible.map((row) => (
                    <BoundLibItem
                      key={`fav:${row.kind}:${row.id}`}
                      row={row}
                      activeKey={activeKey}
                      runningKey={runningKey}
                      runningLabel={runningLabel}
                      focusKey={focusKey}
                      draggingKey={draggingKey}
                      dropIndicator={dropIndicator}
                      profileBadge={profileBadgeFor(row)}
                      editingKey={editingKey}
                      selectedKeys={selectedKeys}
                      openOnSingleClick={openOnSingleClick}
                      onOpen={openRow}
                      onActivate={activateRow}
                      onContextMenu={openItemMenu}
                      onPointerDown={onItemPointerDown}
                      onStartRename={startRowRename}
                      onCommitRename={applyRowRename}
                      onCancelRename={() => setEditingKey(null)}
                      onFocusRow={(r) => setFocusKey(rowDomKey(r))}
                    />
                  ))}
                </section>
              ) : null}
              {folderTree.length > 0 || draftFolder?.parentId === null ? (
                <section
                  className="caster-lib-section"
                  aria-label={t("automations.sections.folders")}
                >
                  <h3 className="caster-lib-section-label">
                    {t("automations.sections.folders")}
                  </h3>
                  {folderTree.map((node) => (
                    <LibTreeFolder
                      key={node.id}
                      node={node}
                      title={node.folder.name}
                      open={isNodeOpen(node)}
                      dropTarget={dropTarget}
                      dropIndicator={dropIndicator}
                      activeKey={activeKey}
                      runningKey={runningKey}
                      runningLabel={runningLabel}
                      focusKey={focusKey}
                      draggingKey={draggingKey}
                      editingKey={editingKey}
                      selectedKeys={selectedKeys}
                      isNodeOpen={isNodeOpen}
                      handlers={treeHandlers}
                      draftFolder={draftFolder}
                      draftNavKey={DRAFT_FOLDER_KEY}
                      draftAriaLabel={draftAriaLabel}
                      draftFolderInitialName={draftFolderInitialName}
                      draftRemountKey={draftRemountKey}
                      onCommitDraft={(name) => void onCommitDraftFolder(name)}
                      onCancelDraft={clearDraftFolder}
                      draftItem={draftItem}
                      draftItemNavKey={DRAFT_ITEM_KEY}
                      draftItemAriaLabel={draftItemAriaLabel}
                      draftItemInitialName={draftItemInitialName}
                      draftItemRemountKey={draftItemRemountKey}
                      onCommitDraftItem={(name) => void onCommitDraftItem(name)}
                      onCancelDraftItem={clearDraftItem}
                    />
                  ))}
                  {draftFolder?.parentId === null ? (
                    <LibDraftFolderRow
                      navKey={DRAFT_FOLDER_KEY}
                      focused={focusKey === DRAFT_FOLDER_KEY}
                      ariaLabel={draftAriaLabel}
                      initialName={draftFolderInitialName}
                      remountKey={draftRemountKey}
                      onCommit={(name) => void onCommitDraftFolder(name)}
                      onCancel={clearDraftFolder}
                    />
                  ) : null}
                </section>
              ) : null}
              {unfiledRows.length > 0 ||
              draggingKey ||
              draftItem?.folderId === null ? (
                <section
                  className="caster-lib-section"
                  aria-label={t("automations.sections.unfiled")}
                >
                  <h3 className="caster-lib-section-label">
                    {t("automations.sections.unfiled")}
                  </h3>
                  <div
                    className={cx(
                      "caster-lib-unfiled",
                      dropTarget === UNFILED_ID && "is-drop-target",
                      draggingKey && unfiledRows.length === 0 && "is-drop-lane",
                    )}
                    data-folder-drop-id={UNFILED_ID}
                  >
                    {unfiledRows.length === 0 &&
                    draggingKey &&
                    draftItem?.folderId !== null ? (
                      <div className="caster-lib-unfiled-hint" aria-hidden>
                        {t("automations.row.noFolder")}
                      </div>
                    ) : null}
                    {unfiledRows.map((row) => (
                      <BoundLibItem
                        key={`${row.kind}:${row.id}`}
                        row={row}
                        activeKey={activeKey}
                        runningKey={runningKey}
                        runningLabel={runningLabel}
                        focusKey={focusKey}
                        draggingKey={draggingKey}
                        dropIndicator={dropIndicator}
                        profileBadge={profileBadgeFor(row)}
                        editingKey={editingKey}
                        selectedKeys={selectedKeys}
                        openOnSingleClick={openOnSingleClick}
                        onOpen={openRow}
                        onActivate={activateRow}
                        onContextMenu={openItemMenu}
                        onPointerDown={onItemPointerDown}
                        onStartRename={startRowRename}
                        onCommitRename={applyRowRename}
                        onCancelRename={() => setEditingKey(null)}
                        onFocusRow={(r) => setFocusKey(rowDomKey(r))}
                      />
                    ))}
                    {draftItem?.folderId === null ? (
                      <LibDraftItemRow
                        kind={draftItem.kind}
                        navKey={DRAFT_ITEM_KEY}
                        focused={focusKey === DRAFT_ITEM_KEY}
                        ariaLabel={draftItemAriaLabel}
                        initialName={draftItemInitialName}
                        remountKey={draftItemRemountKey}
                        onCommit={(name) => void onCommitDraftItem(name)}
                        onCancel={clearDraftItem}
                      />
                    ) : null}
                  </div>
                </section>
              ) : null}
            </>
          )}
        </div>
      </div>

      <ContextMenu
        open={ctxMenu.open && ctxItems.length > 0}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxItems}
        onClose={ctxMenu.close}
        onSelect={(id) => {
          findMenuItem(ctxItems, id)?.onSelect?.();
        }}
        ariaLabel={t("shell.library.aria")}
      />

      {compareTarget ? (
        <RevisionCompareDialog
          open
          kind={compareTarget.row.kind}
          itemId={compareTarget.row.id}
          itemName={compareTarget.row.name}
          initialLeftId={compareTarget.revisionId}
          onClose={() => setCompareTarget(null)}
          onRestored={() => {
            bump();
            onRefresh?.();
            onOpen(compareTarget.row);
            toast.success(t("automations.menu.row.historyRestoreOk"));
          }}
          onError={(msg) => toast.error(msg)}
        />
      ) : null}

      {dragGhost
        ? createPortal(
            <div
              ref={setDragCursorNode}
              className="caster-lib-drag-cursor"
              aria-hidden
            >
              {dragGhost.type === "folder" ? (
                <Folder size={14} aria-hidden />
              ) : (
                <KindIcon kind={dragGhost.kind} />
              )}
            </div>,
            document.body,
          )
        : null}

      {selectedKeys.size >= 1 ? (
        <div
          className="caster-lib-selection-dock"
          role="toolbar"
          aria-label={t("automations.selection.aria")}
          onContextMenu={(e) => e.stopPropagation()}
        >
          <span className="caster-lib-selection-count">
            {t(
              selectedKeys.size === 1
                ? "automations.selection.countOne"
                : "automations.selection.countMany",
              { count: selectedKeys.size },
            )}
          </span>
          <div className="caster-lib-selection-actions">
            <Tooltip
              content={
                selectedRows.length > 1
                  ? t("automations.selection.openAll", {
                      count: Math.min(selectedRows.length, 12),
                    })
                  : t("automations.selection.open")
              }
              side="top"
            >
              <button
                type="button"
                className="caster-lib-chip caster-lib-selection-btn"
                aria-label={
                  selectedRows.length > 1
                    ? t("automations.selection.openAll", {
                        count: Math.min(selectedRows.length, 12),
                      })
                    : t("automations.selection.open")
                }
                onClick={openSelected}
              >
                <ExternalLink size={13} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip content={t("automations.selection.move")} side="top">
              <span className="caster-lib-selection-move">
                <DropdownMenu
                  label={t("automations.selection.move")}
                  ariaLabel={t("automations.selection.folderAria")}
                  align="end"
                  triggerClassName="caster-lib-chip caster-lib-selection-btn"
                  items={selectionMoveItems}
                >
                  <FolderInput size={13} aria-hidden />
                </DropdownMenu>
              </span>
            </Tooltip>
            <Tooltip content={t("automations.io.packExport")} side="top">
              <button
                type="button"
                className="caster-lib-chip caster-lib-selection-btn"
                aria-label={t("automations.io.packExport")}
                onClick={() => void exportSelectionAsPack()}
              >
                <Package size={13} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip
              content={t("automations.confirm.deleteTitle")}
              side="top"
            >
              <button
                type="button"
                className="caster-lib-chip caster-lib-selection-btn is-danger"
                aria-label={t("automations.confirm.deleteTitle")}
                onClick={() => void deleteSelected()}
              >
                <Trash2 size={13} aria-hidden />
              </button>
            </Tooltip>
            <Tooltip content={t("automations.selection.clear")} side="top">
              <button
                type="button"
                className="caster-lib-chip caster-lib-selection-btn"
                aria-label={t("automations.selection.clear")}
                onClick={clearSelection}
              >
                <X size={14} aria-hidden />
              </button>
            </Tooltip>
          </div>
        </div>
      ) : null}

      <footer className="caster-lib-footer">
        <div className="caster-lib-footer-user">
          <span className="caster-lib-footer-avatar" aria-hidden>
            {t("shell.account.name").charAt(0).toUpperCase()}
          </span>
          <span className="caster-lib-footer-user-text">
            <span className="caster-lib-footer-user-name">
              {t("shell.account.name")}
            </span>
            <span className="caster-lib-footer-user-meta">
              {t("shell.brandTagline")}
            </span>
          </span>
          {onOpenSettings ? (
            <>
              <Tooltip content={t("shell.navProfiles")} side="top">
                <button
                  type="button"
                  className="caster-lib-footer-settings"
                  aria-label={t("shell.navProfiles")}
                  onClick={() => onOpenSettings("profiles")}
                  onContextMenu={(e) => e.stopPropagation()}
                >
                  <Layers size={15} aria-hidden strokeWidth={1.75} />
                </button>
              </Tooltip>
              <Tooltip content={t("shell.navScheduler")} side="top">
                <button
                  type="button"
                  className="caster-lib-footer-settings"
                  aria-label={t("shell.navScheduler")}
                  onClick={() => onOpenSettings("scheduler")}
                  onContextMenu={(e) => e.stopPropagation()}
                >
                  <CalendarClock size={15} aria-hidden strokeWidth={1.75} />
                </button>
              </Tooltip>
              <Tooltip content={t("shell.navSettings")} side="top">
                <button
                  type="button"
                  className="caster-lib-footer-settings"
                  aria-label={t("shell.navSettings")}
                  onClick={() => onOpenSettings("application")}
                  onContextMenu={(e) => e.stopPropagation()}
                >
                  <Settings size={15} aria-hidden strokeWidth={1.75} />
                </button>
              </Tooltip>
            </>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
