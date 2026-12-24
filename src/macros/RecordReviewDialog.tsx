import { useMemo, useState } from "react";
import { useT } from "../i18n";
import type { MacroAction } from "./types";

type Props = {
  actions: MacroAction[];
  onConfirm: (next: MacroAction[]) => void;
  onCancel: () => void;
};

function coordOf(a: MacroAction): { x?: number; y?: number } {
  if (
    a.type === "mouse.move" ||
    a.type === "mouse.click" ||
    a.type === "mouse.down" ||
    a.type === "mouse.up"
  ) {
    return {
      x: "x" in a && typeof a.x === "number" ? a.x : undefined,
      y: "y" in a && typeof a.y === "number" ? a.y : undefined,
    };
  }
  return {};
}

export function RecordReviewDialog({ actions, onConfirm, onCancel }: Props) {
  const t = useT();
  const [rows, setRows] = useState(() => actions.map((a) => ({ ...a })));

  const move = (index: number, dir: -1 | 1) => {
    setRows((cur) => {
      const next = cur.slice();
      const j = index + dir;
      if (j < 0 || j >= next.length) return cur;
      const tmp = next[index]!;
      next[index] = next[j]!;
      next[j] = tmp;
      return next;
    });
  };

  const summary = useMemo(() => rows.length, [rows.length]);

  return (
    <div className="macro-record-review" role="dialog" aria-modal="true">
      <div className="macro-record-review-card">
        <header>
          <strong>{t("macros.recordReview.title")}</strong>
          <span>{t("macros.recordReview.count", { count: summary })}</span>
        </header>
        <ul className="macro-record-review-list">
          {rows.map((a, i) => {
            const c = coordOf(a);
            return (
              <li key={a.id}>
                <span className="macro-record-review-idx">{i + 1}</span>
                <span className="macro-record-review-type">{a.type}</span>
                {a.type === "delay" ? (
                  <input
                    type="number"
                    min={0}
                    value={a.ms}
                    onChange={(e) => {
                      const ms = Math.max(0, Number(e.target.value) || 0);
                      setRows((cur) =>
                        cur.map((row, idx) =>
                          idx === i && row.type === "delay"
                            ? { ...row, ms }
                            : row,
                        ),
                      );
                    }}
                  />
                ) : null}
                {c.x != null ? (
                  <input
                    type="number"
                    value={c.x}
                    onChange={(e) => {
                      const x = Math.round(Number(e.target.value) || 0);
                      setRows((cur) =>
                        cur.map((row, idx) =>
                          idx === i && "x" in row ? { ...row, x } : row,
                        ),
                      );
                    }}
                  />
                ) : null}
                {c.y != null ? (
                  <input
                    type="number"
                    value={c.y}
                    onChange={(e) => {
                      const y = Math.round(Number(e.target.value) || 0);
                      setRows((cur) =>
                        cur.map((row, idx) =>
                          idx === i && "y" in row ? { ...row, y } : row,
                        ),
                      );
                    }}
                  />
                ) : null}
                <button type="button" onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button type="button" onClick={() => move(i, 1)}>
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setRows((cur) => cur.filter((_, idx) => idx !== i))
                  }
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <footer>
          <button type="button" className="caster-btn" onClick={onCancel}>
            {t("macros.recordReview.cancel")}
          </button>
          <button
            type="button"
            className="caster-btn caster-btn-primary"
            onClick={() => onConfirm(rows)}
          >
            {t("macros.recordReview.confirm")}
          </button>
        </footer>
      </div>
    </div>
  );
}
