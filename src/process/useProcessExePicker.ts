import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  normalizeExeName,
  type ProcessFilter,
} from "./types";

export type ProcessExeEntry = {
  name: string;
  path: string;
  iconDataUrl?: string | null;
};

export type ProcessExeRow = ProcessExeEntry & {
  foreground: boolean;
  inFilter: boolean;
};

const POLL_MS = 2000;
/** Cap base64 icons kept in React state (WebView OOM guard). */
const MAX_LIVE_ICONS = 24;
const MAX_ICON_CHARS = 48_000;

/** Live visible exes + foreground for the process filter picker. */
export function useProcessExePicker(
  listedNames: string[],
  opts?: { enabled?: boolean },
) {
  const enabled = opts?.enabled !== false;
  const [liveEntries, setLiveEntries] = useState<ProcessExeEntry[]>([]);
  const [foregroundExe, setForegroundExe] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const listed = useMemo(
    () => new Set(listedNames.map((n) => normalizeExeName(n))),
    [listedNames],
  );

  const listedRef = useRef(listed);
  listedRef.current = listed;

  const refresh = useCallback(async (refreshOpts?: { quiet?: boolean }) => {
    if (!refreshOpts?.quiet) setLoading(true);
    try {
      const [entries, fg] = await Promise.all([
        invoke<ProcessExeEntry[]>("list_process_exe_entries"),
        invoke<string | null>("get_foreground_exe").catch(() => null),
      ]);
      const fgName = fg ? normalizeExeName(fg) : null;
      const prefer = listedRef.current;
      let iconsKept = 0;
      const byName = new Map<string, ProcessExeEntry>();
      for (const e of entries ?? []) {
        const name = normalizeExeName(e.name || e.path);
        if (!name || byName.has(name)) continue;
        const rawIcon = e.iconDataUrl ?? null;
        // Prefer icons for filter members + foreground; hard-cap the rest.
        // Shipping every window icon as a data-URL every poll OOMs WebView2.
        let iconDataUrl: string | null = null;
        if (rawIcon && rawIcon.length <= MAX_ICON_CHARS) {
          const priority = prefer.has(name) || name === fgName;
          if (priority || iconsKept < MAX_LIVE_ICONS) {
            iconDataUrl = rawIcon;
            iconsKept += 1;
          }
        }
        byName.set(name, {
          name,
          path: e.path,
          iconDataUrl,
        });
      }
      setLiveEntries(
        [...byName.values()].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setForegroundExe(fgName);
    } catch {
      setLiveEntries([]);
      setForegroundExe(null);
    } finally {
      if (!refreshOpts?.quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = window.setInterval(() => void refresh({ quiet: true }), POLL_MS);
    return () => window.clearInterval(id);
  }, [enabled, refresh]);

  const rows = useMemo((): ProcessExeRow[] => {
    const mapped: ProcessExeRow[] = liveEntries.map((e) => ({
      ...e,
      foreground: e.name === foregroundExe,
      inFilter: listed.has(e.name),
    }));
    if (
      foregroundExe &&
      !mapped.some((r) => r.name === foregroundExe)
    ) {
      mapped.unshift({
        name: foregroundExe,
        path: foregroundExe,
        iconDataUrl: null,
        foreground: true,
        inFilter: listed.has(foregroundExe),
      });
    }
    mapped.sort((a, b) => {
      if (a.foreground !== b.foreground) return a.foreground ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return mapped;
  }, [liveEntries, listed, foregroundExe]);

  const iconsByName = useMemo(() => {
    const map = new Map<string, string | null | undefined>();
    for (const e of liveEntries) {
      if (!e.iconDataUrl) continue;
      map.set(e.name, e.iconDataUrl);
      if (e.name.endsWith(".exe")) {
        map.set(e.name.slice(0, -4), e.iconDataUrl);
      } else {
        map.set(`${e.name}.exe`, e.iconDataUrl);
      }
    }
    return map;
  }, [liveEntries]);

  return { rows, iconsByName, loading, refresh, listed };
}

export function addProcessName(
  localFilter: ProcessFilter,
  raw: string,
): ProcessFilter | null {
  const name = normalizeExeName(raw);
  if (!name || localFilter.names.some((n) => normalizeExeName(n) === name)) {
    return null;
  }
  return {
    ...localFilter,
    names: [...localFilter.names, name],
  };
}

export function removeProcessName(
  localFilter: ProcessFilter,
  raw: string,
): ProcessFilter {
  const name = normalizeExeName(raw);
  return {
    ...localFilter,
    names: localFilter.names.filter((n) => normalizeExeName(n) !== name),
  };
}

export function withLocalEnabled(filter: ProcessFilter): ProcessFilter {
  return filter.enabled ? filter : { ...filter, enabled: true };
}
