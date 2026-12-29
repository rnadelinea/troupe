"use client";

import { useEffect, useState } from "react";
import { Dots } from "@/components/Dots";
import { Field } from "@/components/Field";
import { ModalSheet } from "@/components/ModalSheet";
import { useCanEdit } from "@/lib/can-edit";
import {
  bundledLocalName,
  driverSpecForCity,
  getCachedLocalName,
  lookupLocalName,
  type LocalPlaceInfo,
} from "@/lib/local-name";
import { loadPlaceDetails, usePlaceDetails } from "@/lib/place-details";
import { useWakeLock } from "@/lib/use-wake-lock";
import type { LocationValue } from "@/types/trip";

export interface DriverCardTarget {
  name: string;
  location: LocationValue;
  /** Present when editors can save a typed correction back to the trip */
  editTarget?: { kind: "stop" | "place"; id: string };
  /** Present when opened from Passes so the card can be hidden from the wallet without touching Plan */
  onRemoveFromWallet?: () => void;
}

interface DriverCardProps {
  target: DriverCardTarget | null;
  onClose: () => void;
  onSaveLocal?: (
    editTarget: { kind: "stop" | "place"; id: string },
    localName: string,
    localAddress: string
  ) => void;
}

export function DriverCard({ target, onClose, onSaveLocal }: DriverCardProps) {
  const open = Boolean(target);
  useWakeLock(open);
  const canEdit = useCanEdit();

  // Keep last target while sheet animates out
  const [shown, setShown] = useState<DriverCardTarget | null>(target);
  if (target && target !== shown) setShown(target);
  const active = target ?? shown;

  const city = active?.location.city ?? "";
  usePlaceDetails(city || undefined);
  const spec = driverSpecForCity(city);

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftAddress, setDraftAddress] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [lookupState, setLookupState] = useState<
    "idle" | "loading" | "found" | "not_found" | "offline" | "error"
  >("idle");
  const [lookedUp, setLookedUp] = useState<LocalPlaceInfo | null>(null);

  const typedName = active?.location.localName?.trim() || "";
  const typedAddress = active?.location.localAddress?.trim() || "";
  const bundled = active ? bundledLocalName(city, active.name) : null;

  // Merge name and address separately so typing one never hides the bundled or looked-up other
  const displayLocalName = typedName || bundled?.localName || lookedUp?.localName || "";
  const displayLocalAddress = typedAddress || bundled?.localAddress || lookedUp?.localAddress || "";
  const usedOsm =
    Boolean(lookedUp) &&
    ((!typedName && !bundled?.localName && Boolean(lookedUp?.localName)) ||
      (!typedAddress && !bundled?.localAddress && Boolean(lookedUp?.localAddress)));

  useEffect(() => {
    if (!open || !active) {
      setEditing(false);
      return;
    }
    setEditing(false);
    setLookedUp(null);

    if (!spec) {
      setLookupState("idle");
      return;
    }

    let cancelled = false;

    void (async () => {
      // Wait for this city's bundled local names before deciding whether Nominatim is needed
      if (active.location.city) {
        await loadPlaceDetails([active.location.city]).catch(() => {});
      }
      if (cancelled) return;

      const freshBundled = bundledLocalName(active.location.city, active.name);
      const haveName = Boolean(active.location.localName?.trim() || freshBundled?.localName);
      const haveAddr = Boolean(active.location.localAddress?.trim() || freshBundled?.localAddress);
      if (haveName && haveAddr) {
        setLookupState("idle");
        return;
      }

      setLookupState("loading");
      const cached = await getCachedLocalName(
        active.location.city,
        active.name,
        active.location.lat,
        active.location.lng
      ).catch(() => null);
      if (cancelled) return;
      if (cached) {
        setLookedUp(cached);
        setLookupState("found");
        return;
      }

      const res = await lookupLocalName({
        name: active.name,
        city: active.location.city,
        lat: active.location.lat,
        lng: active.location.lng,
      });
      if (cancelled) return;
      if (res.status === "found") {
        setLookedUp(res.info);
        setLookupState("found");
      } else {
        setLookupState(res.status);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    open,
    active?.name,
    active?.location.city,
    active?.location.lat,
    active?.location.lng,
    active?.location.localName,
    active?.location.localAddress,
    Boolean(spec),
    retryCount,
  ]);

  if (!active) return null;

  const canSaveEdit = Boolean(canEdit && active.editTarget && onSaveLocal);

  function startEdit() {
    setDraftName(displayLocalName);
    setDraftAddress(displayLocalAddress);
    setEditing(true);
  }

  function saveEdit() {
    if (!active?.editTarget || !onSaveLocal) return;
    onSaveLocal(active.editTarget, draftName, draftAddress);
    setEditing(false);
  }

  const editDirty =
    editing &&
    (draftName.trim() !== displayLocalName || draftAddress.trim() !== displayLocalAddress);
  const hasLocal = Boolean(displayLocalName || displayLocalAddress);
  const primaryHeading = displayLocalName || active.name;
  const isLongName = primaryHeading.length > 16;

  return (
    <ModalSheet
      open={open}
      onClose={() => {
        if (editing) {
          setEditing(false);
          return;
        }
        onClose();
      }}
      title="Show driver"
      dirty={editDirty}
      done={
        editing ? (
          <button type="button" className="sheet-done" onClick={saveEdit}>
            Save
          </button>
        ) : undefined
      }
      actions={
        !editing && canSaveEdit ? (
          <button type="button" className="text-action" onClick={startEdit}>
            Edit
          </button>
        ) : undefined
      }
      footer={
        !editing && active.onRemoveFromWallet ? (
          <button
            type="button"
            className="secondary flex-1"
            onClick={() => {
              active.onRemoveFromWallet?.();
              onClose();
            }}
          >
            Remove from Passes
          </button>
        ) : undefined
      }
    >
      {editing ? (
        <div className="slip">
          <Field label="Local name">
            <input
              type="text"
              className="sheet-field w-full"
              lang={spec?.lang}
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              maxLength={140}
            />
          </Field>
          <Field label="Local address">
            <input
              type="text"
              className="sheet-field w-full"
              lang={spec?.lang}
              value={draftAddress}
              onChange={(e) => setDraftAddress(e.target.value)}
              maxLength={240}
            />
          </Field>
        </div>
      ) : (
        <div className="driver-card">
          {spec?.phrase && (
            <p className="driver-ask" lang={spec.lang}>
              {spec.phrase}
            </p>
          )}

          {hasLocal ? (
            <div className={lookupState === "found" ? "driver-local-arrive space-y-2" : "space-y-2"}>
              {displayLocalName && (
                <p
                  className="driver-name"
                  lang={spec?.lang}
                  data-long={isLongName ? "true" : undefined}
                >
                  {displayLocalName}
                </p>
              )}
              {displayLocalAddress && (
                <p className="driver-address" lang={spec?.lang}>
                  {displayLocalAddress}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="driver-name" data-long={isLongName ? "true" : undefined}>
                {active.name}
              </p>
              {active.location.address && (
                <p className="driver-address">{active.location.address}</p>
              )}
            </div>
          )}

          {lookupState === "loading" && (
            <div aria-label="Looking up local name">
              <Dots />
            </div>
          )}

          {(hasLocal || spec?.phrase) && (
            <div className="driver-english">
              {hasLocal && <span className="driver-english-name">{active.name}</span>}
              {hasLocal && active.location.address && (
                <span className="driver-english-sub">{active.location.address}</span>
              )}
              {spec?.phrase && <span className="driver-english-sub">Please take me here.</span>}
            </div>
          )}

          {usedOsm && (
            <p className="driver-status">
              <span>
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                >
                  © OpenStreetMap contributors
                </a>
                . Check it’s the right place.
              </span>
            </p>
          )}
          {!hasLocal && lookupState === "not_found" && (
            <p className="driver-status">No local name found</p>
          )}
          {!hasLocal && lookupState === "offline" && (
            <p className="driver-status">Connect to the internet to find the local name</p>
          )}
          {!hasLocal && lookupState === "error" && (
            <p className="driver-status">
              <span>Couldn’t look up local name.</span>
              <button
                type="button"
                className="text-action"
                onClick={() => setRetryCount((n) => n + 1)}
              >
                Try again
              </button>
            </p>
          )}
        </div>
      )}
    </ModalSheet>
  );
}
