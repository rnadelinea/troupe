import type { Trip, TripDay, TripMember } from "@/types/trip";

/** What the edits in this folder work with. `TroupeApp` hands it over on every render, so it's always current */
export interface EditContext {
  activeTrip: Trip;
  activeDay: TripDay;
  currentUser: TripMember;
  isOwner: boolean;
  /** The only way to change a trip: it saves, syncs and, unless `pushUndo` is false, can be undone */
  mutateActiveTrip: (updater: (trip: Trip) => Trip, pushUndo?: boolean, viewersToo?: boolean) => Trip | null;
  setActiveDayId: (dayId: string) => void;
  showToast: (message: string, canUndo?: boolean) => void;
}
