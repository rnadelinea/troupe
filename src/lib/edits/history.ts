import type { Trip } from "@/types/trip";

export interface UndoStep {
  before: Trip;
  after: Trip;
  actor: string;
  viewersToo: boolean;
  token: symbol;
}

export function latestEdit(stack: UndoStep[], tripId: string, actor: string, viewOnly: boolean) {
  return stack.find((step) => step.after.id === tripId && step.actor === actor && (!viewOnly || step.viewersToo));
}

/** Pauses while writing the same history entry should cost just one Undo. */
export function rememberEdit(stack: UndoStep[], step: UndoStep): UndoStep[] {
  const last = stack[0];
  const { before, after } = step;
  const event = after.activityLog[0];
  if (last && last.after.id === after.id && last.actor === step.actor &&
      event?.actionType === "trip_notes_updated" && event.id === last.after.activityLog[0]?.id &&
      before.details && last.before.details &&
      before.details.generalNotes !== after.details?.generalNotes &&
      last.before.details.generalNotes !== last.after.details?.generalNotes &&
      last.after.details?.generalNotes === before.details.generalNotes) {
    // Other changes may have arrived between pauses. Keep them on both sides of the undo.
    const original = {
      ...before,
      details: { ...before.details, generalNotes: last.before.details.generalNotes },
      activityLog: last.before.activityLog[0]?.id === event.id
        ? before.activityLog : before.activityLog.filter((entry) => entry.id !== event.id),
    };
    return [{ ...step, before: original }, ...stack.slice(1)];
  }
  return [step, ...stack].slice(0, 15);
}
