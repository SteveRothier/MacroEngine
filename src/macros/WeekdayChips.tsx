import { useLocale, useT } from "../i18n";

/** Mon=bit0 … Sun=bit6; null/undefined = every day. */
type Props = {
  value?: number | null;
  disabled?: boolean;
  onChange: (weekdays: number | null) => void;
};

const LABELS: Record<"fr" | "en", string[]> = {
  fr: ["L", "M", "M", "J", "V", "S", "D"],
  en: ["M", "T", "W", "T", "F", "S", "S"],
};

export function WeekdayChips({ value, disabled, onChange }: Props) {
  const t = useT();
  const { locale } = useLocale();
  const labels = LABELS[locale === "en" ? "en" : "fr"];
  const mask = value == null ? 0x7f : value & 0x7f;
  const everyDay = value == null || mask === 0x7f;

  return (
    <div
      className="weekday-chips"
      role="group"
      aria-label={t("macros.settings.scheduleWeekdays")}
    >
      {labels.map((label, bit) => {
        const on = everyDay || ((mask >> bit) & 1) === 1;
        return (
          <button
            key={bit}
            type="button"
            className={["weekday-chip", on ? "is-on" : ""].filter(Boolean).join(" ")}
            disabled={disabled}
            aria-pressed={on}
            onClick={() => {
              let next = everyDay ? 0 : mask;
              if (everyDay) next = 1 << bit;
              else next = on ? next & ~(1 << bit) : next | (1 << bit);
              if (next === 0 || next === 0x7f) onChange(null);
              else onChange(next);
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
