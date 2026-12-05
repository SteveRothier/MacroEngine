import { useEffect, useState } from "react";
import { useT } from "../i18n";

const STORAGE_KEY = "caster.tips.macroEditor.v1";

type TipId = "record" | "trigger" | "complex";

const TIP_ORDER: TipId[] = ["record", "trigger", "complex"];

function loadDismissed(): Set<TipId> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as TipId[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveDismissed(ids: Set<TipId>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

/** Soft onboarding: up to 3 dismissable tips under the editor strip. */
export function MacroEditorTips() {
  const t = useT();
  const [dismissed, setDismissed] = useState<Set<TipId>>(() => loadDismissed());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
  }, []);

  if (!ready) return null;

  const tip = TIP_ORDER.find((id) => !dismissed.has(id));
  if (!tip) return null;

  const message =
    tip === "record"
      ? t("macros.tips.record")
      : tip === "trigger"
        ? t("macros.tips.trigger")
        : t("macros.tips.complex");

  return (
    <div className="caster-editor-tip" role="status">
      <p>{message}</p>
      <button
        type="button"
        className="caster-btn caster-btn-ghost caster-btn-sm"
        onClick={() => {
          const next = new Set(dismissed);
          next.add(tip);
          setDismissed(next);
          saveDismissed(next);
        }}
      >
        {t("macros.tips.dismiss")}
      </button>
    </div>
  );
}
