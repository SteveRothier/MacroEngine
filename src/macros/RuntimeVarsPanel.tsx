import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useT } from "../i18n";
import { useProfiles } from "../profiles/useProfiles";
import type { MacroAction } from "./types";

function collectVars(actions: MacroAction[], into: Set<string>) {
  for (const a of actions) {
    if (
      a.type === "var.set" ||
      a.type === "var.math" ||
      a.type === "var.reset" ||
      a.type === "var.convert" ||
      a.type === "var.append"
    ) {
      into.add(a.name);
    }
    if (a.type === "var.copy") {
      into.add(a.from);
      into.add(a.to);
    }
    if (a.type === "file.exists" || a.type === "timer.read") into.add(a.destVar);
    if (a.type === "screen.ocr") into.add(a.destVar);
    if (a.type === "wait.ocr" && a.destVar) into.add(a.destVar);
    if (a.type === "event.wait" && a.destVar) into.add(a.destVar);
    if (a.type === "function.call") {
      for (const arg of a.args ?? []) into.add(arg.name);
      for (const ret of a.returns ?? []) into.add(ret.to);
    }
    if (a.type === "macro.run") {
      for (const ret of a.returns ?? []) into.add(ret.to);
    }
    if (a.type === "clipboard.get") into.add(a.name);
    if (a.type === "http.request") {
      if (a.statusVar) into.add(a.statusVar);
      if (a.bodyVar) into.add(a.bodyVar);
    }
    if (a.type === "json.path") into.add(a.destVar);
    if (a.type === "dialog.confirm" || a.type === "dialog.prompt") {
      if (a.destVar) into.add(a.destVar);
    }
    if (a.type === "file.read" || a.type === "var.datetime") into.add(a.destVar);
    if (a.type === "screen.pixel") into.add(a.destVar);
    if (a.type === "screen.findPixel" || a.type === "screen.image") {
      if (a.destX) into.add(a.destX);
      if (a.destY) into.add(a.destY);
    }
    if (a.type === "text.replace" || a.type === "text.transform") {
      into.add(a.destVar);
    }
    if (a.type === "window.get") {
      const p = a.outPrefix ?? "win_";
      into.add(`${p}x`);
      into.add(`${p}y`);
      into.add(`${p}w`);
      into.add(`${p}h`);
    }
    if (a.type === "control.if") {
      collectVars(a.then, into);
      if (a.else) collectVars(a.else, into);
    }
    if (a.type === "control.while") collectVars(a.body, into);
    if (a.type === "meta.group") collectVars(a.actions, into);
    if (a.type === "click.loop") collectVars(a.actions ?? [], into);
  }
}

type Props = {
  actions: MacroAction[];
  /** When true, subscribe to engine://env snapshots during playback. */
  live?: boolean;
  /** Console pane already shows the lead in its header. */
  hideLead?: boolean;
};

/** Inspecteur des variables déclarées (+ valeurs live pendant un run). */
export function RuntimeVarsPanel({
  actions,
  live = false,
  hideLead = false,
}: Props) {
  const t = useT();
  const { activeVars, activeProfile } = useProfiles();
  const names = useMemo(() => {
    const set = new Set<string>();
    collectVars(actions, set);
    for (const k of Object.keys(activeVars)) set.add(k);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [actions, activeVars]);
  const [liveVars, setLiveVars] = useState<Record<string, string>>({});
  const [liveTypes, setLiveTypes] = useState<Record<string, string>>({});
  const [lastCondition, setLastCondition] = useState<string | null>(null);

  useEffect(() => {
    if (!live) return;
    let un: (() => void) | undefined;
    void listen<{
      vars: Record<string, string>;
      types?: Record<string, string>;
      condition?: string | null;
    }>("engine://env", (e) => {
      setLiveVars(e.payload.vars ?? {});
      setLiveTypes(e.payload.types ?? {});
      setLastCondition(e.payload.condition ?? null);
    }).then((fn) => {
      un = fn;
    });
    return () => un?.();
  }, [live]);

  const rows =
    live && Object.keys(liveVars).length > 0
      ? Object.keys(liveVars)
          .sort((a, b) => a.localeCompare(b))
          .map((name) => ({ name, value: liveVars[name] }))
      : names.map((name) => ({
          name,
          value: live
            ? liveVars[name]
            : (activeVars[name] ?? undefined),
        }));

  return (
    <div className="caster-runtime-vars">
      {hideLead ? null : (
        <p className="caster-runtime-vars-lead">
          {t("macros.editorTabs.variablesLead")}
          {activeProfile ? ` · ${activeProfile.name}` : null}
        </p>
      )}
      {live && lastCondition ? (
        <p className="caster-runtime-vars-lead">
          {t("macros.bottomPanel.lastCondition")} · {lastCondition}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="caster-runtime-vars-empty">
          {t("macros.editorTabs.variablesEmpty")}
        </p>
      ) : (
        <ul className="caster-runtime-vars-list">
          {rows.map(({ name, value }) => (
            <li key={name}>
              <code>{name}</code>
              {live && liveTypes[name] ? (
                <span className="caster-runtime-vars-type">
                  {liveTypes[name]}
                </span>
              ) : null}
              {value != null && value !== "" ? (
                <span className="caster-runtime-vars-value">{value}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
