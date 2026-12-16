import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export type PackItem = {
  kind: "macro" | "clicker" | string;
  id: string;
};

export type PackZipPeek = {
  name: string;
  items: PackItem[];
  packedMacros: string[];
  packedClickers: string[];
};

export type PackZipImportPreview = {
  name: string;
  macroIds: string[];
  clickerIds: string[];
  missingMacros: string[];
  missingClickers: string[];
  remappedMacros: Record<string, string>;
  remappedClickers: Record<string, string>;
  replaceColliding: boolean;
};

type PackManifestDto = {
  schemaVersion: number;
  kind: string;
  name: string;
  items: PackItem[];
};

type PackImportDto = {
  name: string;
  macroIds: string[];
  clickerIds: string[];
  missingMacros: string[];
  missingClickers: string[];
  remappedMacros: Record<string, string>;
  remappedClickers: Record<string, string>;
};

function sanitizeStem(id: string): string {
  const out = id.replace(/[^a-zA-Z0-9\-_.]/g, "_");
  return out || "item";
}

/** Export selected library rows as a shareable pack ZIP. */
export async function exportPackZip(opts: {
  name: string;
  macroIds: string[];
  clickerIds: string[];
}): Promise<{ ok: boolean; packedMacros: string[]; packedClickers: string[] }> {
  const safe =
    opts.name.replace(/[^\w\-]+/g, "-").toLowerCase() || "pack";
  const path = await save({
    defaultPath: `caster-pack-${safe}.zip`,
    filters: [{ name: "ZIP", extensions: ["zip"] }],
  });
  if (!path) return { ok: false, packedMacros: [], packedClickers: [] };
  const packed = await invoke<PackManifestDto>("export_pack_zip", {
    path,
    name: opts.name.trim() || "Pack",
    macroIds: opts.macroIds,
    clickerIds: opts.clickerIds,
  });
  const macros = (packed.items ?? [])
    .filter((i) => i.kind === "macro")
    .map((i) => i.id);
  const clickers = (packed.items ?? [])
    .filter((i) => i.kind === "clicker")
    .map((i) => i.id);
  return { ok: true, packedMacros: macros, packedClickers: clickers };
}

/** Pick zip → peek preview (no write). */
export async function pickAndPeekPackZip(opts: {
  knownMacroIds: Set<string>;
  knownClickerIds: Set<string>;
}): Promise<
  | { status: "ok"; path: string; preview: PackZipImportPreview }
  | { status: "cancel" }
  | { status: "invalid" }
> {
  const path = await open({
    multiple: false,
    filters: [{ name: "ZIP", extensions: ["zip"] }],
  });
  if (!path || Array.isArray(path)) return { status: "cancel" };
  try {
    const peek = await invoke<PackZipPeek>("peek_pack_zip", { path });
    const items = peek.items ?? [];
    const macroIds = items
      .filter((i) => i.kind === "macro")
      .map((i) => i.id);
    const clickerIds = items
      .filter((i) => i.kind === "clicker")
      .map((i) => i.id);
    const packedM = new Set(peek.packedMacros ?? []);
    const packedC = new Set(peek.packedClickers ?? []);
    const collidingMacros = macroIds.filter((id) => opts.knownMacroIds.has(id));
    const collidingClickers = clickerIds.filter((id) =>
      opts.knownClickerIds.has(id),
    );
    return {
      status: "ok",
      path,
      preview: {
        name: peek.name || "Pack",
        macroIds,
        clickerIds,
        missingMacros: macroIds.filter((id) => !packedM.has(sanitizeStem(id))),
        missingClickers: clickerIds.filter(
          (id) => !packedC.has(sanitizeStem(id)),
        ),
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

/** Write pack contents into the library. */
export async function commitPackZipImport(
  path: string,
  replaceColliding = false,
): Promise<PackZipImportPreview | null> {
  const dto = await invoke<PackImportDto>("import_pack_zip", {
    path,
    replaceColliding,
  });
  return {
    name: dto.name,
    macroIds: dto.macroIds ?? [],
    clickerIds: dto.clickerIds ?? [],
    missingMacros: dto.missingMacros ?? [],
    missingClickers: dto.missingClickers ?? [],
    remappedMacros: dto.remappedMacros ?? {},
    remappedClickers: dto.remappedClickers ?? {},
    replaceColliding,
  };
}
