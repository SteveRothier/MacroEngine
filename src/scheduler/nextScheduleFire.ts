/** Mon=bit0 … Sun=bit6; JS getDay(): 0=Sun…6=Sat → schedule bit via Mon-first. */
function scheduleBitFromJsDay(jsDay: number): number {
  // JS: Sun=0 → bit6; Mon=1 → bit0; … Sat=6 → bit5
  if (jsDay === 0) return 1 << 6;
  return 1 << (jsDay - 1);
}

function dayAllowed(weekdays: number | null | undefined, jsDay: number): boolean {
  if (weekdays == null || weekdays === 0 || (weekdays & 0x7f) === 0x7f) {
    return true;
  }
  return (weekdays & scheduleBitFromJsDay(jsDay)) !== 0;
}

/**
 * Next local Date when hour:minute fires given weekday mask.
 * If that time today is still ahead and allowed, returns today; else walks forward.
 */
export function nextScheduleFire(
  hour: number,
  minute: number,
  weekdays?: number | null,
  from: Date = new Date(),
): Date {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  const m = Math.max(0, Math.min(59, Math.floor(minute)));
  const start = new Date(from.getTime());
  for (let offset = 0; offset < 8; offset++) {
    const d = new Date(start);
    d.setDate(start.getDate() + offset);
    d.setHours(h, m, 0, 0);
    if (!dayAllowed(weekdays, d.getDay())) continue;
    if (d.getTime() > from.getTime()) return d;
  }
  // Fallback: +7 days same clock
  const fallback = new Date(start);
  fallback.setDate(start.getDate() + 7);
  fallback.setHours(h, m, 0, 0);
  return fallback;
}

export function formatNextFire(d: Date, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "fr-FR", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}
