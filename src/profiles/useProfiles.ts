import { useCallback, useEffect, useState } from "react";
import {
  PROFILE_CHANGE_EVENT,
  getActiveProfile,
  getActiveProfileId,
  getActiveProfileVars,
  listProfiles,
} from "./profileStore";
import type { AppProfile } from "./types";

export function useProfiles() {
  const [profiles, setProfiles] = useState<AppProfile[]>(() => listProfiles());
  const [activeId, setActiveId] = useState<string | null>(() =>
    getActiveProfileId(),
  );
  const [activeVars, setActiveVars] = useState<Record<string, string>>(() =>
    getActiveProfileVars(),
  );

  const refresh = useCallback(() => {
    setProfiles(listProfiles());
    setActiveId(getActiveProfileId());
    setActiveVars(getActiveProfileVars());
  }, []);

  useEffect(() => {
    const onChange = () => refresh();
    window.addEventListener(PROFILE_CHANGE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(PROFILE_CHANGE_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, [refresh]);

  return {
    profiles,
    activeId,
    activeProfile: getActiveProfile(),
    activeVars,
    refresh,
  };
}
