export type EngineSessionKind = "clicker" | "macro" | "record";

export type EngineStatus = {
  state: string;
  cancelled: boolean;
  message?: string | null;
  sessionKind?: EngineSessionKind | null;
  sessionName?: string | null;
};

export type ExeMatchMode = "eq" | "contains";

export type MouseTriggerButton = "left" | "right" | "middle";

export type FileWatchMode = "change" | "exists";

export type MacroTrigger =
  | { type: "manual" }
  | { type: "hotkey"; key: string; mods?: KeyMods }
  | {
      type: "mouse";
      button: MouseTriggerButton;
      mods?: KeyMods;
    }
  | {
      type: "schedule";
      hour: number;
      minute: number;
      /** Bitmask Mon=bit0 … Sun=bit6; omit = every day. */
      weekdays?: number | null;
    }
  | {
      type: "foreground_process";
      exe: string;
      match?: ExeMatchMode;
    }
  | {
      type: "window_title";
      pattern: string;
      match?: ExeMatchMode;
      exe?: string | null;
    }
  | {
      type: "file_watch";
      path: string;
      mode?: FileWatchMode;
    }
  | {
      type: "clipboard";
      contains?: string | null;
    }
  | {
      type: "idle";
      idleMs?: number;
    }
  | {
      type: "pixel";
      x: number;
      y: number;
      color: string;
      tolerance?: number;
    }
  | {
      type: "process_close";
      exe: string;
      match?: ExeMatchMode;
    }
  | {
      type: "image";
      path: string;
      threshold?: number;
    }
  | {
      type: "internal_event";
      name: string;
    };

export type MacroValue =
  | boolean
  | number
  | string
  | MacroValue[]
  | { [key: string]: MacroValue };

export type Operand = { var: string } | MacroValue;

export type CompareOp =
  | "eq"
  | "ne"
  | "gt"
  | "lt"
  | "gte"
  | "lte"
  | "contains"
  | "startsWith"
  | "endsWith"
  | "empty";

export type KeyMods = {
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  win?: boolean;
};

/** Extra fields for predicate-based conditions (coords, color, mods, …). */
export type ConditionParams = {
  x?: number;
  y?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  color?: string;
  tolerance?: number;
  /** Template PNG path for `screen.image`. */
  path?: string;
  /** Match score 0–100 for `screen.image` (default 85). */
  threshold?: number;
  key?: string;
  mods?: KeyMods;
  exe?: string;
  name?: string;
  button?: "left" | "right" | "middle";
  unit?: "hour" | "minute" | "weekday" | "day" | "month" | "year";
  op?: CompareOp;
  value?: number | string;
};

export type Condition = {
  predicate?: string;
  value?: string;
  params?: ConditionParams | null;
  left: Operand;
  op: CompareOp;
  right: Operand;
  all?: Condition[];
  any?: Condition[];
  not?: Condition;
};

export type ProcessFilterMode = "allow" | "deny";
export type ProcessFilter = {
  enabled: boolean;
  mode: ProcessFilterMode;
  names: string[];
};

export function formatKeyChord(key: string, mods?: KeyMods | null): string {
  const parts: string[] = [];
  if (mods?.ctrl) parts.push("Ctrl");
  if (mods?.alt) parts.push("Alt");
  if (mods?.shift) parts.push("Shift");
  if (mods?.win) parts.push("Win");
  parts.push(key);
  return parts.join("+");
}

/**
 * WebView/Ctrl sometimes reports keyCode 1–26 (ASCII control chars) instead of
 * VK A–Z (0x41–0x5A). Map those back when modifiers imply a letter chord.
 */
export function normalizeVk(vk: number, mods?: KeyMods | null): number {
  if (vk >= 1 && vk <= 26 && (mods?.ctrl || mods?.alt)) {
    return 0x40 + vk;
  }
  return vk;
}

const CODE_VK_NAMED: Record<string, number> = {
  Space: 0x20,
  Enter: 0x0d,
  Escape: 0x1b,
  Tab: 0x09,
  Backspace: 0x08,
  Delete: 0x2e,
  Insert: 0x2d,
  Home: 0x24,
  End: 0x23,
  PageUp: 0x21,
  PageDown: 0x22,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  Pause: 0x13,
  CapsLock: 0x14,
  NumLock: 0x90,
  ScrollLock: 0x91,
  ContextMenu: 0x5d,
  NumpadMultiply: 0x6a,
  NumpadAdd: 0x6b,
  NumpadSubtract: 0x6d,
  NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f,
};

/** Resolve a KeyboardEvent to a Windows VK (prefer `code` over keyCode). */
export function eventToVk(e: KeyboardEvent): number | null {
  const code = e.code;
  if (code) {
    const keyM = /^Key([A-Z])$/.exec(code);
    if (keyM) return 0x41 + (keyM[1].charCodeAt(0) - 65);
    const digitM = /^Digit([0-9])$/.exec(code);
    if (digitM) return 0x30 + Number(digitM[1]);
    const numM = /^Numpad([0-9])$/.exec(code);
    if (numM) return 0x60 + Number(numM[1]);
    const fM = /^F([1-9]|1[0-2])$/.exec(code);
    if (fM) return 0x6f + Number(fM[1]);
    const named = CODE_VK_NAMED[code];
    if (named != null) return named;
  }
  if (e.key && e.key.length === 1) {
    const c = e.key.toUpperCase().charCodeAt(0);
    if (c >= 65 && c <= 90) return c;
    if (c >= 48 && c <= 57) return c;
  }
  const raw = e.keyCode || e.which;
  if (!raw || raw === 16 || raw === 17 || raw === 18) return null;
  return normalizeVk(raw, {
    ctrl: e.ctrlKey || e.metaKey,
    alt: e.altKey,
    shift: e.shiftKey,
  });
}

export function triggerHotkeyLabel(trigger: Extract<MacroTrigger, { type: "hotkey" }>): string {
  const n = Number(trigger.key);
  const vk = !Number.isNaN(n) && n > 0 ? normalizeVk(n, trigger.mods) : NaN;
  const keyLabel = !Number.isNaN(vk) ? vkLabel(vk) : trigger.key;
  return formatKeyChord(keyLabel, trigger.mods);
}

export function triggerModsEqual(a?: KeyMods | null, b?: KeyMods | null): boolean {
  return (
    !!a?.ctrl === !!b?.ctrl &&
    !!a?.alt === !!b?.alt &&
    !!a?.shift === !!b?.shift &&
    !!a?.win === !!b?.win
  );
}

export function hotkeyTriggerMatches(
  trigger: MacroTrigger,
  vk: number,
  mods: KeyMods,
): boolean {
  if (trigger.type !== "hotkey") return false;
  const tvk = Number(trigger.key);
  if (!Number.isFinite(tvk)) return false;
  if (normalizeVk(tvk, trigger.mods) !== normalizeVk(vk, mods)) return false;
  return triggerModsEqual(trigger.mods, mods);
}

/** Rewrite stored hotkey key if it was captured as an ASCII control code. */
export function normalizeHotkeyTrigger<T extends { type: string; key?: string; mods?: KeyMods }>(
  trigger: T,
): T {
  if (trigger.type !== "hotkey" || trigger.key == null) return trigger;
  const n = Number(trigger.key);
  if (!Number.isFinite(n) || n <= 0) return trigger;
  const fixed = normalizeVk(n, trigger.mods);
  if (fixed === n) return trigger;
  return { ...trigger, key: String(fixed) };
}

/** Shared Pulover-style step meta (optional; omitted = defaults). */
export type ActionStepMeta = {
  /** When false, playback skips this step. Default true. */
  enabled?: boolean;
  /** How many times to run this step (min 1). Default 1. */
  repeat?: number;
  /** Optional comment / label shown in the list. */
  note?: string;
  /** When true, playback pauses when this step becomes active. */
  breakpoint?: boolean;
};

type WithMeta<T> = T & ActionStepMeta;

export type MacroAction = WithMeta<
  | {
      id: string;
      type: "mouse.click";
      button?: "left" | "right" | "middle";
      x?: number | null;
      y?: number | null;
      count?: number;
      /** Delay after the click(s), in ms. */
      postDelayMs?: number;
      /** Random ±px jitter around X/Y before click; 0/undefined = off. */
      jitterPx?: number;
      /** Restore cursor after click. */
      returnToPosition?: boolean;
      /** `"count"` (default) or `"cps"`. */
      repeatMode?: "count" | "cps";
      /** Clicks per second when repeatMode is cps. */
      cps?: number;
      /** Delay before the first click (ms). */
      initialDelayMs?: number;
      /** Random ±ms on click delays. */
      jitterMs?: number;
      holdMs?: number;
    }
  | {
      id: string;
      type: "mouse.multiClick";
      points: { x: number; y: number; button?: "left" | "right" | "middle" }[];
      /** Optional window title — all points PostMessage to that HWND. */
      title?: string | null;
      exe?: string | null;
      postDelayMs?: number;
    }
  | {
      id: string;
      type: "mouse.move";
      x: number;
      y: number;
      relative?: boolean;
      /** Animate move over this many ms (teleport if absent). */
      durationMs?: number;
      /** Absolute-screen cubic Bézier controls. */
      curve?: { c1x: number; c1y: number; c2x: number; c2y: number };
    }
  | {
      id: string;
      type: "mouse.down";
      button?: "left" | "right" | "middle";
      x?: number | null;
      y?: number | null;
    }
  | {
      id: string;
      type: "mouse.up";
      button?: "left" | "right" | "middle";
      x?: number | null;
      y?: number | null;
    }
  | { id: string; type: "delay"; ms: number }
  | {
      id: string;
      type: "http.request";
      method?: string;
      url: string;
      body?: string | null;
      timeoutMs?: number;
      headers?: { name: string; value: string }[];
      statusVar?: string | null;
      bodyVar?: string | null;
      failOnStatus?: boolean;
    }
  | {
      id: string;
      type: "json.path";
      sourceVar: string;
      path: string;
      destVar: string;
    }
  | {
      id: string;
      type: "macro.run";
      macroId: string;
      /** Variables injected into the child macro. */
      args?: { name: string; value: MacroValue }[];
      /** Copy child vars into parent after the nested run. */
      returns?: { from: string; to: string }[];
    }
  | {
      id: string;
      type: "function.call";
      functionId: string;
      args?: { name: string; value: MacroValue }[];
      returns?: { from: string; to: string }[];
    }
  | {
      id: string;
      type: "event.emit";
      name: string;
      payload?: string;
    }
  | {
      id: string;
      type: "event.wait";
      name: string;
      timeoutMs?: number;
      destVar?: string;
    }
  | { id: string; type: "clicker.start"; presetId: string }
  | import("./clickLoop").ClickLoopAction
  | import("./clickLoop").ClickPointAction
  | import("./clickLoop").ClickZoneAction
  | import("./clickLoop").ClickPixelGateAction
  | { id: string; type: "key.tap"; key: string; mods?: KeyMods; holdMs?: number }
  | { id: string; type: "key.down"; key: string; mods?: KeyMods }
  | { id: string; type: "key.up"; key: string; mods?: KeyMods }
  | {
      id: string;
      type: "text.type";
      text: string;
      intervalMs?: number;
      jitterMs?: number;
    }
  | {
      id: string;
      type: "mouse.wheel";
      delta: number;
      x?: number | null;
      y?: number | null;
      axis?: "vertical" | "horizontal";
    }
  | { id: string; type: "clipboard.set"; text: string }
  | { id: string; type: "clipboard.get"; name: string }
  | { id: string; type: "var.set"; name: string; value: MacroValue }
  | {
      id: string;
      type: "control.if";
      condition: Condition;
      then: MacroAction[];
      else?: MacroAction[];
    }
  | {
      id: string;
      type: "control.while";
      condition: Condition;
      body: MacroAction[];
      maxIterations?: number;
    }
  | {
      id: string;
      type: "meta.comment";
      text: string;
    }
  | {
      id: string;
      type: "meta.group";
      name: string;
      color?: string;
      actions: MacroAction[];
    }
  | {
      id: string;
      type: "process.run";
      command: string;
      args?: string[];
      wait?: boolean;
      timeoutMs?: number;
    }
  | { id: string; type: "window.focus"; title: string }
  | {
      id: string;
      type: "window.click";
      title: string;
      x: number;
      y: number;
      button?: "left" | "right" | "middle";
      count?: number;
      exe?: string | null;
    }
  | {
      id: string;
      type: "window.key";
      title: string;
      key: string;
      mods?: KeyMods;
      exe?: string | null;
    }
  | { id: string; type: "app.notify"; title: string; body?: string }
  | { id: string; type: "file.copy"; from: string; to: string }
  | { id: string; type: "checkpoint.save"; name: string }
  | { id: string; type: "checkpoint.resume"; name: string }
  | {
      id: string;
      type: "screen.image";
      /** Absolute or relative path to a template PNG. */
      path: string;
      x: number;
      y: number;
      /** Similarity 0–100 (default 85). */
      threshold?: number;
      /** Optional wait timeout in ms (0 = single check). */
      timeoutMs?: number;
      x2?: number | null;
      y2?: number | null;
      destX?: string | null;
      destY?: string | null;
      moveCursor?: boolean;
    }

  | { id: string; type: "wait.until"; condition: Condition; timeoutMs?: number; pollMs?: number; onTimeout?: string }
  | { id: string; type: "control.break" }
  | { id: string; type: "control.continue" }
  | { id: string; type: "control.label"; name: string }
  | { id: string; type: "control.goto"; label: string }
  | { id: string; type: "var.math"; name: string; op: string; value: MacroValue }
  | { id: string; type: "dialog.message"; title?: string; text: string }
  | { id: string; type: "dialog.confirm"; title?: string; text: string; destVar?: string | null }
  | { id: string; type: "dialog.prompt"; title?: string; text: string; destVar: string; default?: string }
  | { id: string; type: "window.close"; title: string }
  | { id: string; type: "window.state"; title: string; state: string }
  | { id: string; type: "window.visibility"; title: string; visible?: boolean }
  | { id: string; type: "window.move"; title: string; x: number; y: number }
  | { id: string; type: "window.resize"; title: string; w: number; h: number }
  | { id: string; type: "window.get"; title: string; outPrefix?: string }
  | { id: string; type: "file.move"; from: string; to: string }
  | { id: string; type: "file.delete"; path: string }
  | { id: string; type: "file.rename"; from: string; to: string }
  | { id: string; type: "file.read"; path: string; destVar: string }
  | { id: string; type: "file.write"; path: string; text: string }
  | { id: string; type: "file.append"; path: string; text: string }
  | { id: string; type: "folder.create"; path: string }
  | { id: string; type: "folder.delete"; path: string }
  | { id: string; type: "folder.zip"; from: string; to: string }
  | { id: string; type: "folder.unzip"; from: string; to: string }
  | { id: string; type: "screen.pixel"; x: number; y: number; destVar: string }
  | {
      id: string;
      type: "screen.findPixel";
      color: string;
      tolerance?: number;
      x1?: number | null;
      y1?: number | null;
      x2?: number | null;
      y2?: number | null;
      destX?: string | null;
      destY?: string | null;
      moveCursor?: boolean;
    }
  | {
      id: string;
      type: "screen.capture";
      path: string;
      x?: number | null;
      y?: number | null;
      w?: number | null;
      h?: number | null;
    }
  | { id: string; type: "mouse.drag"; button?: "left" | "right" | "middle"; x1: number; y1: number; x2: number; y2: number }
  | { id: string; type: "app.launch"; path: string; args?: string[] }
  | { id: string; type: "app.url"; url: string }
  | { id: string; type: "app.beep" }
  | { id: string; type: "system.shutdown" }
  | { id: string; type: "system.sleep" }
  | { id: string; type: "clipboard.clear" }
  | { id: string; type: "clipboard.math"; delta?: number }
  | { id: string; type: "wait.window"; title: string; appear?: boolean; timeoutMs?: number }
  | { id: string; type: "wait.process"; exe: string; appear?: boolean; timeoutMs?: number }
  | { id: string; type: "wait.pixel"; x: number; y: number; color: string; tolerance?: number; timeoutMs?: number }
  | {
      id: string;
      type: "wait.image";
      path: string;
      x: number;
      y: number;
      threshold?: number;
      timeoutMs?: number;
    }
  | { id: string; type: "wait.user"; key?: string | null; mods?: KeyMods; mouseMove?: boolean; timeoutMs?: number | null }
  | { id: string; type: "text.replace"; sourceVar: string; pattern: string; replacement: string; destVar: string }
  | { id: string; type: "text.transform"; sourceVar: string; op: string; destVar: string; arg?: string }
  | { id: string; type: "text.typeDate"; format?: string }
  | { id: string; type: "text.typeEnv"; name: string }
  | { id: string; type: "var.datetime"; destVar: string; format?: string; as?: "string" | "number" }
  | { id: string; type: "var.copy"; from: string; to: string }
  | { id: string; type: "var.reset"; name: string }
  | { id: string; type: "var.convert"; name: string; toType: string }
  | { id: string; type: "var.append"; name: string; value: MacroValue }
  | { id: string; type: "uia.click"; windowTitle: string; automationId?: string | null; name?: string | null }
  | { id: string; type: "uia.setValue"; windowTitle: string; automationId?: string | null; name?: string | null; value: string }
  | {
      id: string;
      type: "screen.ocr";
      x: number;
      y: number;
      x2: number;
      y2: number;
      destVar: string;
    }
  | {
      id: string;
      type: "wait.ocr";
      x: number;
      y: number;
      x2: number;
      y2: number;
      contains: string;
      timeoutMs?: number;
      destVar?: string | null;
    }
  | {
      id: string;
      type: "input.until";
      kind?: "key" | "mouse";
      key?: string;
      button?: "left" | "right" | "middle";
      condition: Condition;
      timeoutMs?: number;
      pollMs?: number;
    }
  | { id: string; type: "mouse.moveRelative"; dx: number; dy: number }
  | { id: string; type: "timer.start"; name: string }
  | { id: string; type: "timer.read"; name: string; destVar: string }
  | { id: string; type: "log.write"; message: string }
  | { id: string; type: "file.exists"; path: string; destVar: string }

>;

export function actionIsEnabled(action: ActionStepMeta): boolean {
  return action.enabled !== false;
}

export function actionRepeatCount(action: ActionStepMeta): number {
  const n = action.repeat;
  if (n == null || !Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(9999, Math.round(n)));
}

export type MacroDocument = {
  schemaVersion: number;
  name: string;
  /** Optional free-text description (inspector). */
  description?: string;
  /** `"macro"` (default) or `"function"` for reusable callables. */
  kind?: "macro" | "function";
  /** Declared parameter names when kind is function. */
  params?: string[];
  trigger: MacroTrigger;
  repeatCount: number;
  processFilter?: "inherit" | "off" | "local";
  localProcessFilter?: ProcessFilter;
  /** When false, `http.request` is blocked at runtime. */
  allowNetwork?: boolean;
  /** When false, `process.run` is blocked at runtime. */
  allowProcess?: boolean;
  /** Multiplier for delay actions at runtime (`1` = normal). */
  delayScale?: number;
  /** On action failure: stop, continue, retry, retry after a delay, or goto a label. */
  onError?: "stop" | "continue" | "retry" | "retryDelay" | "goto";
  /** Delay used by `onError: retryDelay`. */
  retryDelayMs?: number;
  /** Label jumped to when `onError` is `goto`. */
  onErrorGoto?: string;
  /** Max retry attempts (default 3). */
  maxRetries?: number;
  /** Cap for infinite repeatCount 0. */
  maxRepeatIterations?: number;
  paramDefaults?: Record<string, MacroValue>;
  returnVars?: string[];
  coordSpace?: "absolute" | "window" | "reference";
  refX?: number;
  refY?: number;
  /** Optional breakpoint conditions keyed by action id. */
  breakpointWhen?: Record<string, Condition>;
  /** Per-action onError override keyed by action id. */
  actionOnError?: Record<string, "stop" | "continue" | "retry" | "retryDelay" | "goto">;
  /** Per-action retry delay (ms) keyed by action id. */
  actionRetryDelayMs?: Record<string, number>;
  actionOnErrorGoto?: Record<string, string>;
  actionMaxRetries?: Record<string, number>;
  /** Mouse coords recorded relative to the foreground window. */
  windowRelative?: boolean;
  /** Optional library / filter tags. */
  tags?: string[];
  actions: MacroAction[];
};

export type HotkeyBindings = {
  actionVk: number;
  actionCtrl?: boolean;
  actionAlt?: boolean;
  actionShift?: boolean;
  macroVk: number;
  pauseVk?: number;
  emergencyVk: number;
};

export function chordLabel(b: {
  actionVk: number;
  actionCtrl?: boolean;
  actionAlt?: boolean;
  actionShift?: boolean;
}): string {
  const parts: string[] = [];
  if (b.actionCtrl) parts.push("Ctrl");
  if (b.actionAlt) parts.push("Alt");
  if (b.actionShift) parts.push("Shift");
  parts.push(vkLabel(b.actionVk));
  return parts.join("+");
}

/** Path into the action tree. For if branches: [...ifPath, 0|1, childIndex]. */
export type ActionPath = number[];

export type FlatRow = {
  path: ActionPath;
  depth: number;
  action: MacroAction;
  branchLabel?: "then" | "else" | "body";
};

function controlBranchList(
  node: MacroAction,
  branch: number,
): MacroAction[] | null {
  if (node.type === "control.if") {
    if (branch === 0) return node.then ?? [];
    if (branch === 1) return node.else ?? [];
    return null;
  }
  if (node.type === "control.while" && branch === 0) {
    return node.body ?? [];
  }
  if (node.type === "meta.group" && branch === 0) {
    return node.actions ?? [];
  }
  if (node.type === "click.loop" && branch === 0) {
    return node.actions ?? [];
  }
  return null;
}

function withControlBranch(
  node: MacroAction,
  branch: number,
  list: MacroAction[],
): MacroAction | null {
  if (node.type === "control.if") {
    if (branch === 0) return { ...node, then: list };
    if (branch === 1) return { ...node, else: list };
    return null;
  }
  if (node.type === "control.while" && branch === 0) {
    return { ...node, body: list };
  }
  if (node.type === "meta.group" && branch === 0) {
    return { ...node, actions: list };
  }
  if (node.type === "click.loop" && branch === 0) {
    return { ...node, actions: list };
  }
  return null;
}

function visitControlChildren(
  action: MacroAction,
  path: ActionPath,
  depth: number,
  visitBranch: (
    list: MacroAction[],
    branchPrefix: ActionPath,
    depth: number,
    label: "then" | "else" | "body",
  ) => void,
) {
  if (action.type === "control.if") {
    visitBranch(action.then ?? [], [...path, 0], depth + 1, "then");
    visitBranch(action.else ?? [], [...path, 1], depth + 1, "else");
  } else if (action.type === "control.while") {
    visitBranch(action.body ?? [], [...path, 0], depth + 1, "body");
  } else if (action.type === "meta.group") {
    visitBranch(action.actions ?? [], [...path, 0], depth + 1, "body");
  } else if (action.type === "click.loop") {
    visitBranch(action.actions ?? [], [...path, 0], depth + 1, "body");
  }
}

export function emptyMacro(name = "Nouvelle macro"): MacroDocument {
  return {
    schemaVersion: 13,
    name,
    trigger: { type: "manual" },
    repeatCount: 1,
    delayScale: 1,
    actions: [],
    processFilter: "off",
  };
}

export function newActionId(): string {
  return `a${Math.random().toString(36).slice(2, 9)}`;
}

/** Drop legacy `script.run` actions (including nested control branches). */
export function stripScriptRunActions(actions: MacroAction[]): MacroAction[] {
  const out: MacroAction[] = [];
  for (const action of actions) {
    if ((action as { type: string }).type === "script.run") continue;
    if (action.type === "control.if") {
      out.push({
        ...action,
        then: stripScriptRunActions(action.then ?? []),
        else: stripScriptRunActions(action.else ?? []),
      });
      continue;
    }
    if (action.type === "control.while") {
      out.push({
        ...action,
        body: stripScriptRunActions(action.body ?? []),
      });
      continue;
    }
    if (action.type === "meta.group" || action.type === "click.loop") {
      out.push({
        ...action,
        actions: stripScriptRunActions(action.actions ?? []),
      });
      continue;
    }
    out.push(action);
  }
  return out;
}

export function sanitizeMacroDocument(doc: MacroDocument): MacroDocument {
  return {
    ...doc,
    schemaVersion: Math.max(doc.schemaVersion || 0, 13),
    actions: stripScriptRunActions(doc.actions ?? []),
  };
}

const VK_NAMED: Record<number, string> = {
  0x08: "Retour",
  0x09: "Tab",
  0x0d: "Entrée",
  0x10: "Shift",
  0x11: "Ctrl",
  0x12: "Alt",
  0x13: "Pause",
  0x14: "Verr Maj",
  0x1b: "Échap",
  0x20: "Espace",
  0x21: "PgHaut",
  0x22: "PgBas",
  0x23: "Fin",
  0x24: "Début",
  0x25: "←",
  0x26: "↑",
  0x27: "→",
  0x28: "↓",
  0x2d: "Inser",
  0x2e: "Suppr",
  0x5b: "Win",
  0x5c: "Win",
  0x5d: "Menu",
  0x6a: "*",
  0x6b: "+",
  0x6c: "Sépar.",
  0x6d: "-",
  0x6e: ".",
  0x6f: "/",
  0x90: "Verr Num",
  0x91: "Arrêt défil.",
};

export function vkLabel(vk: number): string {
  if (vk >= 0x70 && vk <= 0x7b) return `F${vk - 0x6f}`;
  if (vk >= 0x30 && vk <= 0x39) return String.fromCharCode(vk);
  if (vk >= 0x41 && vk <= 0x5a) return String.fromCharCode(vk);
  if (vk >= 0x60 && vk <= 0x69) return `Pavé ${vk - 0x60}`;
  const named = VK_NAMED[vk];
  if (named) return named;
  return `0x${vk.toString(16).toUpperCase()}`;
}

export function pathKey(path: ActionPath): string {
  return path.join(".");
}

export function pathsEqual(a: ActionPath | null, b: ActionPath | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((n, i) => n === b[i]);
}

/** DFS flatten for nested if/then/else and while/body. */
export function flattenTree(actions: MacroAction[]): FlatRow[] {
  const rows: FlatRow[] = [];

  function visit(list: MacroAction[], prefix: ActionPath, depth: number) {
    list.forEach((action, index) => {
      const path = [...prefix, index];
      rows.push({ path, depth, action });
      visitControlChildren(action, path, depth, visitBranch);
    });
  }

  function visitBranch(
    list: MacroAction[],
    branchPrefix: ActionPath,
    depth: number,
    label: "then" | "else" | "body",
  ) {
    list.forEach((action, index) => {
      const path = [...branchPrefix, index];
      rows.push({
        path,
        depth,
        action,
        branchLabel: label,
      });
      visitControlChildren(action, path, depth, visitBranch);
    });
  }

  visit(actions, [], 0);
  return rows;
}

export function getAtPath(actions: MacroAction[], path: ActionPath): MacroAction | null {
  if (path.length === 0) return null;

  function go(list: MacroAction[], at: number): MacroAction | null {
    const idx = path[at];
    const node = list[idx];
    if (!node) return null;
    if (at === path.length - 1) return node;
    const branch = path[at + 1];
    const next = controlBranchList(node, branch);
    if (!next) return null;
    return go(next, at + 2);
  }

  return go(actions, 0);
}

export function updateAtPath(
  actions: MacroAction[],
  path: ActionPath,
  next: MacroAction,
): MacroAction[] {
  return rewriteList(actions, path, (list, idx) =>
    list.map((a, i) => (i === idx ? next : a)),
  );
}

export function removeAtPath(actions: MacroAction[], path: ActionPath): MacroAction[] {
  return rewriteList(actions, path, (list, idx) => list.filter((_, i) => i !== idx));
}

/** Deepest / highest-index paths first so sibling indices stay valid. */
function comparePathsDesc(a: ActionPath, b: ActionPath): number {
  if (a.length !== b.length) return b.length - a.length;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return (b[i] ?? 0) - (a[i] ?? 0);
  }
  return 0;
}

/** Remove many paths in one pass (caller should push a single undo entry). */
export function removeManyAtPaths(
  actions: MacroAction[],
  paths: ActionPath[],
): MacroAction[] {
  if (paths.length === 0) return actions;
  const sorted = [...paths].sort(comparePathsDesc);
  let next = actions;
  for (const p of sorted) {
    next = removeAtPath(next, p);
  }
  return next;
}

/** Duplicate many paths (high index first); one tree rewrite for batched undo. */
export function duplicateManyAtPaths(
  actions: MacroAction[],
  paths: ActionPath[],
): { actions: MacroAction[]; lastPath: ActionPath | null } {
  if (paths.length === 0) return { actions, lastPath: null };
  const sorted = [...paths].sort(comparePathsDesc);
  let next = actions;
  let lastPath: ActionPath | null = null;
  for (const p of sorted) {
    const result = duplicateAtPath(next, p);
    if (!result) continue;
    next = result.actions;
    lastPath = result.newPath;
  }
  return { actions: next, lastPath };
}

/**
 * Move many siblings in one parent list one step. Mixed parents: only paths
 * sharing the first path's parent are moved.
 */
export function moveManyInParent(
  actions: MacroAction[],
  paths: ActionPath[],
  dir: -1 | 1,
): MacroAction[] | null {
  if (paths.length === 0) return null;
  const parent = paths[0]!.slice(0, -1);
  const indices = [
    ...new Set(
      paths
        .filter(
          (p) =>
            p.length === parent.length + 1 &&
            parent.every((seg, i) => p[i] === seg),
        )
        .map((p) => p[p.length - 1]!),
    ),
  ].sort((a, b) => a - b);
  if (indices.length === 0) return null;

  const probePath: ActionPath =
    parent.length === 0 ? [indices[0]!] : [...parent, indices[0]!];

  const rewritten = rewriteList(actions, probePath, (list) => {
    const min = indices[0]!;
    const max = indices[indices.length - 1]!;
    if (dir === -1 && min === 0) return list;
    if (dir === 1 && max >= list.length - 1) return list;
    const selected = new Set(indices);
    const picked = indices.map((i) => list[i]!);
    const without = list.filter((_, i) => !selected.has(i));
    const insertAt = dir === -1 ? min - 1 : min + 1;
    without.splice(insertAt, 0, ...picked);
    return without;
  });
  return rewritten;
}

/** Insert `action` at `path` index (shifts following siblings). */
export function insertAtPath(
  actions: MacroAction[],
  path: ActionPath,
  action: MacroAction,
): MacroAction[] {
  if (path.length === 0) return actions;
  return rewriteList(actions, path, (list, idx) => {
    const next = list.slice();
    const at = Math.max(0, Math.min(idx, next.length));
    next.splice(at, 0, action);
    return next;
  });
}

export function remapActionIds(action: MacroAction): MacroAction {
  const id = newActionId();
  if (action.type === "control.if") {
    return {
      ...action,
      id,
      then: (action.then ?? []).map(remapActionIds),
      else: (action.else ?? []).map(remapActionIds),
    };
  }
  if (action.type === "control.while") {
    return {
      ...action,
      id,
      body: (action.body ?? []).map(remapActionIds),
    };
  }
  if (action.type === "meta.group" || action.type === "click.loop") {
    return {
      ...action,
      id,
      actions: (action.actions ?? []).map(remapActionIds),
    };
  }
  return { ...action, id };
}

/** Insert a remapped clone of `action` immediately after `path`. */
export function pasteAfterAtPath(
  actions: MacroAction[],
  path: ActionPath,
  action: MacroAction,
): { actions: MacroAction[]; newPath: ActionPath } | null {
  if (path.length === 0) return null;
  const copy = remapActionIds(structuredClone(action));
  const leaf = path[path.length - 1]!;
  const insertPath: ActionPath = [...path.slice(0, -1), leaf + 1];
  return {
    actions: insertAtPath(actions, insertPath, copy),
    newPath: insertPath,
  };
}

/** Insert remapped clones of `actionsToPaste` immediately after `path` (in order). */
export function pasteManyAfterAtPath(
  actions: MacroAction[],
  path: ActionPath,
  actionsToPaste: MacroAction[],
): { actions: MacroAction[]; newPath: ActionPath } | null {
  if (path.length === 0 || actionsToPaste.length === 0) return null;
  let next = actions;
  let lastPath = path;
  for (const action of actionsToPaste) {
    const result = pasteAfterAtPath(next, lastPath, action);
    if (!result) return null;
    next = result.actions;
    lastPath = result.newPath;
  }
  return { actions: next, newPath: lastPath };
}

/** Clone action at path and insert the copy immediately after. */
export function duplicateAtPath(
  actions: MacroAction[],
  path: ActionPath,
): { actions: MacroAction[]; newPath: ActionPath } | null {
  const src = getAtPath(actions, path);
  if (!src || path.length === 0) return null;
  const copy = remapActionIds(structuredClone(src));
  const leaf = path[path.length - 1]!;
  const insertPath: ActionPath = [...path.slice(0, -1), leaf + 1];
  return {
    actions: insertAtPath(actions, insertPath, copy),
    newPath: insertPath,
  };
}

export function appendChild(
  actions: MacroAction[],
  parentPath: ActionPath,
  branch: "then" | "else" | "body",
  child: MacroAction,
): MacroAction[] {
  const parent = getAtPath(actions, parentPath);
  if (!parent) return actions;
  if (parent.type === "control.if" && (branch === "then" || branch === "else")) {
    const updated: MacroAction = {
      ...parent,
      then: branch === "then" ? [...(parent.then ?? []), child] : parent.then,
      else: branch === "else" ? [...(parent.else ?? []), child] : parent.else,
    };
    return updateAtPath(actions, parentPath, updated);
  }
  if (parent.type === "control.while" && branch === "body") {
    const updated: MacroAction = {
      ...parent,
      body: [...(parent.body ?? []), child],
    };
    return updateAtPath(actions, parentPath, updated);
  }
  if (
    (parent.type === "meta.group" || parent.type === "click.loop") &&
    branch === "body"
  ) {
    const updated: MacroAction = {
      ...parent,
      actions: [...(parent.actions ?? []), child],
    };
    return updateAtPath(actions, parentPath, updated);
  }
  return actions;
}

export function moveInParent(
  actions: MacroAction[],
  path: ActionPath,
  dir: -1 | 1,
): MacroAction[] | null {
  const leaf = path[path.length - 1];
  const to = leaf + dir;
  if (to < 0) return null;

  let siblingCount = 0;
  if (path.length === 1) {
    siblingCount = actions.length;
  } else {
    const branch = path[path.length - 2];
    const ifPath = path.slice(0, -2);
    const parent = getAtPath(actions, ifPath);
    const list = parent ? controlBranchList(parent, branch) : null;
    if (!list) return null;
    siblingCount = list.length;
  }
  if (to >= siblingCount) return null;

  return rewriteList(actions, path, (list, idx) => {
    const next = list.slice();
    const [item] = next.splice(idx, 1);
    next.splice(to, 0, item);
    return next;
  });
}

/** Reorder within the list identified by `parentPath` (empty = root). */
export function reorderInParent(
  actions: MacroAction[],
  parentPath: ActionPath,
  from: number,
  to: number,
): MacroAction[] {
  if (from === to) return actions;
  if (parentPath.length === 0) {
    return reorderTopLevel(actions, from, to);
  }
  return rewriteList(actions, [...parentPath, from], (list, idx) => {
    if (to < 0 || to >= list.length) return list;
    const next = list.slice();
    const [item] = next.splice(idx, 1);
    next.splice(to, 0, item);
    return next;
  });
}

/** Reorder a top-level action from `from` to `to` (absolute indices). */
export function reorderTopLevel(
  actions: MacroAction[],
  from: number,
  to: number,
): MacroAction[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= actions.length ||
    to >= actions.length
  ) {
    return actions;
  }
  const next = actions.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Reorder within the same parent list (root or if branch). */
export function reorderAtPath(
  actions: MacroAction[],
  fromPath: ActionPath,
  toPath: ActionPath,
): MacroAction[] {
  const fromParent = fromPath.slice(0, -1);
  const toParent = toPath.slice(0, -1);
  if (!pathsEqual(fromParent, toParent)) {
    return moveAtPath(actions, fromPath, toPath) ?? actions;
  }
  const fromIdx = fromPath[fromPath.length - 1]!;
  const toIdx = toPath[toPath.length - 1]!;
  if (fromIdx === toIdx) return actions;

  return rewriteList(actions, fromPath, (list) => {
    if (fromIdx < 0 || fromIdx >= list.length || toIdx < 0 || toIdx >= list.length) {
      return list;
    }
    const next = list.slice();
    const [item] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, item);
    return next;
  });
}

/** True if `ancestor` is a strict prefix of `path` (moving into own subtree). */
export function isAncestorPath(ancestor: ActionPath, path: ActionPath): boolean {
  if (ancestor.length >= path.length) return false;
  return ancestor.every((n, i) => path[i] === n);
}

/** Adjust `target` after removing the action at `removed`. */
export function adjustPathAfterRemove(
  removed: ActionPath,
  target: ActionPath,
): ActionPath {
  if (removed.length === 0 || target.length === 0) return target;
  const out = target.slice();
  const rParentLen = removed.length - 1;
  const rIdx = removed[rParentLen]!;
  if (out.length <= rParentLen) return out;
  const sameParent = removed
    .slice(0, rParentLen)
    .every((n, i) => out[i] === n);
  if (sameParent && out[rParentLen]! > rIdx) {
    out[rParentLen] = out[rParentLen]! - 1;
  }
  return out;
}

/**
 * Move an action across parents (e.g. root ↔ if.then / if.else).
 * `toPath` is the destination index path after the move.
 */
export function moveAtPath(
  actions: MacroAction[],
  fromPath: ActionPath,
  toPath: ActionPath,
): MacroAction[] | null {
  if (fromPath.length === 0 || toPath.length === 0) return null;
  if (pathsEqual(fromPath, toPath)) return null;
  if (isAncestorPath(fromPath, toPath)) return null;

  const fromParent = fromPath.slice(0, -1);
  const toParent = toPath.slice(0, -1);
  const fromIdx = fromPath[fromPath.length - 1]!;
  const toIdx = toPath[toPath.length - 1]!;

  if (pathsEqual(fromParent, toParent)) {
    if (fromIdx === toIdx) return actions;
    return rewriteList(actions, fromPath, (list) => {
      if (fromIdx < 0 || fromIdx >= list.length || toIdx < 0 || toIdx >= list.length) {
        return list;
      }
      const next = list.slice();
      const [item] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, item);
      return next;
    });
  }

  const src = getAtPath(actions, fromPath);
  if (!src) return null;

  const without = removeAtPath(actions, fromPath);
  const insertPath = adjustPathAfterRemove(fromPath, toPath);
  if (insertPath.length === 0) return null;
  const leaf = insertPath[insertPath.length - 1]!;
  const parent = insertPath.slice(0, -1);
  let max = 0;
  if (parent.length === 0) {
    max = without.length;
  } else {
    const branch = parent[parent.length - 1];
    const ifPath = parent.slice(0, -1);
    const node = getAtPath(without, ifPath);
    const list = node ? controlBranchList(node, branch) : null;
    if (!list) return null;
    max = list.length;
  }
  const clamped: ActionPath = [
    ...parent,
    Math.max(0, Math.min(leaf, max)),
  ];
  return insertAtPath(without, clamped, src);
}

function rewriteList(
  actions: MacroAction[],
  path: ActionPath,
  f: (list: MacroAction[], leafIndex: number) => MacroAction[],
): MacroAction[] {
  function go(list: MacroAction[], at: number): MacroAction[] {
    if (at === path.length - 1) {
      return f(list, path[at]);
    }
    const idx = path[at];
    return list.map((action, i) => {
      if (i !== idx) return action;
      const branch = path[at + 1];
      const childList = controlBranchList(action, branch);
      if (!childList) return action;
      const nextList = go(childList, at + 2);
      return withControlBranch(action, branch, nextList) ?? action;
    });
  }
  return go(actions, 0);
}
