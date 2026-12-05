const STORAGE_KEY = "caster.library.itemTags";

type TagMap = Record<string, string[]>;

function readMap(): TagMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TagMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeMap(map: TagMap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function getLibraryItemTags(id: string): string[] {
  return readMap()[id] ?? [];
}

export function setLibraryItemTags(id: string, tags: string[]) {
  const map = readMap();
  const cleaned = tags.map((t) => t.trim()).filter(Boolean);
  if (cleaned.length === 0) delete map[id];
  else map[id] = cleaned;
  writeMap(map);
}

export function libraryItemMatchesTag(
  id: string,
  needle: string,
  docTags?: string[] | null,
): boolean {
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  const tags = [...(docTags ?? []), ...getLibraryItemTags(id)].map((t) =>
    t.toLowerCase(),
  );
  return tags.some((t) => t.includes(q));
}
