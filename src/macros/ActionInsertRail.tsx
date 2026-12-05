import {
  Clock,
  GitBranch,
  Keyboard,
  MessageSquare,
  MousePointer2,
  Plus,
  Type,
} from "lucide-react";
import { useT } from "../i18n";
import {
  ActionPickerMenu,
  type ActionPickerEntry,
} from "../ui/shell";
import type { MacroAction } from "./types";

type Props = {
  disabled?: boolean;
  onInsert: (kind: MacroAction["type"]) => void;
  /** Full catalog for the overflow « + » chip. */
  moreMenuItems?: ActionPickerEntry[];
  filterQuery?: string;
  onFilterChange?: (query: string) => void;
  onStartRecord?: () => void;
  recording?: boolean;
};

const RAIL: {
  kind: MacroAction["type"];
  icon: typeof MousePointer2;
  labelKey: string;
}[] = [
  { kind: "mouse.click", icon: MousePointer2, labelKey: "macros.menu.add.click" },
  { kind: "key.tap", icon: Keyboard, labelKey: "macros.menu.add.key" },
  { kind: "text.type", icon: Type, labelKey: "macros.action.title.textType" },
  { kind: "delay", icon: Clock, labelKey: "macros.menu.add.delay" },
  {
    kind: "meta.comment",
    icon: MessageSquare,
    labelKey: "macros.action.title.metaComment",
  },
  { kind: "control.if", icon: GitBranch, labelKey: "macros.menu.add.if" },
];

/** Horizontal mockup strip: AJOUTER + chips + Filtrer + Enregistrer. */
export function ActionInsertRail({
  disabled,
  onInsert,
  moreMenuItems,
  filterQuery = "",
  onFilterChange,
  onStartRecord,
  recording = false,
}: Props) {
  const t = useT();
  const moreLabel = t("macros.menu.add.more");
  return (
    <div
      className="action-insert-rail"
      role="toolbar"
      aria-label={t("macros.menu.add.railAria")}
    >
      <div className="action-insert-rail-main">
        <span className="action-insert-rail-label">
          {t("macros.menu.add.railLabel")}
        </span>
        <div className="action-insert-rail-chips">
          {RAIL.map(({ kind, icon: Icon, labelKey }) => {
            const label = t(labelKey);
            return (
              <button
                key={kind}
                type="button"
                className="action-insert-rail-btn"
                disabled={disabled}
                title={label}
                aria-label={label}
                onClick={() => onInsert(kind)}
              >
                <Icon size={14} aria-hidden />
                <span className="action-insert-rail-btn-text">{label}</span>
              </button>
            );
          })}
          {moreMenuItems && moreMenuItems.length > 0 ? (
            <ActionPickerMenu
              label={moreLabel}
              disabled={disabled}
              items={moreMenuItems}
              triggerClassName="action-insert-rail-btn action-insert-rail-btn--more"
              triggerContent={<Plus size={14} aria-hidden />}
            />
          ) : null}
        </div>
      </div>
      <div className="action-insert-rail-tools">
        {onFilterChange ? (
          <input
            type="search"
            className="action-insert-rail-filter"
            value={filterQuery}
            disabled={disabled}
            placeholder={t("macros.menu.add.filterPlaceholder")}
            aria-label={t("macros.menu.add.filterPlaceholder")}
            onChange={(e) => onFilterChange(e.target.value)}
          />
        ) : null}
        {onStartRecord ? (
          <button
            type="button"
            className={[
              "caster-btn",
              "action-insert-rail-record",
              recording ? "is-recording" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            disabled={disabled && !recording}
            onClick={onStartRecord}
          >
            {t("macros.menu.add.record")}
          </button>
        ) : null}
      </div>
    </div>
  );
}
