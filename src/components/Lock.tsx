import { Lock } from "@/components/icons";
import type { ItineraryItem } from "@/types/trip";

/** Beside the name of a stop that is settled */
export const LockMark = ({ item }: { item: ItineraryItem }) =>
  item.locked ? <Lock className="lock-mark" role="img" aria-label="Locked" /> : null;

export function LockSetting({ locked, onChange }: { locked: boolean; onChange: (locked: boolean) => void }) {
  return (
    <label className="sheet-setting">
      Lock day and time
      <input
        type="checkbox"
        role="switch"
        checked={locked}
        onChange={(e) => onChange(e.target.checked)}
        className="sheet-switch"
      />
    </label>
  );
}
