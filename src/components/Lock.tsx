import { Lock } from "@/components/icons";
import type { ItineraryItem, TripDay } from "@/types/trip";

/** Beside the name of a stop that is settled */
export const LockMark = ({ item }: { item: ItineraryItem }) =>
  item.locked ? <Lock className="lock-mark" role="img" aria-label="Locked" /> : null;

/** Beside the name of a locked day */
export const DayLockMark = ({ day }: { day: TripDay }) =>
  day.locked ? <>{"\u00a0"}<Lock className="lock-mark" role="img" aria-label="Locked" /></> : null;

export function LockSetting({ locked, label = "Lock day and time", withDay, onChange }: {
  locked: boolean;
  label?: string;
  /** Its whole day is locked, so it can't be unlocked on its own */
  withDay?: boolean;
  onChange: (locked: boolean) => void;
}) {
  return (
    <label className="sheet-setting">
      {withDay ? "Locked with its day" : label}
      <input
        type="checkbox"
        role="switch"
        checked={locked || Boolean(withDay)}
        disabled={withDay}
        onChange={(e) => onChange(e.target.checked)}
        className="sheet-switch"
      />
    </label>
  );
}
