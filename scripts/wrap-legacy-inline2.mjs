import fs from "fs";
const path = "src/macros/ActionProps.tsx";
let s = fs.readFileSync(path, "utf8");

function replaceBlock(startMarker, endMarker, replacer) {
  const start = s.indexOf(startMarker);
  if (start < 0) {
    console.error("missing start", startMarker.slice(0, 60));
    return false;
  }
  const end = s.indexOf(endMarker, start);
  if (end < 0) {
    console.error("missing end after", startMarker.slice(0, 40));
    return false;
  }
  const endAt = end + endMarker.length;
  const old = s.slice(start, endAt);
  s = s.slice(0, start) + replacer(old) + s.slice(endAt);
  return true;
}

// json.path
replaceBlock(
  `  if (action.type === "json.path") {`,
  `  if (action.type === "macro.run") {`,
  () => `  if (action.type === "json.path") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.jsonSourceVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.sourceVar}
            onChange={(e) =>
              onChange({ ...action, sourceVar: e.target.value })
            }
          />
        </InlineField>
        <InlineField label={t("macros.params.jsonPath")}>
          <input
            type="text"
            disabled={disabled}
            value={action.path}
            onChange={(e) => onChange({ ...action, path: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.jsonDestVar")}>
          <input
            type="text"
            disabled={disabled}
            value={action.destVar}
            onChange={(e) => onChange({ ...action, destVar: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }

  `,
);

replaceBlock(
  `  if (action.type === "macro.run") {`,
  `  if (action.type === "clicker.start") {`,
  () => `  if (action.type === "macro.run") {
    return (
      <InlineActionForm>
        <LibraryIdPickerProps
          kind="macro"
          label={t("macros.params.macroId")}
          tip={t("macros.params.macroRunTip")}
          value={action.macroId}
          disabled={disabled}
          emptyLabel={t("macros.library.choose")}
          onChange={(macroId) => onChange({ ...action, macroId })}
        />
      </InlineActionForm>
    );
  }

  `,
);

replaceBlock(
  `  if (action.type === "clicker.start") {`,
  `  if (
    action.type === "key.tap" ||`,
  () => `  if (action.type === "clicker.start") {
    return (
      <InlineActionForm>
        <LibraryIdPickerProps
          kind="clicker"
          label={t("macros.params.clickerPresetId")}
          tip={t("macros.params.clickerStartTip")}
          value={action.presetId}
          disabled={disabled}
          emptyLabel={t("macros.library.choose")}
          onChange={(presetId) => onChange({ ...action, presetId })}
        />
      </InlineActionForm>
    );
  }

  `,
);

// http: wrap outer fragment with InlineActionForm and convert InspectorSection -> InlineZone
{
  const start = s.indexOf(`  if (action.type === "http.request") {`);
  const end = s.indexOf(`  if (action.type === "json.path") {`, start);
  let block = s.slice(start, end);
  block = block.replace(
    `    return (
      <>
        <InspectorSection
          title={t("macros.inspector.request")}
          icon={<Globe size={15} />}
          defaultOpen
        >
          <div className="props-grid">`,
    `    return (
      <InlineActionForm>
        <InlineZone label={t("macros.inspector.request")}>
          <div className="inline-action-grid">`,
  );
  // remaining InspectorSections in http block
  block = block.replace(
    /<InspectorSection\n\s+title=\{([^}]+)\}\n\s+icon=\{[^}]+\}\n(?:\s+defaultOpen(?:=\{false\})?\n)?\s*>\n\s*<div className="props-grid">/g,
    "<InlineZone label={$1}>\n          <div className=\"inline-action-grid\">",
  );
  block = block.replace(/<\/InspectorSection>/g, "</InlineZone>");
  block = block.replace(
    `      </>
    );
  }

`,
    `      </InlineActionForm>
    );
  }

`,
  );
  s = s.slice(0, start) + block + s.slice(end);
}

// screen.image
{
  const start = s.indexOf(`  if (action.type === "screen.image") {`);
  const end = s.indexOf(`  if (isCatalogAction(action.type)) {`, start);
  if (start > 0 && end > start) {
    const repl = `  if (action.type === "screen.image") {
    return (
      <InlineActionForm>
        <InlineZone label={t("macros.params.zonePrimary")}>
          <InlineField label={t("macros.params.imagePath")} full hint={t("macros.params.imagePathHint")}>
            <input
              type="text"
              disabled={disabled}
              value={action.path}
              placeholder="C:\\\\templates\\\\btn.png"
              onChange={(e) => onChange({ ...action, path: e.target.value })}
            />
          </InlineField>
          <InlineField label={t("macros.params.imageCoordsHint")} full>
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
          </InlineField>
          <InlineField label={t("macros.params.imageThreshold")} hint={t("macros.params.imageThresholdHint")}>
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
          </InlineField>
          <InlineField label={t("macros.params.imageTimeout")}>
            <WheelNumberInput
              disabled={disabled}
              min={0}
              value={action.timeoutMs ?? 0}
              onValueChange={(n) =>
                onChange({
                  ...action,
                  timeoutMs: Math.max(0, Math.floor(n)),
                })
              }
            />
          </InlineField>
        </InlineZone>
        <InlineZone label={t("macros.params.zoneOptions")}>
          <InlineField label={t("macros.params.destX")}>
            <input
              type="text"
              disabled={disabled}
              value={action.destX ?? ""}
              onChange={(e) =>
                onChange({ ...action, destX: e.target.value || null })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.destY")}>
            <input
              type="text"
              disabled={disabled}
              value={action.destY ?? ""}
              onChange={(e) =>
                onChange({ ...action, destY: e.target.value || null })
              }
            />
          </InlineField>
          <InlineField label={t("macros.params.moveCursor")} full>
            <Switch
              checked={!!action.moveCursor}
              disabled={disabled}
              aria-label={t("macros.params.moveCursor")}
              onChange={(checked) =>
                onChange({ ...action, moveCursor: checked })
              }
            />
          </InlineField>
        </InlineZone>
      </InlineActionForm>
    );
  }

  `;
    s = s.slice(0, start) + repl + s.slice(end);
  }
}

fs.writeFileSync(path, s);
console.log("done wrap2");
