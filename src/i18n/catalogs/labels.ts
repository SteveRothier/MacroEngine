import { defineCatalog } from "../defineCatalog";
/** Engine status labels (formerly ui/labels.ts FR-only). */
export const labels = defineCatalog({
  fr: {
    idle: "Inactif",
    running: "En cours",
    paused: "En pause",
    stopping: "Arrêt…",
    active: "Actif",
    stopped: "Arrêt",
    macroNamed: "Macro « {name} »",
    macro: "Macro",
    clickerNamed: "Clicker · {name}",
    clicker: "Clicker",
    recordNamed: "Enregistrement « {name} »",
    record: "Enregistrement",
  },
  en: {
    idle: "Idle",
    running: "Running",
    paused: "Paused",
    stopping: "Stopping…",
    active: "Active",
    stopped: "Stopped",
    macroNamed: "Macro “{name}”",
    macro: "Macro",
    clickerNamed: "Clicker · {name}",
    clicker: "Clicker",
    recordNamed: "Recording “{name}”",
    record: "Recording",
  },
});
