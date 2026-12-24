import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Infinity,
  Keyboard,
  AlignLeft,
  Repeat,
  Settings2,
  Shield,
} from "lucide-react";
import { Segmented, Switch } from "../ui";
import { InspectorSection, Select } from "../ui/shell";
import { useT } from "../i18n";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import {
  ProcessFilterPanel,
  type ProcessFilter,
  type ProcessFilterPreset,
  type ProcessFilterScopeMode,
} from "../process";
import {
  eventToVk,
  hotkeyTriggerMatches,
  triggerHotkeyLabel,
  type FileWatchMode,
  type HotkeyBindings,
  type KeyMods,
  type MacroDocument,
  type MacroTrigger,
} from "./types";
import { PointFields } from "./PointFields";
import { WeekdayChips } from "./WeekdayChips";

type LibRow = {
  name: string;
  triggerKey?: string | null;
  triggerMods?: KeyMods | null;
};

function captureMods(e: KeyboardEvent): KeyMods {
  return {
    ctrl: e.ctrlKey,
    win: e.metaKey,
    alt: e.altKey,
    shift: e.shiftKey,
  };
}

function triggerConflictsWithReserved(
  vk: number,
  mods: KeyMods,
  reserved: HotkeyBindings,
): boolean {
  if (vk === reserved.macroVk || vk === reserved.emergencyVk) return true;
  if (vk === reserved.actionVk) {
    return (
      !!mods.ctrl === !!reserved.actionCtrl &&
      !!mods.alt === !!reserved.actionAlt &&
      !!mods.shift === !!reserved.actionShift
    );
  }
  return false;
}

export type MacroSettingsSection = "activation" | "scope" | "properties" | "all";

export type MacroSettingsPanelProps = {
  doc: MacroDocument;
  macroId: string;
  locked: boolean;
  onChange: (next: MacroDocument) => void;
  onError: (message: string) => void;
  processFilter: ProcessFilter;
  processFilterMode: ProcessFilterScopeMode;
  onProcessFilterModeChange: (mode: ProcessFilterScopeMode) => void;
  localProcessFilter: ProcessFilter;
  onLocalProcessFilterChange: (filter: ProcessFilter) => void;
  onOpenProcessSettings?: () => void;
  onGlobalProcessFilterChange?: (filter: ProcessFilter) => void;
  processFilterPresets?: ProcessFilterPreset[];
  onProcessFilterPresetsChange?: (presets: ProcessFilterPreset[]) => void;
  /** Which blocks to render — used by editor tabs to avoid duplicating the full panel. */
  section?: MacroSettingsSection;
};

export function MacroSettingsPanel({
  doc,
  macroId,
  locked,
  onChange,
  onError,
  processFilter,
  processFilterMode,
  onProcessFilterModeChange,
  localProcessFilter,
  onLocalProcessFilterChange,
  onOpenProcessSettings,
  onGlobalProcessFilterChange,
  processFilterPresets,
  onProcessFilterPresetsChange,
  section = "all",
}: MacroSettingsPanelProps) {
  const showActivation = section === "all" || section === "activation";
  const showScope = section === "all" || section === "scope";
  const showProperties = section === "all" || section === "properties";
  const t = useT();
  const [capturing, setCapturing] = useState(false);
  const docRef = useRef(doc);
  docRef.current = doc;
  const lastRepeatRef = useRef(Math.max(1, doc.repeatCount || 1));
  const hotkeyBtnRef = useRef<HTMLButtonElement>(null);

  const continuous = doc.repeatCount === 0;
  const repeatMode = continuous ? "infinite" : "count";

  useEffect(() => {
    if (doc.repeatCount > 0) lastRepeatRef.current = doc.repeatCount;
  }, [doc.repeatCount]);

  const trigger = doc.trigger ?? { type: "manual" as const };
  const triggerKind = trigger.type;
  const triggerLabel =
    triggerKind === "hotkey" ? triggerHotkeyLabel(trigger) : null;

  useEffect(() => {
    if (!capturing || locked) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setCapturing(false);
        return;
      }
      const vk = eventToVk(e);
      if (vk == null) return;
      const mods = captureMods(e);
      setCapturing(false);
      void (async () => {
        try {
          const reserved = await invoke<HotkeyBindings>("get_hotkey_bindings");
          if (triggerConflictsWithReserved(vk, mods, reserved)) {
            onError(t("macros.toast.hotkeyReserved"));
            return;
          }
          const lib = await invoke<LibRow[]>("list_macro_library");
          const clash = lib.find((m) => {
            if (m.name === macroId || !m.triggerKey) return false;
            const otherVk = Number(m.triggerKey);
            if (!Number.isFinite(otherVk)) return false;
            const otherTrigger: MacroTrigger = {
              type: "hotkey",
              key: String(otherVk),
              mods: m.triggerMods ?? undefined,
            };
            return hotkeyTriggerMatches(otherTrigger, vk, mods);
          });
          if (clash) {
            onError(t("macros.toast.hotkeyClash", { name: clash.name }));
            return;
          }
          onChange({
            ...docRef.current,
            trigger: { type: "hotkey", key: String(vk), mods },
          });
        } catch {
          onError(t("macros.toast.hotkeySaveFailed"));
        }
      })();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturing, locked, macroId, onChange, onError, t]);

  useEffect(() => {
    if (locked) setCapturing(false);
  }, [locked]);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (hotkeyBtnRef.current?.contains(target)) return;
      if (capturing) setCapturing(false);
    }
    window.addEventListener("pointerdown", onPointerDown, true);
    return () =>
      window.removeEventListener("pointerdown", onPointerDown, true);
  }, [capturing]);

  const description = (doc.description ?? "").trim();
  const descriptionSummary = description
    ? description.length > 28
      ? `${description.slice(0, 28)}…`
      : description
    : null;
  const triggerSummary =
    triggerKind === "hotkey"
      ? (triggerLabel ?? t("macros.toolbar.metaHotkeyNone"))
      : triggerKind === "mouse"
        ? t(
            trigger.button === "right"
              ? "macros.settings.triggerMouseRight"
              : trigger.button === "middle"
                ? "macros.settings.triggerMouseMiddle"
                : "macros.settings.triggerMouseLeft",
          )
        : triggerKind === "schedule"
          ? t("automations.trigger.schedule", {
              hh: String(trigger.hour).padStart(2, "0"),
              mm: String(trigger.minute).padStart(2, "0"),
            })
          : triggerKind === "foreground_process" &&
              trigger.type === "foreground_process"
            ? trigger.exe || t("macros.settings.triggerForeground")
            : triggerKind === "window_title" && trigger.type === "window_title"
              ? trigger.pattern || t("macros.settings.triggerWindowTitle")
              : triggerKind === "file_watch" && trigger.type === "file_watch"
                ? trigger.path || t("macros.settings.triggerFileWatch")
                : triggerKind === "clipboard" && trigger.type === "clipboard"
                  ? trigger.contains?.trim() ||
                    t("macros.settings.triggerClipboard")
                  : triggerKind === "idle" && trigger.type === "idle"
                    ? `${trigger.idleMs ?? 60000} ms`
                    : triggerKind === "pixel" && trigger.type === "pixel"
                      ? `${trigger.x},${trigger.y} ${trigger.color}`
                      : triggerKind === "process_close" &&
                          trigger.type === "process_close"
                        ? trigger.exe || t("macros.settings.triggerProcessClose")
                        : triggerKind === "image" && trigger.type === "image"
                          ? trigger.path || t("macros.settings.triggerImage")
                          : triggerKind === "internal_event" &&
                              trigger.type === "internal_event"
                            ? trigger.name ||
                              t("macros.settings.triggerInternalEvent")
                            : t("macros.settings.triggerManual");
  const executionSummary = continuous
    ? t("macros.settings.repeatInfinite")
    : `× ${doc.repeatCount}`;
  const processSummary =
    processFilterMode === "off"
      ? t("common.process.modeOffShort")
      : processFilterMode === "inherit"
        ? t("common.process.modeInheritShort")
        : t("common.process.modeLocalShort");
  const permsOn =
    (doc.allowNetwork ? 1 : 0) + (doc.allowProcess ? 1 : 0);
  const permsSummary = permsOn === 0 ? null : String(permsOn);

  return (
    <div className="caster-macro-settings">
      {showProperties ? (
      <InspectorSection
        title={t("macros.settings.description")}
        icon={<AlignLeft size={15} />}
        summary={descriptionSummary}
        defaultOpen={Boolean(description)}
      >
        <textarea
          className="caster-macro-settings-description"
          rows={3}
          disabled={locked}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          value={doc.description ?? ""}
          placeholder={t("macros.settings.descriptionPlaceholder")}
          aria-label={t("macros.settings.description")}
          onChange={(e) => onChange({ ...doc, description: e.target.value })}
        />
        <label className="caster-field" style={{ marginTop: 8 }}>
          <span>{t("macros.settings.kind")}</span>
          <Select
            className="caster-select"
            disabled={locked}
            value={doc.kind === "function" ? "function" : "macro"}
            ariaLabel={t("macros.settings.kind")}
            options={[
              { value: "macro", label: t("macros.settings.kindMacro") },
              { value: "function", label: t("macros.settings.kindFunction") },
            ]}
            onChange={(v) =>
              onChange({
                ...doc,
                kind: v === "function" ? "function" : "macro",
              })
            }
          />
        </label>
        {doc.kind === "function" ? (
          <label className="caster-field" style={{ marginTop: 8 }}>
            <span>{t("macros.settings.params")}</span>
            <input
              type="text"
              className="caster-macro-settings-input"
              disabled={locked}
              value={(doc.params ?? []).join(", ")}
              placeholder={t("macros.settings.paramsPlaceholder")}
              title={t("macros.settings.paramsHint")}
              onChange={(e) =>
                onChange({
                  ...doc,
                  params: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
            <span className="caster-macro-settings-field-hint">
              {t("macros.settings.paramsHint")}
            </span>
          </label>
        ) : null}
        {doc.kind === "function" ? (
          <>
            <label className="caster-field" style={{ marginTop: 8 }}>
              <span>{t("macros.settings.paramDefaults")}</span>
              <textarea
                className="caster-profiles-vars"
                rows={3}
                disabled={locked}
                value={Object.entries(doc.paramDefaults ?? {})
                  .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
                  .join("\n")}
                onChange={(e) => {
                  const next: Record<string, string | number | boolean> = {};
                  for (const line of e.target.value.split("\n")) {
                    const trimmed = line.trim();
                    if (!trimmed) continue;
                    const eq = trimmed.indexOf("=");
                    if (eq <= 0) continue;
                    const key = trimmed.slice(0, eq).trim();
                    const raw = trimmed.slice(eq + 1).trim();
                    if (!key) continue;
                    if (raw === "true" || raw === "false") next[key] = raw === "true";
                    else if (raw !== "" && Number.isFinite(Number(raw)))
                      next[key] = Number(raw);
                    else next[key] = raw;
                  }
                  onChange({ ...doc, paramDefaults: next });
                }}
              />
              <span className="caster-macro-settings-field-hint">
                {t("macros.settings.paramDefaultsHint")}
              </span>
            </label>
            <label className="caster-field" style={{ marginTop: 8 }}>
              <span>{t("macros.settings.returnVars")}</span>
              <input
                type="text"
                className="caster-macro-settings-input"
                disabled={locked}
                value={(doc.returnVars ?? []).join(", ")}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    returnVars: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              />
              <span className="caster-macro-settings-field-hint">
                {t("macros.settings.returnVarsHint")}
              </span>
            </label>
          </>
        ) : null}
      </InspectorSection>
      ) : null}

      {showActivation ? (
      <InspectorSection
        title={t("macros.settings.trigger")}
        icon={<Keyboard size={15} />}
        summary={triggerSummary}
        defaultOpen
      >
        <div className="caster-macro-settings-exec">
          <label className="caster-field">
            <span>{t("macros.settings.triggerType")}</span>
            <Select
              className="caster-select"
              value={triggerKind}
              disabled={locked}
              ariaLabel={t("macros.settings.triggerType")}
              options={[
                { value: "manual", label: t("macros.settings.triggerManual") },
                { value: "hotkey", label: t("macros.settings.triggerHotkey") },
                { value: "mouse", label: t("macros.settings.triggerMouse") },
                {
                  value: "schedule",
                  label: t("macros.settings.triggerSchedule"),
                },
                {
                  value: "foreground_process",
                  label: t("macros.settings.triggerForeground"),
                },
                {
                  value: "window_title",
                  label: t("macros.settings.triggerWindowTitle"),
                },
                {
                  value: "file_watch",
                  label: t("macros.settings.triggerFileWatch"),
                },
                {
                  value: "clipboard",
                  label: t("macros.settings.triggerClipboard"),
                },
                { value: "idle", label: t("macros.settings.triggerIdle") },
                { value: "pixel", label: t("macros.settings.triggerPixel") },
                {
                  value: "process_close",
                  label: t("macros.settings.triggerProcessClose"),
                },
                { value: "image", label: t("macros.settings.triggerImage") },
                {
                  value: "internal_event",
                  label: t("macros.settings.triggerInternalEvent"),
                },
              ]}
              onChange={(v) => {
                const next = v as MacroTrigger["type"];
                if (next === "manual") {
                  onChange({ ...doc, trigger: { type: "manual" } });
                  return;
                }
                if (next === "hotkey") {
                  onChange({
                    ...doc,
                    trigger: { type: "hotkey", key: "0", mods: {} },
                  });
                  return;
                }
                if (next === "mouse") {
                  onChange({
                    ...doc,
                    trigger: { type: "mouse", button: "left" },
                  });
                  return;
                }
                if (next === "schedule") {
                  onChange({
                    ...doc,
                    trigger: { type: "schedule", hour: 9, minute: 0 },
                  });
                  return;
                }
                if (next === "foreground_process") {
                  onChange({
                    ...doc,
                    trigger: {
                      type: "foreground_process",
                      exe: "",
                      match: "contains",
                    },
                  });
                  return;
                }
                if (next === "window_title") {
                  onChange({
                    ...doc,
                    trigger: {
                      type: "window_title",
                      pattern: "",
                      match: "contains",
                    },
                  });
                  return;
                }
                if (next === "file_watch") {
                  onChange({
                    ...doc,
                    trigger: {
                      type: "file_watch",
                      path: "",
                      mode: "change",
                    },
                  });
                  return;
                }
                if (next === "clipboard") {
                  onChange({
                    ...doc,
                    trigger: { type: "clipboard", contains: null },
                  });
                  return;
                }
                if (next === "idle") {
                  onChange({
                    ...doc,
                    trigger: { type: "idle", idleMs: 60000 },
                  });
                  return;
                }
                if (next === "pixel") {
                  onChange({
                    ...doc,
                    trigger: {
                      type: "pixel",
                      x: 0,
                      y: 0,
                      color: "#000000",
                      tolerance: 16,
                    },
                  });
                  return;
                }
                if (next === "process_close") {
                  onChange({
                    ...doc,
                    trigger: {
                      type: "process_close",
                      exe: "",
                      match: "contains",
                    },
                  });
                  return;
                }
                if (next === "image") {
                  onChange({
                    ...doc,
                    trigger: { type: "image", path: "", threshold: 85 },
                  });
                  return;
                }
                onChange({
                  ...doc,
                  trigger: { type: "internal_event", name: "" },
                });
              }}
            />
          </label>
          {triggerKind === "mouse" && trigger.type === "mouse" ? (
            <>
              <label className="caster-field">
                <span>{t("macros.settings.triggerMouseButton")}</span>
                <Select
                  className="caster-select"
                  value={trigger.button}
                  disabled={locked}
                  ariaLabel={t("macros.settings.triggerMouseButton")}
                  options={[
                    {
                      value: "left",
                      label: t("macros.settings.triggerMouseLeft"),
                    },
                    {
                      value: "right",
                      label: t("macros.settings.triggerMouseRight"),
                    },
                    {
                      value: "middle",
                      label: t("macros.settings.triggerMouseMiddle"),
                    },
                  ]}
                  onChange={(button) =>
                    onChange({
                      ...doc,
                      trigger: {
                        type: "mouse",
                        button: button as "left" | "right" | "middle",
                        mods: trigger.mods,
                      },
                    })
                  }
                />
              </label>
              <p className="caster-settings-group-hint">
                {t("macros.settings.triggerMouseHint")}
              </p>
            </>
          ) : null}
          {triggerKind === "hotkey" ? (
            <button
              ref={hotkeyBtnRef}
              type="button"
              className={[
                "caster-macro-settings-hotkey",
                capturing ? "is-capturing" : "",
                !triggerLabel && !capturing ? "is-empty" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              disabled={locked}
              aria-label={
                capturing
                  ? t("macros.params.hotkeyCapturing")
                  : triggerLabel
                    ? t("macros.params.hotkeyValue", { label: triggerLabel })
                    : t("macros.params.hotkeySet")
              }
              onClick={() => setCapturing((v) => !v)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (locked) return;
                setCapturing(false);
                onChange({ ...doc, trigger: { type: "manual" } });
              }}
            >
              <Keyboard size={14} aria-hidden />
              <span>
                {capturing
                  ? t("macros.params.hotkeyCapturing")
                  : (triggerLabel ?? t("macros.toolbar.metaHotkeyNone"))}
              </span>
            </button>
          ) : null}
          {triggerKind === "schedule" ? (
            <>
              <label className="caster-field">
                <span>{t("macros.settings.scheduleHour")}</span>
                <WheelNumberInput
                  className="caster-macro-settings-input"
                  min={0}
                  max={23}
                  disabled={locked}
                  value={trigger.hour}
                  aria-label={t("macros.settings.scheduleHour")}
                  onValueChange={(n) =>
                    onChange({
                      ...doc,
                      trigger: {
                        type: "schedule",
                        hour: Math.max(0, Math.min(23, Math.floor(n))),
                        minute: trigger.minute,
                        weekdays: trigger.weekdays,
                      },
                    })
                  }
                />
              </label>
              <label className="caster-field">
                <span>{t("macros.settings.scheduleMinute")}</span>
                <WheelNumberInput
                  className="caster-macro-settings-input"
                  min={0}
                  max={59}
                  disabled={locked}
                  value={trigger.minute}
                  aria-label={t("macros.settings.scheduleMinute")}
                  onValueChange={(n) =>
                    onChange({
                      ...doc,
                      trigger: {
                        type: "schedule",
                        hour: trigger.hour,
                        minute: Math.max(0, Math.min(59, Math.floor(n))),
                        weekdays: trigger.weekdays,
                      },
                    })
                  }
                />
              </label>
              <div className="caster-field">
                <span>{t("macros.settings.scheduleWeekdays")}</span>
                <WeekdayChips
                  disabled={locked}
                  value={trigger.weekdays}
                  onChange={(weekdays) =>
                    onChange({
                      ...doc,
                      trigger: {
                        type: "schedule",
                        hour: trigger.hour,
                        minute: trigger.minute,
                        weekdays,
                      },
                    })
                  }
                />
              </div>
            </>
          ) : null}
          {triggerKind === "foreground_process" &&
          trigger.type === "foreground_process" ? (
            <label className="caster-field">
              <span>{t("macros.settings.triggerForeground")}</span>
              <input
                type="text"
                className="caster-macro-settings-input"
                disabled={locked}
                value={trigger.exe}
                placeholder="game.exe"
                onChange={(e) =>
                  onChange({
                    ...doc,
                    trigger: {
                      type: "foreground_process",
                      exe: e.target.value,
                      match: trigger.match ?? "contains",
                    },
                  })
                }
              />
            </label>
          ) : null}
          {triggerKind === "window_title" ? (
            <label className="caster-field">
              <span>{t("macros.params.windowTitle")}</span>
              <input
                type="text"
                className="caster-macro-settings-input"
                disabled={locked}
                value={trigger.pattern}
                placeholder={t("macros.params.windowTitlePlaceholder")}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    trigger: {
                      type: "window_title",
                      pattern: e.target.value,
                      match: trigger.match ?? "contains",
                      exe: trigger.exe,
                    },
                  })
                }
              />
            </label>
          ) : null}
          {triggerKind === "file_watch" && trigger.type === "file_watch" ? (
            <>
              <label className="caster-field">
                <span>{t("macros.settings.fileWatchPath")}</span>
                <input
                  type="text"
                  className="caster-macro-settings-input"
                  disabled={locked}
                  value={trigger.path}
                  placeholder="C:\\watch\\file.txt"
                  onChange={(e) =>
                    onChange({
                      ...doc,
                      trigger: {
                        type: "file_watch",
                        path: e.target.value,
                        mode: trigger.mode ?? "change",
                      },
                    })
                  }
                />
              </label>
              <label className="caster-field">
                <span>{t("macros.settings.fileWatchMode")}</span>
                <Select
                  className="caster-select"
                  value={trigger.mode ?? "change"}
                  disabled={locked}
                  ariaLabel={t("macros.settings.fileWatchMode")}
                  options={[
                    {
                      value: "change",
                      label: t("macros.settings.fileWatchModeChange"),
                    },
                    {
                      value: "exists",
                      label: t("macros.settings.fileWatchModeExists"),
                    },
                  ]}
                  onChange={(mode) =>
                    onChange({
                      ...doc,
                      trigger: {
                        type: "file_watch",
                        path: trigger.path,
                        mode: mode as FileWatchMode,
                      },
                    })
                  }
                />
              </label>
            </>
          ) : null}
          {triggerKind === "clipboard" && trigger.type === "clipboard" ? (
            <label className="caster-field">
              <span>{t("macros.settings.clipboardContains")}</span>
              <input
                type="text"
                className="caster-macro-settings-input"
                disabled={locked}
                value={trigger.contains ?? ""}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    trigger: {
                      type: "clipboard",
                      contains: e.target.value || null,
                    },
                  })
                }
              />
            </label>
          ) : null}
          {triggerKind === "idle" && trigger.type === "idle" ? (
            <label className="caster-field">
              <span>{t("macros.settings.idleMs")}</span>
              <WheelNumberInput
                className="caster-macro-settings-input"
                min={1000}
                step={1000}
                disabled={locked}
                value={trigger.idleMs ?? 60000}
                aria-label={t("macros.settings.idleMs")}
                onValueChange={(n) =>
                  onChange({
                    ...doc,
                    trigger: {
                      type: "idle",
                      idleMs: Math.max(1000, Math.floor(n)),
                    },
                  })
                }
              />
            </label>
          ) : null}
          {triggerKind === "process_close" && trigger.type === "process_close" ? (
            <label className="caster-field">
              <span>{t("macros.settings.triggerProcessClose")}</span>
              <input
                type="text"
                className="caster-macro-settings-input"
                disabled={locked}
                value={trigger.exe}
                placeholder="game.exe"
                onChange={(e) =>
                  onChange({
                    ...doc,
                    trigger: {
                      type: "process_close",
                      exe: e.target.value,
                      match: trigger.match ?? "contains",
                    },
                  })
                }
              />
            </label>
          ) : null}
          {triggerKind === "image" && trigger.type === "image" ? (
            <>
              <label className="caster-field">
                <span>{t("macros.settings.triggerImagePath")}</span>
                <input
                  type="text"
                  className="caster-macro-settings-input"
                  disabled={locked}
                  value={trigger.path}
                  onChange={(e) =>
                    onChange({
                      ...doc,
                      trigger: { ...trigger, path: e.target.value },
                    })
                  }
                />
              </label>
              <label className="caster-field">
                <span>{t("macros.settings.triggerImageThreshold")}</span>
                <WheelNumberInput
                  className="caster-macro-settings-input"
                  min={1}
                  max={100}
                  disabled={locked}
                  value={trigger.threshold ?? 85}
                  aria-label={t("macros.settings.triggerImageThreshold")}
                  onValueChange={(n) =>
                    onChange({
                      ...doc,
                      trigger: {
                        ...trigger,
                        threshold: Math.max(1, Math.min(100, Math.floor(n))),
                      },
                    })
                  }
                />
              </label>
            </>
          ) : null}
          {triggerKind === "internal_event" && trigger.type === "internal_event" ? (
            <label className="caster-field">
              <span>{t("macros.settings.triggerEventName")}</span>
              <input
                type="text"
                className="caster-macro-settings-input"
                disabled={locked}
                value={trigger.name}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    trigger: { type: "internal_event", name: e.target.value },
                  })
                }
              />
            </label>
          ) : null}
          {triggerKind === "pixel" && trigger.type === "pixel" ? (
            <>
              <div className="caster-field">
                <span>{t("macros.params.position")}</span>
                <PointFields
                  x={trigger.x}
                  y={trigger.y}
                  disabled={locked}
                  onChangeXY={(x, y) =>
                    onChange({
                      ...doc,
                      trigger: {
                        ...trigger,
                        x: Math.floor(x ?? 0),
                        y: Math.floor(y ?? 0),
                      },
                    })
                  }
                />
              </div>
              <label className="caster-field">
                <span>{t("macros.settings.triggerPixelColor")}</span>
                <input
                  type="text"
                  className="caster-macro-settings-input"
                  disabled={locked}
                  value={trigger.color}
                  onChange={(e) =>
                    onChange({
                      ...doc,
                      trigger: { ...trigger, color: e.target.value },
                    })
                  }
                />
              </label>
              <label className="caster-field">
                <span>{t("macros.settings.triggerPixelTolerance")}</span>
                <WheelNumberInput
                  className="caster-macro-settings-input"
                  min={0}
                  max={255}
                  disabled={locked}
                  value={trigger.tolerance ?? 16}
                  aria-label={t("macros.settings.triggerPixelTolerance")}
                  onValueChange={(n) =>
                    onChange({
                      ...doc,
                      trigger: {
                        ...trigger,
                        tolerance: Math.max(0, Math.min(255, Math.floor(n))),
                      },
                    })
                  }
                />
              </label>
            </>
          ) : null}
        </div>
      </InspectorSection>
      ) : null}

      {showActivation ? (
      <InspectorSection
        title={t("macros.settings.execution")}
        icon={<Repeat size={15} />}
        summary={executionSummary}
        defaultOpen
      >
        <div className="caster-macro-settings-exec">
          <Segmented
            ariaLabel={t("macros.toolbar.repeatAria")}
            value={repeatMode}
            disabled={locked}
            options={[
              { value: "count", label: t("macros.settings.repeatCount") },
              {
                value: "infinite",
                label: (
                  <span className="caster-macro-settings-inf-label">
                    <Infinity size={13} aria-hidden />
                    {t("macros.settings.repeatInfinite")}
                  </span>
                ),
              },
            ]}
            onChange={(mode) => {
              if (mode === "infinite") {
                onChange({ ...doc, repeatCount: 0 });
                return;
              }
              onChange({
                ...doc,
                repeatCount: Math.max(1, lastRepeatRef.current),
              });
            }}
          />
          {repeatMode === "count" ? (
            <WheelNumberInput
              className="caster-macro-settings-input"
              min={1}
              value={doc.repeatCount}
              disabled={locked}
              aria-label={t("macros.toolbar.repeatAria")}
              onValueChange={(n) =>
                onChange({ ...doc, repeatCount: Math.max(1, n) })
              }
            />
          ) : null}
        </div>
      </InspectorSection>
      ) : null}

      {showProperties ? (
      <InspectorSection
        title={t("macros.settings.delayScale")}
        icon={<Repeat size={15} />}
        summary={`${doc.delayScale ?? 1}×`}
        defaultOpen
      >
        <div className="caster-macro-settings-exec">
          <label className="caster-field">
            <span>{t("macros.settings.delayScale")}</span>
            <Select
              className="caster-select"
              value={String(doc.delayScale ?? 1)}
              disabled={locked}
              ariaLabel={t("macros.settings.delayScale")}
              options={[
                { value: "0.25", label: "0.25×" },
                { value: "0.5", label: "0.5×" },
                { value: "1", label: "1×" },
                { value: "2", label: "2×" },
                { value: "4", label: "4×" },
              ]}
              onChange={(v) =>
                onChange({ ...doc, delayScale: Number(v) || 1 })
              }
            />
          </label>
          <label className="caster-field" style={{ marginTop: 10 }}>
            <span>{t("macros.settings.onError")}</span>
            <Select
              className="caster-select"
              value={doc.onError ?? "stop"}
              disabled={locked}
              ariaLabel={t("macros.settings.onError")}
              options={[
                { value: "stop", label: t("macros.settings.onErrorStop") },
                {
                  value: "continue",
                  label: t("macros.settings.onErrorContinue"),
                },
                { value: "retry", label: t("macros.settings.onErrorRetry") },
                {
                  value: "retryDelay",
                  label: t("macros.settings.onErrorRetryDelay"),
                },
                { value: "goto", label: t("macros.settings.onErrorGoto") },
              ]}
              onChange={(v) =>
                onChange({
                  ...doc,
                  onError:
                    v === "continue" ||
                    v === "retry" ||
                    v === "retryDelay" ||
                    v === "goto"
                      ? v
                      : "stop",
                })
              }
            />
          </label>
          {(doc.onError ?? "stop") === "retryDelay" ? (
            <label className="caster-field" style={{ marginTop: 10 }}>
              <span>{t("macros.settings.retryDelayMs")}</span>
              <input
                className="caster-input"
                type="number"
                min={0}
                disabled={locked}
                value={doc.retryDelayMs ?? 250}
                aria-label={t("macros.settings.retryDelayMs")}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    retryDelayMs: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            </label>
          ) : null}
          {(doc.onError ?? "stop") === "goto" ? (
            <label className="caster-field" style={{ marginTop: 10 }}>
              <span>{t("macros.settings.onErrorGotoLabel")}</span>
              <input
                className="caster-input"
                disabled={locked}
                value={doc.onErrorGoto ?? ""}
                aria-label={t("macros.settings.onErrorGotoLabel")}
                onChange={(e) =>
                  onChange({ ...doc, onErrorGoto: e.target.value })
                }
              />
            </label>
          ) : null}
          {(doc.onError ?? "stop") === "retry" ||
          (doc.onError ?? "stop") === "retryDelay" ? (
            <label className="caster-field" style={{ marginTop: 10 }}>
              <span>{t("macros.settings.maxRetries")}</span>
              <input
                className="caster-input"
                type="number"
                min={0}
                disabled={locked}
                value={doc.maxRetries ?? 3}
                aria-label={t("macros.settings.maxRetries")}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    maxRetries: Math.max(0, Number(e.target.value) || 0),
                  })
                }
              />
            </label>
          ) : null}
          {doc.repeatCount === 0 ? (
            <label className="caster-field" style={{ marginTop: 10 }}>
              <span>{t("macros.settings.maxRepeatIterations")}</span>
              <input
                className="caster-input"
                type="number"
                min={0}
                disabled={locked}
                value={doc.maxRepeatIterations ?? 10000}
                aria-label={t("macros.settings.maxRepeatIterations")}
                onChange={(e) =>
                  onChange({
                    ...doc,
                    maxRepeatIterations: Math.max(
                      0,
                      Number(e.target.value) || 0,
                    ),
                  })
                }
              />
            </label>
          ) : null}
        </div>
      </InspectorSection>
      ) : null}

      {showScope ? (
      <>
      <InspectorSection
        title={t("macros.settings.process")}
        icon={<Settings2 size={15} />}
        summary={processSummary}
        defaultOpen={processFilterMode !== "off"}
      >
        <div className="caster-macro-settings-process">
          <ProcessFilterPanel
            key="process-filter-text-modes"
            embedded
            filter={processFilter}
            mode={processFilterMode}
            onModeChange={onProcessFilterModeChange}
            localFilter={localProcessFilter}
            onLocalFilterChange={onLocalProcessFilterChange}
            disabled={locked}
            onOpenSettings={onOpenProcessSettings}
            onGlobalFilterChange={onGlobalProcessFilterChange}
            presets={processFilterPresets}
            onPresetsChange={onProcessFilterPresetsChange}
          />
        </div>
      </InspectorSection>

      <InspectorSection
        title={t("macros.permissions.label")}
        icon={<Shield size={15} />}
        summary={permsSummary}
        defaultOpen={permsOn > 0}
      >
        <div className="caster-macro-settings-perms">
          <label className="caster-macro-settings-perm-row">
            <span className="caster-macro-settings-perm-text">
              <span className="caster-macro-settings-perm-label">
                {t("macros.permissions.network")}
              </span>
            </span>
            <Switch
              checked={!!doc.allowNetwork}
              disabled={locked}
              aria-label={t("macros.permissions.network")}
              onChange={(checked) =>
                onChange({
                  ...doc,
                  schemaVersion: Math.max(doc.schemaVersion, 9),
                  allowNetwork: checked,
                })
              }
            />
          </label>
          <label className="caster-macro-settings-perm-row">
            <span className="caster-macro-settings-perm-text">
              <span className="caster-macro-settings-perm-label">
                {t("macros.permissions.process")}
              </span>
            </span>
            <Switch
              checked={!!doc.allowProcess}
              disabled={locked}
              aria-label={t("macros.permissions.process")}
              onChange={(checked) =>
                onChange({
                  ...doc,
                  schemaVersion: Math.max(doc.schemaVersion, 9),
                  allowProcess: checked,
                })
              }
            />
          </label>
        </div>
      </InspectorSection>
      </>
      ) : null}
    </div>
  );
}
