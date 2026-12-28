import { JournalLogView } from "../runs/JournalLogView";
import type { JournalLine } from "../runs/useEngineLog";

type Props = {
  lines: JournalLine[];
  onClear: () => void;
  highlightNeedle?: string | null;
  highlightNeedles?: string[];
};

/** Journal onglet / panneau bas — mêmes filtres et lignes que le dock. */
export function MacroJournalPreview({
  lines,
  onClear,
  highlightNeedle,
  highlightNeedles,
}: Props) {
  return (
    <div className="caster-macro-journal-preview">
      <JournalLogView
        lines={lines}
        onClear={onClear}
        preferredFilter="macro"
        highlightNeedle={highlightNeedle}
        highlightNeedles={highlightNeedles}
        embedded
      />
    </div>
  );
}
