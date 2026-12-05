import { useMemo, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Circle,
  ClipboardPaste,
  Copy,
  Download,
  Lock,
  TestTube2,
  LockOpen,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  Square,
  Trash2,
  Undo2,
  Upload,
} from "lucide-react";
import { useT } from "../../i18n";
import {
  ActionPickerMenu,
  ContextMenu,
  DropdownMenu,
  EditorToolbar,
  Tooltip,
  findMenuItem,
  useContextMenuState,
} from "../../ui/shell";
import type {
  ActionPickerEntry,
  MenuItemDef,
} from "../../ui/shell";

type Props = {
  /** Nom / identité — rendu dans la toolbar chrome (même portail que les outils). */
  meta?: ReactNode;
  onBack?: () => void;
  locked: boolean;
  onLockChange?: (locked: boolean) => void;
  onImport?: () => void;
  onExport?: () => void;
  loading?: boolean;
  engineState: string;
  recording: boolean;
  recordPaused: boolean;
  recordCount: number;
  onPlay: () => void;
  /** When true, Play is disabled (authoring validation errors). */
  playBlocked?: boolean;
  playBlockedReason?: string;
  onResume?: () => void;
  onStop?: () => void;
  onStartRecord: () => void;
  onPauseRecord: () => void;
  onResumeRecord: () => void;
  onStopRecord: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canCopySteps?: boolean;
  canPasteSteps?: boolean;
  canCutSteps?: boolean;
  canDeleteSteps?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onCopySteps?: () => void;
  onPasteSteps?: () => void;
  onCutSteps?: () => void;
  onDeleteSteps?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  addMenuItems?: ActionPickerEntry[];
  dryRun?: boolean;
  onDryRunChange?: (dryRun: boolean) => void;
  stepMode?: boolean;
  onStepModeChange?: (stepMode: boolean) => void;
  /** Hotkey shown on the Exécuter button (e.g. F9). */
  runHotkeyLabel?: string | null;
};

export function MacroTitleBarTools({
  meta,
  onBack,
  locked,
  onLockChange,
  onImport,
  onExport,
  loading = false,
  engineState,
  recording,
  recordPaused,
  recordCount: _recordCount,
  onPlay,
  playBlocked = false,
  playBlockedReason,
  onResume,
  onStop,
  onStartRecord,
  onPauseRecord,
  onResumeRecord,
  onStopRecord,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  canCopySteps = false,
  canPasteSteps = false,
  canCutSteps = false,
  canDeleteSteps = false,
  canMoveUp = false,
  canMoveDown = false,
  onCopySteps,
  onPasteSteps,
  onCutSteps,
  onDeleteSteps,
  onMoveUp,
  onMoveDown,
  addMenuItems,
  dryRun = false,
  onDryRunChange,
  stepMode = false,
  onStepModeChange,
  runHotkeyLabel = null,
}: Props) {
  const t = useT();
  const toolbarCtx = useContextMenuState();
  const running = engineState === "running" || engineState === "paused";
  const busy = running || recording || loading;
  const mutateDisabled = locked || loading || busy;
  const isResume = running && engineState === "paused" && Boolean(onResume);
  const isStop = running && !isResume;
  const runLabel = !running
    ? runHotkeyLabel
      ? t("macros.toolbar.runWithHotkey", { key: runHotkeyLabel })
      : t("shell.exec.run")
    : isResume
      ? t("shell.exec.resume")
      : t("shell.exec.stop");

  const overflowItems: MenuItemDef[] = useMemo(
    () => [
      {
        id: "cut",
        label: t("macros.toolbar.cutSteps"),
        icon: <Scissors size={14} />,
        disabled: locked || busy || !canCutSteps || !onCutSteps,
        onSelect: () => onCutSteps?.(),
      },
      {
        id: "copy",
        label: t("macros.toolbar.copySteps"),
        icon: <Copy size={14} />,
        disabled: locked || busy || !canCopySteps || !onCopySteps,
        onSelect: () => onCopySteps?.(),
      },
      {
        id: "paste",
        label: t("macros.toolbar.pasteSteps"),
        icon: <ClipboardPaste size={14} />,
        disabled: locked || busy || !canPasteSteps || !onPasteSteps,
        onSelect: () => onPasteSteps?.(),
      },
      { id: "sep-move", label: "", separator: true },
      {
        id: "move-up",
        label: t("macros.menu.ctx.moveUp"),
        icon: <ArrowUp size={14} />,
        disabled: locked || busy || !canMoveUp || !onMoveUp,
        onSelect: () => onMoveUp?.(),
      },
      {
        id: "move-down",
        label: t("macros.menu.ctx.moveDown"),
        icon: <ArrowDown size={14} />,
        disabled: locked || busy || !canMoveDown || !onMoveDown,
        onSelect: () => onMoveDown?.(),
      },
      { id: "sep-capture", label: "", separator: true },
      ...(recording
        ? ([
            recordPaused
              ? {
                  id: "resume-capture",
                  label: t("macros.toolbar.resumeCapture"),
                  icon: <Play size={14} />,
                  onSelect: onResumeRecord,
                }
              : {
                  id: "pause-capture",
                  label: t("macros.toolbar.pauseCapture"),
                  icon: <Pause size={14} />,
                  onSelect: onPauseRecord,
                },
            {
              id: "stop-capture",
              label: t("macros.toolbar.stopCapture"),
              icon: <Square size={14} />,
              onSelect: onStopRecord,
            },
          ] satisfies MenuItemDef[])
        : ([
            {
              id: "capture",
              label: t("macros.toolbar.capture"),
              icon: <Circle size={14} />,
              disabled: locked || busy,
              onSelect: onStartRecord,
            },
          ] satisfies MenuItemDef[])),
      { id: "sep-io", label: "", separator: true },
      {
        id: "import",
        label: t("macros.menu.more.import"),
        icon: <Upload size={14} />,
        disabled: mutateDisabled || !onImport,
        onSelect: () => onImport?.(),
      },
      {
        id: "export",
        label: t("macros.menu.more.export"),
        icon: <Download size={14} />,
        disabled: loading || busy || !onExport,
        onSelect: () => onExport?.(),
      },
      {
        id: "lock",
        label: locked
          ? t("macros.toolbar.unlockTitle")
          : t("macros.toolbar.lockTitle"),
        icon: locked ? <LockOpen size={14} /> : <Lock size={14} />,
        disabled: loading || !onLockChange,
        onSelect: () => onLockChange?.(!locked),
      },
      ...(onBack
        ? [
            { id: "sep-back", label: "", separator: true },
            {
              id: "back",
              label: t("macros.toolbar.back"),
              icon: <ArrowLeft size={14} />,
              onSelect: onBack,
            },
          ]
        : []),
    ],
    [
      t,
      locked,
      busy,
      loading,
      mutateDisabled,
      canCutSteps,
      onCutSteps,
      canCopySteps,
      onCopySteps,
      canPasteSteps,
      onPasteSteps,
      canMoveUp,
      onMoveUp,
      canMoveDown,
      onMoveDown,
      recording,
      recordPaused,
      onResumeRecord,
      onPauseRecord,
      onStopRecord,
      onStartRecord,
      onImport,
      onExport,
      onLockChange,
      onBack,
    ],
  );

  const contextItems = overflowItems;

  return (
    <div className="caster-titlebar-toolbar-root">
      <EditorToolbar
        className="caster-editor-toolbar--macro"
        onContextMenu={toolbarCtx.openFromEvent}
        start={
          <>
            {meta ? (
              <div className="caster-toolbar-meta">{meta}</div>
            ) : null}
            <div className="caster-toolbar-group">
              <Tooltip side="bottom" content={t("macros.toolbar.undoTitle")}>
                <button
                  type="button"
                  className="caster-titlebar-btn caster-titlebar-icon-btn"
                  disabled={locked || busy || !canUndo || !onUndo}
                  aria-label={t("macros.toolbar.undo")}
                  onClick={() => onUndo?.()}
                >
                  <Undo2 size={14} aria-hidden />
                </button>
              </Tooltip>
              <Tooltip side="bottom" content={t("macros.toolbar.redoTitle")}>
                <button
                  type="button"
                  className="caster-titlebar-btn caster-titlebar-icon-btn"
                  disabled={locked || busy || !canRedo || !onRedo}
                  aria-label={t("macros.toolbar.redo")}
                  onClick={() => onRedo?.()}
                >
                  <Redo2 size={14} aria-hidden />
                </button>
              </Tooltip>
            </div>
            {addMenuItems ? (
              <div className="caster-toolbar-group">
                <Tooltip side="bottom" content={t("macros.toolbar.addTitle")}>
                  <ActionPickerMenu
                    label={t("macros.toolbar.addTitle")}
                    disabled={mutateDisabled}
                    items={addMenuItems}
                    nativeTitle={false}
                    triggerClassName="caster-titlebar-btn caster-titlebar-icon-btn"
                    triggerContent={<Plus size={14} aria-hidden />}
                  />
                </Tooltip>
              </div>
            ) : null}
            <div className="caster-toolbar-group">
              <Tooltip side="bottom" content={t("macros.toolbar.deleteStepsTitle")}>
                <button
                  type="button"
                  className="caster-titlebar-btn caster-titlebar-icon-btn caster-titlebar-icon-btn-danger"
                  disabled={
                    locked || busy || !canDeleteSteps || !onDeleteSteps
                  }
                  aria-label={t("macros.toolbar.deleteSteps")}
                  onClick={() => onDeleteSteps?.()}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </Tooltip>
              <DropdownMenu
                label={t("macros.toolbar.moreActions")}
                ariaLabel={t("macros.toolbar.moreActions")}
                align="start"
                triggerClassName="caster-titlebar-btn caster-titlebar-icon-btn"
                items={overflowItems}
              >
                <MoreHorizontal size={14} aria-hidden />
              </DropdownMenu>
            </div>
          </>
        }
        end={
          <>
            <Tooltip side="bottom" content={t("macros.toolbar.stepModeTitle")}>
              <button
                type="button"
                className={[
                  "caster-toolbar-dry-run",
                  stepMode ? "is-on" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                disabled={busy || !onStepModeChange}
                aria-label={t("macros.toolbar.stepMode")}
                aria-pressed={stepMode}
                onClick={() => onStepModeChange?.(!stepMode)}
              >
                <span className="caster-toolbar-dry-run-label">
                  {t("macros.toolbar.stepMode")}
                </span>
              </button>
            </Tooltip>
            <Tooltip side="bottom" content={t("macros.toolbar.dryRunTitle")}>
              <button
                type="button"
                className={[
                  "caster-toolbar-dry-run",
                  dryRun ? "is-on" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                disabled={busy || !onDryRunChange}
                aria-label={t("macros.toolbar.dryRun")}
                aria-pressed={dryRun}
                onClick={() => onDryRunChange?.(!dryRun)}
              >
                <TestTube2 size={14} aria-hidden />
                <span className="caster-toolbar-dry-run-label">
                  {t("macros.toolbar.dryRun")}
                </span>
              </button>
            </Tooltip>
            <div
              className={[
                "caster-titlebar-run-group",
                "is-solo",
                running ? "is-running" : "",
                isStop ? "is-stop" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <button
                type="button"
                className="caster-titlebar-btn caster-btn-run caster-btn-run--solo"
                disabled={
                  !running
                    ? recording || loading || playBlocked
                    : loading || (isStop && !onStop)
                }
                title={
                  !running && playBlocked
                    ? (playBlockedReason ?? undefined)
                    : undefined
                }
                aria-label={runLabel}
                onClick={() => {
                  if (!running) {
                    onPlay();
                    return;
                  }
                  if (isResume) {
                    onResume?.();
                    return;
                  }
                  onStop?.();
                }}
              >
                <span className="caster-btn-run-face">
                  <span className="caster-btn-run-icon">
                    {isStop ? (
                      <Square size={14} aria-hidden />
                    ) : (
                      <Play size={14} aria-hidden />
                    )}
                  </span>
                  <span className="caster-btn-run-label">{runLabel}</span>
                </span>
              </button>
            </div>
          </>
        }
      />
      <ContextMenu
        open={toolbarCtx.open}
        x={toolbarCtx.x}
        y={toolbarCtx.y}
        items={contextItems}
        onClose={toolbarCtx.close}
        onSelect={(id) => findMenuItem(contextItems, id)?.onSelect?.()}
        ariaLabel={t("macros.toolbar.moreActions")}
      />
    </div>
  );
}
