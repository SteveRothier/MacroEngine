import { normalizeExeName } from "./types";

const STORAGE_KEY = "caster.process.recentExes";
const MAX_RECENT = 5;

export type RecentExe = {
  name: string;
  iconDataUrl?: string | null;
};

function parseStored(raw: string | null): RecentExe[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: RecentExe[] = [];
    for (const x of parsed) {
      if (typeof x === "string" && x.trim()) {
        const name = normalizeExeName(x);
        if (name) out.push({ name, iconDataUrl: null });
        continue;
      }
      if (
        x &&
        typeof x === "object" &&
        typeof (x as { name?: unknown }).name === "string"
      ) {
        const name = normalizeExeName((x as { name: string }).name);
        if (!name) continue;
        const icon =
          typeof (x as { iconDataUrl?: unknown }).iconDataUrl === "string"
            ? (x as { iconDataUrl: string }).iconDataUrl
            : null;
        out.push({ name, iconDataUrl: icon });
      }
    }
    return out.slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function writeStored(list: RecentExe[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore quota / private mode */
  }
}

export function readRecentExes(): RecentExe[] {
  try {
    const fromLocal = parseStored(localStorage.getItem(STORAGE_KEY));
    if (fromLocal.length > 0) return fromLocal;
    const fromSession = parseStored(sessionStorage.getItem(STORAGE_KEY));
    if (fromSession.length > 0) {
      writeStored(fromSession);
      return fromSession;
    }
    return [];
  } catch {
    return [];
  }
}

export function pushRecentExe(
  name: string,
  iconDataUrl?: string | null,
): RecentExe[] {
  const n = normalizeExeName(name);
  if (!n) return readRecentExes();
  const prev = readRecentExes();
  const existing = prev.find((x) => x.name === n);
  const icon = iconDataUrl ?? existing?.iconDataUrl ?? null;
  const next = [
    { name: n, iconDataUrl: icon },
    ...prev.filter((x) => x.name !== n),
  ].slice(0, MAX_RECENT);
  writeStored(next);
  return next;
}

/** Merge live icons into stored recents (keeps order). */
export function mergeRecentIcons(
  recent: RecentExe[],
  iconsByName: Map<string, string | null | undefined>,
): RecentExe[] {
  let changed = false;
  const next = recent.map((r) => {
    const live = lookupIcon(iconsByName, r.name);
    if (live && live !== r.iconDataUrl) {
      changed = true;
      return { ...r, iconDataUrl: live };
    }
    return r;
  });
  if (!changed) return recent;
  writeStored(next);
  return next;
}

export function lookupIcon(
  iconsByName: Map<string, string | null | undefined>,
  raw: string,
): string | null {
  const n = normalizeExeName(raw);
  if (!n) return null;
  const direct = iconsByName.get(n);
  if (direct) return direct;
  if (n.endsWith(".exe")) {
    const alt = iconsByName.get(n.slice(0, -4));
    if (alt) return alt;
  } else {
    const alt = iconsByName.get(`${n}.exe`);
    if (alt) return alt;
  }
  return null;
}
