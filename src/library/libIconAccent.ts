/** Short tokens persisted in `LibraryItemDto.icon` (Rust keeps ≤8 chars). */

export const LIB_ICON_ACCENTS = [
  "amber",
  "coral",
  "mint",
  "sky",
  "violet",
  "rose",
] as const;

export type LibIconAccent = (typeof LIB_ICON_ACCENTS)[number];

const ACCENT_SET = new Set<string>(LIB_ICON_ACCENTS);

export function parseLibIconAccent(
  icon: string | null | undefined,
): LibIconAccent | null {
  if (!icon) return null;
  const token = icon.trim().toLowerCase();
  return ACCENT_SET.has(token) ? (token as LibIconAccent) : null;
}

export function libIconAccentClass(
  accent: LibIconAccent | null | undefined,
): string | undefined {
  return accent ? `caster-lib-kind--accent-${accent}` : undefined;
}
