/**
 * Caster UI shell (AppShell, menus, tabs, library panel primitives).
 * CSS: `./tokens.css` + `./shell.css` with class/token prefix `caster-`.
 */
export { Tooltip, TruncatedTooltip, type TooltipSide, type TooltipAlign } from "./Tooltip";
export {
  DocumentTabBar,
  buildBarContextItems,
  type DocumentTabItem,
  type TabContextAction,
  type BarContextAction,
} from "./DocumentTabBar";
export { ContextMenu, type ContextMenuItem } from "./ContextMenu";
export { useContextMenuState, type ContextMenuState } from "./useContextMenuState";
export { usePrefersReducedMotion } from "./usePrefersReducedMotion";
export { MenuItemsList, findMenuItem, type MenuItemDef } from "./MenuItemsList";
export {
  DropdownMenu,
  type DropdownEntry,
  type DropdownGroup,
  type DropdownItem,
} from "./DropdownMenu";
export { EmptyState } from "./EmptyState";
export { EditorTabs, EditorTabPanel, type EditorTabItem } from "./EditorTabs";
export { EditorPane } from "./EditorPane";
export { EditorToolbar } from "./EditorToolbar";
export { LibraryLockButton } from "./LibraryLockButton";
export { usePointerReorder, type PointerReorderHandlers } from "./usePointerReorder";
export { AppShell } from "./AppShell";
export { StatusBar, type StatusBarState } from "./StatusBar";
export { RecentMenu, type RecentMenuItem } from "./RecentMenu";
export { Sidebar, type SidebarItem } from "./Sidebar";
export { WindowTitleBar } from "./WindowTitleBar";
export {
  TitleBarProvider,
  TitleBarToolbarOutlet,
  TitleBarChromeOutlet,
  useTitleBarContext,
  useTitleBarSlot,
  useTitleBarDispatch,
} from "./TitleBarContext";
export { DataTable, type Column } from "./DataTable";
export { StatusPill, type StatusKind } from "./StatusPill";
export {
  InspectorChromeProvider,
  InspectorPanel,
  InspectorSection,
} from "./InspectorPanel";
export type { InspectorChrome } from "./InspectorPanel";
export { SummaryBar } from "./SummaryBar";
export { DisplayPopover } from "./DisplayPopover";
export {
  ActionPickerMenu,
  type ActionPickerEntry,
  type ActionPickerGroup,
  type ActionPickerItem,
} from "./ActionPickerMenu";
export { Select, type SelectOption } from "./Select";
export { ToastProvider, useToast, type ToastKind } from "./Toast";
export {
  ShortcutsCheatSheet,
  useShortcutsCheatHotkey,
  EDITOR_SHORTCUT_ROWS,
} from "./ShortcutsCheatSheet";
