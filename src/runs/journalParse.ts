/** Split a stamped journal line into clock + body. */
export function splitJournalStamp(text: string): {
  time: string | null;
  body: string;
} {
  const match = text.match(/^\[(\d{2}:\d{2}:\d{2})\]\s*(.*)$/);
  if (!match) return { time: null, body: text };
  return { time: match[1] ?? null, body: match[2] ?? "" };
}

export function journalLineMatches(text: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return text.toLowerCase().includes(q);
}
