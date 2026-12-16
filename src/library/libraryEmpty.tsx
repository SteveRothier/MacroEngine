import type { ReactNode } from "react";
import type { useT } from "../i18n";
import type { AutomationKindFilter } from "../automations/types";
import type { LibScope } from "./libTree";

type Translate = ReturnType<typeof useT>;

export type LibraryEmptyAction = {
  label: string;
  onClick: () => void;
  /** Subtle secondary link style (default). */
  tone?: "primary" | "secondary";
};

export function LibraryEmpty({
  title,
  lead,
  action,
  actions,
}: {
  title: string;
  lead: string;
  action?: LibraryEmptyAction;
  actions?: LibraryEmptyAction[];
}) {
  const list =
    actions && actions.length > 0 ? actions : action ? [action] : [];
  return (
    <div className="caster-lib-empty">
      <p className="caster-lib-empty-title">{title}</p>
      <p className="caster-lib-empty-lead">{lead}</p>
      {list.length > 0 ? (
        <div className="caster-lib-empty-actions">
          {list.map((item) => (
            <button
              key={item.label}
              type="button"
              className={[
                "caster-lib-empty-action",
                item.tone === "primary" ? "is-primary" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={item.onClick}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function libraryEmptyForScope({
  t,
  query,
  scope,
  onClearSearch,
  onSeeAll,
}: {
  t: Translate;
  query: string;
  scope: LibScope;
  onClearSearch: () => void;
  onSeeAll: () => void;
}): ReactNode {
  if (query.trim()) {
    return (
      <LibraryEmpty
        title={t("automations.empty.noResultsTitle")}
        lead={t("automations.empty.noResultsLead")}
        action={{
          label: t("automations.empty.clearSearch"),
          onClick: onClearSearch,
        }}
      />
    );
  }
  if (scope === "favorites") {
    return (
      <LibraryEmpty
        title={t("automations.empty.noFavoritesTitle")}
        lead={t("automations.empty.noFavoritesLead")}
        action={{
          label: t("automations.empty.seeAll"),
          onClick: onSeeAll,
        }}
      />
    );
  }
  if (scope === "recent") {
    return (
      <LibraryEmpty
        title={t("automations.empty.noRecentTitle")}
        lead={t("automations.empty.noRecentLead")}
        action={{
          label: t("automations.empty.seeAll"),
          onClick: onSeeAll,
        }}
      />
    );
  }
  if (scope === "profile") {
    return (
      <LibraryEmpty
        title={t("profiles.libFilter")}
        lead={t("profiles.selectHint")}
        action={{
          label: t("automations.empty.seeAll"),
          onClick: onSeeAll,
        }}
      />
    );
  }
  return (
    <LibraryEmpty
      title={t("automations.empty.noResultsTitle")}
      lead={t("automations.empty.noResultsLead")}
    />
  );
}

export function libraryEmptyForBrowse({
  t,
  query,
  kindFilter,
  allRowsLength,
  onClearSearch,
  onClearKind,
  onCreateMacro,
  onCreateClicker,
  onImport,
}: {
  t: Translate;
  query: string;
  kindFilter: AutomationKindFilter;
  allRowsLength: number;
  onClearSearch: () => void;
  onClearKind: () => void;
  onCreateMacro?: () => void;
  onCreateClicker?: () => void;
  onImport?: () => void;
}): ReactNode {
  if (query.trim()) {
    return (
      <LibraryEmpty
        title={t("automations.empty.noResultsTitle")}
        lead={t("automations.empty.noResultsLead")}
        action={{
          label: t("automations.empty.clearSearch"),
          onClick: onClearSearch,
        }}
      />
    );
  }
  const kindCopy =
    kindFilter === "macro"
      ? {
          title: t("automations.empty.noKindMacroTitle"),
          lead: t("automations.empty.noKindMacroLead"),
        }
      : kindFilter === "clicker"
        ? {
            title: t("automations.empty.noKindClickerTitle"),
            lead: t("automations.empty.noKindClickerLead"),
          }
        : null;
  if (kindCopy) {
    return (
      <LibraryEmpty
        title={kindCopy.title}
        lead={kindCopy.lead}
        action={{
          label: t("automations.empty.clearKindFilter"),
          onClick: onClearKind,
        }}
      />
    );
  }
  if (allRowsLength === 0) {
    const actions: LibraryEmptyAction[] = [];
    if (onCreateMacro) {
      actions.push({
        label: t("automations.empty.newMacro"),
        onClick: onCreateMacro,
        tone: "primary",
      });
    }
    if (onCreateClicker) {
      actions.push({
        label: t("automations.empty.newClicker"),
        onClick: onCreateClicker,
        tone: "primary",
      });
    }
    if (onImport) {
      actions.push({
        label: t("automations.empty.importFile"),
        onClick: onImport,
      });
    }
    return (
      <LibraryEmpty
        title={t("automations.empty.noAutomationsTitle")}
        lead={[
          t("automations.empty.noAutomationsLead"),
          t("automations.guide.macro"),
          t("automations.guide.clicker"),
        ].join(" ")}
        actions={actions}
      />
    );
  }
  return (
    <LibraryEmpty
      title={t("automations.empty.noResultsTitle")}
      lead={t("automations.empty.noResultsLead")}
    />
  );
}
