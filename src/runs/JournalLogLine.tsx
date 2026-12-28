import type { ReactNode } from "react";
import { useT } from "../i18n";
import type { JournalLine, JournalLogLevel } from "./useEngineLog";
import { splitJournalStamp } from "./journalParse";

const LEVEL_SHORT: Record<JournalLogLevel, "runs.levelDebugShort" | "runs.levelInfoShort" | "runs.levelWarnShort" | "runs.levelErrorShort"> = {
  debug: "runs.levelDebugShort",
  info: "runs.levelInfoShort",
  warn: "runs.levelWarnShort",
  error: "runs.levelErrorShort",
};

const LEVEL_FULL: Record<JournalLogLevel, "runs.levelDebug" | "runs.levelInfo" | "runs.levelWarn" | "runs.levelError"> = {
  debug: "runs.levelDebug",
  info: "runs.levelInfo",
  warn: "runs.levelWarn",
  error: "runs.levelError",
};

function highlightBody(body: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return body;
  const lower = body.toLowerCase();
  const needle = q.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let hit = lower.indexOf(needle, cursor);
  let key = 0;
  while (hit >= 0) {
    if (hit > cursor) parts.push(body.slice(cursor, hit));
    parts.push(
      <mark key={`h-${key}`} className="caster-journal-mark">
        {body.slice(hit, hit + needle.length)}
      </mark>,
    );
    key += 1;
    cursor = hit + needle.length;
    hit = lower.indexOf(needle, cursor);
  }
  if (cursor < body.length) parts.push(body.slice(cursor));
  return parts.length > 0 ? parts : body;
}

type Props = {
  line: JournalLine;
  query?: string;
  highlighted?: boolean;
};

/** Une ligne de journal : heure, niveau, message. */
export function JournalLogLine({ line, query = "", highlighted = false }: Props) {
  const t = useT();
  const { time, body } = splitJournalStamp(line.text);
  return (
    <div
      className={[
        "caster-journal-line",
        `caster-journal-line--${line.level}`,
        highlighted ? "is-compare-diff" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="caster-journal-line-time">{time ?? "—"}</span>
      <span
        className={`caster-journal-line-level caster-journal-line-level--${line.level}`}
        title={t(LEVEL_FULL[line.level])}
      >
        {t(LEVEL_SHORT[line.level])}
      </span>
      <span className="caster-journal-line-body">{highlightBody(body, query)}</span>
    </div>
  );
}
