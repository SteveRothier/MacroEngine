import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getProfile, saveProfile } from "./profileStore";
import { sanitizeProfile, type AppProfile } from "./types";

export const PROFILE_EXPORT_SCHEMA = 1;

export type ProfileExportFile = {
  schemaVersion: number;
  profile: AppProfile;
  macroIds: string[];
  clickerPresetIds: string[];
};

export type ProfileImportPreview = {
  profile: AppProfile;
  macroIds: string[];
  clickerPresetIds: string[];
  missingMacros: string[];
  missingClickers: string[];
  replacesExisting: boolean;
};

export function buildExportPayload(profile: AppProfile): ProfileExportFile {
  return {
    schemaVersion: PROFILE_EXPORT_SCHEMA,
    profile: {
      ...profile,
      enabled: false,
    },
    macroIds: [...profile.macroIds],
    clickerPresetIds: [...profile.clickerPresetIds],
  };
}

export function parseProfileExport(
  raw: unknown,
  existingIds: Set<string>,
  knownMacroIds: Set<string>,
  knownClickerIds: Set<string>,
): ProfileImportPreview | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const profileRaw =
    o.profile && typeof o.profile === "object"
      ? o.profile
      : // Allow bare AppProfile for convenience
        o;
  const profile = sanitizeProfile(profileRaw);
  if (!profile) return null;
  const macroIds = Array.isArray(o.macroIds)
    ? o.macroIds.filter((x): x is string => typeof x === "string")
    : profile.macroIds;
  const clickerPresetIds = Array.isArray(o.clickerPresetIds)
    ? o.clickerPresetIds.filter((x): x is string => typeof x === "string")
    : profile.clickerPresetIds;
  const merged: AppProfile = {
    ...profile,
    macroIds,
    clickerPresetIds,
    enabled: false,
  };
  return {
    profile: merged,
    macroIds,
    clickerPresetIds,
    missingMacros: macroIds.filter((id) => !knownMacroIds.has(id)),
    missingClickers: clickerPresetIds.filter((id) => !knownClickerIds.has(id)),
    replacesExisting: existingIds.has(merged.id),
  };
}

export async function exportProfileToFile(profile: AppProfile): Promise<boolean> {
  const safe = profile.name.replace(/[^\w\-]+/g, "-").toLowerCase() || "profile";
  const path = await save({
    defaultPath: `caster-profile-${safe}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!path) return false;
  const body = JSON.stringify(buildExportPayload(profile), null, 2);
  await invoke("write_text_file", { path, contents: body });
  return true;
}

export async function pickAndParseProfileImport(opts: {
  existingIds: Set<string>;
  knownMacroIds: Set<string>;
  knownClickerIds: Set<string>;
}): Promise<
  | { status: "ok"; preview: ProfileImportPreview }
  | { status: "cancel" }
  | { status: "invalid" }
> {
  const path = await open({
    multiple: false,
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (!path || Array.isArray(path)) return { status: "cancel" };
  const text = await invoke<string>("read_text_file", { path });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: "invalid" };
  }
  const preview = parseProfileExport(
    parsed,
    opts.existingIds,
    opts.knownMacroIds,
    opts.knownClickerIds,
  );
  if (!preview) return { status: "invalid" };
  return { status: "ok", preview };
}

/** Apply preview: overwrite same id or insert as-is. */
export function commitProfileImport(preview: ProfileImportPreview): AppProfile {
  const existing = getProfile(preview.profile.id);
  const next: AppProfile = {
    ...preview.profile,
    enabled: existing?.enabled ?? false,
  };
  return saveProfile(next);
}

export type ProfileZipImportPreview = ProfileImportPreview & {
  remappedMacros: Record<string, string>;
  remappedClickers: Record<string, string>;
  replaceColliding: boolean;
};

type ZipImportDto = {
  profile: unknown;
  macroIds: string[];
  clickerPresetIds: string[];
  missingMacros: string[];
  missingClickers: string[];
  remappedMacros: Record<string, string>;
  remappedClickers: Record<string, string>;
};

export async function exportProfileZip(profile: AppProfile): Promise<{
  ok: boolean;
  missingMacros: string[];
  missingClickers: string[];
}> {
  const safe = profile.name.replace(/[^\w\-]+/g, "-").toLowerCase() || "profile";
  const path = await save({
    defaultPath: `caster-profile-${safe}.zip`,
    filters: [{ name: "ZIP", extensions: ["zip"] }],
  });
  if (!path) return { ok: false, missingMacros: [], missingClickers: [] };
  const toExport = {
    ...profile,
    enabled: false,
  };
  const packed = await invoke<{
    macroIds: string[];
    clickerPresetIds: string[];
  }>("export_profile_zip", {
    path,
    profile: toExport,
    macroIds: profile.macroIds,
    clickerPresetIds: profile.clickerPresetIds,
  });
  return {
    ok: true,
    missingMacros: profile.macroIds.filter((id) => !packed.macroIds.includes(id)),
    missingClickers: profile.clickerPresetIds.filter(
      (id) => !packed.clickerPresetIds.includes(id),
    ),
  };
}

type ZipPeekDto = {
  profile: unknown;
  macroIds: string[];
  clickerPresetIds: string[];
  packedMacros: string[];
  packedClickers: string[];
};

/** Pick zip → peek preview (no write). Caller confirms then `commitProfileZipImport`. */
export async function pickAndPeekProfileZip(opts: {
  existingIds: Set<string>;
  knownMacroIds: Set<string>;
  knownClickerIds: Set<string>;
}): Promise<
  | {
      status: "ok";
      path: string;
      preview: ProfileZipImportPreview;
    }
  | { status: "cancel" }
  | { status: "invalid" }
> {
  const path = await open({
    multiple: false,
    filters: [{ name: "ZIP", extensions: ["zip"] }],
  });
  if (!path || Array.isArray(path)) return { status: "cancel" };
  try {
    const peek = await invoke<ZipPeekDto>("peek_profile_zip", { path });
    const profile = sanitizeProfile(peek.profile);
    if (!profile) return { status: "invalid" };
    const macroIds = peek.macroIds?.length ? peek.macroIds : profile.macroIds;
    const clickerPresetIds = peek.clickerPresetIds?.length
      ? peek.clickerPresetIds
      : profile.clickerPresetIds;
    const packedM = new Set(peek.packedMacros ?? []);
    const packedC = new Set(peek.packedClickers ?? []);
    const collidingMacros = macroIds.filter((id) => opts.knownMacroIds.has(id));
    const collidingClickers = clickerPresetIds.filter((id) =>
      opts.knownClickerIds.has(id),
    );
    return {
      status: "ok",
      path,
      preview: {
        profile: {
          ...profile,
          macroIds,
          clickerPresetIds,
          enabled: false,
        },
        macroIds,
        clickerPresetIds,
        missingMacros: macroIds.filter((id) => !packedM.has(sanitizeStem(id))),
        missingClickers: clickerPresetIds.filter(
          (id) => !packedC.has(sanitizeStem(id)),
        ),
        replacesExisting: opts.existingIds.has(profile.id),
        remappedMacros: Object.fromEntries(
          collidingMacros.map((id) => [id, `${id} (import)`]),
        ),
        remappedClickers: Object.fromEntries(
          collidingClickers.map((id) => [id, `${id} (import)`]),
        ),
        replaceColliding: false,
      },
    };
  } catch {
    return { status: "invalid" };
  }
}

function sanitizeStem(id: string): string {
  const out = id.replace(/[^a-zA-Z0-9\-_.]/g, "_");
  return out || "item";
}

/** Write library payloads then return remapped profile for localStorage. */
export async function commitProfileZipImport(
  path: string,
  existingIds: Set<string>,
  replaceColliding = false,
): Promise<ProfileZipImportPreview | null> {
  const dto = await invoke<ZipImportDto>("import_profile_zip", {
    path,
    replaceColliding,
  });
  const profile = sanitizeProfile(dto.profile);
  if (!profile) return null;
  const merged: AppProfile = {
    ...profile,
    macroIds: dto.macroIds ?? profile.macroIds,
    clickerPresetIds: dto.clickerPresetIds ?? profile.clickerPresetIds,
    enabled: false,
  };
  return {
    profile: merged,
    macroIds: merged.macroIds,
    clickerPresetIds: merged.clickerPresetIds,
    missingMacros: dto.missingMacros ?? [],
    missingClickers: dto.missingClickers ?? [],
    replacesExisting: existingIds.has(merged.id),
    remappedMacros: dto.remappedMacros ?? {},
    remappedClickers: dto.remappedClickers ?? {},
    replaceColliding,
  };
}
