export type DiffKind = "added" | "removed" | "changed";

export type DiffLine = {
  path: string;
  kind: DiffKind;
  before?: string;
  after?: string;
};

function summarize(value: unknown, max = 120): string {
  if (value === undefined) return "";
  if (value === null) return "null";
  if (typeof value === "string") {
    const s = value.length > max ? `${value.slice(0, max)}…` : value;
    return JSON.stringify(s);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    const s = JSON.stringify(value);
    return s.length > max ? `${s.slice(0, max)}…` : s;
  } catch {
    return String(value);
  }
}

function sameJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return a === b;
  }
}

function pushScalar(
  out: DiffLine[],
  path: string,
  before: unknown,
  after: unknown,
): void {
  if (sameJson(before, after)) return;
  if (before === undefined) {
    out.push({ path, kind: "added", after: summarize(after) });
  } else if (after === undefined) {
    out.push({ path, kind: "removed", before: summarize(before) });
  } else {
    out.push({
      path,
      kind: "changed",
      before: summarize(before),
      after: summarize(after),
    });
  }
}

function actionIdentity(a: unknown, index: number): string {
  if (a && typeof a === "object" && "id" in a) {
    const id = (a as { id?: unknown }).id;
    if (typeof id === "string" && id.trim()) return id;
  }
  if (a && typeof a === "object" && "type" in a) {
    const type = (a as { type?: unknown }).type;
    if (typeof type === "string") return `${type}#${index}`;
  }
  return `#${index}`;
}

function diffActions(
  out: DiffLine[],
  beforeArr: unknown[],
  afterArr: unknown[],
): void {
  const beforeMap = new Map<string, unknown>();
  const afterMap = new Map<string, unknown>();
  beforeArr.forEach((a, i) => beforeMap.set(actionIdentity(a, i), a));
  afterArr.forEach((a, i) => afterMap.set(actionIdentity(a, i), a));

  for (const [key, b] of beforeMap) {
    if (!afterMap.has(key)) {
      out.push({
        path: `actions[${key}]`,
        kind: "removed",
        before: summarize(b),
      });
    }
  }
  for (const [key, a] of afterMap) {
    const b = beforeMap.get(key);
    if (b === undefined) {
      out.push({
        path: `actions[${key}]`,
        kind: "added",
        after: summarize(a),
      });
    } else if (!sameJson(b, a)) {
      const bType =
        b && typeof b === "object" && "type" in b
          ? String((b as { type: unknown }).type)
          : "?";
      const aType =
        a && typeof a === "object" && "type" in a
          ? String((a as { type: unknown }).type)
          : "?";
      out.push({
        path: `actions[${key}]`,
        kind: "changed",
        before: bType,
        after: aType === bType ? summarize(a) : `${bType} → ${aType}`,
      });
    }
  }
}

function asRecord(v: unknown): Record<string, unknown> | null {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  return null;
}

/** Compare two library JSON snapshots (macro or clicker). */
export function diffLibraryJson(
  before: unknown,
  after: unknown,
  kind: "macro" | "clicker",
): DiffLine[] {
  const out: DiffLine[] = [];
  const b = asRecord(before);
  const a = asRecord(after);
  if (!b || !a) {
    if (!sameJson(before, after)) {
      out.push({
        path: "/",
        kind: "changed",
        before: summarize(before),
        after: summarize(after),
      });
    }
    return out;
  }

  if (kind === "macro") {
    pushScalar(out, "name", b.name, a.name);
    pushScalar(out, "trigger", b.trigger, a.trigger);
    pushScalar(out, "vars", b.vars ?? b.variables, a.vars ?? a.variables);
    const bActions = Array.isArray(b.actions) ? b.actions : [];
    const aActions = Array.isArray(a.actions) ? a.actions : [];
    if (bActions.length !== aActions.length) {
      pushScalar(out, "actions.length", bActions.length, aActions.length);
    }
    diffActions(out, bActions, aActions);
    pushScalar(out, "processFilter", b.processFilter, a.processFilter);
    pushScalar(out, "onError", b.onError, a.onError);
    return out;
  }

  // clicker
  pushScalar(out, "name", b.name, a.name);
  pushScalar(out, "trigger", b.trigger, a.trigger);
  const bCfg = asRecord(b.config) ?? b;
  const aCfg = asRecord(a.config) ?? a;
  const keys = [
    "target",
    "button",
    "timing",
    "rate",
    "intervalMs",
    "limits",
    "pixel",
    "zones",
    "processFilter",
    "hotkey",
  ];
  for (const key of keys) {
    pushScalar(out, `config.${key}`, bCfg[key], aCfg[key]);
  }
  // Catch other config keys that differ
  const allKeys = new Set([...Object.keys(bCfg), ...Object.keys(aCfg)]);
  for (const key of allKeys) {
    if (keys.includes(key) || key === "name") continue;
    if (!sameJson(bCfg[key], aCfg[key])) {
      pushScalar(out, `config.${key}`, bCfg[key], aCfg[key]);
    }
  }
  return out;
}
