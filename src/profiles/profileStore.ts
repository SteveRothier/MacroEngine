import { emptyProfile, sanitizeProfile, type AppProfile } from "./types";

const STORAGE_KEY = "caster.appProfiles";
const ACTIVE_KEY = "caster.activeProfileId";
const VARS_KEY = "caster.profileInitialVars";
export const PROFILE_CHANGE_EVENT = "caster:profiles-changed";

function notify() {
  try {
    window.dispatchEvent(new CustomEvent(PROFILE_CHANGE_EVENT));
  } catch {
    /* ignore */
  }
}

function readAll(): AppProfile[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeProfile)
      .filter((p): p is AppProfile => p != null);
  } catch {
    return [];
  }
}

function writeAll(profiles: AppProfile[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    /* ignore */
  }
  notify();
}

export function listProfiles(): AppProfile[] {
  return readAll();
}

export function getProfile(id: string): AppProfile | null {
  return readAll().find((p) => p.id === id) ?? null;
}

export function saveProfile(profile: AppProfile): AppProfile {
  const cleaned = sanitizeProfile(profile) ?? emptyProfile(profile.name);
  const all = readAll();
  const i = all.findIndex((p) => p.id === cleaned.id);
  if (i >= 0) all[i] = cleaned;
  else all.push(cleaned);
  writeAll(all);
  if (getActiveProfileId() === cleaned.id) {
    applyActivationSideEffects(cleaned);
  }
  return cleaned;
}

export function deleteProfile(id: string) {
  writeAll(readAll().filter((p) => p.id !== id));
  if (getActiveProfileId() === id) {
    setActiveProfileId(null);
  }
}

export function duplicateProfile(id: string): AppProfile | null {
  const src = getProfile(id);
  if (!src) return null;
  const copy: AppProfile = {
    ...src,
    id: crypto.randomUUID(),
    name: `${src.name} (copie)`,
    enabled: false,
  };
  return saveProfile(copy);
}

export function getActiveProfileId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function getActiveProfile(): AppProfile | null {
  const id = getActiveProfileId();
  if (!id) return null;
  return getProfile(id);
}

function writeActiveVars(vars: Record<string, string> | null) {
  try {
    if (!vars || Object.keys(vars).length === 0) {
      localStorage.removeItem(VARS_KEY);
    } else {
      localStorage.setItem(VARS_KEY, JSON.stringify(vars));
    }
  } catch {
    /* ignore */
  }
}

export function getActiveProfileVars(): Record<string, string> {
  try {
    const raw = localStorage.getItem(VARS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === "string" && typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function applyActivationSideEffects(profile: AppProfile | null) {
  writeActiveVars(profile?.initialVars ?? null);
}

export function setActiveProfileId(id: string | null) {
  const all = readAll();
  const next = all.map((p) => ({
    ...p,
    enabled: id != null && p.id === id,
  }));
  writeAll(next);
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    /* ignore */
  }
  applyActivationSideEffects(id ? next.find((p) => p.id === id) ?? null : null);
  notify();
}

/** Activate (or deactivate if already active). */
export function toggleActivateProfile(id: string): AppProfile | null {
  if (getActiveProfileId() === id) {
    setActiveProfileId(null);
    return null;
  }
  setActiveProfileId(id);
  return getProfile(id);
}

export function profileOwnsItem(
  profile: AppProfile | null | undefined,
  kind: "macro" | "clicker",
  itemId: string,
): boolean {
  if (!profile) return false;
  if (kind === "macro") return profile.macroIds.includes(itemId);
  return profile.clickerPresetIds.includes(itemId);
}
