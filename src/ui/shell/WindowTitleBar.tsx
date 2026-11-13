import { useMemo, useState, type MouseEvent } from "react";
import { useT } from "../../i18n";
import { WindowControls } from "../WindowControls";
import {
  buildBarContextItems,
  type BarContextAction,
} from "./DocumentTabBar";
import { ContextMenu } from "./ContextMenu";
import {
  TitleBarChromeOutlet,
  TitleBarToolbarOutlet,
} from "./TitleBarContext";

type Props = {
  onBarContextAction?: (action: BarContextAction) => void;
};

export function WindowTitleBar({ onBarContextAction }: Props) {
  const t = useT();
  const [dragMenu, setDragMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const barItems = useMemo(() => buildBarContextItems(t), [t]);

  const openDragMenu = (e: MouseEvent) => {
    if (!onBarContextAction) return;
    e.preventDefault();
    setDragMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <div className="caster-titlebar" data-tauri-drag-region>
      <div className="caster-titlebar-brand-slot" data-tauri-drag-region>
        <div className="caster-titlebar-brand" aria-label="Caster">
          <span className="caster-titlebar-brand-mark" aria-hidden>
            C
          </span>
          <span className="caster-titlebar-brand-name">Caster</span>
        </div>
      </div>
      <div className="caster-titlebar-main" data-tauri-drag-region>
        <div className="caster-titlebar-toolbar-host" data-tauri-drag-region>
          <TitleBarToolbarOutlet />
        </div>
        <div
          className="caster-titlebar-drag"
          data-tauri-drag-region
          onContextMenu={openDragMenu}
        />
        {/* Host legacy (clicker/script chrome) — conservé pour compat. */}
        <div className="caster-titlebar-start caster-titlebar-chrome-host" hidden>
          <TitleBarChromeOutlet />
        </div>
      </div>
      <div className="caster-titlebar-actions">
        <WindowControls className="caster-titlebar-controls" />
      </div>
      <ContextMenu
        open={dragMenu != null}
        x={dragMenu?.x ?? 0}
        y={dragMenu?.y ?? 0}
        items={barItems}
        onClose={() => setDragMenu(null)}
        onSelect={(id) => {
          if (
            onBarContextAction &&
            (id === "createMacro" ||
              id === "createClicker" ||
              id === "createScript" ||
              id === "closeAll")
          ) {
            onBarContextAction(id);
          }
        }}
        ariaLabel={t("shell.tabBarActionsAria")}
      />
    </div>
  );
}
