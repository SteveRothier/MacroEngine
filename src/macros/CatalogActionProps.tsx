import type { ReactNode } from "react";
import { Segmented, Switch } from "../ui";
import { Select } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { useT } from "../i18n";
import { isCatalogAction } from "./actionDisclosure";
import { ConditionEditor } from "./ConditionEditor";
import {
  InlineActionForm,
  InlineField,
  InlineZone,
} from "./InlineActionForm";
import { PointFields } from "./PointFields";
import type { MacroAction } from "./types";

export { isCatalogAction };

type Props = {
  action: MacroAction;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
};

function Field({
  label,
  children,
  full,
  hint,
}: {
  label: string;
  children: ReactNode;
  full?: boolean;
  hint?: string;
}) {
  return (
    <InlineField label={label} full={full} hint={hint}>
      {children}
    </InlineField>
  );
}

function Section({
  children,
  hint,
}: {
  children: ReactNode;
  hint?: string;
}) {
  return <InlineActionForm hint={hint}>{children}</InlineActionForm>;
}

/** Inspector forms for catalog actions (waves A–F). */
export function CatalogActionProps({ action, disabled, onChange }: Props) {
  const t = useT();

  if (action.type === "wait.until") {
    return (
      <Section hint={t("macros.params.waitUntilHint")}>
        <div className="inline-action-field--full">
          <ConditionEditor
            condition={action.condition}
            disabled={disabled}
            onChange={(condition) => onChange({ ...action, condition })}
          />
        </div>
        <Field label={t("macros.params.timeoutMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 30000}
            onValueChange={(n) =>
              onChange({ ...action, timeoutMs: Math.max(0, Math.floor(n)) })
            }
          />
        </Field>
        <Field label={t("macros.params.pollMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={10}
            value={action.pollMs ?? 100}
            onValueChange={(n) =>
              onChange({ ...action, pollMs: Math.max(10, Math.floor(n)) })
            }
          />
        </Field>
        <Field label={t("macros.params.onTimeout")} full>
          <Select
            value={action.onTimeout ?? "fail"}
            disabled={disabled}
            options={[
              { value: "fail", label: t("macros.params.onTimeoutFail") },
              {
                value: "continue",
                label: t("macros.params.onTimeoutContinue"),
              },
            ]}
            onChange={(v) => onChange({ ...action, onTimeout: v })}
          />
        </Field>
      </Section>
    );
  }

  if (
    action.type === "control.break" ||
    action.type === "control.continue" ||
    action.type === "app.beep" ||
    action.type === "system.shutdown" ||
    action.type === "system.sleep" ||
    action.type === "clipboard.clear"
  ) {
    return (
      <Section>
        <p className="caster-settings-group-hint">{t("macros.params.noParams")}</p>
      </Section>
    );
  }

  if (action.type === "control.label") {
    return (
      <Section>
        <Field label={t("macros.params.labelName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "control.goto") {
    return (
      <Section>
        <Field label={t("macros.params.gotoLabel")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.label}
            onChange={(e) => onChange({ ...action, label: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "var.math") {
    return (
      <Section>
        <Field label={t("macros.params.varName")}>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.mathOp")}>
          <Select
            value={action.op}
            disabled={disabled}
            options={[
              { value: "add", label: "+" },
              { value: "sub", label: "−" },
              { value: "mul", label: "×" },
              { value: "div", label: "÷" },
              { value: "set", label: "=" },
            ]}
            onChange={(v) => onChange({ ...action, op: v })}
          />
        </Field>
        <Field label={t("macros.params.varValue")} full>
          <input
            type="text"
            disabled={disabled}
            value={String(action.value)}
            onChange={(e) => {
              const raw = e.target.value;
              let value: string | number | boolean = raw;
              if (raw === "true") value = true;
              else if (raw === "false") value = false;
              else if (raw.trim() !== "" && !Number.isNaN(Number(raw))) {
                value = Number(raw);
              }
              onChange({ ...action, value });
            }}
          />
        </Field>
      </Section>
    );
  }

  if (
    action.type === "dialog.message" ||
    action.type === "dialog.confirm" ||
    action.type === "dialog.prompt"
  ) {
    return (
      <Section>
        <Field label={t("macros.params.dialogTitle")}>
          <input
            type="text"
            disabled={disabled}
            value={action.title ?? ""}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.dialogText")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.text}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </Field>
        {action.type !== "dialog.message" ? (
          <Field label={t("macros.params.destVar")} full>
            <input
              type="text"
              disabled={disabled}
              value={action.destVar ?? ""}
              onChange={(e) =>
                onChange(
                  action.type === "dialog.confirm"
                    ? { ...action, destVar: e.target.value || null }
                    : { ...action, destVar: e.target.value },
                )
              }
            />
          </Field>
        ) : null}
        {action.type === "dialog.prompt" ? (
          <Field label={t("macros.params.dialogDefault")} full>
            <input
              type="text"
              disabled={disabled}
              value={action.default ?? ""}
              onChange={(e) =>
                onChange({ ...action, default: e.target.value })
              }
            />
          </Field>
        ) : null}
      </Section>
    );
  }

  if (
    action.type === "window.close" ||
    action.type === "window.state" ||
    action.type === "window.visibility" ||
    action.type === "window.move" ||
    action.type === "window.resize" ||
    action.type === "window.get"
  ) {
    return (
      <Section>
        <Field label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </Field>
        {action.type === "window.state" ? (
          <Field label={t("macros.params.windowState")} full>
            <Select
              value={action.state}
              disabled={disabled}
              options={[
                { value: "minimize", label: t("macros.params.winMin") },
                { value: "maximize", label: t("macros.params.winMax") },
                { value: "restore", label: t("macros.params.winRestore") },
              ]}
              onChange={(v) => onChange({ ...action, state: v })}
            />
          </Field>
        ) : null}
        {action.type === "window.visibility" ? (
          <Field label={t("macros.params.visible")} full>
            <Switch
              checked={action.visible !== false}
              disabled={disabled}
              onChange={(v) => onChange({ ...action, visible: v })}
            />
          </Field>
        ) : null}
        {action.type === "window.move" ? (
          <Field label={t("macros.params.position")} full>
            <PointFields
              x={action.x}
              y={action.y}
              disabled={disabled}
              onChangeXY={(x, y) =>
                onChange({
                  ...action,
                  x: Math.floor(x ?? 0),
                  y: Math.floor(y ?? 0),
                })
              }
            />
          </Field>
        ) : null}
        {action.type === "window.resize" ? (
          <>
            <Field label={t("macros.params.width")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={action.w}
                onValueChange={(n) =>
                  onChange({ ...action, w: Math.max(1, Math.floor(n)) })
                }
              />
            </Field>
            <Field label={t("macros.params.height")}>
              <WheelNumberInput
                disabled={disabled}
                min={1}
                value={action.h}
                onValueChange={(n) =>
                  onChange({ ...action, h: Math.max(1, Math.floor(n)) })
                }
              />
            </Field>
          </>
        ) : null}
        {action.type === "window.get" ? (
          <Field label={t("macros.params.outPrefix")} full>
            <input
              type="text"
              disabled={disabled}
              value={action.outPrefix ?? "win_"}
              onChange={(e) =>
                onChange({ ...action, outPrefix: e.target.value })
              }
            />
          </Field>
        ) : null}
      </Section>
    );
  }

  if (
    action.type === "file.move" ||
    action.type === "file.rename" ||
    action.type === "folder.zip" ||
    action.type === "folder.unzip"
  ) {
    return (
      <Section>
        <Field label={t("macros.params.fileFrom")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.from}
            onChange={(e) => onChange({ ...action, from: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.fileTo")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.to}
            onChange={(e) => onChange({ ...action, to: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (
    action.type === "file.delete" ||
    action.type === "folder.create" ||
    action.type === "folder.delete"
  ) {
    return (
      <Section>
        <Field label={t("macros.params.filePath")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "file.read") {
    return (
      <Section>
        <Field label={t("macros.params.filePath")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.destVar")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "file.write" || action.type === "file.append") {
    return (
      <Section>
        <Field label={t("macros.params.filePath")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.fileText")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.text}
            onChange={(e) => onChange({ ...action, text: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "screen.pixel") {
    return (
      <Section>
        <Field label={t("macros.params.position")} full>
          <PointFields
            x={action.x}
            y={action.y}
            disabled={disabled}
            onChangeXY={(x, y) =>
              onChange({
                ...action,
                x: Math.floor(x ?? 0),
                y: Math.floor(y ?? 0),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.destVar")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "screen.findPixel") {
    return (
      <Section>
        <Field label={t("macros.params.pixelColor")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.color}
            onChange={(e) => onChange({ ...action, color: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.pixelTolerance")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            max={255}
            value={action.tolerance ?? 16}
            onValueChange={(n) =>
              onChange({
                ...action,
                tolerance: Math.max(0, Math.min(255, Math.floor(n))),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.imageRegionStart")} full>
          <PointFields
            x={action.x1}
            y={action.y1}
            optional
            disabled={disabled}
            onChangeXY={(x, y) =>
              onChange({
                ...action,
                x1: x == null ? null : Math.floor(x),
                y1: y == null ? null : Math.floor(y),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.imageRegionEnd")} full>
          <PointFields
            x={action.x2}
            y={action.y2}
            optional
            disabled={disabled}
            onChangeXY={(x, y) =>
              onChange({
                ...action,
                x2: x == null ? null : Math.floor(x),
                y2: y == null ? null : Math.floor(y),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.destX")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destX ?? ""}
            onChange={(e) =>
              onChange({ ...action, destX: e.target.value || null })
            }
          />
        </Field>
        <Field label={t("macros.params.destY")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destY ?? ""}
            onChange={(e) =>
              onChange({ ...action, destY: e.target.value || null })
            }
          />
        </Field>
        <Field label={t("macros.params.moveCursor")} full>
          <Switch
            checked={!!action.moveCursor}
            disabled={disabled}
            onChange={(v) => onChange({ ...action, moveCursor: v })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "screen.capture") {
    return (
      <Section>
        <Field label={t("macros.params.filePath")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "mouse.drag") {
    return (
      <InlineActionForm>
        <InlineZone label={t("macros.params.zonePrimary")}>
          <Field label={t("macros.params.dragFrom")} full>
            <PointFields
              x={action.x1}
              y={action.y1}
              disabled={disabled}
              onChangeXY={(x, y) =>
                onChange({
                  ...action,
                  x1: Math.floor(x ?? 0),
                  y1: Math.floor(y ?? 0),
                })
              }
            />
          </Field>
          <Field label={t("macros.params.dragTo")} full>
            <PointFields
              x={action.x2}
              y={action.y2}
              disabled={disabled}
              onChangeXY={(x, y) =>
                onChange({
                  ...action,
                  x2: Math.floor(x ?? 0),
                  y2: Math.floor(y ?? 0),
                })
              }
            />
          </Field>
        </InlineZone>
        <InlineZone label={t("macros.params.zoneOptions")}>
          <Field label={t("macros.params.button")} full>
            <Segmented
              ariaLabel={t("macros.params.button")}
              value={action.button ?? "left"}
              disabled={disabled}
              options={[
                { value: "left", label: t("macros.action.button.left") },
                { value: "right", label: t("macros.action.button.right") },
                { value: "middle", label: t("macros.action.button.middle") },
              ]}
              onChange={(button) =>
                onChange({
                  ...action,
                  button: button as "left" | "right" | "middle",
                })
              }
            />
          </Field>
        </InlineZone>
      </InlineActionForm>
    );
  }

  if (action.type === "app.launch") {
    return (
      <Section>
        <Field label={t("macros.params.processCommand")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.processArgs")} full>
          <input
            type="text"
            disabled={disabled}
            value={(action.args ?? []).join(" ")}
            onChange={(e) =>
              onChange({
                ...action,
                args: e.target.value.trim()
                  ? e.target.value.trim().split(/\s+/)
                  : [],
              })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "app.url") {
    return (
      <Section>
        <Field label={t("macros.params.url")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.url}
            onChange={(e) => onChange({ ...action, url: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "clipboard.math") {
    return (
      <Section>
        <Field label={t("macros.params.mathDelta")} full>
          <WheelNumberInput
            disabled={disabled}
            value={action.delta ?? 1}
            onValueChange={(n) => onChange({ ...action, delta: n })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "wait.window") {
    return (
      <Section>
        <Field label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.waitAppear")} full>
          <Switch
            checked={action.appear !== false}
            disabled={disabled}
            onChange={(v) => onChange({ ...action, appear: v })}
          />
        </Field>
        <Field label={t("macros.params.timeoutMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 30000}
            onValueChange={(n) =>
              onChange({ ...action, timeoutMs: Math.max(0, Math.floor(n)) })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "wait.process") {
    return (
      <Section>
        <Field label={t("macros.params.processExe")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.exe}
            onChange={(e) => onChange({ ...action, exe: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.waitAppear")} full>
          <Switch
            checked={action.appear !== false}
            disabled={disabled}
            onChange={(v) => onChange({ ...action, appear: v })}
          />
        </Field>
        <Field label={t("macros.params.timeoutMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 30000}
            onValueChange={(n) =>
              onChange({ ...action, timeoutMs: Math.max(0, Math.floor(n)) })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "wait.pixel") {
    return (
      <Section>
        <Field label={t("macros.params.position")} full>
          <PointFields
            x={action.x}
            y={action.y}
            disabled={disabled}
            onChangeXY={(x, y) =>
              onChange({
                ...action,
                x: Math.floor(x ?? 0),
                y: Math.floor(y ?? 0),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.pixelColor")}>
          <input
            type="text"
            disabled={disabled}
            value={action.color}
            onChange={(e) => onChange({ ...action, color: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.timeoutMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 30000}
            onValueChange={(n) =>
              onChange({ ...action, timeoutMs: Math.max(0, Math.floor(n)) })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "wait.image") {
    return (
      <Section>
        <Field label={t("macros.params.imagePath")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.position")} full>
          <PointFields
            x={action.x}
            y={action.y}
            disabled={disabled}
            onChangeXY={(x, y) =>
              onChange({
                ...action,
                x: Math.floor(x ?? 0),
                y: Math.floor(y ?? 0),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.imageThreshold")}>
          <WheelNumberInput
            disabled={disabled}
            min={1}
            max={100}
            value={action.threshold ?? 85}
            onValueChange={(n) =>
              onChange({
                ...action,
                threshold: Math.max(1, Math.min(100, Math.floor(n))),
              })
            }
          />
        </Field>
        <Field label={t("macros.params.timeoutMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 30000}
            onValueChange={(n) =>
              onChange({ ...action, timeoutMs: Math.max(0, Math.floor(n)) })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "wait.user") {
    const mods = {
      ctrl: !!action.mods?.ctrl,
      alt: !!action.mods?.alt,
      shift: !!action.mods?.shift,
    };
    return (
      <Section hint={t("macros.params.waitUserHint")}>
        <Field label={t("macros.params.key")}>
          <input
            type="text"
            disabled={disabled}
            value={action.key ?? ""}
            onChange={(e) =>
              onChange({ ...action, key: e.target.value || null })
            }
          />
        </Field>
        <Field label={t("macros.params.keyMods")} full>
          <div className="action-props-key-mods">
            <Switch
              checked={mods.ctrl}
              disabled={disabled}
              label="Ctrl"
              onChange={(checked) =>
                onChange({ ...action, mods: { ...mods, ctrl: checked } })
              }
            />
            <Switch
              checked={mods.alt}
              disabled={disabled}
              label="Alt"
              onChange={(checked) =>
                onChange({ ...action, mods: { ...mods, alt: checked } })
              }
            />
            <Switch
              checked={mods.shift}
              disabled={disabled}
              label="Shift"
              onChange={(checked) =>
                onChange({ ...action, mods: { ...mods, shift: checked } })
              }
            />
          </div>
        </Field>
        <Field label={t("macros.params.waitMouseMove")} full>
          <Switch
            checked={!!action.mouseMove}
            disabled={disabled}
            onChange={(v) => onChange({ ...action, mouseMove: v })}
          />
        </Field>
        <Field label={t("macros.params.timeoutMs")}>
          <WheelNumberInput
            disabled={disabled}
            min={0}
            value={action.timeoutMs ?? 60000}
            onValueChange={(n) =>
              onChange({ ...action, timeoutMs: Math.max(0, Math.floor(n)) })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "text.replace") {
    return (
      <Section>
        <Field label={t("macros.params.sourceVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.sourceVar}
            onChange={(e) =>
              onChange({ ...action, sourceVar: e.target.value })
            }
          />
        </Field>
        <Field label={t("macros.params.destVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.replacePattern")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.pattern}
            onChange={(e) => onChange({ ...action, pattern: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.replaceWith")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.replacement}
            onChange={(e) =>
              onChange({ ...action, replacement: e.target.value })
            }
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "text.transform") {
    return (
      <Section>
        <Field label={t("macros.params.sourceVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.sourceVar}
            onChange={(e) =>
              onChange({ ...action, sourceVar: e.target.value })
            }
          />
        </Field>
        <Field label={t("macros.params.destVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.transformOp")} full>
          <Select
            value={action.op}
            disabled={disabled}
            options={[
              { value: "trim", label: "trim" },
              { value: "upper", label: "upper" },
              { value: "lower", label: "lower" },
              { value: "prefix", label: "prefix" },
              { value: "suffix", label: "suffix" },
            ]}
            onChange={(v) => onChange({ ...action, op: v })}
          />
        </Field>
        <Field label={t("macros.params.transformArg")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.arg ?? ""}
            onChange={(e) => onChange({ ...action, arg: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "text.typeDate") {
    return (
      <Section>
        <Field label={t("macros.params.dateFormat")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.format ?? "%Y-%m-%d"}
            onChange={(e) => onChange({ ...action, format: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "text.typeEnv") {
    return (
      <Section>
        <Field label={t("macros.params.envName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "var.datetime") {
    return (
      <Section>
        <Field label={t("macros.params.destVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </Field>
        <Field label={t("macros.params.dateFormat")}>
          <input
            type="text"
            disabled={disabled}
            value={action.format ?? "%Y-%m-%d %H:%M:%S"}
            onChange={(e) => onChange({ ...action, format: e.target.value })}
          />
        </Field>
      </Section>
    );
  }

  if (action.type === "uia.click" || action.type === "uia.setValue") {
    return (
      <Section hint={t("macros.params.uiaHint")}>
        <Field label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.windowTitle}
            onChange={(e) =>
              onChange({ ...action, windowTitle: e.target.value })
            }
          />
        </Field>
        <Field label={t("macros.params.uiaName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name ?? ""}
            onChange={(e) =>
              onChange({ ...action, name: e.target.value || null })
            }
          />
        </Field>
        <Field label={t("macros.params.uiaAutomationId")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.automationId ?? ""}
            onChange={(e) =>
              onChange({ ...action, automationId: e.target.value || null })
            }
          />
        </Field>
        {action.type === "uia.setValue" ? (
          <Field label={t("macros.params.varValue")} full>
            <input
              type="text"
              disabled={disabled}
              value={action.value}
              onChange={(e) => onChange({ ...action, value: e.target.value })}
            />
          </Field>
        ) : null}
      </Section>
    );
  }

  return null;
}
