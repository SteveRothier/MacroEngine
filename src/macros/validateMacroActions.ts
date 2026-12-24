import {
  flattenTree,
  updateAtPath,
  type ActionPath,
  type MacroAction,
} from "./types";

export type ScreenBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ActionIssueSeverity = "error" | "warning";

export type ActionIssueCode =
  | "offscreen"
  | "negative_delay"
  | "empty_required"
  | "multi_click_points";

export type ActionIssueFix = {
  /** i18n key under macros.validation.* */
  labelKey: string;
  labelParams?: Record<string, string | number>;
  applyAction: (action: MacroAction) => MacroAction;
  /** Screen-pick instead of applying immediately. */
  kind?: "apply" | "recapture";
};

export type ActionIssue = {
  id: string;
  path: ActionPath;
  pathKey: string;
  code: ActionIssueCode;
  severity: ActionIssueSeverity;
  /** i18n key under macros.validation.* */
  messageKey: string;
  messageParams?: Record<string, string | number>;
  /** Primary fix (also first of `fixes`). */
  fix?: ActionIssueFix;
  /** All available fixes (primary + secondary). */
  fixes?: ActionIssueFix[];
};

export type ValidateMacroOptions = {
  screen?: ScreenBounds | null;
};

const DEFAULT_BOUNDS: ScreenBounds = {
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
};

function clampCoord(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function pointOffscreen(
  x: number | null | undefined,
  y: number | null | undefined,
  bounds: ScreenBounds,
): boolean {
  if (x == null || y == null) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
  return (
    x < bounds.x ||
    y < bounds.y ||
    x >= bounds.x + bounds.width ||
    y >= bounds.y + bounds.height
  );
}

function withFixes(
  primary: ActionIssueFix,
  ...rest: ActionIssueFix[]
): Pick<ActionIssue, "fix" | "fixes"> {
  const fixes = [primary, ...rest];
  return { fix: primary, fixes };
}

function pushOffscreenPair(
  issues: ActionIssue[],
  path: ActionPath,
  pathKey: string,
  x: number,
  y: number,
  bounds: ScreenBounds,
  patch: (action: MacroAction, nx: number, ny: number) => MacroAction,
  suffix: string,
): void {
  if (!pointOffscreen(x, y, bounds)) return;
  const maxX = bounds.x + bounds.width - 1;
  const maxY = bounds.y + bounds.height - 1;
  const nextX = clampCoord(x, bounds.x, maxX);
  const nextY = clampCoord(y, bounds.y, maxY);
  const axisX = x < bounds.x || x >= bounds.x + bounds.width;
  const axisY = y < bounds.y || y >= bounds.y + bounds.height;
  const clampFix: ActionIssueFix = axisX && !axisY
    ? {
        labelKey: "macros.validation.fixClampX",
        labelParams: { n: nextX },
        applyAction: (a) => patch(a, nextX, y),
      }
    : axisY && !axisX
      ? {
          labelKey: "macros.validation.fixClampY",
          labelParams: { n: nextY },
          applyAction: (a) => patch(a, x, nextY),
        }
      : {
          labelKey: "macros.validation.fixClamp",
          applyAction: (a) => patch(a, nextX, nextY),
        };
  const recaptureFix: ActionIssueFix = {
    labelKey: "macros.validation.fixRecapture",
    kind: "recapture",
    applyAction: (a) => {
      if (!("x" in a) || !("y" in a)) return a;
      const nx = (a as { x?: number | null }).x;
      const ny = (a as { y?: number | null }).y;
      if (nx == null || ny == null) return a;
      return patch(a, nx, ny);
    },
  };
  issues.push({
    id: `${pathKey}:offscreen${suffix}`,
    path,
    pathKey,
    code: "offscreen",
    severity: "error",
    messageKey:
      axisX && !axisY
        ? "macros.validation.offscreenX"
        : axisY && !axisX
          ? "macros.validation.offscreenY"
          : "macros.validation.offscreen",
    messageParams: {
      x,
      y,
      maxX: bounds.width,
      maxY: bounds.height,
    },
    ...withFixes(clampFix, recaptureFix),
  });
}

function emptyRequired(
  issues: ActionIssue[],
  path: ActionPath,
  pathKey: string,
  field: string,
  value: string | null | undefined,
): void {
  if (value != null && value.trim() !== "") return;
  issues.push({
    id: `${pathKey}:empty:${field}`,
    path,
    pathKey,
    code: "empty_required",
    severity: "error",
    messageKey: "macros.validation.emptyRequired",
    messageParams: { field },
  });
}

function validateAction(
  issues: ActionIssue[],
  path: ActionPath,
  pathKey: string,
  action: MacroAction,
  bounds: ScreenBounds,
): void {
  switch (action.type) {
    case "delay":
      if (action.ms < 0) {
        issues.push({
          id: `${pathKey}:negative_delay`,
          path,
          pathKey,
          code: "negative_delay",
          severity: "error",
          messageKey: "macros.validation.negativeDelay",
          ...withFixes(
            {
              labelKey: "macros.validation.fixDelayZero",
              applyAction: (a) =>
                a.type === "delay" ? { ...a, ms: 0 } : a,
            },
            {
              labelKey: "macros.validation.fixDelay50",
              applyAction: (a) =>
                a.type === "delay" ? { ...a, ms: 50 } : a,
            },
          ),
        });
      }
      break;
    case "mouse.click":
    case "mouse.move":
    case "mouse.down":
    case "mouse.up":
    case "mouse.wheel":
      if (action.x != null && action.y != null) {
        pushOffscreenPair(
          issues,
          path,
          pathKey,
          action.x,
          action.y,
          bounds,
          (a, nx, ny) =>
            "x" in a && "y" in a ? ({ ...a, x: nx, y: ny } as MacroAction) : a,
          "",
        );
      }
      break;
    case "window.click":
      emptyRequired(issues, path, pathKey, "title", action.title);
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x,
        action.y,
        bounds,
        (a, nx, ny) =>
          a.type === "window.click" ? { ...a, x: nx, y: ny } : a,
        "",
      );
      break;
    case "window.key":
      emptyRequired(issues, path, pathKey, "title", action.title);
      emptyRequired(issues, path, pathKey, "key", action.key);
      break;
    case "mouse.multiClick":
      if (action.points.length < 2) {
        issues.push({
          id: `${pathKey}:multi_click_points`,
          path,
          pathKey,
          code: "multi_click_points",
          severity: "error",
          messageKey: "macros.validation.multiClickMinPoints",
        });
      }
      action.points.forEach((pt, i) => {
        pushOffscreenPair(
          issues,
          path,
          `${pathKey}:p${i}`,
          pt.x,
          pt.y,
          bounds,
          (a, nx, ny) => {
            if (a.type !== "mouse.multiClick") return a;
            const points = a.points.map((p, j) =>
              j === i ? { ...p, x: nx, y: ny } : p,
            );
            return { ...a, points };
          },
          `:p${i}`,
        );
      });
      break;
    case "mouse.drag":
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x1,
        action.y1,
        bounds,
        (a, nx, ny) =>
          a.type === "mouse.drag" ? { ...a, x1: nx, y1: ny } : a,
        ":from",
      );
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x2,
        action.y2,
        bounds,
        (a, nx, ny) =>
          a.type === "mouse.drag" ? { ...a, x2: nx, y2: ny } : a,
        ":to",
      );
      break;
    case "screen.pixel":
    case "wait.pixel":
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x,
        action.y,
        bounds,
        (a, nx, ny) =>
          a.type === "screen.pixel" || a.type === "wait.pixel"
            ? { ...a, x: nx, y: ny }
            : a,
        "",
      );
      break;
    case "screen.image":
    case "wait.image":
      emptyRequired(issues, path, pathKey, "path", action.path);
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x,
        action.y,
        bounds,
        (a, nx, ny) =>
          a.type === "screen.image" || a.type === "wait.image"
            ? { ...a, x: nx, y: ny }
            : a,
        "",
      );
      break;
    case "screen.ocr":
      emptyRequired(issues, path, pathKey, "destVar", action.destVar);
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x,
        action.y,
        bounds,
        (a, nx, ny) =>
          a.type === "screen.ocr" ? { ...a, x: nx, y: ny } : a,
        "",
      );
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x2,
        action.y2,
        bounds,
        (a, nx, ny) =>
          a.type === "screen.ocr" ? { ...a, x2: nx, y2: ny } : a,
        ":end",
      );
      break;
    case "wait.ocr":
      emptyRequired(issues, path, pathKey, "contains", action.contains);
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x,
        action.y,
        bounds,
        (a, nx, ny) =>
          a.type === "wait.ocr" ? { ...a, x: nx, y: ny } : a,
        "",
      );
      pushOffscreenPair(
        issues,
        path,
        pathKey,
        action.x2,
        action.y2,
        bounds,
        (a, nx, ny) =>
          a.type === "wait.ocr" ? { ...a, x2: nx, y2: ny } : a,
        ":end",
      );
      break;
    case "http.request":
      emptyRequired(issues, path, pathKey, "url", action.url);
      break;
    case "process.run":
      emptyRequired(issues, path, pathKey, "command", action.command);
      break;
    default:
      break;
  }
}

export function validateMacroActions(
  actions: MacroAction[],
  options?: ValidateMacroOptions,
): ActionIssue[] {
  const bounds = options?.screen ?? DEFAULT_BOUNDS;
  const issues: ActionIssue[] = [];
  for (const row of flattenTree(actions)) {
    const key = row.path.join(".");
    validateAction(issues, row.path, key, row.action, bounds);
  }
  return issues;
}

export function hasBlockingIssues(issues: ActionIssue[]): boolean {
  return issues.some((i) => i.severity === "error");
}

export function issuesForPath(
  issues: ActionIssue[],
  pathKey: string,
): ActionIssue[] {
  return issues.filter((i) => i.pathKey === pathKey);
}

/** Apply one issue fix; returns actions unchanged if no fix. */
export function applyIssueFix(
  actions: MacroAction[],
  issue: ActionIssue,
  fix: ActionIssueFix | undefined = issue.fix,
): MacroAction[] {
  if (!fix || fix.kind === "recapture") return actions;
  const current = flattenTree(actions).find(
    (r) => r.path.join(".") === issue.pathKey,
  )?.action;
  if (!current) return actions;
  return updateAtPath(actions, issue.path, fix.applyAction(current));
}

/** Apply each issue's primary non-recapture fix. */
export function applyAllIssueFixes(
  actions: MacroAction[],
  issues: ActionIssue[],
): MacroAction[] {
  let next = actions;
  for (const issue of issues) {
    if (!issue.fix || issue.fix.kind === "recapture") continue;
    next = applyIssueFix(next, issue, issue.fix);
  }
  return next;
}
