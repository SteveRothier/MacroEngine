import { useMemo, type ReactNode } from "react";
import {
  ArrowLeft,
  Download,
  Lock,
  LockOpen,
  Play,
  Settings,
  Square,
  Upload,
  Wrench,
} from "lucide-react";
import { useT } from "../../i18n";
import {
  ContextMenu,
  EditorToolbar,
  Tooltip,
  findMenuItem,
  useContextMenuState,
} from "../../ui/shell";
import type { MenuItemDef } from "../../ui/shell";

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
  dryRun?: boolean;
  onDryRunChange?: (dryRun: boolean) => void;
  stepMode?: boolean;
  onStepModeChange?: (stepMode: boolean) => void;
  /** Hotkey shown on the Exécuter button (e.g. F9). */
  runHotkeyLabel?: string | null;
  /** Opens Activation / Scope / Properties / Journal drawer. */
  onOpenSettings?: () => void;
  settingsOpen?: boolean;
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
  recordPaused: _recordPaused,
  recordCount: _recordCount,
  onPlay,
  playBlocked = false,
  playBlockedReason,
  onResume,
  onStop,
  onStartRecord: _onStartRecord,
  onPauseRecord: _onPauseRecord,
  onResumeRecord: _onResumeRecord,
  onStopRecord: _onStopRecord,
  dryRun = false,
  onDryRunChange,
  stepMode = false,
  onStepModeChange,
  runHotkeyLabel = null,
  onOpenSettings,
  settingsOpen = false,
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

  const contextItems: MenuItemDef[] = useMemo(
    () => [
      {
        id: "step-mode",
        label: t("macros.toolbar.stepMode"),
        icon: <span className="caster-toolbar-step-glyph">1</span>,
        disabled: busy || !onStepModeChange,
        onSelect: () => onStepModeChange?.(!stepMode),
      },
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
      onImport,
      onExport,
      onLockChange,
      onBack,
      stepMode,
      onStepModeChange,
    ],
  );

  return (
    <div className="caster-titlebar-toolbar-root">
      <EditorToolbar
        className="caster-editor-toolbar--macro"
        onContextMenu={toolbarCtx.openFromEvent}
        start={
          meta ? <div className="caster-toolbar-meta">{meta}</div> : null
        }
        end={
          <>
            <div className="caster-toolbar-group caster-toolbar-group--primary">
              <Tooltip side="bottom" content={t("macros.toolbar.dryRunTitle")}>
                <button
                  type="button"
                  className={[
                    "caster-titlebar-btn",
                    "caster-titlebar-text-btn",
                    dryRun ? "is-active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={busy || !onDryRunChange}
                  aria-pressed={dryRun}
                  onClick={() => onDryRunChange?.(!dryRun)}
                >
                  <Wrench size={14} aria-hidden />
                  <span>{t("macros.toolbar.dryRun")}</span>
                </button>
              </Tooltip>
              {onOpenSettings ? (
                <Tooltip side="bottom" content={t("macros.settings.title")}>
                  <button
                    type="button"
                    className={[
                      "caster-titlebar-btn",
                      "caster-titlebar-text-btn",
                      settingsOpen ? "is-active" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-pressed={settingsOpen}
                    onClick={onOpenSettings}
                  >
                    <Settings size={14} aria-hidden />
                    <span>{t("macros.settings.short")}</span>
                  </button>
                </Tooltip>
              ) : null}
            </div>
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
