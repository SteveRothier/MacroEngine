import { useEffect, useRef, useState } from "react";
import { Link2, ShieldOff } from "lucide-react";
import { useT, type TFunction } from "../i18n";
import {
  ProcessFilterEditor,
  ProcessFilterPresetsMenu,
} from "./ProcessFilterEditor";
import {
  DEFAULT_PROCESS_FILTER,
  displayExeName,
  type ProcessFilter,
  type ProcessFilterPreset,
  type ProcessFilterScopeMode,
} from "./types";
import { withLocalEnabled } from "./useProcessExePicker";

export type ProcessFilterPanelProps = {
  filter: ProcessFilter;
  mode: ProcessFilterScopeMode;
  onModeChange: (mode: ProcessFilterScopeMode) => void;
  localFilter: ProcessFilter;
  onLocalFilterChange: (filter: ProcessFilter) => void;
  disabled?: boolean;
  onOpenSettings?: () => void;
  onGlobalFilterChange?: (filter: ProcessFilter) => void;
  presets?: ProcessFilterPreset[];
  onPresetsChange?: (presets: ProcessFilterPreset[]) => void;
  /** Flattened chrome for embedding in inspector settings. */
  embedded?: boolean;
};

const MODE_ORDER: ProcessFilterScopeMode[] = ["off", "inherit", "local"];

function filterSummary(filter: ProcessFilter, t: TFunction): string {
  if (!filter.enabled) return t("common.process.allProcesses");
  const names = filter.names.filter((n) => n.trim().length > 0);
  if (names.length === 0) {
    return filter.mode === "allow"
      ? t("common.process.noneAllowed")
      : t("common.process.allAllowed");
  }
  const list = names.slice(0, 3).map(displayExeName).join(", ");
  const extra = names.length > 3 ? ` +${names.length - 3}` : "";
  return filter.mode === "allow"
    ? t("common.process.allowList", { list: `${list}${extra}` })
    : t("common.process.denyList", { list: `${list}${extra}` });
}

function modeLabel(
  value: ProcessFilterScopeMode,
  embedded: boolean,
  t: TFunction,
): string {
  if (value === "off") {
    return embedded
      ? t("common.process.modeOffShort")
      : t("common.process.modeOff");
  }
  if (value === "inherit") {
    return embedded
      ? t("common.process.modeInheritShort")
      : t("common.process.modeInherit");
  }
  return embedded
    ? t("common.process.modeLocalShort")
    : t("common.process.modeLocal");
}

export function ProcessFilterPanel({
  filter,
  mode,
  onModeChange,
  localFilter,
  onLocalFilterChange,
  disabled,
  onOpenSettings,
  onGlobalFilterChange,
  presets,
  onPresetsChange,
  embedded = false,
}: ProcessFilterPanelProps) {
  const t = useT();
  const [editGlobal, setEditGlobal] = useState(false);
  const onLocalFilterChangeRef = useRef(onLocalFilterChange);
  onLocalFilterChangeRef.current = onLocalFilterChange;

  useEffect(() => {
    if (mode !== "inherit") setEditGlobal(false);
  }, [mode]);

  useEffect(() => {
    if (mode !== "local" || localFilter.enabled) return;
    onLocalFilterChangeRef.current(withLocalEnabled(localFilter));
  }, [mode, localFilter]);

  const effective =
    mode === "off"
      ? DEFAULT_PROCESS_FILTER
      : mode === "local"
        ? localFilter
        : filter;
  const summary =
    mode === "off"
      ? t("common.process.offSummary")
      : filterSummary(effective, t);

  const presetTarget = mode === "local" ? localFilter : filter;
  const onPresetApply =
    mode === "local"
      ? (next: ProcessFilter) => onLocalFilterChange(withLocalEnabled(next))
      : onGlobalFilterChange;

  const copyToGlobal =
    mode === "local" && onGlobalFilterChange
      ? () =>
          onGlobalFilterChange({
            ...localFilter,
            enabled: true,
            names: [...localFilter.names],
          })
      : undefined;
  const importFromGlobal =
    mode === "local" && onGlobalFilterChange
      ? () => onLocalFilterChange(withLocalEnabled({ ...filter }))
      : undefined;

  const showPresets =
    Boolean(onPresetsChange && onPresetApply) &&
    (mode === "local" || Boolean(onGlobalFilterChange));

  const showLocalEditor = mode === "local";
  const showGlobalEditor =
    mode === "inherit" && editGlobal && Boolean(onGlobalFilterChange);
  const showIdle = !showLocalEditor && !showGlobalEditor;

  return (
    <div
      className={[
        "caster-process-filter-panel",
        embedded ? "is-embedded" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <header className="caster-process-filter-panel-head">
        {!embedded ? (
          <div className="caster-process-filter-panel-title-row">
            <h3 className="caster-process-filter-panel-title">
              {t("common.process.panelTitle")}
            </h3>
            {showPresets && onPresetsChange && onPresetApply ? (
              <ProcessFilterPresetsMenu
                filter={presetTarget}
                onApply={onPresetApply}
                disabled={disabled}
                presets={presets}
                onPresetsChange={onPresetsChange}
                onCopyToGlobal={copyToGlobal}
                onImportFromGlobal={importFromGlobal}
              />
            ) : null}
          </div>
        ) : null}
        <div className="caster-process-filter-scope">
          <div
            className={[
              embedded
                ? "ui-segmented caster-process-filter-modes"
                : "caster-segmented caster-segmented--wide caster-process-filter-modes",
            ].join(" ")}
            role="group"
            aria-label={t("common.process.modeAria")}
            data-labels="text"
          >
            {MODE_ORDER.map((value) => {
              const label = modeLabel(value, embedded, t);
              return (
                <button
                  key={value}
                  type="button"
                  className={[
                    embedded ? "ui-segment" : "caster-segmented-btn",
                    mode === value ? "active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={disabled}
                  aria-pressed={mode === value}
                  onClick={() => onModeChange(value)}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {embedded && showPresets && onPresetsChange && onPresetApply ? (
            <ProcessFilterPresetsMenu
              filter={presetTarget}
              onApply={onPresetApply}
              disabled={disabled}
              presets={presets}
              onPresetsChange={onPresetsChange}
              onCopyToGlobal={copyToGlobal}
              onImportFromGlobal={importFromGlobal}
            />
          ) : null}
        </div>
      </header>

      <div
        className={[
          "caster-process-filter-workspace",
          showIdle ? `is-${mode}` : "is-editing",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {showLocalEditor ? (
          <div className="caster-process-filter-workspace-body">
            <ProcessFilterEditor
              filter={localFilter}
              onChange={onLocalFilterChange}
              disabled={disabled}
              forceEnabled
              presets={presets}
              onPresetsChange={onPresetsChange}
              showPresetsMenu={!embedded && Boolean(onPresetsChange)}
              onCopyToGlobal={copyToGlobal}
              onImportFromGlobal={importFromGlobal}
            />
          </div>
        ) : null}

        {showGlobalEditor && onGlobalFilterChange ? (
          <div className="caster-process-filter-workspace-body">
            <div className="caster-process-filter-workspace-toolbar">
              <button
                type="button"
                className="caster-btn caster-btn-ghost caster-btn-sm"
                disabled={disabled}
                onClick={() => setEditGlobal(false)}
              >
                {embedded
                  ? t("common.process.hideGlobalShort")
                  : t("common.process.hideGlobal")}
              </button>
            </div>
            <ProcessFilterEditor
              filter={filter}
              onChange={onGlobalFilterChange}
              disabled={disabled}
              showEnabledToggle
              presets={presets}
              onPresetsChange={onPresetsChange}
              showPresetsMenu={!embedded && Boolean(onPresetsChange)}
            />
          </div>
        ) : null}

        {showIdle ? (
          <div className="caster-process-filter-idle">
            <div
              className={[
                "caster-process-filter-idle-badge",
                mode === "off" ? "is-off" : "is-inherit",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-hidden
            >
              {mode === "off" ? <ShieldOff size={22} /> : <Link2 size={22} />}
            </div>
            <p className="caster-process-filter-idle-kicker">
              {mode === "off"
                ? t("common.process.modeOff")
                : t("common.process.modeInherit")}
            </p>
            <p className="caster-process-filter-idle-summary">{summary}</p>
            <p className="caster-process-filter-idle-hint">
              {mode === "off"
                ? t("common.process.offHint")
                : t("common.process.inheritHint")}
            </p>
            {mode === "inherit" ? (
              <div className="caster-process-filter-idle-actions">
                {onGlobalFilterChange ? (
                  <button
                    type="button"
                    className="caster-btn caster-btn-ghost caster-btn-sm"
                    disabled={disabled}
                    onClick={() => setEditGlobal(true)}
                  >
                    {embedded
                      ? t("common.process.editGlobalShort")
                      : t("common.process.editGlobal")}
                  </button>
                ) : null}
                {onOpenSettings ? (
                  <button
                    type="button"
                    className="caster-btn caster-btn-ghost caster-btn-sm"
                    onClick={onOpenSettings}
                  >
                    {embedded
                      ? t("common.process.openSecurityShort")
                      : t("common.process.openSecurity")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
