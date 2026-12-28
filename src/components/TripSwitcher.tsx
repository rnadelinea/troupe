"use client";

import { ModalSheet } from "@/components/ModalSheet";
import { Pencil, Trash2 } from "@/components/icons";
import { useCanEdit } from "@/lib/can-edit";
import { tripRoute } from "@/lib/trip-route";
import type { Trip, TripMember } from "@/types/trip";
import { Check, LogOut, Plus } from "lucide-react";
import { ImportTripButton, JoinField } from "@/components/TripEntry";

/** How far off it is, once it's close enough to count */
function untilTrip(start: string) {
  const now = new Date();
  const days = Math.round(
    (Date.parse(start) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000
  );
  return days === 1 ? ", tomorrow" : days > 1 && days <= 120 ? `, in ${days} days` : "";
}

export interface TripAction {
  kind: "delete" | "leave";
  trip: Trip;
}

interface TripSwitcherProps {
  open: boolean;
  onClose: () => void;
  trips: Trip[];
  activeTripId: string;
  isOwner: (trip: Trip) => boolean;
  onOpenTrip: (tripId: string) => void;
  onEdit: () => void;
  onNew: () => void;
  onJoin: (code: string) => void;
  onImport: (file: File) => void;
  /** Asks before a trip is deleted or left */
  onConfirm: (action: TripAction) => void;
}

/** Every trip on this device, and the ways to get another */
export function TripSwitcher({
  open, onClose, trips, activeTripId, isOwner, onOpenTrip, onEdit, onNew, onJoin, onImport, onConfirm,
}: TripSwitcherProps) {
  const canEdit = useCanEdit();
  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title="Your trips"
      footer={
        <div className="grid w-full gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onNew();
            }}
            className="primary w-full"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New trip</span>
          </button>
          <JoinField onJoin={(code) => {
            onClose();
            onJoin(code);
          }} />
          <ImportTripButton onFile={(file) => {
            onClose();
            onImport(file);
          }} />
        </div>
      }
    >
      <div className="slip">
        {trips.map((t) => {
          const isActive = t.id === activeTripId;
          const owned = isOwner(t);

          return (
            <div
              key={t.id}
              className="flex items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={() => {
                  onOpenTrip(t.id);
                  onClose();
                }}
                aria-current={isActive ? "true" : undefined}
                className="min-w-0 flex-1 py-2 text-left"
              >
                <div className="flex items-center gap-1.5">
                  <p className="truncate font-medium text-ink">
                    {t.title}
                  </p>
                  {isActive && canEdit && (
                    <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.5} aria-hidden="true" />
                  )}
                </div>
                <p className="mt-0.5 text-sm text-muted">
                  {tripRoute(t) || `${t.days.length} days`}
                  {untilTrip(t.startDate)}
                </p>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                {isActive && canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEdit();
                    }}
                    aria-label={`Edit ${t.title}`}
                    title="Edit trip"
                    className="inline-flex h-11 w-10 items-center justify-center rounded-lg text-muted hover:text-accent"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                {(!owned || t.members.length > 1) && (
                  <button
                    type="button"
                    onClick={() =>
                      onConfirm({ kind: "leave", trip: t })
                    }
                    aria-label={`Leave ${t.title}`}
                    title="Leave trip"
                    className="inline-flex h-11 w-10 items-center justify-center rounded-lg text-muted hover:text-danger"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                {owned && (
                  <button
                    type="button"
                    onClick={() =>
                      onConfirm({ kind: "delete", trip: t })
                    }
                    aria-label={`Delete ${t.title}`}
                    title="Delete trip"
                    className="inline-flex h-11 w-10 items-center justify-center rounded-lg text-muted hover:text-danger"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

      </div>
    </ModalSheet>
  );
}

interface ConfirmTripProps {
  action: TripAction | null;
  /** Who takes over when you leave, or whether nobody can */
  leaving: { heir: TripMember | null; last: boolean } | null;
  onClose: () => void;
  onDelete: (trip: Trip) => void;
  onLeave: (trip: Trip) => void;
}

export function ConfirmTrip({ action, leaving, onClose, onDelete, onLeave }: ConfirmTripProps) {
  return (
    <ModalSheet
      open={Boolean(action)}
      onClose={onClose}
      title={
        action?.kind === "delete"
          ? `Delete "${action.trip.title}"?`
          : `Leave "${action?.trip.title ?? ""}"?`
      }
      footer={
        action && (
          <>
            <button
              type="button"
              autoFocus
              onClick={onClose}
              className="secondary flex-1"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() =>
                action.kind === "delete"
                  ? onDelete(action.trip)
                  : onLeave(action.trip)
              }
              className="primary sheet-danger flex-1"
            >
              {action.kind === "delete"
                ? "Delete"
                : "Leave"}
            </button>
          </>
        )
      }
    >
      {action && (
        <div className="space-y-4">
          {action.kind === "delete" ? (
            <p>
              It’s deleted for everyone and can’t be undone.
            </p>
          ) : (
            <div className="space-y-2 text-sm leading-relaxed text-muted">
              {leaving?.last ? (
                <p>Nobody else has joined, so the trip is deleted and can’t be undone.</p>
              ) : (
                <p>You’ll lose access to this trip. What you added to the plan stays.</p>
              )}
              {leaving?.heir && (
                <p className="rounded-lg bg-warning-fill p-3 font-medium text-warning">
                  The new owner will be <strong>{leaving.heir.name}</strong>.
                </p>
              )}
            </div>
          )}

        </div>
      )}
    </ModalSheet>
  );
}
