import { useEffect, useState } from "react";
import { useT } from "../i18n";

const STORAGE_KEY = "caster.guide.macroClicker.dismissed";

/** Soft guide: when to pick Macro vs Clicker. */
export function MacroClickerGuide() {
  const t = useT();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(STORAGE_KEY) === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  if (dismissed) return null;

  return (
    <div className="caster-macro-clicker-guide" role="note">
      <div className="caster-macro-clicker-guide-body">
        <strong>{t("automations.guide.title")}</strong>
        <p>{t("automations.guide.macro")}</p>
        <p>{t("automations.guide.clicker")}</p>
        <p className="caster-macro-clicker-guide-convert">
          {t("automations.guide.convert")}
        </p>
      </div>
      <button
        type="button"
        className="caster-btn caster-btn-ghost caster-btn-sm"
        onClick={() => {
          try {
            localStorage.setItem(STORAGE_KEY, "1");
          } catch {
            /* ignore */
          }
          setDismissed(true);
        }}
      >
        {t("automations.guide.dismiss")}
      </button>
    </div>
  );
}
