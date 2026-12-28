import { type ReactNode } from "react";
import { FlaskConical, Play, Settings, Square, Wrench } from "lucide-react";
import { useT } from "../../i18n";
import { EditorToolbar, Tooltip } from "../../ui/shell";

type Props = {
  /** Nom / identité — rendu dans la toolbar chrome (même portail que les outils). */
  meta?: ReactNode;
  loading?: boolean;
  engineState: string;
  recording: boolean;
  onPlay: () => void;
  /** When true, Play is disabled (authoring validation errors). */
  playBlocked?: boolean;
  playBlockedReason?: string;
  onResume?: () => void;
  onStop?: () => void;
  dryRun?: boolean;
  onDryRunChange?: (dryRun: boolean) => void;
  /** Hotkey shown on the Exécuter button (e.g. F9). */
  runHotkeyLabel?: string | null;
  /** Opens Activation / Scope / Properties / Journal drawer. */
  onOpenSettings?: () => void;
  settingsOpen?: boolean;
  labOpen?: boolean;
  onToggleLab?: () => void;
};

export function MacroTitleBarTools({
  meta,
  loading = false,
  engineState,
  recording,
  onPlay,
  playBlocked = false,
  playBlockedReason,
  onResume,
  onStop,
  dryRun = false,
  onDryRunChange,
  runHotkeyLabel = null,
  onOpenSettings,
  settingsOpen = false,
  labOpen = false,
  onToggleLab,
}: Props) {
  const t = useT();
  const running = engineState === "running" || engineState === "paused";
  const busy = running || recording || loading;
  const isResume = running && engineState === "paused" && Boolean(onResume);
  const isStop = running && !isResume;
  const runLabel = !running
    ? runHotkeyLabel
      ? t("macros.toolbar.runWithHotkey", { key: runHotkeyLabel })
      : t("shell.exec.run")
    : isResume
      ? t("shell.exec.resume")
      : t("shell.exec.stop");

  return (
    <div className="caster-titlebar-toolbar-root">
      <EditorToolbar
        className="caster-editor-toolbar--macro"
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
              {onToggleLab ? (
                <Tooltip
                  side="bottom"
                  content={labOpen ? t("macros.lab.hide") : t("macros.lab.show")}
                >
                  <button
                    type="button"
                    className={[
                      "caster-titlebar-btn",
                      "caster-titlebar-text-btn",
                      labOpen ? "is-active" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    aria-pressed={labOpen}
                    aria-label={
                      labOpen ? t("macros.lab.hide") : t("macros.lab.show")
                    }
                    onClick={onToggleLab}
                  >
                    <FlaskConical size={14} aria-hidden />
                    <span>{t("macros.lab.short")}</span>
                  </button>
                </Tooltip>
              ) : null}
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
    </div>
  );
}
