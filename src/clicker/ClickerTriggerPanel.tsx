import { useT } from "../i18n";
import { Select } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { PointFields } from "../macros/PointFields";
import { WeekdayChips } from "../macros/WeekdayChips";
import type { FileWatchMode, MacroTrigger } from "../macros/types";
import { MANUAL_TRIGGER, type ClickerTrigger } from "./clickerTypes";
import { ClickerMetaTools } from "./ClickerMetaBar";
import type { ClickerEditor } from "./useClickerEditor";

type Props = {
  editor: ClickerEditor;
};

/** Full trigger parity with macros (manual / hotkey / schedule / FG / title / …). */
export function ClickerTriggerPanel({ editor: e }: Props) {
  const t = useT();
  const trigger = e.trigger ?? MANUAL_TRIGGER;
  const kind = trigger.type;
  const locked = e.editDisabled;

  const setKind = (next: MacroTrigger["type"]) => {
    let value: ClickerTrigger;
    switch (next) {
      case "hotkey":
        value = { type: "hotkey", key: "112", mods: undefined };
        break;
      case "mouse":
        value = { type: "mouse", button: "left" };
        break;
      case "schedule":
        value = { type: "schedule", hour: 9, minute: 0, weekdays: 127 };
        break;
      case "foreground_process":
        value = { type: "foreground_process", exe: "" };
        break;
      case "window_title":
        value = { type: "window_title", pattern: "" };
        break;
      case "file_watch":
        value = { type: "file_watch", path: "", mode: "change" };
        break;
      case "clipboard":
        value = { type: "clipboard", contains: null };
        break;
      case "idle":
        value = { type: "idle", idleMs: 60000 };
        break;
      case "pixel":
        value = {
          type: "pixel",
          x: 0,
          y: 0,
          color: "#000000",
          tolerance: 16,
        };
        break;
      default:
        value = MANUAL_TRIGGER;
    }
    void e.setTrigger(value);
  };

  return (
    <div className="caster-clicker-trigger-panel">
      <label className="caster-field">
        <span>{t("clicker.trigger.kind")}</span>
        <Select
          className="caster-select"
          value={kind}
          disabled={locked}
          ariaLabel={t("clicker.trigger.kind")}
          options={[
            { value: "manual", label: t("clicker.trigger.kindManual") },
            { value: "hotkey", label: t("clicker.trigger.kindHotkey") },
            { value: "mouse", label: t("clicker.trigger.kindMouse") },
            { value: "schedule", label: t("clicker.trigger.kindSchedule") },
            {
              value: "foreground_process",
              label: t("clicker.trigger.kindForeground"),
            },
            {
              value: "window_title",
              label: t("clicker.trigger.kindWindowTitle"),
            },
            {
              value: "file_watch",
              label: t("clicker.trigger.kindFileWatch"),
            },
            {
              value: "clipboard",
              label: t("clicker.trigger.kindClipboard"),
            },
            { value: "idle", label: t("clicker.trigger.kindIdle") },
            { value: "pixel", label: t("clicker.trigger.kindPixel") },
          ]}
          onChange={(v) => setKind(v as MacroTrigger["type"])}
        />
      </label>

      {kind === "hotkey" ? <ClickerMetaTools editor={e} /> : null}

      {kind === "mouse" && trigger.type === "mouse" ? (
        <label className="caster-field">
          <span>{t("clicker.trigger.kindMouseButton")}</span>
          <Select
            className="caster-select"
            value={trigger.button}
            disabled={locked}
            ariaLabel={t("clicker.trigger.kindMouseButton")}
            options={[
              { value: "left", label: t("clicker.trigger.kindMouseLeft") },
              { value: "right", label: t("clicker.trigger.kindMouseRight") },
              { value: "middle", label: t("clicker.trigger.kindMouseMiddle") },
            ]}
            onChange={(button) =>
              void e.setTrigger({
                type: "mouse",
                button: button as "left" | "right" | "middle",
                mods: trigger.mods,
              })
            }
          />
        </label>
      ) : null}

      {kind === "schedule" && trigger.type === "schedule" ? (
        <div className="caster-clicker-trigger-schedule">
          <label className="caster-field">
            <span>{t("clicker.trigger.scheduleHour")}</span>
            <WheelNumberInput
              min={0}
              max={23}
              disabled={locked}
              value={trigger.hour}
              aria-label={t("clicker.trigger.scheduleHour")}
              onValueChange={(n) =>
                void e.setTrigger({
                  type: "schedule",
                  hour: Math.max(0, Math.min(23, Math.floor(n))),
                  minute: trigger.minute,
                  weekdays: trigger.weekdays,
                })
              }
            />
          </label>
          <label className="caster-field">
            <span>{t("clicker.trigger.scheduleMinute")}</span>
            <WheelNumberInput
              min={0}
              max={59}
              disabled={locked}
              value={trigger.minute}
              aria-label={t("clicker.trigger.scheduleMinute")}
              onValueChange={(n) =>
                void e.setTrigger({
                  type: "schedule",
                  hour: trigger.hour,
                  minute: Math.max(0, Math.min(59, Math.floor(n))),
                  weekdays: trigger.weekdays,
                })
              }
            />
          </label>
          <div className="caster-field">
            <span>{t("clicker.trigger.scheduleWeekdays")}</span>
            <WeekdayChips
              disabled={locked}
              value={trigger.weekdays}
              onChange={(weekdays) =>
                void e.setTrigger({
                  type: "schedule",
                  hour: trigger.hour,
                  minute: trigger.minute,
                  weekdays,
                })
              }
            />
          </div>
        </div>
      ) : null}

      {kind === "foreground_process" &&
      trigger.type === "foreground_process" ? (
        <label className="caster-field">
          <span>{t("clicker.trigger.foregroundExe")}</span>
          <input
            type="text"
            disabled={locked}
            value={trigger.exe}
            placeholder="game.exe"
            onChange={(ev) =>
              void e.setTrigger({
                type: "foreground_process",
                exe: ev.target.value,
              })
            }
          />
        </label>
      ) : null}

      {kind === "window_title" && trigger.type === "window_title" ? (
        <label className="caster-field">
          <span>{t("clicker.trigger.windowTitle")}</span>
          <input
            type="text"
            disabled={locked}
            value={trigger.pattern}
            onChange={(ev) =>
              void e.setTrigger({
                type: "window_title",
                pattern: ev.target.value,
              })
            }
          />
        </label>
      ) : null}

      {kind === "file_watch" && trigger.type === "file_watch" ? (
        <>
          <label className="caster-field">
            <span>{t("clicker.trigger.fileWatchPath")}</span>
            <input
              type="text"
              disabled={locked}
              value={trigger.path}
              placeholder="C:\\watch\\file.txt"
              onChange={(ev) =>
                void e.setTrigger({
                  type: "file_watch",
                  path: ev.target.value,
                  mode: trigger.mode ?? "change",
                })
              }
            />
          </label>
          <label className="caster-field">
            <span>{t("clicker.trigger.fileWatchMode")}</span>
            <Select
              className="caster-select"
              value={trigger.mode ?? "change"}
              disabled={locked}
              ariaLabel={t("clicker.trigger.fileWatchMode")}
              options={[
                {
                  value: "change",
                  label: t("clicker.trigger.fileWatchModeChange"),
                },
                {
                  value: "exists",
                  label: t("clicker.trigger.fileWatchModeExists"),
                },
              ]}
              onChange={(mode) =>
                void e.setTrigger({
                  type: "file_watch",
                  path: trigger.path,
                  mode: mode as FileWatchMode,
                })
              }
            />
          </label>
        </>
      ) : null}

      {kind === "clipboard" && trigger.type === "clipboard" ? (
        <label className="caster-field">
          <span>{t("clicker.trigger.clipboardContains")}</span>
          <input
            type="text"
            disabled={locked}
            value={trigger.contains ?? ""}
            onChange={(ev) =>
              void e.setTrigger({
                type: "clipboard",
                contains: ev.target.value || null,
              })
            }
          />
        </label>
      ) : null}

      {kind === "idle" && trigger.type === "idle" ? (
        <label className="caster-field">
          <span>{t("clicker.trigger.idleMs")}</span>
          <WheelNumberInput
            min={1000}
            step={1000}
            disabled={locked}
            value={trigger.idleMs ?? 60000}
            aria-label={t("clicker.trigger.idleMs")}
            onValueChange={(n) =>
              void e.setTrigger({
                type: "idle",
                idleMs: Math.max(1000, Math.floor(n)),
              })
            }
          />
        </label>
      ) : null}

      {kind === "pixel" && trigger.type === "pixel" ? (
        <>
          <div className="caster-field">
            <span>{t("macros.params.position")}</span>
            <PointFields
              x={trigger.x}
              y={trigger.y}
              disabled={locked}
              onChangeXY={(x, y) =>
                void e.setTrigger({
                  ...trigger,
                  x: Math.floor(x ?? 0),
                  y: Math.floor(y ?? 0),
                })
              }
            />
          </div>
          <label className="caster-field">
            <span>{t("clicker.trigger.pixelColor")}</span>
            <input
              type="text"
              disabled={locked}
              value={trigger.color}
              onChange={(ev) =>
                void e.setTrigger({ ...trigger, color: ev.target.value })
              }
            />
          </label>
          <label className="caster-field">
            <span>{t("clicker.trigger.pixelTolerance")}</span>
            <WheelNumberInput
              min={0}
              max={255}
              disabled={locked}
              value={trigger.tolerance ?? 16}
              aria-label={t("clicker.trigger.pixelTolerance")}
              onValueChange={(n) =>
                void e.setTrigger({
                  ...trigger,
                  tolerance: Math.max(0, Math.min(255, Math.floor(n))),
                })
              }
            />
          </label>
        </>
      ) : null}
    </div>
  );
}
