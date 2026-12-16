import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { CalendarClock, RefreshCw } from "lucide-react";
import { useLocale, useT } from "../i18n";
import { WeekdayChips } from "../macros/WeekdayChips";
import type { MacroDocument } from "../macros/types";
import { sanitizeMacroDocument } from "../macros/types";
import { useToast } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { formatNextFire, nextScheduleFire } from "./nextScheduleFire";

type MacroSummary = {
  name: string;
  triggerType?: string | null;
  scheduleHour?: number | null;
  scheduleMinute?: number | null;
  scheduleWeekdays?: number | null;
  locked?: boolean;
};

type LibraryItem = {
  id: string;
  name: string;
  enabled?: boolean;
};

type ScheduleRow = {
  id: string;
  name: string;
  hour: number;
  minute: number;
  weekdays: number | null;
  enabled: boolean;
  locked: boolean;
  nextAt: Date;
};

function pad2(n: number): string {
  return String(Math.max(0, Math.min(99, Math.floor(n)))).padStart(2, "0");
}

export function SchedulerView() {
  const t = useT();
  const { locale } = useLocale();
  const toast = useToast();
  const [rows, setRows] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [summaries, index] = await Promise.all([
        invoke<MacroSummary[]>("list_macro_library").catch(() => [] as MacroSummary[]),
        invoke<{ items: LibraryItem[] }>("get_library_index_cmd", {
          kind: "macro",
        }).catch(() => ({ items: [] as LibraryItem[] })),
      ]);
      const enabledById = new Map(
        (index.items ?? []).map((it) => [it.id, it.enabled !== false]),
      );
      const now = new Date();
      const next: ScheduleRow[] = [];
      for (const s of summaries) {
        if ((s.triggerType ?? "") !== "schedule") continue;
        const hour = s.scheduleHour ?? 0;
        const minute = s.scheduleMinute ?? 0;
        const weekdays =
          s.scheduleWeekdays == null ? null : Number(s.scheduleWeekdays);
        next.push({
          id: s.name,
          name: s.name,
          hour,
          minute,
          weekdays: Number.isFinite(weekdays as number) ? weekdays : null,
          enabled: enabledById.get(s.name) ?? true,
          locked: !!s.locked,
          nextAt: nextScheduleFire(hour, minute, weekdays, now),
        });
      }
      next.sort((a, b) => a.nextAt.getTime() - b.nextAt.getTime());
      setRows(next);
    } catch {
      setRows([]);
      toast.error(t("scheduler.loadFail"));
    } finally {
      setLoading(false);
    }
  }, [t, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const writeTrigger = useCallback(
    async (
      id: string,
      patch: { hour: number; minute: number; weekdays: number | null },
    ) => {
      setBusyId(id);
      try {
        const doc = sanitizeMacroDocument(
          await invoke<MacroDocument>("load_saved_macro", { name: id }),
        );
        if (doc.trigger.type !== "schedule") {
          toast.error(t("scheduler.notSchedule"));
          return;
        }
        const nextDoc: MacroDocument = {
          ...doc,
          trigger: {
            type: "schedule",
            hour: patch.hour,
            minute: patch.minute,
            weekdays: patch.weekdays,
          },
        };
        await invoke("save_saved_macro", { id, doc: nextDoc });
        setRows((prev) =>
          prev
            .map((r) =>
              r.id !== id
                ? r
                : {
                    ...r,
                    hour: patch.hour,
                    minute: patch.minute,
                    weekdays: patch.weekdays,
                    nextAt: nextScheduleFire(
                      patch.hour,
                      patch.minute,
                      patch.weekdays,
                    ),
                  },
            )
            .sort((a, b) => a.nextAt.getTime() - b.nextAt.getTime()),
        );
        toast.success(t("scheduler.saved"));
      } catch {
        toast.error(t("scheduler.saveFail"));
      } finally {
        setBusyId(null);
      }
    },
    [t, toast],
  );

  const toggleEnabled = useCallback(
    async (row: ScheduleRow) => {
      setBusyId(row.id);
      try {
        await invoke("set_library_item_enabled_cmd", {
          kind: "macro",
          id: row.id,
          enabled: !row.enabled,
        });
        setRows((prev) =>
          prev.map((r) =>
            r.id === row.id ? { ...r, enabled: !r.enabled } : r,
          ),
        );
      } catch {
        toast.error(t("scheduler.toggleFail"));
      } finally {
        setBusyId(null);
      }
    },
    [t, toast],
  );

  const upcoming = useMemo(
    () => rows.filter((r) => r.enabled),
    [rows],
  );

  return (
    <div className="caster-scheduler">
      <div className="caster-scheduler-inner">
        <header className="caster-scheduler-head">
          <div>
            <h3 className="caster-settings-section-heading">
              <CalendarClock size={16} aria-hidden />
              {t("scheduler.title")}
            </h3>
            <p className="caster-settings-pane-hint">{t("scheduler.lead")}</p>
          </div>
          <button
            type="button"
            className="caster-btn caster-btn-ghost"
            onClick={() => void load()}
            disabled={loading}
            aria-label={t("scheduler.refresh")}
            title={t("scheduler.refresh")}
          >
            <RefreshCw size={14} aria-hidden />
          </button>
        </header>

        {loading ? (
          <p className="caster-scheduler-empty">{t("scheduler.loading")}</p>
        ) : rows.length === 0 ? (
          <p className="caster-scheduler-empty">{t("scheduler.empty")}</p>
        ) : (
          <ul className="caster-scheduler-list">
            {rows.map((row) => (
              <li
                key={row.id}
                className={[
                  "caster-scheduler-row",
                  row.enabled ? "" : "is-disabled",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <div className="caster-scheduler-row-main">
                  <strong className="caster-scheduler-name">{row.name}</strong>
                  <span className="caster-scheduler-time">
                    {pad2(row.hour)}:{pad2(row.minute)}
                  </span>
                  <span className="caster-scheduler-next">
                    {row.enabled
                      ? t("scheduler.next", {
                          when: formatNextFire(row.nextAt, locale),
                        })
                      : t("scheduler.disabled")}
                  </span>
                </div>

                <div className="caster-scheduler-row-edit">
                  <label className="caster-field caster-scheduler-field">
                    <span>{t("macros.settings.scheduleHour")}</span>
                    <WheelNumberInput
                      className="caster-macro-settings-input"
                      value={row.hour}
                      min={0}
                      max={23}
                      disabled={row.locked || busyId === row.id}
                      aria-label={t("macros.settings.scheduleHour")}
                      onValueChange={(hour) =>
                        void writeTrigger(row.id, {
                          hour: Math.max(0, Math.min(23, Math.floor(hour))),
                          minute: row.minute,
                          weekdays: row.weekdays,
                        })
                      }
                    />
                  </label>
                  <label className="caster-field caster-scheduler-field">
                    <span>{t("macros.settings.scheduleMinute")}</span>
                    <WheelNumberInput
                      className="caster-macro-settings-input"
                      value={row.minute}
                      min={0}
                      max={59}
                      disabled={row.locked || busyId === row.id}
                      aria-label={t("macros.settings.scheduleMinute")}
                      onValueChange={(minute) =>
                        void writeTrigger(row.id, {
                          hour: row.hour,
                          minute: Math.max(0, Math.min(59, Math.floor(minute))),
                          weekdays: row.weekdays,
                        })
                      }
                    />
                  </label>
                  <div className="caster-scheduler-weekdays">
                    <WeekdayChips
                      value={row.weekdays}
                      disabled={row.locked || busyId === row.id}
                      onChange={(weekdays) =>
                        void writeTrigger(row.id, {
                          hour: row.hour,
                          minute: row.minute,
                          weekdays,
                        })
                      }
                    />
                  </div>
                  <label className="caster-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={row.enabled}
                      disabled={row.locked || busyId === row.id}
                      aria-label={t("scheduler.toggleEnable")}
                      onChange={() => void toggleEnabled(row)}
                    />
                    <span className="caster-switch-track" aria-hidden />
                  </label>
                </div>
              </li>
            ))}
          </ul>
        )}

        {upcoming.length > 0 ? (
          <p className="caster-scheduler-summary">
            {t("scheduler.summary", { count: upcoming.length })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
