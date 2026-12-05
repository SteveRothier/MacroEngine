import type { MacroTrigger } from "../macros/types";
import type { ThemeMode } from "../theme";
import type { TFunction } from "../i18n";

export type ProcessFilterMode = "allow" | "deny";
export type ProcessFilter = {
  enabled: boolean;
  mode: ProcessFilterMode;
  names: string[];
};

/** Per-preset override of the global filter (same modes as macros). */
export type ClickerProcessFilterMode = "inherit" | "off" | "local";

export const DEFAULT_PROCESS_FILTER: ProcessFilter = {
  enabled: false,
  mode: "deny",
  names: [],
};

export function normalizeExeName(s: string): string {
  const t = s.trim().replace(/\\/g, "/");
  const base = t.split("/").pop() ?? t;
  return base.toLowerCase();
}

export {
  processFilterAllows,
} from "../process/types";

export type MouseButton = "left" | "right" | "middle";
export type ClickMode = "hold" | "toggle";
export type ClickKind = "single" | "double";
export type InputKind = "mouse" | "keyboard";
export type RateUnit = "perSecond" | "perMinute" | "perHour" | "perDay";
export type TimingMode = "rate" | "interval";
export type DutyMode = "pulse" | "holdPct" | "holdMs";
export type LimitMode = "clicks" | "time" | "both";
export type PixelConditionAction = "stop" | "pause";
export type PixelCondition = {
  enabled: boolean;
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  tolerance: number;
  action: PixelConditionAction;
};

export const DEFAULT_PIXEL_CONDITION: PixelCondition = {
  enabled: false,
  x: 0,
  y: 0,
  r: 0,
  g: 0,
  b: 0,
  tolerance: 12,
  action: "stop",
};
export type ZoneAction = "stop" | "pause" | "start";
export type ZoneKind = "safety" | "click";
export type ClickSampleMode = "random" | "center";
export type ClickZoneOrder = "random" | "sequence";
export type Corner = "topLeft" | "topRight" | "bottomLeft" | "bottomRight";
export type Edge = "left" | "right" | "top" | "bottom";

/** Unified selection for the zone map / sidebar (custom, edge, or corner). */
export type ZoneSelection =
  | { kind: "custom"; id: string }
  | { kind: "edge"; id: Edge }
  | { kind: "corner"; id: Corner };

export function zoneSelectionEquals(
  a: ZoneSelection | null | undefined,
  b: ZoneSelection | null | undefined,
): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  return a.kind === b.kind && a.id === b.id;
}
export type ClickTarget =
  | { type: "currentCursor" }
  | { type: "fixed"; x: number; y: number }
  | { type: "circle"; x: number; y: number; radius: number; count: number };
export type StopZone =
  | {
      type: "corner";
      corner: Corner;
      sizePx?: number;
      widthPx?: number;
      heightPx?: number;
      color?: string;
    }
  | { type: "edge"; edge: Edge; marginPx?: number }
  | { type: "rect"; x: number; y: number; width: number; height: number }
  | {
      type: "custom";
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      action?: ZoneAction;
      kind?: ZoneKind;
      color?: string;
      clickMode?: ClickSampleMode;
    };

export type ClickPoint = {
  x: number;
  y: number;
  clicks: number;
  radius: number;
  /** Pause after this point's clicks, before the next point (ms). */
  pauseAfterMs: number;
};

/** Same shape as macro triggers (manual / hotkey / schedule / FG / window title). */
export type ClickerTrigger = MacroTrigger;

export const MANUAL_TRIGGER: ClickerTrigger = { type: "manual" };

export type CustomZone = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  action: ZoneAction;
  kind: ZoneKind;
  color: string;
  clickMode: ClickSampleMode;
};

/**
 * Display rect on the virtual desktop, in physical pixels (Win32 coordinates).
 * `x`/`y` may be negative or offset on multi-monitor setups — never assume 0,0.
 * `scaleFactor` is informational (DPI label): width/height are already physical.
 */
export type ScreenGeomDto = {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor?: number;
};

export const FALLBACK_SCREEN_GEOM: ScreenGeomDto = {
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  scaleFactor: 1,
};

export function zoneActionLabel(t: TFunction, action: ZoneAction): string {
  return t(`clicker.zones.actionLabel.${action}`);
}

/** Tooltip for zone action selects in the studio. */
export function zoneActionHint(t: TFunction, action: ZoneAction): string {
  return t(`clicker.zones.actionHint.${action}`);
}

export function zoneKindLabel(t: TFunction, kind: ZoneKind): string {
  return t(`clicker.zones.kindLabel.${kind}`);
}

export function cornerLabel(t: TFunction, id: Corner): string {
  return t(`clicker.zones.corner.${id}`);
}

export function edgeLabel(t: TFunction, id: Edge): string {
  return t(`clicker.zones.edge.${id}`);
}

export type ClickerConfigPayload = {
  button: MouseButton;
  cps: number;
  mode: ClickMode;
  target: ClickTarget;
  cpsJitter: number;
  cpsMin: number;
  cpsMax: number;
  rateUnit: RateUnit;
  timingMode: TimingMode;
  intervalMs: number;
  inputKind: InputKind;
  key: string;
  keyShift: boolean;
  clickKind: ClickKind;
  dutyCycle: number;
  dutyMode: DutyMode;
  holdDurationMs: number;
  burstCount: number;
  burstPauseMs: number;
  /** Slow period by this factor when process filter blocks (`1` = off). */
  adaptiveBlockFactor: number;
  limitsEnabled: boolean;
  limitMode: LimitMode;
  maxClicks: number | null;
  maxDurationMs: number | null;
  onCompleteMacro?: string | null;
  pixelCondition?: PixelCondition | null;
  randomEnabled: boolean;
  randomPct: number;
  pointsEnabled: boolean;
  points: ClickPoint[];
  stopWhenComplete: boolean;
  stopZones: StopZone[];
  clickZoneOrder: ClickZoneOrder;
  processFilter: ClickerProcessFilterMode;
  localProcessFilter: ProcessFilter;
};

export type AppSettings = {
  clicker: ClickerConfigPayload;
  advancedUi: boolean;
  overlayVisible: boolean;
  overlayOpacity?: number;
  processFilter?: ProcessFilter;
  processFilterPresets?: import("../process").ProcessFilterPreset[];
  theme?: ThemeMode;
  displayId?: string | null;
  sidebarCollapsed?: boolean;
  journalOpen?: boolean;
  closeToTray?: boolean;
  /** Minimize button hides to tray (distinct from closeToTray / startInTray). */
  minimizeHidesToTray?: boolean;
  startWithWindows?: boolean;
  accueil?: import("../settings/settingsTypes").AccueilPrefs;
  shell?: import("../settings/settingsTypes").ShellPrefs;
  automation?: import("../settings/settingsTypes").AutomationPrefs;
  confirmations?: import("../settings/settingsTypes").ConfirmationsPrefs;
  appearance?: import("../settings/settingsTypes").AppearancePrefs;
  hotkeys: {
    actionVk: number;
    actionCtrl?: boolean;
    actionAlt?: boolean;
    actionShift?: boolean;
    macroVk: number;
    pauseVk?: number;
    emergencyVk: number;
  };
};

export type DisplayDto = {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isPrimary: boolean;
};

/** ScreenGeom used by zone clamp / preview — same metrics as the display dropdown. */
export function screenGeomFromDisplay(d: DisplayDto): ScreenGeomDto {
  return {
    x: d.x,
    y: d.y,
    width: d.width,
    height: d.height,
    scaleFactor: d.scaleFactor,
  };
}

export const DEFAULT_CLICKER: ClickerConfigPayload = {
  button: "left",
  cps: 10,
  mode: "toggle",
  target: { type: "currentCursor" },
  cpsJitter: 0,
  cpsMin: 0,
  cpsMax: 0,
  rateUnit: "perSecond",
  timingMode: "rate",
  intervalMs: 100,
  inputKind: "mouse",
  key: "A",
  keyShift: false,
  clickKind: "single",
  dutyCycle: 1,
  dutyMode: "pulse",
  holdDurationMs: 50,
  burstCount: 0,
  burstPauseMs: 0,
  adaptiveBlockFactor: 1,
  limitsEnabled: false,
  limitMode: "clicks",
  maxClicks: null,
  maxDurationMs: null,
  onCompleteMacro: null,
  pixelCondition: null,
  randomEnabled: false,
  randomPct: 0,
  pointsEnabled: false,
  points: [],
  stopWhenComplete: false,
  stopZones: [],
  clickZoneOrder: "random",
  processFilter: "off",
  localProcessFilter: DEFAULT_PROCESS_FILTER,
};

export const CORNER_LABELS: { id: Corner; cls: string }[] = [
  { id: "topLeft", cls: "tl" },
  { id: "topRight", cls: "tr" },
  { id: "bottomLeft", cls: "bl" },
  { id: "bottomRight", cls: "br" },
];

export const EDGES: { id: Edge }[] = [
  { id: "left" },
  { id: "right" },
  { id: "top" },
  { id: "bottom" },
];

export function newZoneId() {
  return `z${Math.random().toString(36).slice(2, 9)}`;
}
