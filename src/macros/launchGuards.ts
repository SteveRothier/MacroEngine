import { confirmAction } from "../ui";
import {
  getActiveProfile,
  profileOwnsItem,
} from "../profiles/profileStore";
import { macroHasSensitiveActions } from "./sensitiveActions";
import type { MacroAction } from "./types";

export function seedVarsForMacro(
  macroId: string,
): Record<string, string> | undefined {
  const profile = getActiveProfile();
  if (!profile) return undefined;
  const owned =
    profile.macroIds.length === 0 ||
    profileOwnsItem(profile, "macro", macroId);
  if (!owned) return undefined;
  const vars = profile.initialVars ?? {};
  return Object.keys(vars).length > 0 ? vars : undefined;
}

export async function confirmSensitiveLaunch(opts: {
  dryRun: boolean;
  confirmPref: boolean;
  actions: MacroAction[];
  title: string;
  message: string;
  confirmLabel: string;
}): Promise<boolean> {
  if (opts.dryRun) return true;
  if (!opts.confirmPref) return true;
  if (!macroHasSensitiveActions(opts.actions)) return true;
  return confirmAction({
    title: opts.title,
    message: opts.message,
    confirmLabel: opts.confirmLabel,
    danger: true,
  });
}
