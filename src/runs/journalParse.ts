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

function journalBody(text: string): string {
  return splitJournalStamp(text).body;
}

/** Current macro run lines use « Name » · … without the word "macro". */
export function journalLineIsMacro(text: string): boolean {
  const body = journalBody(text);
  return (
    /\bmacros?\b/i.test(body) ||
    /Macro\s*[«"]/i.test(body) ||
    /Dry-run\s*[«"]/i.test(body) ||
    /^(Fin|Arrêt)\s*[«"]/i.test(body) ||
    /^«[^»]+»\s*·/.test(body) ||
    /^Enregistrement\b/i.test(body) ||
    /^record (started|stopped)\b/i.test(body) ||
    /^failed to install record hooks$/i.test(body) ||
    /^action (start|end)\b/i.test(body) ||
    /^dry-run skip\b/i.test(body)
  );
}

export function journalLineIsClicker(text: string): boolean {
  const body = journalBody(text);
  return (
    /\bclickers?\b/i.test(body) ||
    /Clicker\s*[«"]/i.test(body) ||
    /^Zone (Start|Stop|Pause)\b/i.test(body) ||
    /^Condition pixel\b/i.test(body)
  );
}
