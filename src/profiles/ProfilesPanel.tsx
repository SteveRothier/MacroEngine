import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Copy,
  Download,
  Plus,
  Power,
  Trash2,
  Upload,
} from "lucide-react";
import { useT } from "../i18n";
import { useToast } from "../ui/shell";
import { confirmChoice } from "../ui";
import {
  commitProfileImport,
  commitProfileZipImport,
  exportProfileToFile,
  exportProfileZip,
  pickAndPeekProfileZip,
  pickAndParseProfileImport,
} from "./profileIo";
import {
  deleteProfile,
  duplicateProfile,
  saveProfile,
  toggleActivateProfile,
} from "./profileStore";
import { emptyProfile, type AppProfile } from "./types";
import { useProfiles } from "./useProfiles";

type LibraryPick = { id: string; name: string };

function parseCsv(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function varsToText(vars?: Record<string, string>): string {
  if (!vars) return "";
  return Object.entries(vars)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

function textToVars(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

export function ProfilesPanel() {
  const t = useT();
  const toast = useToast();
  const { profiles, activeId, refresh } = useProfiles();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [macros, setMacros] = useState<LibraryPick[]>([]);
  const [clickers, setClickers] = useState<LibraryPick[]>([]);
  const [draft, setDraft] = useState<AppProfile | null>(null);
  const [appsText, setAppsText] = useState("");
  const [varsText, setVarsText] = useState("");

  const knownMacroIds = useMemo(
    () => new Set(macros.map((m) => m.id)),
    [macros],
  );
  const knownClickerIds = useMemo(
    () => new Set(clickers.map((c) => c.id)),
    [clickers],
  );
  const existingProfileIds = useMemo(
    () => new Set(profiles.map((p) => p.id)),
    [profiles],
  );

  const selected = useMemo(
    () => profiles.find((p) => p.id === selectedId) ?? null,
    [profiles, selectedId],
  );

  useEffect(() => {
    void invoke<{ items: LibraryPick[] }>("get_library_index_cmd", {
      kind: "macro",
    })
      .catch(() => ({ items: [] as LibraryPick[] }))
      .then((m) => {
        setMacros(
          (m.items ?? []).map((x) => ({
            id: x.id,
            name: x.name || x.id,
          })),
        );
      });
    void invoke<string[]>("list_clicker_presets")
      .catch(() => [] as string[])
      .then((ids) => {
        setClickers(ids.map((id) => ({ id, name: id })));
      });
  }, []);

  useEffect(() => {
    if (!selected) {
      setDraft(null);
      setAppsText("");
      setVarsText("");
      return;
    }
    setDraft({ ...selected });
    setAppsText(selected.apps.join(", "));
    setVarsText(varsToText(selected.initialVars));
  }, [selected]);

  const create = useCallback(() => {
    const p = emptyProfile(t("profiles.defaultName"));
    saveProfile(p);
    refresh();
    setSelectedId(p.id);
    toast.success(t("profiles.created"));
  }, [refresh, t, toast]);

  const persistDraft = useCallback(() => {
    if (!draft) return;
    const next: AppProfile = {
      ...draft,
      name: draft.name.trim() || t("profiles.defaultName"),
      apps: parseCsv(appsText),
      initialVars: textToVars(varsText),
    };
    saveProfile(next);
    refresh();
    toast.success(t("profiles.saved"));
  }, [appsText, draft, refresh, t, toast, varsText]);

  const onDuplicate = useCallback(() => {
    if (!selectedId) return;
    const copy = duplicateProfile(selectedId);
    refresh();
    if (copy) setSelectedId(copy.id);
    toast.success(t("profiles.duplicated"));
  }, [refresh, selectedId, t, toast]);

  const onDelete = useCallback(async () => {
    if (!selectedId) return;
    const ok = await confirmChoice({
      title: t("profiles.deleteTitle"),
      message: t("profiles.deleteMessage"),
      confirmLabel: t("profiles.delete"),
      danger: true,
    });
    if (ok !== "confirm") return;
    deleteProfile(selectedId);
    setSelectedId(null);
    refresh();
    toast.success(t("profiles.deleted"));
  }, [refresh, selectedId, t, toast]);

  const onToggleActive = useCallback(
    (id: string) => {
      const activated = toggleActivateProfile(id);
      refresh();
      toast.success(
        activated
          ? t("profiles.activated", { name: activated.name })
          : t("profiles.deactivated"),
      );
    },
    [refresh, t, toast],
  );

  const onExport = useCallback(async () => {
    if (!draft) return;
    try {
      const toExport: AppProfile = {
        ...draft,
        name: draft.name.trim() || t("profiles.defaultName"),
        apps: parseCsv(appsText),
        initialVars: textToVars(varsText),
      };
      const ok = await exportProfileToFile(toExport);
      if (ok) toast.success(t("profiles.exportOk"));
    } catch {
      toast.error(t("profiles.exportFail"));
    }
  }, [appsText, draft, t, toast, varsText]);

  const onImport = useCallback(async () => {
    try {
      const picked = await pickAndParseProfileImport({
        existingIds: existingProfileIds,
        knownMacroIds,
        knownClickerIds,
      });
      if (picked.status === "cancel") return;
      if (picked.status === "invalid") {
        toast.error(t("profiles.importFail"));
        return;
      }
      const { preview } = picked;
      const missingParts = [
        ...preview.missingMacros.map((id) => `macro:${id}`),
        ...preview.missingClickers.map((id) => `clicker:${id}`),
      ];
      let missing = "";
      if (missingParts.length > 0) {
        missing = t("profiles.importMissing", {
          list: missingParts.slice(0, 6).join(", "),
        });
      }
      if (preview.replacesExisting) {
        missing += t("profiles.importReplace");
      }
      const ok = await confirmChoice({
        title: t("profiles.importTitle"),
        message: t("profiles.importMessage", {
          name: preview.profile.name,
          macros: preview.macroIds.length,
          clickers: preview.clickerPresetIds.length,
          apps: preview.profile.apps.length,
          missing,
        }),
        confirmLabel: t("profiles.importConfirm"),
      });
      if (ok !== "confirm") return;
      const saved = commitProfileImport(preview);
      refresh();
      setSelectedId(saved.id);
      toast.success(t("profiles.importOk"));
    } catch {
      toast.error(t("profiles.importFail"));
    }
  }, [
    existingProfileIds,
    knownClickerIds,
    knownMacroIds,
    refresh,
    t,
    toast,
  ]);

  const onExportZip = useCallback(async () => {
    if (!draft) return;
    try {
      const toExport: AppProfile = {
        ...draft,
        name: draft.name.trim() || t("profiles.defaultName"),
        apps: parseCsv(appsText),
        initialVars: textToVars(varsText),
      };
      const result = await exportProfileZip(toExport);
      if (!result.ok) return;
      if (result.missingMacros.length || result.missingClickers.length) {
        toast.success(
          t("profiles.exportZipPartial", {
            macros: result.missingMacros.length,
            clickers: result.missingClickers.length,
          }),
        );
      } else {
        toast.success(t("profiles.exportZipOk"));
      }
    } catch {
      toast.error(t("profiles.exportFail"));
    }
  }, [appsText, draft, t, toast, varsText]);

  const onImportZip = useCallback(async () => {
    try {
      const picked = await pickAndPeekProfileZip({
        existingIds: existingProfileIds,
        knownMacroIds,
        knownClickerIds,
      });
      if (picked.status === "cancel") return;
      if (picked.status === "invalid") {
        toast.error(t("profiles.importFail"));
        return;
      }
      const { preview, path } = picked;
      const missingParts = [
        ...preview.missingMacros.map((id) => `macro:${id}`),
        ...preview.missingClickers.map((id) => `clicker:${id}`),
      ];
      const remapParts = [
        ...Object.entries(preview.remappedMacros).map(
          ([from, to]) => `${from}→${to}`,
        ),
        ...Object.entries(preview.remappedClickers).map(
          ([from, to]) => `${from}→${to}`,
        ),
      ];
      let missing = "";
      if (missingParts.length > 0) {
        missing = t("profiles.importMissing", {
          list: missingParts.slice(0, 6).join(", "),
        });
      }
      let remap = "";
      if (remapParts.length > 0) {
        remap = t("profiles.importZipRemap", {
          list: remapParts.slice(0, 6).join(", "),
        });
      }
      let replace = "";
      if (preview.replacesExisting) {
        replace = t("profiles.importReplace");
      }
      const ok = await confirmChoice({
        title: t("profiles.importZipTitle"),
        message: t("profiles.importZipMessage", {
          name: preview.profile.name,
          macros: preview.macroIds.length,
          clickers: preview.clickerPresetIds.length,
          missing,
          remap,
          replace,
        }),
        confirmLabel: t("profiles.importZipConfirm"),
      });
      if (ok !== "confirm") return;
      const committed = await commitProfileZipImport(
        path,
        existingProfileIds,
        false,
      );
      if (!committed) {
        toast.error(t("profiles.importFail"));
        return;
      }
      const saved = commitProfileImport(committed);
      refresh();
      setSelectedId(saved.id);
      toast.success(t("profiles.importOk"));
    } catch {
      toast.error(t("profiles.importFail"));
    }
  }, [
    existingProfileIds,
    knownClickerIds,
    knownMacroIds,
    refresh,
    t,
    toast,
  ]);

  const toggleId = (
    list: string[],
    id: string,
    on: boolean,
  ): string[] => {
    if (on) return list.includes(id) ? list : [...list, id];
    return list.filter((x) => x !== id);
  };

  return (
    <div className="caster-profiles">
      <div className="caster-profiles-toolbar">
        <button
          type="button"
          className="caster-btn caster-btn-primary"
          onClick={create}
        >
          <Plus size={14} aria-hidden />
          {t("profiles.create")}
        </button>
        <button
          type="button"
          className="caster-btn caster-btn-ghost"
          onClick={() => void onImport()}
        >
          <Upload size={14} aria-hidden />
          {t("profiles.import")}
        </button>
        <button
          type="button"
          className="caster-btn caster-btn-ghost"
          onClick={() => void onImportZip()}
        >
          <Upload size={14} aria-hidden />
          {t("profiles.importZip")}
        </button>
        <p className="caster-profiles-hint">{t("profiles.lead")}</p>
      </div>

      <div className="caster-profiles-layout">
        <ul className="caster-profiles-list" aria-label={t("profiles.listAria")}>
          {profiles.length === 0 ? (
            <li className="caster-profiles-empty">{t("profiles.empty")}</li>
          ) : (
            profiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={[
                    "caster-profiles-item",
                    selectedId === p.id ? "is-selected" : "",
                    activeId === p.id ? "is-active" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onClick={() => setSelectedId(p.id)}
                >
                  <span className="caster-profiles-item-name">{p.name}</span>
                  {activeId === p.id ? (
                    <span className="caster-profiles-badge">
                      {t("profiles.activeBadge")}
                    </span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>

        <div className="caster-profiles-editor">
          {!draft ? (
            <p className="caster-profiles-empty">{t("profiles.selectHint")}</p>
          ) : (
            <>
              <div className="caster-profiles-editor-actions">
                <button
                  type="button"
                  className="caster-btn"
                  onClick={() => onToggleActive(draft.id)}
                >
                  <Power size={14} aria-hidden />
                  {activeId === draft.id
                    ? t("profiles.deactivate")
                    : t("profiles.activate")}
                </button>
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost"
                  onClick={onDuplicate}
                >
                  <Copy size={14} aria-hidden />
                  {t("profiles.duplicate")}
                </button>
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost"
                  onClick={() => void onExport()}
                >
                  <Download size={14} aria-hidden />
                  {t("profiles.export")}
                </button>
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost"
                  onClick={() => void onExportZip()}
                >
                  <Download size={14} aria-hidden />
                  {t("profiles.exportZip")}
                </button>
                <button
                  type="button"
                  className="caster-btn caster-btn-ghost is-danger"
                  onClick={() => void onDelete()}
                >
                  <Trash2 size={14} aria-hidden />
                  {t("profiles.delete")}
                </button>
              </div>

              <label className="caster-field">
                <span>{t("profiles.name")}</span>
                <input
                  className="caster-macro-settings-input"
                  value={draft.name}
                  onChange={(e) =>
                    setDraft({ ...draft, name: e.target.value })
                  }
                />
              </label>

              <label className="caster-field">
                <span>{t("profiles.apps")}</span>
                <input
                  className="caster-macro-settings-input"
                  value={appsText}
                  placeholder={t("profiles.appsPlaceholder")}
                  onChange={(e) => setAppsText(e.target.value)}
                />
                <span className="caster-settings-group-hint">
                  {t("profiles.appsHint")}
                </span>
              </label>

              <fieldset className="caster-profiles-assoc">
                <legend>{t("profiles.macros")}</legend>
                <div className="caster-profiles-checks">
                  {macros.length === 0 ? (
                    <p className="caster-profiles-empty">{t("profiles.noMacros")}</p>
                  ) : (
                    macros.map((m) => (
                      <label key={m.id} className="caster-profiles-check">
                        <input
                          type="checkbox"
                          checked={draft.macroIds.includes(m.id)}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              macroIds: toggleId(
                                draft.macroIds,
                                m.id,
                                e.target.checked,
                              ),
                            })
                          }
                        />
                        <span>{m.name}</span>
                      </label>
                    ))
                  )}
                </div>
              </fieldset>

              <fieldset className="caster-profiles-assoc">
                <legend>{t("profiles.clickers")}</legend>
                <div className="caster-profiles-checks">
                  {clickers.length === 0 ? (
                    <p className="caster-profiles-empty">{t("profiles.noClickers")}</p>
                  ) : (
                    clickers.map((c) => (
                      <label key={c.id} className="caster-profiles-check">
                        <input
                          type="checkbox"
                          checked={draft.clickerPresetIds.includes(c.id)}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              clickerPresetIds: toggleId(
                                draft.clickerPresetIds,
                                c.id,
                                e.target.checked,
                              ),
                            })
                          }
                        />
                        <span>{c.name}</span>
                      </label>
                    ))
                  )}
                </div>
              </fieldset>

              <label className="caster-profiles-check">
                <input
                  type="checkbox"
                  checked={draft.autoActivate === true}
                  onChange={(e) =>
                    setDraft({ ...draft, autoActivate: e.target.checked })
                  }
                />
                <span>{t("profiles.autoActivate")}</span>
              </label>
              <span className="caster-settings-group-hint">
                {t("profiles.autoActivateHint")}
              </span>

              <label className="caster-field">
                <span>{t("profiles.initialVars")}</span>
                <textarea
                  className="caster-profiles-vars"
                  rows={4}
                  value={varsText}
                  placeholder={t("profiles.initialVarsPlaceholder")}
                  onChange={(e) => setVarsText(e.target.value)}
                />
                <span className="caster-settings-group-hint">
                  {t("profiles.initialVarsHint")}
                </span>
              </label>

              <button
                type="button"
                className="caster-btn caster-btn-primary"
                onClick={persistDraft}
              >
                {t("profiles.save")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
