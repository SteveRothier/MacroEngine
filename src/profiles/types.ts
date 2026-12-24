export type AppProfile = {
  id: string;
  name: string;
  /** Process / exe names suggested for FG filter (soft link). */
  apps: string[];
  macroIds: string[];
  clickerPresetIds: string[];
  initialVars?: Record<string, string>;
  enabled: boolean;
  autoActivate?: boolean;
};

export function emptyProfile(name = "Nouveau profil"): AppProfile {
  return {
    id: crypto.randomUUID(),
    name,
    apps: [],
    macroIds: [],
    clickerPresetIds: [],
    initialVars: {},
    enabled: false,
  };
}

export function sanitizeProfile(raw: unknown): AppProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== "string" || !o.id) return null;
  if (typeof o.name !== "string") return null;
  return {
    id: o.id,
    name: o.name.trim() || "Profil",
    apps: Array.isArray(o.apps)
      ? o.apps.filter((x): x is string => typeof x === "string").map((s) => s.trim()).filter(Boolean)
      : [],
    macroIds: Array.isArray(o.macroIds)
      ? o.macroIds.filter((x): x is string => typeof x === "string")
      : [],
    clickerPresetIds: Array.isArray(o.clickerPresetIds)
      ? o.clickerPresetIds.filter((x): x is string => typeof x === "string")
      : [],
    initialVars:
      o.initialVars && typeof o.initialVars === "object" && !Array.isArray(o.initialVars)
        ? Object.fromEntries(
            Object.entries(o.initialVars as Record<string, unknown>)
              .filter(
                ([k, v]) => typeof k === "string" && k.trim() && typeof v === "string",
              )
              .map(([k, v]) => [k.trim(), String(v)]),
          )
        : {},
    enabled: o.enabled === true,
    autoActivate: o.autoActivate === true,
  };
}
