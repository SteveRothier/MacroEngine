import fs from "fs";

const path = "src/macros/CatalogActionProps.tsx";
let s = fs.readFileSync(path, "utf8");

s = s.replace(
  `import type { ReactNode } from "react";
import { Crosshair, Settings2, Timer } from "lucide-react";
import { Segmented, Switch } from "../ui";
import { InspectorSection, Select } from "../ui/shell";
import { WheelNumberInput } from "../ui/WheelNumberInput";
import { useT } from "../i18n";
import { ConditionEditor } from "./ConditionEditor";
import { PointFields } from "./PointFields";
import type { MacroAction } from "./types";

type Props = {
  action: MacroAction;
  disabled?: boolean;
  onChange: (action: MacroAction) => void;
};

function Field({
  label,
  children,
  full,
}: {
  label: string;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <label
      className="caster-field"
      style={full ? { gridColumn: "1 / -1" } : undefined}
    >
      <span>{label}</span>
      {children}
    </label>
  );
}

function Section({
  children,
  hint,
}: {
  children: ReactNode;
  hint?: string;
}) {
  const t = useT();
  return (
    <InspectorSection
      title={t("macros.inspector.execution")}
      icon={<Timer size={15} />}
      defaultOpen
    >
      {hint ? <p className="caster-settings-group-hint">{hint}</p> : null}
      <div className="props-grid">{children}</div>
    </InspectorSection>
  );
}

const CATALOG_TYPES = new Set<MacroAction["type"]>([
  "wait.until",
  "control.break",
  "control.continue",
  "control.label",
  "control.goto",
  "var.math",
  "dialog.message",
  "dialog.confirm",
  "dialog.prompt",
  "window.close",
  "window.state",
  "window.visibility",
  "window.move",
  "window.resize",
  "window.get",
  "file.move",
  "file.delete",
  "file.rename",
  "file.read",
  "file.write",
  "file.append",
  "folder.create",
  "folder.delete",
  "folder.zip",
  "folder.unzip",
  "screen.pixel",
  "screen.findPixel",
  "screen.capture",
  "mouse.drag",
  "app.launch",
  "app.url",
  "app.beep",
  "system.shutdown",
  "system.sleep",
  "clipboard.clear",
  "clipboard.math",
  "wait.window",
  "wait.process",
  "wait.pixel",
  "wait.image",
  "wait.user",
  "text.replace",
  "text.transform",
  "text.typeDate",
  "text.typeEnv",
  "var.datetime",
  "uia.click",
  "uia.setValue",
]);

export function isCatalogAction(type: MacroAction["type"]): boolean {
  return CATALOG_TYPES.has(type);
}`,
  `import { Segmented, Switch } from "../ui";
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
  children: React.ReactNode;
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
  children: React.ReactNode;
  hint?: string;
}) {
  return <InlineActionForm hint={hint}>{children}</InlineActionForm>;
}`,
);

// mouse.drag block — use zones
const dragOld = `  if (action.type === "mouse.drag") {
    return (
      <>
        <InspectorSection
          title={t("macros.inspector.position")}
          icon={<Crosshair size={15} />}
          defaultOpen
        >
          <div className="props-grid">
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
          </div>
        </InspectorSection>
        <InspectorSection
          title={t("macros.inspector.options")}
          icon={<Settings2 size={15} />}
          defaultOpen={false}
        >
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
        </InspectorSection>
      </>
    );
  }`;

const dragNew = `  if (action.type === "mouse.drag") {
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
  }`;

if (!s.includes(dragOld)) {
  console.error("drag block not found exactly");
} else {
  s = s.replace(dragOld, dragNew);
}

// Remove no-param actions that aren't in disclosure (break/beep etc.) — keep forms for catalog that somehow got them but they won't open
// Fix style={{ gridColumn }} wrappers for ConditionEditor
s = s.replace(
  `<div style={{ gridColumn: "1 / -1" }}>
          <ConditionEditor`,
  `<Field label={t("macros.params.conditionMode")} full>
          <ConditionEditor`,
);
s = s.replace(
  `onChange={(condition) => onChange({ ...action, condition })}
          />
        </div>`,
  `onChange={(condition) => onChange({ ...action, condition })}
          />
        </Field>`,
);

fs.writeFileSync(path, s);
console.log("CatalogActionProps migrated");
