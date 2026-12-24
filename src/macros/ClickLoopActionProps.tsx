/**
 * Disclosure forms for click.loop / point / zone / pixelGate.
 * Target/zone overlays are driven from here (not ClickerStudio).
 */
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Copy, Crosshair, Maximize2, SlidersHorizontal, Trash2 } from "lucide-react";
import { Segmented, Switch } from "../ui";
import { InspectorSection, Select } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { PointFields } from "./PointFields";
import { InlineActionForm, InlineField } from "./InlineActionForm";
import { useT } from "../i18n";
import type {
  ClickKind,
  ClickMode,
  ClickTarget,
  ClickZoneOrder,
  DutyMode,
  InputKind,
  LimitMode,
  MouseButton,
  RateUnit,
  TimingMode,
  ZoneAction,
  ZoneKind,
} from "../clicker/clickerTypes";
import {
  FALLBACK_SCREEN_GEOM,
  type ScreenGeomDto,
} from "../clicker/clickerTypes";
import {
  pushTargetOverlayState,
  setTargetOverlayVisible,
} from "../clicker/targetOverlay";
import {
  pushZoneOverlayState,
  setZoneOverlayVisible,
} from "../clicker/zoneOverlay";
import type {
  ClickLoopAction,
  ClickPixelGateAction,
  ClickPointAction,
  ClickZoneAction,
} from "./clickLoop";
import { cancelScreenPick, pickScreenPointDetailed } from "../pick";
import type { PixelPickPreview } from "../pick";
import { PixelPickBanner } from "../ui/PixelPickBanner";

type FooterProps = {
  disabled?: boolean;
  onDuplicate?: () => void;
  onDelete?: () => void;
};

function DisclosureFooter({ disabled, onDuplicate, onDelete }: FooterProps) {
  const t = useT();
  if (!onDuplicate && !onDelete) return null;
  return (
    <div className="inline-click-footer inline-click-footer--actions-only">
      <div className="inline-click-footer-actions">
        {onDuplicate ? (
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            disabled={disabled}
            onClick={onDuplicate}
            aria-label={t("macros.menu.ctx.duplicate")}
            title={t("macros.menu.ctx.duplicate")}
          >
            <Copy size={13} aria-hidden />
          </button>
        ) : null}
        {onDelete ? (
          <button
            type="button"
            className="caster-btn caster-btn-ghost inline-click-footer-danger"
            disabled={disabled}
            onClick={onDelete}
            aria-label={t("macros.menu.list.deleteTitle")}
            title={t("macros.menu.list.deleteTitle")}
          >
            <Trash2 size={13} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function patchConfig(
  action: ClickLoopAction,
  patch: Partial<ClickLoopAction["config"]>,
): ClickLoopAction {
  return { ...action, config: { ...action.config, ...patch } };
}

function targetMode(t: ClickTarget): "cursor" | "fixed" | "circle" {
  if (t.type === "fixed") return "fixed";
  if (t.type === "circle") return "circle";
  return "cursor";
}

async function loadGeom(): Promise<ScreenGeomDto> {
  try {
    return await invoke<ScreenGeomDto>("get_screen_geom");
  } catch {
    return FALLBACK_SCREEN_GEOM;
  }
}

/** Keep target/zone overlays in sync while a click.* disclosure is open. */
export function useClickLoopOverlays(
  action:
    | ClickLoopAction
    | ClickPointAction
    | ClickZoneAction
    | ClickPixelGateAction
    | null,
) {
  useEffect(() => {
    if (!action) {
      void setTargetOverlayVisible(false);
      void setZoneOverlayVisible(false);
      return;
    }
    const current = action;

    let cancelled = false;

    async function sync() {
      const geom = await loadGeom();
      if (cancelled) return;

      if (current.type === "click.loop") {
        const cfg = current.config;
        const pts = current.actions
          .filter((a): a is ClickPointAction => a.type === "click.point")
          .map((p) => ({
            x: p.x,
            y: p.y,
            clicks: p.clicks ?? 1,
            radius: p.radius ?? 0,
            pauseAfterMs: p.pauseAfterMs ?? 0,
          }));
        const zones = current.actions
          .filter((a): a is ClickZoneAction => a.type === "click.zone")
          .map((z) => z.zone);

        const mode =
          pts.length > 0
            ? "sequence"
            : cfg.target.type === "fixed" || cfg.target.type === "circle"
              ? "fixed"
              : "cursor";

        if (mode === "cursor") {
          await setTargetOverlayVisible(false);
        } else {
          await setTargetOverlayVisible(true);
          if (!cancelled) {
            const fixed =
              mode === "fixed" && cfg.target.type !== "currentCursor"
                ? { x: cfg.target.x, y: cfg.target.y }
                : null;
            await pushTargetOverlayState({
              geom,
              mode,
              fixed,
              points: pts,
            });
          }
        }

        if (zones.length > 0) {
          await setZoneOverlayVisible(true);
          if (!cancelled) {
            await pushZoneOverlayState(geom, zones);
          }
        } else {
          await setZoneOverlayVisible(false);
        }
        return;
      }

      if (current.type === "click.point") {
        await setTargetOverlayVisible(true);
        if (!cancelled) {
          await pushTargetOverlayState({
            geom,
            mode: "fixed",
            fixed: { x: current.x, y: current.y },
            points: [],
          });
        }
        await setZoneOverlayVisible(false);
        return;
      }

      if (current.type === "click.zone") {
        await setZoneOverlayVisible(true);
        if (!cancelled) {
          await pushZoneOverlayState(geom, [current.zone]);
        }
        await setTargetOverlayVisible(false);
        return;
      }

      if (current.type === "click.pixelGate") {
        await setTargetOverlayVisible(true);
        if (!cancelled) {
          await pushTargetOverlayState({
            geom,
            mode: "fixed",
            fixed: { x: current.x, y: current.y },
            points: [],
          });
        }
        await setZoneOverlayVisible(false);
      }
    }

    void sync();
    return () => {
      cancelled = true;
      void setTargetOverlayVisible(false);
      void setZoneOverlayVisible(false);
    };
  }, [action]);
}

type CommonProps = FooterProps & { disabled?: boolean };

export function ClickLoopProps({
  action,
  disabled,
  onChange,
  ...footer
}: CommonProps & {
  action: ClickLoopAction;
  onChange: (a: ClickLoopAction) => void;
}) {
  const t = useT();
  useClickLoopOverlays(action);
  const c = action.config;
  const mode = targetMode(c.target);

  return (
    <InlineActionForm
      footer={<DisclosureFooter disabled={disabled} {...footer} />}
    >
      <InspectorSection
        title={t("macros.detailCard.general")}
        icon={<Crosshair size={14} />}
      >
        <div className="inline-click-row">
          <Segmented
            ariaLabel={t("clicker.entry.inputKind")}
            value={c.inputKind}
            disabled={disabled}
            options={[
              { value: "mouse", label: t("clicker.segments.mouse") },
              { value: "keyboard", label: t("clicker.segments.keyboard") },
            ]}
            onChange={(v) =>
              onChange(patchConfig(action, { inputKind: v as InputKind }))
            }
          />
          <Segmented
            ariaLabel={t("clicker.entry.hotkeyMode")}
            value={c.mode}
            disabled={disabled}
            options={[
              { value: "toggle", label: t("clicker.segments.toggle") },
              { value: "hold", label: t("clicker.segments.hold") },
            ]}
            onChange={(v) =>
              onChange(patchConfig(action, { mode: v as ClickMode }))
            }
          />
        </div>

        {c.inputKind === "mouse" ? (
          <div className="inline-click-row">
            <Segmented
              ariaLabel={t("clicker.entry.button")}
              value={c.button}
              disabled={disabled}
              options={[
                { value: "left", label: t("clicker.segments.left") },
                { value: "right", label: t("clicker.segments.right") },
                { value: "middle", label: t("clicker.segments.middle") },
              ]}
              onChange={(v) =>
                onChange(patchConfig(action, { button: v as MouseButton }))
              }
            />
            <Segmented
              ariaLabel={t("clicker.entry.clickKind")}
              value={c.clickKind}
              disabled={disabled}
              options={[
                { value: "single", label: t("clicker.segments.single") },
                { value: "double", label: t("clicker.segments.double") },
              ]}
              onChange={(v) =>
                onChange(patchConfig(action, { clickKind: v as ClickKind }))
              }
            />
          </div>
        ) : (
          <div className="inline-click-row">
            <InlineField label={t("clicker.entry.key")}>
              <input
                type="text"
                disabled={disabled}
                value={c.key}
                onChange={(e) =>
                  onChange(patchConfig(action, { key: e.target.value }))
                }
              />
            </InlineField>
            <label className="inline-click-opt">
              <span>{t("clicker.entry.keyShift")}</span>
              <Switch
                checked={c.keyShift}
                disabled={disabled}
                onChange={(checked) =>
                  onChange(patchConfig(action, { keyShift: checked }))
                }
              />
            </label>
          </div>
        )}
      </InspectorSection>

      <InspectorSection
        title={t("macros.detailCard.repetition")}
        icon={<SlidersHorizontal size={14} />}
      >
        <div className="inline-click-row">
          <Segmented
            ariaLabel={t("clicker.entry.timingMode")}
            value={c.timingMode}
            disabled={disabled}
            options={[
              { value: "rate", label: t("clicker.segments.rate") },
              { value: "interval", label: t("clicker.segments.interval") },
            ]}
            onChange={(v) =>
              onChange(patchConfig(action, { timingMode: v as TimingMode }))
            }
          />
        </div>
        {c.timingMode === "rate" ? (
          <div className="inline-click-row">
            <InlineField label={t("clicker.entry.cadence")}>
              <WheelNumberInput
                disabled={disabled}
                min={0.1}
                max={500}
                step={0.1}
                value={c.cps}
                onValueChange={(n) =>
                  onChange(patchConfig(action, { cps: Math.max(0.1, n) }))
                }
              />
            </InlineField>
            <Select
              disabled={disabled}
              value={c.rateUnit}
              ariaLabel={t("clicker.entry.unit")}
              options={[
                { value: "perSecond", label: t("clicker.segments.perSecondShort") },
                { value: "perMinute", label: t("clicker.segments.perMinuteShort") },
                { value: "perHour", label: t("clicker.segments.perHourShort") },
                { value: "perDay", label: t("clicker.segments.perDayShort") },
              ]}
              onChange={(v) =>
                onChange(patchConfig(action, { rateUnit: v as RateUnit }))
              }
            />
          </div>
        ) : (
          <div className="inline-click-row">
            <InlineField label={t("clicker.entry.interval")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={c.intervalMs}
                onValueChange={(n) =>
                  onChange(
                    patchConfig(action, {
                      intervalMs: Math.max(1, Math.floor(n)),
                    }),
                  )
                }
              />
            </InlineField>
          </div>
        )}
        <div className="inline-click-row">
          <label className="inline-click-opt">
            <span>{t("clicker.entry.randomTiming")}</span>
            <Switch
              checked={c.randomEnabled}
              disabled={disabled}
              onChange={(checked) =>
                onChange(patchConfig(action, { randomEnabled: checked }))
              }
            />
          </label>
          {c.randomEnabled ? (
            <InlineField label={t("clicker.entry.percent")}>
              <WheelNumberInput
                disabled={disabled}
                min={0}
                max={100}
                value={c.randomPct}
                onValueChange={(n) =>
                  onChange(
                    patchConfig(action, {
                      randomPct: Math.max(0, Math.min(100, n)),
                    }),
                  )
                }
              />
            </InlineField>
          ) : null}
        </div>
        <details className="inline-click-advanced click-loop-advanced-park">
          <summary className="inline-click-advanced-summary">
            <SlidersHorizontal size={13} aria-hidden />
            {t("clicker.entry.advancedTiming")}
          </summary>
          <div className="inline-click-row">
            <InlineField label={t("clicker.entry.cpsMin")}>
              <WheelNumberInput
                disabled={disabled}
                min={0}
                value={c.cpsMin}
                onValueChange={(n) =>
                  onChange(patchConfig(action, { cpsMin: Math.max(0, n) }))
                }
              />
            </InlineField>
            <InlineField label={t("clicker.entry.cpsMax")}>
              <WheelNumberInput
                disabled={disabled}
                min={0}
                value={c.cpsMax}
                onValueChange={(n) =>
                  onChange(patchConfig(action, { cpsMax: Math.max(0, n) }))
                }
              />
            </InlineField>
          </div>
          <div className="inline-click-row">
            <Select
              disabled={disabled}
              value={c.dutyMode}
              ariaLabel={t("clicker.entry.dutyMode")}
              options={[
                { value: "pulse", label: t("clicker.segments.pulse") },
                { value: "holdPct", label: t("clicker.segments.holdPct") },
                { value: "holdMs", label: t("clicker.segments.holdMs") },
              ]}
              onChange={(v) =>
                onChange(patchConfig(action, { dutyMode: v as DutyMode }))
              }
            />
            {c.dutyMode === "holdPct" ? (
              <InlineField label={t("clicker.entry.duty")}>
                <WheelNumberInput
                  disabled={disabled}
                  min={1}
                  max={99}
                  value={c.dutyCycle}
                  onValueChange={(n) =>
                    onChange(
                      patchConfig(action, {
                        dutyCycle: Math.max(1, Math.min(99, n)),
                      }),
                    )
                  }
                />
              </InlineField>
            ) : null}
            {c.dutyMode === "holdMs" ? (
              <InlineField label={t("clicker.entry.holdDuration")}>
                <WheelNumberInput
                  disabled={disabled}
                  min={1}
                  value={c.holdDurationMs}
                  onValueChange={(n) =>
                    onChange(
                      patchConfig(action, {
                        holdDurationMs: Math.max(1, Math.floor(n)),
                      }),
                    )
                  }
                />
              </InlineField>
            ) : null}
          </div>
          <div className="inline-click-row">
            <InlineField label={t("clicker.entry.burstCount")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={c.burstCount}
                onValueChange={(n) =>
                  onChange(
                    patchConfig(action, {
                      burstCount: Math.max(1, Math.floor(n)),
                    }),
                  )
                }
              />
            </InlineField>
            <InlineField label={t("clicker.entry.burstPause")}>
              <WheelNumberInput
                disabled={disabled}
                min={0}
                value={c.burstPauseMs}
                onValueChange={(n) =>
                  onChange(
                    patchConfig(action, {
                      burstPauseMs: Math.max(0, Math.floor(n)),
                    }),
                  )
                }
              />
            </InlineField>
          </div>
        </details>
      </InspectorSection>

      <InspectorSection
        title={t("clicker.tabs.target")}
        icon={<Crosshair size={14} />}
      >
        <div className="inline-click-row">
          <Segmented
            ariaLabel={t("clicker.target.modeAria")}
            value={mode}
            disabled={disabled}
            options={[
              { value: "cursor", label: t("clicker.segments.cursor") },
              { value: "fixed", label: t("clicker.segments.fixed") },
              { value: "circle", label: t("clicker.segments.random") },
            ]}
            onChange={(v) => {
              let target: ClickTarget;
              if (v === "fixed") {
                const prev = c.target;
                target = {
                  type: "fixed",
                  x:
                    prev.type === "fixed" || prev.type === "circle"
                      ? prev.x
                      : 0,
                  y:
                    prev.type === "fixed" || prev.type === "circle"
                      ? prev.y
                      : 0,
                };
              } else if (v === "circle") {
                const prev = c.target;
                target = {
                  type: "circle",
                  x:
                    prev.type === "fixed" || prev.type === "circle"
                      ? prev.x
                      : 0,
                  y:
                    prev.type === "fixed" || prev.type === "circle"
                      ? prev.y
                      : 0,
                  radius: prev.type === "circle" ? prev.radius : 40,
                  count: prev.type === "circle" ? prev.count : 8,
                };
              } else {
                target = { type: "currentCursor" };
              }
              onChange(patchConfig(action, { target }));
            }}
          />
        </div>
        {mode === "fixed" || mode === "circle" ? (
          <div className="inline-click-row">
            <PointFields
              x={c.target.type !== "currentCursor" ? c.target.x : 0}
              y={c.target.type !== "currentCursor" ? c.target.y : 0}
              disabled={disabled}
              captureLabel
              hideModeToggle
              onChangeXY={(nx, ny) => {
                if (c.target.type === "fixed") {
                  onChange(
                    patchConfig(action, {
                      target: { type: "fixed", x: nx ?? 0, y: ny ?? 0 },
                    }),
                  );
                } else if (c.target.type === "circle") {
                  onChange(
                    patchConfig(action, {
                      target: {
                        ...c.target,
                        x: nx ?? 0,
                        y: ny ?? 0,
                      },
                    }),
                  );
                }
              }}
            />
          </div>
        ) : null}
        {mode === "circle" && c.target.type === "circle" ? (
          <div className="inline-click-row">
            <InlineField label={t("clicker.target.randomRadius")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={c.target.radius}
                onValueChange={(n) => {
                  if (c.target.type !== "circle") return;
                  onChange(
                    patchConfig(action, {
                      target: {
                        type: "circle",
                        x: c.target.x,
                        y: c.target.y,
                        count: c.target.count,
                        radius: Math.max(1, Math.floor(n)),
                      },
                    }),
                  );
                }}
              />
            </InlineField>
            <InlineField label={t("clicker.target.clicksOnPoint")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={c.target.count}
                onValueChange={(n) => {
                  if (c.target.type !== "circle") return;
                  onChange(
                    patchConfig(action, {
                      target: {
                        type: "circle",
                        x: c.target.x,
                        y: c.target.y,
                        radius: c.target.radius,
                        count: Math.max(1, Math.floor(n)),
                      },
                    }),
                  );
                }}
              />
            </InlineField>
          </div>
        ) : null}
        <div className="inline-click-row">
          <Select
            disabled={disabled}
            value={c.clickZoneOrder}
            ariaLabel={t("clicker.entry.clickZoneOrder")}
            options={[
              {
                value: "random",
                label: t("clicker.segments.random"),
              },
              {
                value: "sequence",
                label: t("clicker.segments.sequence"),
              },
            ]}
            onChange={(v) =>
              onChange(
                patchConfig(action, {
                  clickZoneOrder: v as ClickZoneOrder,
                }),
              )
            }
          />
          <label className="inline-click-opt">
            <span>{t("clicker.target.stopWhenComplete")}</span>
            <Switch
              checked={c.stopWhenComplete}
              disabled={disabled}
              onChange={(checked) =>
                onChange(patchConfig(action, { stopWhenComplete: checked }))
              }
            />
          </label>
        </div>
      </InspectorSection>

      <InspectorSection
        title={t("clicker.tabs.limits")}
        icon={<Maximize2 size={14} />}
      >
        <div className="inline-click-row">
          <label className="inline-click-opt">
            <span>{t("clicker.limits.enabled")}</span>
            <Switch
              checked={c.limitsEnabled}
              disabled={disabled}
              onChange={(checked) =>
                onChange(patchConfig(action, { limitsEnabled: checked }))
              }
            />
          </label>
          {c.limitsEnabled ? (
            <Select
              disabled={disabled}
              value={c.limitMode}
              ariaLabel={t("clicker.limits.modeAria")}
              options={[
                { value: "clicks", label: t("clicker.segments.clicks") },
                { value: "time", label: t("clicker.segments.time") },
                { value: "both", label: t("clicker.segments.both") },
              ]}
              onChange={(v) =>
                onChange(patchConfig(action, { limitMode: v as LimitMode }))
              }
            />
          ) : null}
        </div>
        {c.limitsEnabled &&
        (c.limitMode === "clicks" || c.limitMode === "both") ? (
          <div className="inline-click-row">
            <InlineField label={t("clicker.limits.maxClicks")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={c.maxClicks ?? 100}
                onValueChange={(n) =>
                  onChange(
                    patchConfig(action, {
                      maxClicks: Math.max(1, Math.floor(n)),
                    }),
                  )
                }
              />
            </InlineField>
          </div>
        ) : null}
        {c.limitsEnabled &&
        (c.limitMode === "time" || c.limitMode === "both") ? (
          <div className="inline-click-row">
            <InlineField label={t("clicker.limits.durationSec")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={Math.round((c.maxDurationMs ?? 60000) / 1000)}
                onValueChange={(n) =>
                  onChange(
                    patchConfig(action, {
                      maxDurationMs: Math.max(1, Math.floor(n)) * 1000,
                    }),
                  )
                }
              />
            </InlineField>
          </div>
        ) : null}
      </InspectorSection>
    </InlineActionForm>
  );
}

export function ClickPointProps({
  action,
  disabled,
  onChange,
  ...footer
}: CommonProps & {
  action: ClickPointAction;
  onChange: (a: ClickPointAction) => void;
}) {
  const t = useT();
  useClickLoopOverlays(action);

  return (
    <InlineActionForm
      footer={<DisclosureFooter disabled={disabled} {...footer} />}
    >
      <div className="inline-click-row">
        <PointFields
          x={action.x}
          y={action.y}
          disabled={disabled}
          captureLabel
          hideModeToggle
          onChangeXY={(nx, ny) =>
            onChange({ ...action, x: nx ?? 0, y: ny ?? 0 })
          }
        />
      </div>
      <div className="inline-click-row">
        <InlineField label={t("clicker.target.clicksOnPoint")}>
          <WheelNumberInput
            disabled={disabled}
            min={1}
            value={action.clicks ?? 1}
            onValueChange={(n) =>
              onChange({ ...action, clicks: Math.max(1, Math.floor(n)) })
            }
          />
        </InlineField>
        <InlineField label={t("clicker.target.randomRadius")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.radius ?? 0}
            onValueChange={(n) =>
              onChange({ ...action, radius: Math.max(0, Math.floor(n)) })
            }
          />
        </InlineField>
        <InlineField label={t("clicker.target.pauseAfterMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.pauseAfterMs ?? 0}
            onValueChange={(n) =>
              onChange({
                ...action,
                pauseAfterMs: Math.max(0, Math.floor(n)),
              })
            }
          />
        </InlineField>
      </div>
    </InlineActionForm>
  );
}

export function ClickZoneProps({
  action,
  disabled,
  onChange,
  ...footer
}: CommonProps & {
  action: ClickZoneAction;
  onChange: (a: ClickZoneAction) => void;
}) {
  const t = useT();
  useClickLoopOverlays(action);
  const z = action.zone;

  if (z.type !== "custom" && z.type !== "rect") {
    return (
      <InlineActionForm
        footer={<DisclosureFooter disabled={disabled} {...footer} />}
      >
        <p className="act-params-summary">
          {z.type === "corner"
            ? t(`clicker.zones.corner.${z.corner}`)
            : t(`clicker.zones.edge.${z.edge}`)}
        </p>
      </InlineActionForm>
    );
  }

  const rect = z;

  return (
    <InlineActionForm
      footer={<DisclosureFooter disabled={disabled} {...footer} />}
    >
      <div className="inline-click-row">
        <InlineField label="X">
          <WheelNumberInput
            disabled={disabled}
            value={rect.x}
            onValueChange={(n) =>
              onChange({ ...action, zone: { ...rect, x: Math.floor(n) } })
            }
          />
        </InlineField>
        <InlineField label="Y">
          <WheelNumberInput
            disabled={disabled}
            value={rect.y}
            onValueChange={(n) =>
              onChange({ ...action, zone: { ...rect, y: Math.floor(n) } })
            }
          />
        </InlineField>
        <InlineField label="W">
          <WheelNumberInput
            disabled={disabled}
            min={1}
            value={rect.width}
            onValueChange={(n) =>
              onChange({
                ...action,
                zone: { ...rect, width: Math.max(1, Math.floor(n)) },
              })
            }
          />
        </InlineField>
        <InlineField label="H">
          <WheelNumberInput
            disabled={disabled}
            min={1}
            value={rect.height}
            onValueChange={(n) =>
              onChange({
                ...action,
                zone: { ...rect, height: Math.max(1, Math.floor(n)) },
              })
            }
          />
        </InlineField>
      </div>
      {rect.type === "custom" ? (
        <div className="inline-click-row">
          <Select
            disabled={disabled}
            value={rect.action ?? "stop"}
            ariaLabel={t("clicker.zones.action")}
            options={[
              { value: "stop", label: t("clicker.zones.actionLabel.stop") },
              { value: "pause", label: t("clicker.zones.actionLabel.pause") },
              { value: "start", label: t("clicker.zones.actionLabel.start") },
            ]}
            onChange={(v) =>
              onChange({
                ...action,
                zone: { ...rect, action: v as ZoneAction },
              })
            }
          />
          <Select
            disabled={disabled}
            value={rect.kind ?? "safety"}
            ariaLabel={t("clicker.zones.kind")}
            options={[
              { value: "safety", label: t("clicker.zones.kindLabel.safety") },
              { value: "click", label: t("clicker.zones.kindLabel.click") },
            ]}
            onChange={(v) =>
              onChange({
                ...action,
                zone: { ...rect, kind: v as ZoneKind },
              })
            }
          />
        </div>
      ) : null}
    </InlineActionForm>
  );
}

export function ClickPixelGateProps({
  action,
  disabled,
  onChange,
  ...footer
}: CommonProps & {
  action: ClickPixelGateAction;
  onChange: (a: ClickPixelGateAction) => void;
}) {
  const t = useT();
  useClickLoopOverlays(action);
  const [picking, setPicking] = useState(false);
  const [pickPreview, setPickPreview] = useState<PixelPickPreview>(null);

  async function onPickColor() {
    if (disabled) return;
    if (picking) {
      void cancelScreenPick();
      return;
    }
    setPicking(true);
    setPickPreview(null);
    try {
      const result = await pickScreenPointDetailed(setPickPreview);
      if (result.ok) {
        let r = action.r;
        let g = action.g;
        let b = action.b;
        try {
          const sample = await invoke<{ r: number; g: number; b: number }>(
            "read_pixel",
            { x: result.point.x, y: result.point.y },
          );
          r = sample.r;
          g = sample.g;
          b = sample.b;
        } catch {
          /* keep previous */
        }
        onChange({
          ...action,
          x: result.point.x,
          y: result.point.y,
          r,
          g,
          b,
          gateEnabled: true,
        });
      }
    } finally {
      setPickPreview(null);
      setPicking(false);
    }
  }

  return (
    <InlineActionForm
      footer={<DisclosureFooter disabled={disabled} {...footer} />}
    >
      <PixelPickBanner active={picking} preview={pickPreview} showColor />
      <div className="inline-click-row">
        <PointFields
          x={action.x}
          y={action.y}
          disabled={disabled}
          captureLabel
          hideModeToggle
          onChangeXY={(nx, ny) =>
            onChange({ ...action, x: nx ?? 0, y: ny ?? 0 })
          }
        />
        <button
          type="button"
          className="caster-btn action-props-capture-btn"
          disabled={disabled}
          onClick={() => void onPickColor()}
        >
          {t("clicker.limits.pickColor")}
        </button>
      </div>
      <div className="inline-click-row">
        <span
          className="act-pixel-swatch"
          style={{
            background: `rgb(${action.r},${action.g},${action.b})`,
            width: 22,
            height: 22,
            borderRadius: 4,
            display: "inline-block",
            border: "1px solid var(--border)",
          }}
          title={`#${[action.r, action.g, action.b]
            .map((n) => n.toString(16).padStart(2, "0"))
            .join("")}`}
        />
        <InlineField label="R">
          <WheelNumberInput
            disabled={disabled}
            min={0}
            max={255}
            value={action.r}
            onValueChange={(n) =>
              onChange({
                ...action,
                r: Math.max(0, Math.min(255, Math.floor(n))),
              })
            }
          />
        </InlineField>
        <InlineField label="G">
          <WheelNumberInput
            disabled={disabled}
            min={0}
            max={255}
            value={action.g}
            onValueChange={(n) =>
              onChange({
                ...action,
                g: Math.max(0, Math.min(255, Math.floor(n))),
              })
            }
          />
        </InlineField>
        <InlineField label="B">
          <WheelNumberInput
            disabled={disabled}
            min={0}
            max={255}
            value={action.b}
            onValueChange={(n) =>
              onChange({
                ...action,
                b: Math.max(0, Math.min(255, Math.floor(n))),
              })
            }
          />
        </InlineField>
        <InlineField label={t("clicker.limits.tolerance")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            max={255}
            value={action.tolerance ?? 12}
            onValueChange={(n) =>
              onChange({
                ...action,
                tolerance: Math.max(0, Math.min(255, Math.floor(n))),
              })
            }
          />
        </InlineField>
      </div>
      <div className="inline-click-row">
        <Select
          disabled={disabled}
          value={action.action ?? "stop"}
          ariaLabel={t("clicker.limits.pixelActionAria")}
          options={[
            { value: "stop", label: t("clicker.zones.actionLabel.stop") },
            { value: "pause", label: t("clicker.zones.actionLabel.pause") },
          ]}
          onChange={(v) =>
            onChange({
              ...action,
              action: v as "stop" | "pause",
            })
          }
        />
        <label className="inline-click-opt">
          <span>{t("clicker.limits.enabled")}</span>
          <Switch
            checked={action.gateEnabled !== false}
            disabled={disabled}
            onChange={(checked) =>
              onChange({ ...action, gateEnabled: checked })
            }
          />
        </label>
      </div>
    </InlineActionForm>
  );
}
