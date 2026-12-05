import fs from "fs";

const path = "src/macros/ActionProps.tsx";
let s = fs.readFileSync(path, "utf8");

/** Convert a simple InspectorSection+props-grid block into InlineActionForm. */
function wrapSimple(typeGuardStart, formBody) {
  // not used — do explicit replacements below
}

// window.focus
s = s.replace(
  `  if (action.type === "window.focus") {
    return (
      <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Target size={15} />}
      >
        <label className="caster-field">
          <span>{t("macros.params.windowTitle")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </label>
      </InspectorSection>
    );
  }`,
  `  if (action.type === "window.focus") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.windowTitle")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            placeholder={t("macros.params.windowTitlePlaceholder")}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }`,
);

s = s.replace(
  `  if (action.type === "app.notify") {
    return (
      <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Timer size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field">
            <span>{t("macros.params.notifyTitle")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.title}
              onChange={(e) => onChange({ ...action, title: e.target.value })}
            />
          </label>
          <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
            <span>{t("macros.params.notifyBody")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.body ?? ""}
              onChange={(e) => onChange({ ...action, body: e.target.value })}
            />
          </label>
        </div>
      </InspectorSection>
    );
  }`,
  `  if (action.type === "app.notify") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.notifyTitle")}>
          <input
            type="text"
            disabled={disabled}
            value={action.title}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.notifyBody")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.body ?? ""}
            onChange={(e) => onChange({ ...action, body: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }`,
);

s = s.replace(
  `  if (action.type === "file.copy") {
    return (
      <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Timer size={15} />}
      >
        <div className="props-grid">
          <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
            <span>{t("macros.params.fileFrom")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.from}
              onChange={(e) => onChange({ ...action, from: e.target.value })}
            />
          </label>
          <label className="caster-field" style={{ gridColumn: "1 / -1" }}>
            <span>{t("macros.params.fileTo")}</span>
            <input
              type="text"
              disabled={disabled}
              value={action.to}
              onChange={(e) => onChange({ ...action, to: e.target.value })}
            />
          </label>
        </div>
      </InspectorSection>
    );
  }`,
  `  if (action.type === "file.copy") {
    return (
      <InlineActionForm>
        <InlineField label={t("macros.params.fileFrom")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.from}
            onChange={(e) => onChange({ ...action, from: e.target.value })}
          />
        </InlineField>
        <InlineField label={t("macros.params.fileTo")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.to}
            onChange={(e) => onChange({ ...action, to: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }`,
);

s = s.replace(
  `  if (action.type === "checkpoint.save" || action.type === "checkpoint.resume") {
    const isSave = action.type === "checkpoint.save";
    return (
      <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Database size={15} />}
        defaultOpen
      >
        <p className="caster-settings-group-hint">
          {t(
            isSave
              ? "macros.params.checkpointSaveHint"
              : "macros.params.checkpointResumeHint",
          )}
        </p>
        <label className="caster-field">
          <span>{t("macros.params.checkpointName")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            placeholder="main"
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </label>
      </InspectorSection>
    );
  }`,
  `  if (action.type === "checkpoint.save" || action.type === "checkpoint.resume") {
    const isSave = action.type === "checkpoint.save";
    return (
      <InlineActionForm
        hint={t(
          isSave
            ? "macros.params.checkpointSaveHint"
            : "macros.params.checkpointResumeHint",
        )}
      >
        <InlineField label={t("macros.params.checkpointName")} full>
          <input
            type="text"
            disabled={disabled}
            value={action.name}
            placeholder="main"
            onChange={(e) => onChange({ ...action, name: e.target.value })}
          />
        </InlineField>
      </InlineActionForm>
    );
  }`,
);

// process.run final return
s = s.replace(
  `  return (
    <InspectorSection
        title={t("macros.inspector.execution")}
        icon={<Timer size={15} />}
      >
      <div className="props-grid">
        <label className="caster-field">
          <span>{t("macros.params.processCommand")}</span>
          <input
            type="text"
            disabled={disabled}
            value={action.command}
            onChange={(e) => onChange({ ...action, command: e.target.value })}
          />
        </label>
        <label className="caster-field">
          <span>{t("macros.params.processArgs")}</span>
          <input
            type="text"
            disabled={disabled}
            value={(action.args ?? []).join(" ")}
            onChange={(e) =>
              onChange({
                ...action,
                args: e.target.value.trim()
                  ? e.target.value.trim().split(/\\s+/)
                  : [],
              })
            }
          />
        </label>
      </div>
    </InspectorSection>
  );
}`,
  `  return (
    <InlineActionForm>
      <InlineField label={t("macros.params.processCommand")} full>
        <input
          type="text"
          disabled={disabled}
          value={action.command}
          onChange={(e) => onChange({ ...action, command: e.target.value })}
        />
      </InlineField>
      <InlineField label={t("macros.params.processArgs")} full>
        <input
          type="text"
          disabled={disabled}
          value={(action.args ?? []).join(" ")}
          onChange={(e) =>
            onChange({
              ...action,
              args: e.target.value.trim()
                ? e.target.value.trim().split(/\\s+/)
                : [],
            })
          }
        />
      </InlineField>
    </InlineActionForm>
  );
}`,
);

fs.writeFileSync(path, s);
console.log("legacy simple blocks wrapped");
