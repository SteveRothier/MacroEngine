import { useCallback, useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { RefreshCw } from "lucide-react";
import { HotkeySettings } from "./HotkeySettings";
import {
  DEFAULT_CLICKER,
  DEFAULT_PROCESS_FILTER,
  type DisplayDto,
  type ProcessFilter,
} from "../clicker/clickerTypes";
import {
  ProcessFilterEditor,
  type ProcessFilterPreset,
} from "../process";
import { useClickerSettingsApi } from "../clicker/useClickerSettings";
import { EDITOR_SHORTCUT_ROWS, Select, useToast } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { confirmChoice } from "../ui";
import type { HotkeyBindings } from "../macros/types";
import type { ThemeMode } from "../theme";
import type { SettingsSection } from "../app/types";
import {
  mergeAccueilPrefs,
  mergeAppearancePrefs,
  mergeAutomationPrefs,
  mergeConfirmationsPrefs,
  mergeShellPrefs,
  type AccueilPrefs,
  type AccentTheme,
  type AppearancePrefs,
  type ActionListColumn,
  type AutomationPrefs,
  type ConfirmationsPrefs,
  type ShellPrefs,
  type StartupView,
  type UiDensity,
  type UiLocale,
} from "./settingsTypes";
import { useT, localePreferenceOptions } from "../i18n";
import {
  EULA_URL,
  GITHUB_RELEASES_URL,
  PRIVACY_POLICY_URL,
  STORE_PAGE_URL,
} from "../legal/urls";
import { ProfilesPanel } from "../profiles/ProfilesPanel";
import { SchedulerView } from "../scheduler/SchedulerView";

type InstallChannel = "store" | "direct" | "dev";

type AppPaths = {
  configDir: string;
  settingsPath: string;
  logDir: string;
  version: string;
  installChannel?: InstallChannel;
};

type Props = {
  section: SettingsSection;
  onSectionChange: (s: SettingsSection) => void;
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  onHotkeysChange: (h: HotkeyBindings) => void;
  running?: boolean;
  journalOpen: boolean;
  onJournalOpenChange: (v: boolean) => void;
  onShellPrefsChange?: (prefs: ShellPrefs) => void;
  onAutomationPrefsChange?: (prefs: AutomationPrefs) => void;
  onAccueilPrefsChange?: (prefs: AccueilPrefs) => void;
  onAppearancePrefsChange?: (prefs: AppearancePrefs) => void;
  onConfirmationsPrefsChange?: (prefs: ConfirmationsPrefs) => void;
};

function displayOptionLabel(d: DisplayDto, primarySuffix: string): string {
  const scale = Math.round(d.scaleFactor * 100);
  const primary = d.isPrimary ? primarySuffix : "";
  return `${d.width}×${d.height} · ${scale} %${primary}`;
}

function SettingsGroup({
  title,
  children,
  hidden,
}: {
  title: string;
  children: ReactNode;
  hidden?: boolean;
}) {
  if (hidden) return null;
  return (
    <section className="caster-settings-group">
      <h3 className="caster-settings-group-title">{title}</h3>
      <div className="caster-settings-group-body">{children}</div>
    </section>
  );
}

function prefsMatch(query: string, ...terms: string[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return terms.some((term) => term.toLowerCase().includes(q));
}

function SettingsToggle({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <label className={["caster-switch", disabled ? "is-disabled" : ""].filter(Boolean).join(" ")}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="caster-switch-track" aria-hidden />
    </label>
  );
}

const SETTINGS_RAIL: SettingsSection[] = [
  "application",
  "hotkeys",
  "security",
  "data",
  "profiles",
  "scheduler",
];

export function SettingsView({
  section,
  onSectionChange,
  theme,
  onThemeChange,
  onHotkeysChange,
  running = false,
  journalOpen,
  onJournalOpenChange,
  onShellPrefsChange,
  onAutomationPrefsChange,
  onAccueilPrefsChange,
  onAppearancePrefsChange,
  onConfirmationsPrefsChange,
}: Props) {
  const toast = useToast();
  const t = useT();
  const [prefsQuery, setPrefsQuery] = useState("");
  const { loadSettings, saveBundle } = useClickerSettingsApi();
  const [processFilter, setProcessFilter] = useState<ProcessFilter>(DEFAULT_PROCESS_FILTER);
  const [processFilterPresets, setProcessFilterPresets] = useState<
    ProcessFilterPreset[]
  >([]);
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [overlayOpacity, setOverlayOpacity] = useState(1);
  const [closeToTray, setCloseToTray] = useState(false);
  const [minimizeHidesToTray, setMinimizeHidesToTray] = useState(false);
  const [startWithWindows, setStartWithWindows] = useState(false);
  const [shell, setShell] = useState<ShellPrefs>(() => mergeShellPrefs());
  const [automation, setAutomation] = useState<AutomationPrefs>(() =>
    mergeAutomationPrefs(),
  );
  const [accueil, setAccueil] = useState<AccueilPrefs>(() => mergeAccueilPrefs());
  const [appearance, setAppearance] = useState<AppearancePrefs>(() =>
    mergeAppearancePrefs(),
  );
  const [confirmations, setConfirmations] = useState<ConfirmationsPrefs>(() =>
    mergeConfirmationsPrefs(),
  );
  const [foregroundExe, setForegroundExe] = useState<string | null>(null);
  const [displays, setDisplays] = useState<DisplayDto[]>([]);
  const [displayId, setDisplayId] = useState<string | null>(null);
  const [paths, setPaths] = useState<AppPaths | null>(null);
  const [metrics, setMetrics] = useState<{
    measuredCps: number;
    clicksEmitted: number;
  } | null>(null);

  const refreshDisplays = useCallback(() => {
    void invoke<DisplayDto[]>("list_displays")
      .then(setDisplays)
      .catch(() => setDisplays([]));
  }, []);

  useEffect(() => {
    void loadSettings().then((s) => {
      if (!s) return;
      setProcessFilter(s.processFilter ?? DEFAULT_PROCESS_FILTER);
      setProcessFilterPresets(s.processFilterPresets ?? []);
      setOverlayVisible(s.overlayVisible);
      setOverlayOpacity(s.overlayOpacity ?? 1);
      setDisplayId(s.displayId ?? null);
      setCloseToTray(!!s.closeToTray);
      setMinimizeHidesToTray(!!s.minimizeHidesToTray);
      setStartWithWindows(!!s.startWithWindows);
      const sh = mergeShellPrefs(s.shell);
      setShell(sh);
      onShellPrefsChange?.(sh);
      const au = mergeAutomationPrefs(s.automation);
      setAutomation(au);
      onAutomationPrefsChange?.(au);
      const ac = mergeAccueilPrefs(s.accueil);
      setAccueil(ac);
      onAccueilPrefsChange?.(ac);
      const ap = mergeAppearancePrefs(s.appearance);
      setAppearance(ap);
      onAppearancePrefsChange?.(ap);
      const cf = mergeConfirmationsPrefs(s.confirmations);
      setConfirmations(cf);
      onConfirmationsPrefsChange?.(cf);
    });
    refreshDisplays();
    void invoke<AppPaths>("get_paths")
      .then(setPaths)
      .catch(() => setPaths(null));
  }, [
    loadSettings,
    refreshDisplays,
    onShellPrefsChange,
    onAutomationPrefsChange,
    onAccueilPrefsChange,
    onAppearancePrefsChange,
    onConfirmationsPrefsChange,
  ]);

  useEffect(() => {
    void invoke<{ measuredCps: number; clicksEmitted: number }>("get_clicker_metrics")
      .then((m) => setMetrics({ measuredCps: m.measuredCps, clicksEmitted: m.clicksEmitted }))
      .catch(() => setMetrics(null));
  }, [running, section]);

  useEffect(() => {
    if (section !== "security") return;
    const tick = () => {
      void invoke<string | null>("get_foreground_exe")
        .then(setForegroundExe)
        .catch(() => setForegroundExe(null));
    };
    tick();
    const id = window.setInterval(tick, 800);
    return () => window.clearInterval(id);
  }, [section]);

  const persist = useCallback(
    async (partial: {
      processFilter?: ProcessFilter;
      processFilterPresets?: ProcessFilterPreset[];
      overlayVisible?: boolean;
      overlayOpacity?: number;
      theme?: ThemeMode;
      displayId?: string | null;
      journalOpen?: boolean;
      closeToTray?: boolean;
      minimizeHidesToTray?: boolean;
      startWithWindows?: boolean;
      shell?: ShellPrefs;
      automation?: AutomationPrefs;
      accueil?: AccueilPrefs;
      appearance?: AppearancePrefs;
      confirmations?: ConfirmationsPrefs;
    }) => {
      const current = await loadSettings();
      if (!current) return;
      await saveBundle({
        clicker: current.clicker,
        advancedUi: true,
        overlayVisible: partial.overlayVisible ?? current.overlayVisible,
        overlayOpacity: partial.overlayOpacity ?? current.overlayOpacity,
        processFilter: partial.processFilter ?? current.processFilter ?? DEFAULT_PROCESS_FILTER,
        processFilterPresets:
          partial.processFilterPresets ??
          current.processFilterPresets ??
          processFilterPresets,
        theme: partial.theme ?? current.theme ?? theme,
        displayId: partial.displayId !== undefined ? partial.displayId : current.displayId,
        journalOpen: partial.journalOpen ?? current.journalOpen,
        closeToTray: partial.closeToTray ?? current.closeToTray,
        minimizeHidesToTray:
          partial.minimizeHidesToTray ?? current.minimizeHidesToTray,
        startWithWindows: partial.startWithWindows ?? current.startWithWindows,
        shell: partial.shell,
        automation: partial.automation,
        accueil: partial.accueil,
        appearance: partial.appearance,
        confirmations: partial.confirmations,
      });
    },
    [loadSettings, saveBundle, theme, processFilterPresets],
  );

  const persistShellPrefs = (patch: Partial<ShellPrefs>) => {
    const next = mergeShellPrefs({ ...shell, ...patch });
    setShell(next);
    onShellPrefsChange?.(next);
    void persist({ shell: next });
  };

  const persistAutomationPrefs = (patch: Partial<AutomationPrefs>) => {
    const next = mergeAutomationPrefs({ ...automation, ...patch });
    setAutomation(next);
    onAutomationPrefsChange?.(next);
    void persist({ automation: next });
  };

  const persistAccueilPrefs = (patch: Partial<AccueilPrefs>) => {
    const next = mergeAccueilPrefs({ ...accueil, ...patch });
    setAccueil(next);
    onAccueilPrefsChange?.(next);
    void persist({ accueil: next });
  };

  const persistAppearancePrefs = (patch: Partial<AppearancePrefs>) => {
    const next = mergeAppearancePrefs({ ...appearance, ...patch });
    setAppearance(next);
    onAppearancePrefsChange?.(next);
    void persist({ appearance: next });
  };

  const persistConfirmationsPrefs = (patch: Partial<ConfirmationsPrefs>) => {
    const next = mergeConfirmationsPrefs({ ...confirmations, ...patch });
    setConfirmations(next);
    onConfirmationsPrefsChange?.(next);
    void persist({ confirmations: next });
  };

  const setTheme = (t: ThemeMode) => {
    onThemeChange(t);
    void persist({ theme: t });
  };

  const persistProcess = (next: ProcessFilter) => {
    setProcessFilter(next);
    void persist({ processFilter: next });
  };

  const persistPresets = (next: ProcessFilterPreset[]) => {
    setProcessFilterPresets(next);
    void persist({ processFilterPresets: next });
  };

  const resetClicker = async () => {
    if (confirmations.resetClicker) {
      const ok = await confirmChoice({
        title: t("settings.data.resetTitle"),
        message: t("settings.data.resetMessage"),
        confirmLabel: t("settings.data.reset"),
        cancelLabel: t("common.cancel"),
        danger: true,
      });
      if (ok !== "confirm") return;
    }
    try {
      const s = await loadSettings();
      if (!s) return;
      await saveBundle({
        clicker: DEFAULT_CLICKER,
        advancedUi: true,
        overlayVisible: s.overlayVisible,
        processFilter: s.processFilter ?? DEFAULT_PROCESS_FILTER,
        theme: s.theme ?? theme,
        displayId: s.displayId,
      });
      toast.success(t("settings.data.resetOk"));
    } catch {
      toast.error(t("settings.data.resetFail"));
    }
  };

  const exportSettings = async () => {
    try {
      const path = await save({
        defaultPath: "caster-settings.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      await invoke("export_app_settings", { path });
      toast.success(t("settings.data.exportOk"));
    } catch {
      toast.error(t("settings.data.exportFail"));
    }
  };

  const importSettings = async () => {
    const ok = await confirmChoice({
      title: t("settings.data.importTitle"),
      message: t("settings.data.importMessage"),
      confirmLabel: t("common.import"),
      cancelLabel: t("common.cancel"),
      danger: true,
    });
    if (ok !== "confirm") return;
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path || Array.isArray(path)) return;
      const next = await invoke<{
        overlayVisible?: boolean;
        overlayOpacity?: number;
        closeToTray?: boolean;
        minimizeHidesToTray?: boolean;
        startWithWindows?: boolean;
        theme?: ThemeMode;
        journalOpen?: boolean;
      }>("import_app_settings", { path });
      if (next.theme) onThemeChange(next.theme);
      setOverlayVisible(!!next.overlayVisible);
      setOverlayOpacity(next.overlayOpacity ?? 1);
      setCloseToTray(!!next.closeToTray);
      setMinimizeHidesToTray(!!next.minimizeHidesToTray);
      setStartWithWindows(!!next.startWithWindows);
      if (typeof next.journalOpen === "boolean") {
        onJournalOpenChange(next.journalOpen);
      }
      toast.success(t("settings.data.importOk"));
    } catch {
      toast.error(t("settings.data.importFail"));
    }
  };

  const exportLibrary = async () => {
    try {
      const path = await save({
        defaultPath: "caster-library.zip",
        filters: [{ name: "ZIP", extensions: ["zip"] }],
      });
      if (!path) return;
      await invoke("export_library_backup", { path });
      toast.success(t("settings.data.libraryExportOk"));
    } catch {
      toast.error(t("settings.data.libraryExportFail"));
    }
  };

  const importLibrary = async () => {
    const ok = await confirmChoice({
      title: t("settings.data.libraryImportTitle"),
      message: t("settings.data.libraryImportMessage"),
      confirmLabel: t("common.import"),
      cancelLabel: t("common.cancel"),
      danger: true,
    });
    if (ok !== "confirm") return;
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "ZIP", extensions: ["zip"] }],
      });
      if (!path || Array.isArray(path)) return;
      await invoke("import_library_backup", { path });
      toast.success(t("settings.data.libraryImportOk"));
    } catch {
      toast.error(t("settings.data.libraryImportFail"));
    }
  };

  useEffect(() => {
    const id = `settings-anchor-${section}`;
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [section]);

  return (
    <div className="caster-page">
      <div className="caster-settings-layout caster-settings-layout--raycast">
        <nav
          className="caster-settings-rail caster-settings-rail--visible"
          aria-label={t("settings.railAria")}
        >
          {SETTINGS_RAIL.map((id) => (
            <button
              key={id}
              type="button"
              className={[
                "caster-settings-rail-item",
                section === id ? "active" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={() => onSectionChange(id)}
            >
              {t(`settings.rail.${id}`)}
            </button>
          ))}
        </nav>
        <div className="caster-settings-pane">
          <div className="caster-settings-pane-inner">
            <h2 className="caster-settings-pane-title">{t("settings.application.paneTitle")}</h2>
            <p className="caster-settings-pane-hint">{t("settings.application.paneHint")}</p>
            <label className="caster-settings-prefs-search">
              <span className="sr-only">{t("settings.application.searchAria")}</span>
              <input
                type="search"
                value={prefsQuery}
                placeholder={t("settings.application.searchPlaceholder")}
                aria-label={t("settings.application.searchAria")}
                onChange={(e) => setPrefsQuery(e.target.value)}
              />
            </label>
            <div id="settings-anchor-application">
              <>
                <SettingsGroup
                  title={t("settings.application.groupAppearance")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupAppearance"),
                      t("settings.application.theme"),
                      t("settings.application.density"),
                      t("settings.application.accent"),
                      t("settings.application.fontScale"),
                      t("settings.application.reduceMotion"),
                      t("settings.application.hud"),
                      t("settings.application.language"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.theme")}</span>
                      <p>{t("settings.application.themeHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <div className="caster-segmented" role="group" aria-label={t("settings.application.themeAria")}>
                        {(
                          [
                            ["light", "common.light"],
                            ["dark", "common.dark"],
                          ] as const
                        ).map(([value, labelKey]) => (
                          <button
                            key={value}
                            type="button"
                            className={[
                              "caster-segmented-btn",
                              theme === value ? "active" : "",
                            ]
                              .filter(Boolean)
                              .join(" ")}
                            onClick={() => setTheme(value)}
                          >
                            {t(labelKey)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="caster-settings-row caster-settings-row--swatches">
                    <div className="caster-theme-preview">
                      <button
                        type="button"
                        className={[
                          "caster-theme-swatch",
                          "caster-theme-swatch--dark",
                          theme === "dark" ? "selected" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        aria-label={t("settings.application.themeDarkAria")}
                        onClick={() => setTheme("dark")}
                      />
                      <button
                        type="button"
                        className={[
                          "caster-theme-swatch",
                          "caster-theme-swatch--light",
                          theme === "light" ? "selected" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        aria-label={t("settings.application.themeLightAria")}
                        onClick={() => setTheme("light")}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.density")}</span>
                      <p>{t("settings.application.densityHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <Select
                        className="caster-select"
                        value={appearance.density}
                        ariaLabel={t("settings.application.density")}
                        options={[
                          {
                            value: "comfortable",
                            label: t("settings.application.densityComfortable"),
                          },
                          {
                            value: "compact",
                            label: t("settings.application.densityCompact"),
                          },
                        ]}
                        onChange={(v) =>
                          persistAppearancePrefs({ density: v as UiDensity })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.accent")}</span>
                      <p>{t("settings.application.accentHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <Select
                        className="caster-select"
                        value={
                          appearance.accent === "default" ||
                          appearance.accent === "lavender"
                            ? "copper"
                            : appearance.accent
                        }
                        ariaLabel={t("settings.application.accent")}
                        options={[
                          {
                            value: "copper",
                            label: t("settings.application.accentCopper"),
                          },
                          {
                            value: "blue",
                            label: t("settings.application.accentBlue"),
                          },
                          {
                            value: "teal",
                            label: t("settings.application.accentTeal"),
                          },
                        ]}
                        onChange={(v) =>
                          persistAppearancePrefs({ accent: v as AccentTheme })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.fontScale")}</span>
                      <p>{t("settings.application.fontScaleHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <Select
                        className="caster-select"
                        value={String(appearance.fontScale)}
                        ariaLabel={t("settings.application.fontScale")}
                        options={[
                          { value: "0.9", label: "90 %" },
                          { value: "1", label: "100 %" },
                          { value: "1.1", label: "110 %" },
                          { value: "1.25", label: "125 %" },
                        ]}
                        onChange={(v) =>
                          persistAppearancePrefs({ fontScale: Number(v) })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.reduceMotion")}</span>
                      <p>{t("settings.application.reduceMotionHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={appearance.reduceMotion}
                        ariaLabel={t("settings.application.reduceMotion")}
                        onChange={(checked) =>
                          persistAppearancePrefs({ reduceMotion: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.highContrast")}</span>
                      <p>{t("settings.application.highContrastHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={!!appearance.highContrast}
                        ariaLabel={t("settings.application.highContrast")}
                        onChange={(checked) =>
                          persistAppearancePrefs({ highContrast: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.visibleColumns")}</span>
                      <p>{t("settings.application.visibleColumnsHint")}</p>
                    </div>
                    <div className="caster-settings-row-control caster-settings-checks">
                      {(
                        [
                          ["index", "colIndex"],
                          ["command", "colCommand"],
                          ["value", "colValue"],
                          ["code", "colCode"],
                          ["comment", "colComment"],
                        ] as [ActionListColumn, string][]
                      ).map(([id, key]) => (
                        <label key={id} className="caster-profiles-check">
                          <input
                            type="checkbox"
                            checked={(appearance.visibleColumns ?? []).includes(id)}
                            onChange={(e) => {
                              const cur = appearance.visibleColumns ?? [];
                              const next = e.target.checked
                                ? [...cur, id]
                                : cur.filter((c) => c !== id);
                              persistAppearancePrefs({
                                visibleColumns: next.length ? next : [id],
                              });
                            }}
                          />
                          <span>{t(`settings.application.${key}`)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.bottomTabs")}</span>
                      <p>{t("settings.application.bottomTabsHint")}</p>
                    </div>
                    <div className="caster-settings-row-control caster-settings-checks">
                      {(
                        [
                          ["journal", "macros.bottomPanel.journal"],
                          ["variables", "macros.bottomPanel.variables"],
                          ["timeline", "macros.bottomPanel.timeline"],
                          ["compare", "macros.bottomPanel.compare"],
                          ["tests", "macros.bottomPanel.tests"],
                          ["errors", "macros.bottomPanel.errors"],
                          ["perf", "macros.bottomPanel.perf"],
                        ] as [string, string][]
                      ).map(([id, key]) => (
                        <label key={id} className="caster-profiles-check">
                          <input
                            type="checkbox"
                            checked={(appearance.bottomTabs ?? []).includes(id)}
                            onChange={(e) => {
                              const cur = appearance.bottomTabs ?? [];
                              const next = e.target.checked
                                ? [...cur, id]
                                : cur.filter((c) => c !== id);
                              persistAppearancePrefs({
                                bottomTabs: next.length ? next : [id],
                              });
                            }}
                          />
                          <span>{t(key)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.shortcutsCheat")}</span>
                      <p>{t("settings.application.shortcutsCheatHint")}</p>
                    </div>
                    <div className="caster-settings-row-control caster-shortcuts-cheat">
                      {EDITOR_SHORTCUT_ROWS.map((row) => (
                        <div key={row.labelKey} className="caster-shortcuts-cheat-line">
                          {row.keys.map((k) => (
                            <kbd key={k}>{k}</kbd>
                          ))}{" "}
                          {t(row.labelKey)}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.hud")}</span>
                      <p>{t("settings.application.hudHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={overlayVisible}
                        ariaLabel={t("settings.application.hud")}
                        onChange={(checked) => {
                          setOverlayVisible(checked);
                          void invoke("set_overlay_visible", { visible: checked });
                          void persist({ overlayVisible: checked });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.hudOpacity")}</span>
                    </div>
                    <div className="caster-settings-row-control caster-settings-row-control--grow">
                      <label className="caster-settings-range">
                        <input
                          type="range"
                          min={40}
                          max={100}
                          value={Math.round(overlayOpacity * 100)}
                          onChange={(e) => {
                            const next = Number(e.target.value) / 100;
                            setOverlayOpacity(next);
                            void persist({ overlayOpacity: next });
                          }}
                        />
                        <span>{Math.round(overlayOpacity * 100)} %</span>
                      </label>
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.language")}</span>
                      <p>{t("settings.application.languageHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <Select
                        className="caster-select"
                        value={shell.uiLocale}
                        ariaLabel={t("settings.application.language")}
                        options={[
                          { value: "system", label: t("common.system") },
                          ...localePreferenceOptions(),
                        ]}
                        onChange={(v) =>
                          persistShellPrefs({ uiLocale: v as UiLocale })
                        }
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup
                  title={t("settings.application.groupStartup")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupStartup"),
                      t("settings.application.startWithWindows"),
                      t("settings.application.startInTray"),
                      t("settings.application.closeToTray"),
                      t("settings.application.alwaysOnTop"),
                      t("settings.application.startupView"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.startWithWindows")}</span>
                      <p>{t("settings.application.startWithWindowsHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={startWithWindows}
                        ariaLabel={t("settings.application.startWithWindows")}
                        onChange={(checked) => {
                          setStartWithWindows(checked);
                          void persist({ startWithWindows: checked });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.startInTray")}</span>
                      <p>{t("settings.application.startInTrayHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.startInTray}
                        ariaLabel={t("settings.application.startInTray")}
                        onChange={(checked) =>
                          persistShellPrefs({ startInTray: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.closeToTray")}</span>
                      <p>{t("settings.application.closeToTrayHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={closeToTray}
                        ariaLabel={t("settings.application.closeToTray")}
                        onChange={(checked) => {
                          setCloseToTray(checked);
                          void persist({ closeToTray: checked });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.minimizeHidesToTray")}</span>
                      <p>{t("settings.application.minimizeHidesToTrayHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={minimizeHidesToTray}
                        ariaLabel={t("settings.application.minimizeHidesToTray")}
                        onChange={(checked) => {
                          setMinimizeHidesToTray(checked);
                          void persist({ minimizeHidesToTray: checked });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.journalOnStart")}</span>
                      <p>{t("settings.application.journalOnStartHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={journalOpen}
                        ariaLabel={t("settings.application.journalOnStart")}
                        onChange={(checked) => {
                          onJournalOpenChange(checked);
                          void persist({ journalOpen: checked });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.journalMaxLines")}</span>
                      <p>{t("settings.application.journalMaxLinesHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <input
                        type="number"
                        className="caster-input caster-input-narrow"
                        min={40}
                        max={500}
                        step={10}
                        value={shell.journalMaxLines}
                        aria-label={t("settings.application.journalMaxLines")}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          if (!Number.isFinite(n)) return;
                          persistShellPrefs({ journalMaxLines: n });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.startupView")}</span>
                      <p>{t("settings.application.startupViewHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <Select
                        className="caster-select"
                        value={shell.startupView}
                        ariaLabel={t("settings.application.startupView")}
                        options={[
                          { value: "home", label: t("common.home") },
                          { value: "lastDocument", label: t("common.lastDocument") },
                        ]}
                        onChange={(v) =>
                          persistShellPrefs({ startupView: v as StartupView })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.restoreTabs")}</span>
                      <p>{t("settings.application.restoreTabsHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.restoreWorkspaceTabs}
                        ariaLabel={t("settings.application.restoreTabs")}
                        onChange={(checked) =>
                          persistShellPrefs({ restoreWorkspaceTabs: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.alwaysOnTop")}</span>
                      <p>{t("settings.application.alwaysOnTopHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.alwaysOnTop}
                        ariaLabel={t("settings.application.alwaysOnTop")}
                        onChange={(checked) =>
                          persistShellPrefs({ alwaysOnTop: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.rememberBounds")}</span>
                      <p>{t("settings.application.rememberBoundsHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.rememberWindowBounds}
                        ariaLabel={t("settings.application.rememberBounds")}
                        onChange={(checked) =>
                          persistShellPrefs({ rememberWindowBounds: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmQuit")}</span>
                      <p>{t("settings.application.confirmQuitHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.confirmQuitIfRunning}
                        ariaLabel={t("settings.application.confirmQuit")}
                        onChange={(checked) =>
                          persistShellPrefs({ confirmQuitIfRunning: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.warnOnUnsavedQuit")}</span>
                      <p>{t("settings.application.warnOnUnsavedQuitHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.warnOnUnsavedQuit}
                        ariaLabel={t("settings.application.warnOnUnsavedQuit")}
                        onChange={(checked) =>
                          persistShellPrefs({ warnOnUnsavedQuit: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.recentListMax")}</span>
                      <p>{t("settings.application.recentListMaxHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <WheelNumberInput
                        className="caster-input"
                        min={1}
                        max={50}
                        step={1}
                        value={shell.recentListMax}
                        aria-label={t("settings.application.recentListMax")}
                        onValueChange={(n) => {
                          persistShellPrefs({
                            recentListMax: Number.isFinite(n)
                              ? Math.min(50, Math.max(1, Math.floor(n)))
                              : 12,
                          });
                        }}
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.goHomeAfterEmergency")}</span>
                      <p>{t("settings.application.goHomeAfterEmergencyHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.goHomeAfterEmergency}
                        ariaLabel={t("settings.application.goHomeAfterEmergency")}
                        onChange={(checked) =>
                          persistShellPrefs({ goHomeAfterEmergency: checked })
                        }
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup
                  title={t("settings.application.groupNotifications")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupNotifications"),
                      t("settings.application.toastOnFinish"),
                      t("settings.application.soundOnFinish"),
                      t("settings.application.focusJournal"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.toastOnFinish")}</span>
                      <p>{t("settings.application.toastOnFinishHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.toastOnFinish}
                        ariaLabel={t("settings.application.toastOnFinish")}
                        onChange={(checked) =>
                          persistShellPrefs({ toastOnFinish: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.soundOnFinish")}</span>
                      <p>{t("settings.application.soundOnFinishHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={automation.soundOnFinish}
                        ariaLabel={t("settings.application.soundOnFinish")}
                        onChange={(checked) =>
                          persistAutomationPrefs({ soundOnFinish: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.focusJournal")}</span>
                      <p>{t("settings.application.focusJournalHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={automation.focusFollowsRun}
                        ariaLabel={t("settings.application.focusJournal")}
                        onChange={(checked) =>
                          persistAutomationPrefs({ focusFollowsRun: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.trayRelaunch")}</span>
                      <p>{t("settings.application.trayRelaunchHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={shell.trayRelaunchLast}
                        ariaLabel={t("settings.application.trayRelaunch")}
                        onChange={(checked) =>
                          persistShellPrefs({ trayRelaunchLast: checked })
                        }
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup
                  title={t("settings.application.groupLaunch")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupLaunch"),
                      t("settings.application.confirmLaunchFromHome"),
                      t("settings.application.confirmStopSession"),
                      t("settings.application.autoSaveBeforeRun"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmLaunchFromHome")}</span>
                      <p>{t("settings.application.confirmLaunchFromHomeHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={automation.confirmLaunchFromHome}
                        ariaLabel={t("settings.application.confirmLaunchFromHome")}
                        onChange={(checked) =>
                          persistAutomationPrefs({ confirmLaunchFromHome: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmStopSession")}</span>
                      <p>{t("settings.application.confirmStopSessionHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={automation.confirmStopSession}
                        ariaLabel={t("settings.application.confirmStopSession")}
                        onChange={(checked) =>
                          persistAutomationPrefs({ confirmStopSession: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.autoSaveBeforeRun")}</span>
                      <p>{t("settings.application.autoSaveBeforeRunHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={automation.autoSaveBeforeRun}
                        ariaLabel={t("settings.application.autoSaveBeforeRun")}
                        onChange={(checked) =>
                          persistAutomationPrefs({ autoSaveBeforeRun: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.runFromRequiresSelection")}</span>
                      <p>{t("settings.application.runFromRequiresSelectionHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={automation.runFromRequiresSelection}
                        ariaLabel={t("settings.application.runFromRequiresSelection")}
                        onChange={(checked) =>
                          persistAutomationPrefs({
                            runFromRequiresSelection: checked,
                          })
                        }
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup
                  title={t("settings.application.groupAccueil")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupAccueil"),
                      t("settings.application.openOnSingleClick"),
                      t("settings.application.confirmTrash"),
                      t("settings.application.confirmDeleteFolder"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.openOnSingleClick")}</span>
                      <p>{t("settings.application.openOnSingleClickHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={accueil.openOnSingleClick}
                        ariaLabel={t("settings.application.openOnSingleClick")}
                        onChange={(checked) =>
                          persistAccueilPrefs({ openOnSingleClick: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmTrash")}</span>
                      <p>{t("settings.application.confirmTrashHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={accueil.confirmTrash}
                        ariaLabel={t("settings.application.confirmTrash")}
                        onChange={(checked) =>
                          persistAccueilPrefs({ confirmTrash: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmDeleteFolder")}</span>
                      <p>{t("settings.application.confirmDeleteFolderHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={accueil.confirmDeleteFolder}
                        ariaLabel={t("settings.application.confirmDeleteFolder")}
                        onChange={(checked) =>
                          persistAccueilPrefs({ confirmDeleteFolder: checked })
                        }
                      />
                    </div>
                  </div>

                </SettingsGroup>
                <SettingsGroup
                  title={t("settings.application.groupConfirmations")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupConfirmations"),
                      t("settings.application.confirmDeleteAction"),
                      t("settings.application.confirmCloseDirtyTab"),
                      t("settings.application.confirmResetClicker"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmDeleteAction")}</span>
                      <p>{t("settings.application.confirmDeleteActionHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={confirmations.deleteAction}
                        ariaLabel={t("settings.application.confirmDeleteAction")}
                        onChange={(checked) =>
                          persistConfirmationsPrefs({ deleteAction: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmCloseDirtyTab")}</span>
                      <p>{t("settings.application.confirmCloseDirtyTabHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={confirmations.closeDirtyTab}
                        ariaLabel={t("settings.application.confirmCloseDirtyTab")}
                        onChange={(checked) =>
                          persistConfirmationsPrefs({ closeDirtyTab: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmResetClicker")}</span>
                      <p>{t("settings.application.confirmResetClickerHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={confirmations.resetClicker}
                        ariaLabel={t("settings.application.confirmResetClicker")}
                        onChange={(checked) =>
                          persistConfirmationsPrefs({ resetClicker: checked })
                        }
                      />
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.confirmSensitiveActions")}</span>
                      <p>{t("settings.application.confirmSensitiveActionsHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <SettingsToggle
                        checked={confirmations.confirmSensitiveActions}
                        ariaLabel={t("settings.application.confirmSensitiveActions")}
                        onChange={(checked) =>
                          persistConfirmationsPrefs({
                            confirmSensitiveActions: checked,
                          })
                        }
                      />
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup
                  title={t("settings.application.groupClicker")}
                  hidden={
                    !prefsMatch(
                      prefsQuery,
                      t("settings.application.groupClicker"),
                      t("settings.application.state"),
                      t("settings.application.liveMetrics"),
                    )
                  }
                >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.state")}</span>
                    </div>
                    <div className="caster-settings-row-control">
                      <strong className="caster-settings-status">
                        {running ? t("common.running") : t("common.inactive")}
                      </strong>
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.application.liveMetrics")}</span>
                    </div>
                    <div className="caster-settings-row-control">
                      <code className="caster-settings-mono">
                        {metrics
                          ? t("settings.application.clicksMetric", {
                              cps: metrics.measuredCps.toFixed(1),
                              n: metrics.clicksEmitted,
                            })
                          : t("common.empty")}
                      </code>
                    </div>
                  </div>
                </SettingsGroup>
              </>
            </div>

            <div id="settings-anchor-hotkeys">
              <h3 className="caster-settings-section-heading">{t("settings.hotkeys.paneTitle")}</h3>
              <SettingsGroup
                title={t("settings.hotkeys.groupTitle")}
                hidden={
                  !prefsMatch(
                    prefsQuery,
                    t("settings.hotkeys.paneTitle"),
                    t("settings.hotkeys.groupTitle"),
                  )
                }
              >
                <HotkeySettings onBindingsChange={onHotkeysChange} />
              </SettingsGroup>
              <SettingsGroup
                title={t("settings.hotkeys.editorGroupTitle")}
                hidden={
                  !prefsMatch(
                    prefsQuery,
                    t("settings.hotkeys.paneTitle"),
                    t("settings.hotkeys.editorGroupTitle"),
                    t("settings.application.shortcutsCheat"),
                  )
                }
              >
                <p className="caster-settings-group-hint">
                  {t("settings.hotkeys.editorGroupHint")}
                </p>
                <div className="caster-shortcuts-cheat caster-shortcuts-cheat--editor">
                  {EDITOR_SHORTCUT_ROWS.map((row) => (
                    <div key={row.labelKey} className="caster-shortcuts-cheat-line">
                      {row.keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}{" "}
                      {t(row.labelKey)}
                    </div>
                  ))}
                </div>
              </SettingsGroup>
            </div>

            <div id="settings-anchor-security">
              <h3 className="caster-settings-section-heading">{t("settings.security.paneTitle")}</h3>
              <SettingsGroup
                title={t("settings.security.filterGroup")}
                hidden={
                  !prefsMatch(
                    prefsQuery,
                    t("settings.security.paneTitle"),
                    t("settings.security.filterGroup"),
                    t("settings.security.foreground"),
                  )
                }
              >
                  <p className="caster-settings-group-hint">
                    {t("settings.security.filterIntro")}
                  </p>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.security.foreground")}</span>
                    </div>
                    <div className="caster-settings-row-control">
                      <code className="caster-settings-mono">
                        {foregroundExe ?? t("common.empty")}
                      </code>
                    </div>
                  </div>
                  <div className="caster-settings-process-editor">
                    <ProcessFilterEditor
                      filter={processFilter}
                      onChange={persistProcess}
                      disabled={running}
                      showEnabledToggle
                      presets={processFilterPresets}
                      onPresetsChange={persistPresets}
                    />
                  </div>
              </SettingsGroup>
              <SettingsGroup
                title={t("settings.security.displayGroup")}
                hidden={
                  !prefsMatch(
                    prefsQuery,
                    t("settings.security.displayGroup"),
                    t("settings.security.monitor"),
                  )
                }
              >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.security.monitor")}</span>
                    </div>
                    <div className="caster-settings-row-control caster-settings-row-control--grow">
                      <div className="caster-field-row">
                        <Select
                          className="caster-select"
                          value={displayId ?? ""}
                          options={[
                            { value: "", label: t("settings.security.primaryDefault") },
                            ...displays.map((d) => ({
                              value: d.id,
                              label: displayOptionLabel(d, t("settings.security.primarySuffix")),
                            })),
                          ]}
                          onChange={(v) => {
                            const id = v || null;
                            setDisplayId(id);
                            void invoke("set_active_display", { displayId: id });
                            void persist({ displayId: id });
                          }}
                        />
                        <button
                          type="button"
                          className="caster-btn caster-btn-ghost"
                          title={t("settings.security.refreshList")}
                          onClick={refreshDisplays}
                        >
                          <RefreshCw size={14} aria-hidden />
                        </button>
                      </div>
                    </div>
                  </div>
              </SettingsGroup>
            </div>

            <div id="settings-anchor-data">
              <h3 className="caster-settings-section-heading">{t("settings.data.paneTitle")}</h3>
              <SettingsGroup
                title={t("settings.data.actionsGroup")}
                hidden={
                  !prefsMatch(
                    prefsQuery,
                    t("settings.data.paneTitle"),
                    t("settings.data.actionsGroup"),
                    t("settings.data.openConfig"),
                    t("settings.data.libraryBackup"),
                  )
                }
              >
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.data.openConfig")}</span>
                      <p>
                        {t("settings.data.openConfigHint")}
                        {paths?.settingsPath ? (
                          <>
                            {" "}
                            (
                            <code className="caster-settings-mono">
                              {paths.settingsPath}
                            </code>
                            )
                          </>
                        ) : null}
                      </p>
                    </div>
                    <div className="caster-settings-row-control">
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        disabled={!paths}
                        onClick={() =>
                          paths && void invoke("open_path", { path: paths.configDir })
                        }
                      >
                        {t("common.open")}
                      </button>
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.data.openLogs")}</span>
                    </div>
                    <div className="caster-settings-row-control">
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        disabled={!paths}
                        onClick={() =>
                          paths && void invoke("open_path", { path: paths.logDir })
                        }
                      >
                        {t("common.open")}
                      </button>
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.data.exportImport")}</span>
                      <p>{t("settings.data.exportImportHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <button
                        type="button"
                        className="caster-btn"
                        onClick={() => void exportSettings()}
                      >
                        {t("common.export")}
                      </button>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        onClick={() => void importSettings()}
                      >
                        {t("common.import")}
                      </button>
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.data.libraryBackup")}</span>
                      <p>{t("settings.data.libraryBackupHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <button
                        type="button"
                        className="caster-btn"
                        onClick={() => void exportLibrary()}
                      >
                        {t("settings.data.libraryExport")}
                      </button>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        onClick={() => void importLibrary()}
                      >
                        {t("settings.data.libraryImport")}
                      </button>
                    </div>
                  </div>
                  <div className="caster-settings-row">
                    <div className="caster-settings-row-label">
                      <span>{t("settings.data.resetClicker")}</span>
                      <p>{t("settings.data.resetClickerHint")}</p>
                    </div>
                    <div className="caster-settings-row-control">
                      <button
                        type="button"
                        className="caster-btn caster-btn-danger-ghost"
                        disabled={running}
                        onClick={() => void resetClicker()}
                      >
                        {t("settings.data.reset")}
                      </button>
                    </div>
                  </div>
                </SettingsGroup>
                <SettingsGroup title={t("settings.data.aboutGroup")}>
                  <div className="caster-settings-about">
                    <strong>Caster</strong>
                    <p>{t("settings.data.aboutBlurb")}</p>
                    <dl className="caster-settings-about-meta">
                      <div>
                        <dt>{t("settings.data.version")}</dt>
                        <dd>{paths?.version ?? t("common.empty")}</dd>
                      </div>
                      <div>
                        <dt>{t("settings.data.license")}</dt>
                        <dd>MIT</dd>
                      </div>
                      <div>
                        <dt>{t("settings.data.platform")}</dt>
                        <dd>Windows</dd>
                      </div>
                      <div>
                        <dt>{t("settings.data.installChannel")}</dt>
                        <dd>
                          {paths?.installChannel === "store"
                            ? t("settings.data.channelStore")
                            : paths?.installChannel === "direct"
                              ? t("settings.data.channelDirect")
                              : t("settings.data.channelDev")}
                        </dd>
                      </div>
                    </dl>
                    <div className="caster-settings-about-links">
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        onClick={() =>
                          void invoke("open_url", { url: PRIVACY_POLICY_URL })
                        }
                      >
                        {t("settings.data.privacyLink")}
                      </button>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        onClick={() =>
                          void invoke("open_url", { url: EULA_URL })
                        }
                      >
                        {t("settings.data.eulaLink")}
                      </button>
                      <button
                        type="button"
                        className="caster-btn caster-btn-ghost"
                        onClick={() =>
                          void invoke("open_url", {
                            url:
                              paths?.installChannel === "store"
                                ? STORE_PAGE_URL
                                : GITHUB_RELEASES_URL,
                          })
                        }
                      >
                        {t("settings.data.updatesLink")}
                      </button>
                    </div>
                    <p className="caster-settings-group-hint">
                      {t("settings.data.aboutFooter")}
                    </p>
                  </div>
              </SettingsGroup>
            </div>

            <div id="settings-anchor-profiles">
              <h3 className="caster-settings-section-heading">
                {t("profiles.title")}
              </h3>
              <p className="caster-settings-pane-hint">{t("profiles.lead")}</p>
              <ProfilesPanel />
            </div>

            <div id="settings-anchor-scheduler">
              <SchedulerView />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
