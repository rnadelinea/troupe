"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Briefcase,
  CalendarDays,
  Check,
  ChevronDown,
  Compass,
  Download,
  History,
  LogOut,
  MapPin,
  Plus,
  RotateCcw,
  Snowflake,
  Trash2,
} from "lucide-react";
import { ActivityTab } from "@/components/ActivityTab";
import { AddPlaceModal } from "@/components/AddPlaceModal";
import { CalendarTab } from "@/components/CalendarTab";
import { DetailsTab } from "@/components/DetailsTab";
import { ExportShareModal } from "@/components/ExportShareModal";
import { IdentityModal } from "@/components/IdentityModal";
import { ItemDetailModal } from "@/components/ItemDetailModal";
import { ModalSheet } from "@/components/ModalSheet";
import { NewTripModal } from "@/components/NewTripModal";
import { OverviewTab } from "@/components/OverviewTab";
import { PlacesTab } from "@/components/PlacesTab";
import { ReelsViewer } from "@/components/ReelsViewer";
import { TravelSegmentModal } from "@/components/TravelSegmentModal";
import { SEED_TRIPS } from "@/data/seed";
import {
  fetchExchangeRatesClient,
  fetchTravelTimeClient,
} from "@/lib/client-services";
import { formatPhp, INITIAL_EXCHANGE_RATES } from "@/lib/currency";
import {
  ensureAnonymousAuth,
  isFirebaseConfigured,
  signOutUser,
  subscribeAuthState,
  toAuthSummary,
  updateAuthDisplayName,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import {
  deleteTripFromFirestore,
  leaveTripInFirestore,
  lookupInviteCode,
  resolveAndJoinTripByInviteCode,
  saveTripToFirestore,
  subscribeUserTrips,
  type FirestoreTripDoc,
} from "@/lib/firestore-sync";
import {
  computeInitials,
  isValidEmail,
  loadSavedUserProfile,
  saveUserProfile,
} from "@/lib/invite";
import { getItemIssues } from "@/lib/day-plan";
import { inGuideSeason } from "@/lib/guide";
import { toEmbed } from "@/lib/reels";
import { formatMinutesToTime } from "@/lib/travel";
import {
  computeTripMetrics,
  createActivityEvent,
  getSegmentKey,
  getSortedDayTimedItems,
  resolveTravelSegment,
} from "@/lib/trip-helpers";
import { buildWinterTrip, WINTER_TITLE } from "@/lib/winter-trip";
import {
  getEffectiveField,
  type CurrencyCode,
  type ExchangeRatesState,
  type FlightDetail,
  type ImageAttachment,
  type ItemChecklistEntry,
  type ItineraryItem,
  type MemberRole,
  type PlaceList,
  type SavedPlace,
  type SharedLink,
  type TravelSegment,
  type TravelTimeValue,
  type Trip,
  type TripDay,
  type TripMember,
} from "@/types/trip";

const STORAGE_KEY = "troupe_trips_v1";
const IDENTITY_STORAGE_KEY = "troupe_identity_v1";
const MEMBER_COLORS = [
  "#0f766e",
  "#7c3aed",
  "#ea580c",
  "#2563eb",
  "#db2777",
  "#059669",
];

type MainTab = "calendar" | "places" | "details" | "overview" | "activity";

function resolveMemberForTrip(
  trip: Trip,
  storedUserId: string,
  uid: string | null
): TripMember | null {
  if (trip.members.length === 0) return null;
  if (uid) {
    const byUid = trip.members.find((m) => m.uid === uid);
    if (byUid) return byUid;
  }
  const byStoredId = trip.members.find(
    (m) => m.id === storedUserId && (!uid || !m.uid || m.uid === uid)
  );
  if (byStoredId) return byStoredId;

  const savedProfile = loadSavedUserProfile();
  if (savedProfile?.email) {
    const targetEmail = savedProfile.email.toLowerCase();
    const byEmail = trip.members.find(
      (m) => m.email?.toLowerCase() === targetEmail
    );
    if (byEmail) return byEmail;
  }
  return trip.members[0];
}

function isUserTripOwner(
  trip: Trip,
  member: TripMember | null,
  uid: string | null
): boolean {
  const docMeta = trip as Partial<FirestoreTripDoc>;
  if (docMeta.ownerUid && uid) {
    return docMeta.ownerUid === uid;
  }
  return member?.role === "owner";
}

function clearJoinUrlParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("join");
  url.searchParams.delete("email");
  url.searchParams.delete("role");
  window.history.replaceState({}, "", url.toString());
}

export function TroupeApp() {
  const [trips, setTrips] = useState<Trip[]>(SEED_TRIPS);
  const [hydrated, setHydrated] = useState(false);
  const [activeTripId, setActiveTripId] = useState<string>(SEED_TRIPS[0].id);
  const [activeDayId, setActiveDayId] = useState<string>(
    SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id
  );
  const [activeTab, setActiveTab] = useState<MainTab>("calendar");
  const [currentUserId, setCurrentUserId] = useState<string>("u-you");
  const [undoStack, setUndoStack] = useState<Trip[]>([]);

  // Live multi-currency FX rates -> PHP
  const [rates, setRates] = useState<ExchangeRatesState>(INITIAL_EXCHANGE_RATES);
  const [refreshingRates, setRefreshingRates] = useState(false);

  // Firebase Firestore live real-time sync state
  const tripsRef = useRef<Trip[]>(trips);
  const firebaseUidRef = useRef<string | null>(null);
  const prevAuthUidRef = useRef<string | null>(null);
  const signedOutSwitchRef = useRef<boolean>(false);
  const pendingCloudSavesRef = useRef<Map<string, Trip>>(new Map());
  const pendingJoinedRef = useRef<{ tripId: string; memberId?: string } | null>(
    null
  );
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<FirebaseAuthSummary | null>(null);
  const [syncStatus, setSyncStatus] = useState<
    "local" | "connecting" | "live" | "error"
  >(() => (isFirebaseConfigured() ? "connecting" : "local"));
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingInviteInfo, setPendingInviteInfo] = useState<{
    code: string;
    status: "loading" | "found" | "not_found";
    tripId?: string;
    tripTitle?: string;
  } | null>(null);

  const updateTripsState = useCallback((next: Trip[]) => {
    tripsRef.current = next;
    setTrips(next);
  }, []);

  // Modals
  const [addPlaceOpen, setAddPlaceOpen] = useState(false);
  const [addPlaceMode, setAddPlaceMode] = useState<
    "places" | "klook" | "custom"
  >("places");
  const [addPlaceDefaultListId, setAddPlaceDefaultListId] = useState<
    string | null
  >(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedSegmentCtx, setSelectedSegmentCtx] = useState<{
    fromId: string;
    toId: string;
    segment: TravelSegment;
  } | null>(null);
  const [newTripOpen, setNewTripOpen] = useState(false);
  const [tripSwitcherOpen, setTripSwitcherOpen] = useState(false);
  const [identityModalOpen, setIdentityModalOpen] = useState(false);
  const [joinInviteCode, setJoinInviteCode] = useState<string | null>(null);
  const [joinInviteEmail, setJoinInviteEmail] = useState<string | null>(null);
  const [joinInviteRole, setJoinInviteRole] =
    useState<Exclude<MemberRole, "owner">>("editor");
  const [confirmTripAction, setConfirmTripAction] = useState<{
    kind: "delete" | "leave";
    trip: Trip;
  } | null>(null);
  const [reels, setReels] = useState<{ open: boolean; startId: string | null }>({
    open: false,
    startId: null,
  });
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportInitialTab, setExportInitialTab] = useState<
    "images" | "pdf" | "slides" | "chat"
  >("images");

  // Toast feedback
  const [toast, setToast] = useState<{
    message: string;
    canUndo?: boolean;
  } | null>(null);

  const showToast = useCallback((message: string, canUndo = false) => {
    setToast({ message, canUndo });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Hydrate trips from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Trip[];
        if (Array.isArray(parsed)) {
          // Backfill placeLists, checklists, and details for older persisted trips
          const normalized = parsed.map((t) => {
            const seedMatch = SEED_TRIPS.find((s) => s.id === t.id);
            return {
              ...t,
              members: (t.members ?? []).map((m) => {
                const isLegacyDefault =
                  t.id === "trip-japan-26" &&
                  m.id === "u-you" &&
                  m.name === "You (Nad)" &&
                  m.email === "nad@troupe.app";
                if (isLegacyDefault) {
                  return {
                    ...m,
                    name: "Alex",
                    initials: "AL",
                    email: "alex@troupe.app",
                  };
                }
                return {
                  ...m,
                  email: m.email ?? "",
                };
              }),
              placeLists:
                Array.isArray(t.placeLists) && t.placeLists.length > 0
                  ? t.placeLists
                  : seedMatch?.placeLists ?? [],
              savedPlaces: (t.savedPlaces ?? []).map((p) => {
                const seedPlace = seedMatch?.savedPlaces.find(
                  (sp) => sp.id === p.id
                );
                return {
                  ...p,
                  listIds: Array.isArray(p.listIds)
                    ? p.listIds
                    : seedPlace?.listIds ?? [],
                  klookPackages: p.klookPackages ?? seedPlace?.klookPackages,
                };
              }),
              items: (t.items ?? []).map((it) => {
                const seedItem = seedMatch?.items.find((si) => si.id === it.id);
                const mergedChecklist = (it.checklist ?? seedItem?.checklist ?? []).map(
                  (c) => {
                    if (Array.isArray(c.assigneeIds)) return c;
                    const seedC = seedItem?.checklist?.find((sc) => sc.id === c.id);
                    return {
                      ...c,
                      assigneeIds: seedC?.assigneeIds ?? [],
                      checkedByIds: seedC?.checkedByIds ?? [],
                    };
                  }
                );
                return {
                  ...it,
                  klookPackages: it.klookPackages ?? seedItem?.klookPackages,
                  checklist: mergedChecklist,
                  savedLinks: it.savedLinks ?? seedItem?.savedLinks,
                };
              }),
              details: (() => {
                const rawDetails = t.details ?? seedMatch?.details ?? {
                  flights: [],
                  links: [],
                  generalNotes: "",
                  checklist: [],
                };
                return {
                  ...rawDetails,
                  checklist: (rawDetails.checklist ?? []).map((c) => {
                    if (Array.isArray(c.assigneeIds)) return c;
                    const seedC = seedMatch?.details.checklist.find(
                      (sc) => sc.id === c.id
                    );
                    return {
                      ...c,
                      assigneeIds: seedC?.assigneeIds ?? [],
                      checkedByIds: seedC?.checkedByIds ?? [],
                    };
                  }),
                };
              })(),
            };
          });
          updateTripsState(normalized);
          if (normalized.length > 0) {
            setActiveTripId(normalized[0].id);
            setActiveDayId(
              normalized[0].days[1]?.id ?? normalized[0].days[0]?.id ?? ""
            );
          }
        }
      }
      // Restore persisted per-device identity & detect invite link (?join=CODE)
      const savedIdentity = localStorage.getItem(IDENTITY_STORAGE_KEY);
      if (savedIdentity) {
        const parsedId = JSON.parse(savedIdentity) as { userId?: string };
        if (parsedId?.userId) {
          setCurrentUserId(parsedId.userId);
        }
      }
      const params = new URLSearchParams(window.location.search);
      const joinCode = params.get("join");
      if (joinCode) {
        const rawEmail = params.get("email")?.trim() ?? "";
        const rawRole = params.get("role")?.trim().toLowerCase();
        setJoinInviteCode(joinCode.trim().toUpperCase());
        setJoinInviteEmail(rawEmail || null);
        setJoinInviteRole(rawRole === "viewer" ? "viewer" : "editor");
        setIdentityModalOpen(true);
      }
    } catch {
      // ignore storage read error
    } finally {
      setHydrated(true);
    }
  }, [updateTripsState]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        IDENTITY_STORAGE_KEY,
        JSON.stringify({ userId: currentUserId })
      );
    } catch {
      // ignore
    }
  }, [currentUserId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
    } catch {
      // ignore storage quota errors
    }
  }, [trips, hydrated]);

  // Firebase Auth (Google / Email / Anonymous guest) + real-time Firestore subscription
  useEffect(() => {
    if (!isFirebaseConfigured()) {
      setSyncStatus("local");
      return;
    }

    let cancelled = false;
    let unsubscribeTrips: (() => void) | null = null;

    const resetToSampleTrips = () => {
      updateTripsState(SEED_TRIPS);
      setActiveTripId(SEED_TRIPS[0].id);
      setActiveDayId(SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id);
      setCurrentUserId("u-you");
    };

    setSyncStatus("connecting");

    const unsubscribeAuth = subscribeAuthState((user) => {
      if (cancelled) return;

      if (!user) {
        unsubscribeTrips?.();
        unsubscribeTrips = null;
        setAuthUser(null);
        void ensureAnonymousAuth().catch((err) => {
          if (cancelled) return;
          console.error("[Troupe] Firebase anonymous auth failed:", err);
          setSyncError(
            err instanceof Error ? err.message : "Authentication failed"
          );
          setSyncStatus("error");
        });
        return;
      }

      const uid = user.uid;
      const summary = toAuthSummary(user);
      const switchedAccount = Boolean(
        prevAuthUidRef.current && prevAuthUidRef.current !== uid
      );

      prevAuthUidRef.current = uid;
      firebaseUidRef.current = uid;
      setFirebaseUid(uid);
      setAuthUser(summary);

      if (!summary.isAnonymous && summary.email) {
        const saved = loadSavedUserProfile();
        saveUserProfile({
          name:
            summary.displayName ||
            saved?.name ||
            summary.email.split("@")[0] ||
            "Traveler",
          email: summary.email,
        });
      }

      if (switchedAccount) {
        pendingCloudSavesRef.current.clear();
        setUndoStack([]);
      }

      unsubscribeTrips?.();
      unsubscribeTrips = null;

      void (async () => {
        if (pendingCloudSavesRef.current.size > 0) {
          const queued = Array.from(pendingCloudSavesRef.current.values());
          pendingCloudSavesRef.current.clear();
          const results = await Promise.allSettled(
            queued.map((t) => saveTripToFirestore(t, uid))
          );
          const firstRejected = results.find(
            (r): r is PromiseRejectedResult => r.status === "rejected"
          );
          if (firstRejected && !cancelled) {
            console.error(
              "[Troupe] Failed to flush queued trip save to Firestore:",
              firstRejected.reason
            );
            setSyncError(
              firstRejected.reason instanceof Error
                ? firstRejected.reason.message
                : "Failed to save to cloud"
            );
            setSyncStatus("error");
            showToast("Cloud sync error — saved locally");
          }
          if (cancelled || firebaseUidRef.current !== uid) return;
        }

        unsubscribeTrips = subscribeUserTrips(
          uid,
          (cloudTrips) => {
            if (cancelled || firebaseUidRef.current !== uid) return;
            setSyncError(null);
            setSyncStatus("live");
            if (cloudTrips.length > 0) {
              signedOutSwitchRef.current = false;
              updateTripsState(cloudTrips);
              const pendingJoin = pendingJoinedRef.current;
              if (
                pendingJoin &&
                cloudTrips.some((t) => t.id === pendingJoin.tripId)
              ) {
                setActiveTripId(pendingJoin.tripId);
                if (pendingJoin.memberId) {
                  setCurrentUserId(pendingJoin.memberId);
                }
                pendingJoinedRef.current = null;
              } else {
                setActiveTripId((prev) =>
                  cloudTrips.some((t) => t.id === prev) ? prev : cloudTrips[0].id
                );
              }
            } else if (switchedAccount || signedOutSwitchRef.current) {
              signedOutSwitchRef.current = false;
              resetToSampleTrips();
            }
          },
          (err) => {
            if (cancelled || firebaseUidRef.current !== uid) return;
            console.error("[Troupe] Firestore subscription error:", err);
            setSyncError(err.message);
            setSyncStatus("error");
          }
        );
      })();
    });

    return () => {
      cancelled = true;
      unsubscribeAuth?.();
      unsubscribeTrips?.();
    };
  }, [showToast, updateTripsState]);

  // Resolve invite code metadata when opening a ?join=CODE link
  useEffect(() => {
    if (!joinInviteCode) {
      setPendingInviteInfo(null);
      return;
    }

    const code = joinInviteCode.trim().toUpperCase();
    if (!isFirebaseConfigured()) {
      const localMatch = tripsRef.current.find(
        (t) => t.inviteCode?.toUpperCase() === code
      );
      if (localMatch) {
        setPendingInviteInfo({
          code,
          status: "found",
          tripId: localMatch.id,
          tripTitle: localMatch.title,
        });
      } else {
        setPendingInviteInfo({ code, status: "not_found" });
      }
      return;
    }

    let cancelled = false;
    setPendingInviteInfo({ code, status: "loading" });

    async function resolveInvite() {
      try {
        if (!firebaseUidRef.current) {
          const user = await ensureAnonymousAuth();
          if (cancelled) return;
          if (user) {
            firebaseUidRef.current = user.uid;
            setFirebaseUid(user.uid);
          }
        }
        const info = await lookupInviteCode(code);
        if (cancelled) return;
        if (info) {
          setPendingInviteInfo({
            code,
            status: "found",
            tripId: info.tripId,
            tripTitle: info.tripTitle,
          });
        } else {
          setPendingInviteInfo({ code, status: "not_found" });
        }
      } catch (err) {
        if (cancelled) return;
        console.error("[Troupe] Failed to look up invite code:", err);
        setPendingInviteInfo({ code, status: "not_found" });
      }
    }

    void resolveInvite();

    return () => {
      cancelled = true;
    };
  }, [joinInviteCode]);

  const persistTripToCloud = useCallback(
    (trip: Trip) => {
      const uid = firebaseUidRef.current;
      if (!uid) {
        if (isFirebaseConfigured()) {
          pendingCloudSavesRef.current.set(trip.id, trip);
        }
        return;
      }
      void saveTripToFirestore(trip, uid)
        .then(() => {
          setSyncError(null);
          setSyncStatus((s) => (s === "error" ? "live" : s));
        })
        .catch((err) => {
          console.error("[Troupe] Failed to save trip to Firestore:", err);
          setSyncError(
            err instanceof Error ? err.message : "Failed to save to cloud"
          );
          setSyncStatus("error");
          showToast("Cloud sync error — saved locally");
        });
    },
    [showToast]
  );

  // Fetch live exchange rates summarized in PHP
  const fetchRates = useCallback(async () => {
    setRefreshingRates(true);
    try {
      const data = await fetchExchangeRatesClient();
      if (data?.toPhp?.PHP === 1) {
        setRates(data);
      }
    } catch {
      // fallback already populated
    } finally {
      setRefreshingRates(false);
    }
  }, []);

  useEffect(() => {
    void fetchRates();
  }, [fetchRates]);

  const resolvedTrip = trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null;
  const resolvedDay = resolvedTrip
    ? resolvedTrip.days.find((d) => d.id === activeDayId) ?? resolvedTrip.days[0]
    : null;
  const resolvedUser = resolvedTrip
    ? resolveMemberForTrip(resolvedTrip, currentUserId, firebaseUid)
    : null;
  const isCurrentTripOwner = resolvedTrip
    ? isUserTripOwner(resolvedTrip, resolvedUser, firebaseUid)
    : false;

  // Ensure activeDayId & currentUserId stay valid when switching trips
  useEffect(() => {
    if (!resolvedTrip) return;
    if (!resolvedTrip.days.some((d) => d.id === activeDayId)) {
      setActiveDayId(resolvedTrip.days[0]?.id ?? "");
    }
    const awaitingJoinedTrip =
      pendingJoinedRef.current &&
      resolvedTrip.id !== pendingJoinedRef.current.tripId;
    if (
      !awaitingJoinedTrip &&
      !resolvedTrip.members.some((m) => m.id === currentUserId)
    ) {
      setCurrentUserId(resolvedTrip.members[0]?.id ?? "u-you");
    }
  }, [resolvedTrip, activeDayId, currentUserId]);

  const mutateActiveTrip = useCallback(
    (updater: (trip: Trip) => Trip, pushUndo = true): Trip | null => {
      if (!resolvedTrip) return null;
      const current = tripsRef.current.find((t) => t.id === resolvedTrip.id);
      if (!current) return null;

      if (pushUndo) {
        setUndoStack((stack) => [current, ...stack].slice(0, 15));
      }

      let updated = updater(current);
      let reassignedTripId: string | null = null;

      // If editing the static sample trip for the first time with cloud sync on,
      // give it a unique tripId & inviteCode so users never collide in Firestore.
      const uid = firebaseUidRef.current;
      const docMeta = updated as Partial<FirestoreTripDoc>;
      if (
        isFirebaseConfigured() &&
        (updated.id === "trip-japan-26" || updated.id === "trip-japan-2026") &&
        !docMeta.ownerUid
      ) {
        const suffix =
          typeof crypto !== "undefined" &&
          typeof crypto.randomUUID === "function"
            ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
            : Math.random().toString(36).slice(2, 10);
        const newId = `trip-${suffix}`;
        const newCode = `TROUPE-${Math.random()
          .toString(36)
          .slice(2, 7)
          .toUpperCase()}`;
        updated = {
          ...updated,
          id: newId,
          inviteCode: newCode,
          members: uid
            ? updated.members.map((m) =>
                m.id === currentUserId ? { ...m, uid } : m
              )
            : updated.members,
          activityLog: updated.activityLog.map((ev) => ({
            ...ev,
            tripId: newId,
          })),
          ...(uid ? { ownerUid: uid, memberUids: [uid] } : {}),
        } as Trip;
        reassignedTripId = newId;
      }

      const nextTrips = tripsRef.current.map((t) =>
        t.id === current.id ? updated : t
      );
      updateTripsState(nextTrips);

      if (reassignedTripId) {
        setActiveTripId(reassignedTripId);
      }
      persistTripToCloud(updated);
      return updated;
    },
    [resolvedTrip, persistTripToCloud, updateTripsState]
  );

  // Auto-compute live travel time for consecutive pairs on a day
  const computeTravelForDay = useCallback(
    async (tripSnapshot: Trip, dayId: string) => {
      const timed = getSortedDayTimedItems(tripSnapshot, dayId);
      for (let i = 0; i < timed.length - 1; i++) {
        const from = timed[i];
        const to = timed[i + 1];
        const key = getSegmentKey(from.id, to.id);
        const existing = tripSnapshot.travelSegments[key];
        if (existing?.travelTime.isOverridden) continue;

        const fromLoc = getEffectiveField(from.location);
        const toLoc = getEffectiveField(to.location);
        if (!fromLoc || !toLoc) continue;

        try {
          const data = await fetchTravelTimeClient({
            from: fromLoc,
            to: toLoc,
          });
          if (!data.travelTime) continue;

          const segment: TravelSegment = {
            id: key,
            fromItemId: from.id,
            toItemId: to.id,
            travelTime: {
              auto: data.travelTime,
              manual: null,
              isOverridden: false,
              source: "maps",
              sourceLabel: data.sourceLabel ?? "Auto Route",
              fetchedAt: data.fetchedAt ?? new Date().toISOString(),
            },
            transitFare: data.estimatedFare
              ? {
                  auto: {
                    amount: data.estimatedFare.amount,
                    currency: data.estimatedFare.currency,
                    unit: "per_person",
                  },
                  manual: null,
                  isOverridden: false,
                  source: "maps",
                  sourceLabel: "Transit Est.",
                  fetchedAt: data.fetchedAt ?? new Date().toISOString(),
                }
              : undefined,
          };

          const latest = tripsRef.current.find((t) => t.id === tripSnapshot.id);
          if (!latest || latest.travelSegments[key]?.travelTime.isOverridden) {
            continue;
          }
          const next: Trip = {
            ...latest,
            travelSegments: {
              ...latest.travelSegments,
              [key]: segment,
            },
          };
          updateTripsState(
            tripsRef.current.map((t) => (t.id === latest.id ? next : t))
          );
          persistTripToCloud(next);
        } catch {
          // client fallback handles rendering cleanly
        }
      }
    },
    [persistTripToCloud, updateTripsState]
  );

  function handleCreateTrip(newTrip: Trip) {
    const uid = firebaseUidRef.current;
    const tripToCreate: Trip = uid
      ? ({ ...newTrip, ownerUid: uid, memberUids: [uid] } as Trip)
      : newTrip;
    updateTripsState([tripToCreate, ...tripsRef.current]);
    setActiveTripId(tripToCreate.id);
    setActiveDayId(tripToCreate.days[0].id);
    setCurrentUserId(tripToCreate.members[0].id);
    setActiveTab("calendar");
    persistTripToCloud(tripToCreate);
    showToast(`Created trip ${tripToCreate.title}`);
  }

  async function handleCreateWinterTrip() {
    if (isFirebaseConfigured() && (!authUser || authUser.isAnonymous)) {
      showToast("Please sign in to create a trip");
      setIdentityModalOpen(true);
      return;
    }
    const uid = firebaseUidRef.current;
    const profile = loadSavedUserProfile();
    const name =
      authUser?.displayName || profile?.name || resolvedUser?.name || "Traveler";
    handleCreateTrip(
      await buildWinterTrip({
        id: uid ? `u-${uid.slice(0, 12)}` : `u-${Date.now()}`,
        ...(uid ? { uid } : {}),
        name,
        initials: computeInitials(name, "TR"),
        color: MEMBER_COLORS[0],
        role: "owner",
        email: authUser?.email ?? profile?.email ?? "",
        joinedAt: new Date().toISOString(),
      })
    );
  }

  function openReels(url?: string) {
    setReels({ open: true, startId: (url && toEmbed(url)?.id) || null });
  }

  // Empty workspace state when user has deleted or left all trips
  if (!resolvedTrip || !resolvedDay || !resolvedUser) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center px-5 py-12 text-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-md">
          <Compass className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-4 text-xl font-extrabold text-slate-900">
          No trips in Troupe yet
        </h1>
        <p className="mt-1.5 max-w-sm text-xs text-slate-500">
          Start a new multi-city itinerary with your companions or reload the
          sample Japan trip to explore.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (
                isFirebaseConfigured() &&
                (!authUser || authUser.isAnonymous)
              ) {
                showToast("Please sign in to create a trip");
                setIdentityModalOpen(true);
                return;
              }
              setNewTripOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create New Trip</span>
          </button>
          <button
            type="button"
            onClick={() => {
              updateTripsState(SEED_TRIPS);
              setActiveTripId(SEED_TRIPS[0].id);
              setActiveDayId(
                SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id
              );
              setCurrentUserId("u-you");
              showToast("Loaded sample Japan Autumn '26 trip");
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Load Sample Trip
          </button>
          <button
            type="button"
            onClick={() => void handleCreateWinterTrip()}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Start from {WINTER_TITLE}
          </button>
        </div>

        <NewTripModal
          open={newTripOpen}
          onClose={() => setNewTripOpen(false)}
          onCreateTrip={handleCreateTrip}
          firebaseUid={firebaseUid}
          authEmail={
            authUser && !authUser.isAnonymous ? authUser.email : null
          }
          requireSignIn={
            isFirebaseConfigured() && (!authUser || authUser.isAnonymous)
          }
          onRequestSignIn={() => setIdentityModalOpen(true)}
          defaultProfile={
            authUser && !authUser.isAnonymous && authUser.email
              ? {
                  name:
                    authUser.displayName ||
                    loadSavedUserProfile()?.name ||
                    authUser.email.split("@")[0] ||
                    "",
                  email: authUser.email,
                }
              : loadSavedUserProfile()
          }
        />
      </div>
    );
  }

  const activeTrip = resolvedTrip;
  const activeDay = resolvedDay;
  const currentUser = resolvedUser;

  const activeTripCities = (() => {
    const raw = [
      ...activeTrip.days.flatMap((d) => [d.city, d.transferToCity]),
      ...(activeTrip.subtitle ? activeTrip.subtitle.split(/→|,|\//) : []),
    ]
      .map((s) => (s ?? "").trim())
      .filter((s) => Boolean(s) && s.toLowerCase() !== "destination");
    const unique = Array.from(new Set(raw));
    return unique.length > 0 ? unique : [activeTrip.title];
  })();

  const activeCityForModal =
    activeDay?.city && activeDay.city.toLowerCase() !== "destination"
      ? activeDay.city
      : activeTripCities[0] ?? "Destination";

  function handleUndo() {
    if (undoStack.length === 0) return;
    const [previous, ...rest] = undoStack;
    setUndoStack(rest);
    const nextTrips = tripsRef.current.map((t) =>
      t.id === previous.id ? previous : t
    );
    updateTripsState(nextTrips);
    persistTripToCloud(previous);
    showToast("Undid last change");
  }

  function handleScheduleSavedPlace(
    place: SavedPlace,
    dayId: string,
    explicitStartMinutes?: number,
    options?: { switchToCalendar?: boolean }
  ) {
    const targetDay =
      activeTrip.days.find((d) => d.id === dayId) ?? activeTrip.days[0];
    if (!targetDay) return;

    const existingTimed = getSortedDayTimedItems(activeTrip, targetDay.id);
    let startMinutes = explicitStartMinutes;
    if (startMinutes === undefined) {
      if (existingTimed.length === 0) {
        startMinutes = 540; // 9:00 AM
      } else {
        const last = existingTimed[existingTimed.length - 1];
        startMinutes = Math.min(
          1260,
          Math.ceil((last.startMinutes + last.durationMinutes + 30) / 15) * 15
        );
      }
    }

    const now = new Date().toISOString();
    const newItem: ItineraryItem = {
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dayId: targetDay.id,
      savedPlaceId: place.id,
      ...(place.guideId ? { guideId: place.guideId } : {}),
      title: place.name,
      category: place.category,
      startMinutes,
      durationMinutes: place.defaultDurationMinutes,
      notes: place.notes ?? "",
      checklist: place.checklist ? [...place.checklist] : [],
      savedLinks: place.savedLinks
        ? [...place.savedLinks]
        : place.klookUrl
          ? [{ id: `vl-${Date.now()}`, label: "Book on Klook", url: place.klookUrl }]
          : [],
      attachments: place.attachments ? [...place.attachments] : [],
      location: { ...place.location },
      budget: { ...place.budget },
      klookUrl: place.klookUrl,
      klookPackages: place.klookPackages ? [...place.klookPackages] : undefined,
      addedBy: currentUser.id,
      updatedBy: currentUser.id,
      updatedAt: now,
    };

    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_scheduled",
      dayId: targetDay.id,
      entityTitle: newItem.title,
      summary: `scheduled ${newItem.title} on Day ${targetDay.dayNumber}`,
      detail: `${formatMinutesToTime(startMinutes)} · ${targetDay.city}`,
    });

    const updatedSnapshot = mutateActiveTrip((t) => ({
      ...t,
      items: [...t.items, newItem],
      activityLog: [event, ...t.activityLog],
    }));

    if (updatedSnapshot) {
      void computeTravelForDay(updatedSnapshot, targetDay.id);
    }

    setActiveDayId(targetDay.id);
    if (options?.switchToCalendar) {
      setActiveTab("calendar");
    }
    showToast(
      `Scheduled ${newItem.title} on Day ${targetDay.dayNumber} (${targetDay.city}) at ${formatMinutesToTime(startMinutes)}`,
      true
    );
  }

  function handleSavePlace(
    place: SavedPlace,
    scheduleDayId?: string | null | boolean
  ) {
    const resolvedDayId =
      typeof scheduleDayId === "string" && scheduleDayId.trim()
        ? scheduleDayId
        : scheduleDayId === true
          ? activeDay.id
          : null;

    const existingPlace = activeTrip.savedPlaces.find(
      (p) => p.name.trim().toLowerCase() === place.name.trim().toLowerCase()
    );
    const placeToUse = existingPlace ?? place;

    const saveEvent = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_saved",
      entityTitle: placeToUse.name,
      summary: `saved ${placeToUse.name} to Places pool`,
      detail: placeToUse.klookUrl ? "Source: Klook" : undefined,
    });

    if (!resolvedDayId) {
      if (existingPlace) {
        showToast(`${existingPlace.name} is already in your pool`);
        return;
      }
      mutateActiveTrip((t) => ({
        ...t,
        savedPlaces: [placeToUse, ...t.savedPlaces],
        activityLog: [saveEvent, ...t.activityLog],
      }));
      showToast(`Saved ${placeToUse.name} to pool`, true);
      return;
    }

    const targetDay =
      activeTrip.days.find((d) => d.id === resolvedDayId) ?? activeDay;

    // Save (if new) + schedule onto the chosen day in one atomic step
    const existingTimed = getSortedDayTimedItems(activeTrip, targetDay.id);
    const startMinutes =
      existingTimed.length === 0
        ? 540
        : Math.min(
            1260,
            Math.ceil(
              (existingTimed[existingTimed.length - 1].startMinutes +
                existingTimed[existingTimed.length - 1].durationMinutes +
                30) /
                15
            ) * 15
          );

    const now = new Date().toISOString();
    const newItem: ItineraryItem = {
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dayId: targetDay.id,
      savedPlaceId: placeToUse.id,
      ...(placeToUse.guideId ? { guideId: placeToUse.guideId } : {}),
      title: placeToUse.name,
      category: placeToUse.category,
      startMinutes,
      durationMinutes: placeToUse.defaultDurationMinutes,
      notes: placeToUse.notes ?? "",
      checklist: placeToUse.checklist ? [...placeToUse.checklist] : [],
      savedLinks: placeToUse.savedLinks
        ? [...placeToUse.savedLinks]
        : placeToUse.klookUrl
          ? [{ id: `vl-${Date.now()}`, label: "Book on Klook", url: placeToUse.klookUrl }]
          : [],
      attachments: placeToUse.attachments ? [...placeToUse.attachments] : [],
      location: { ...placeToUse.location },
      budget: { ...placeToUse.budget },
      klookUrl: placeToUse.klookUrl,
      klookPackages: placeToUse.klookPackages
        ? [...placeToUse.klookPackages]
        : undefined,
      addedBy: currentUser.id,
      updatedBy: currentUser.id,
      updatedAt: now,
    };

    const schedEvent = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_scheduled",
      dayId: targetDay.id,
      entityTitle: newItem.title,
      summary: `added ${newItem.title} to Day ${targetDay.dayNumber}`,
      detail: `${formatMinutesToTime(startMinutes)} · ${targetDay.city}`,
    });

    const snap = mutateActiveTrip((t) => ({
      ...t,
      savedPlaces: existingPlace ? t.savedPlaces : [placeToUse, ...t.savedPlaces],
      items: [...t.items, newItem],
      activityLog: existingPlace
        ? [schedEvent, ...t.activityLog]
        : [schedEvent, saveEvent, ...t.activityLog],
    }));

    if (snap) {
      void computeTravelForDay(snap, targetDay.id);
    }
    showToast(
      `Added ${placeToUse.name} to Day ${targetDay.dayNumber} (${targetDay.city})`,
      true
    );
  }

  function handleSavePlacesBatch(places: SavedPlace[]) {
    const existingNames = new Set(
      activeTrip.savedPlaces.map((p) => p.name.trim().toLowerCase())
    );
    const fresh = places.filter(
      (p) => !existingNames.has(p.name.trim().toLowerCase())
    );
    if (fresh.length === 0) {
      showToast("All selected places are already in your pool");
      return;
    }
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_saved",
      summary: `saved ${fresh.length} suggested places to pool`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      savedPlaces: [...fresh, ...t.savedPlaces],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Saved ${fresh.length} places to pool`, true);
  }

  function handleRemovePlace(place: SavedPlace) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_removed",
      entityTitle: place.name,
      summary: `removed ${place.name} from Saved Places`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      savedPlaces: t.savedPlaces.filter((p) => p.id !== place.id),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${place.name}`, true);
  }

  function handleMoveItemTime(
    itemId: string,
    newStartMinutes: number,
    newDayId?: string
  ) {
    const existing = activeTrip.items.find((i) => i.id === itemId);
    if (!existing) return;

    const targetDayId = newDayId ?? existing.dayId;
    const oldDay = activeTrip.days.find((d) => d.id === existing.dayId);
    const targetDay = activeTrip.days.find((d) => d.id === targetDayId);
    const movedDay = targetDayId !== existing.dayId;

    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId: targetDayId,
      entityTitle: existing.title,
      summary: movedDay
        ? `moved ${existing.title} to Day ${targetDay?.dayNumber ?? ""}`
        : `moved ${existing.title}`,
      detail: movedDay
        ? `Day ${oldDay?.dayNumber ?? ""} ${formatMinutesToTime(
            existing.startMinutes
          )} → Day ${targetDay?.dayNumber ?? ""} ${formatMinutesToTime(
            newStartMinutes
          )}`
        : `${formatMinutesToTime(existing.startMinutes)} → ${formatMinutesToTime(
            newStartMinutes
          )}`,
    });

    const snap = mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) =>
        i.id === itemId
          ? {
              ...i,
              dayId: targetDayId,
              startMinutes: newStartMinutes,
              updatedAt: new Date().toISOString(),
            }
          : i
      ),
      activityLog: [event, ...t.activityLog],
    }));

    if (snap) {
      void computeTravelForDay(snap, targetDayId);
      if (movedDay) {
        void computeTravelForDay(snap, existing.dayId);
      }
    }
    if (movedDay && targetDay) {
      setActiveDayId(targetDay.id);
    }
    showToast(
      movedDay
        ? `Moved ${existing.title} to Day ${targetDay?.dayNumber} · ${formatMinutesToTime(
            newStartMinutes
          )}`
        : `Moved ${existing.title} to ${formatMinutesToTime(newStartMinutes)}`,
      true
    );
  }

  function handleDelayDay(startTimes: Map<string, number>, delayMinutes: number) {
    const now = new Date().toISOString();
    const count = `${startTimes.size} ${startTimes.size === 1 ? "stop" : "stops"}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId: activeDay.id,
      summary: `pushed back ${count} on Day ${activeDay.dayNumber} by ${delayMinutes} min`,
    });
    const snap = mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => {
        const startMinutes = startTimes.get(i.id);
        return startMinutes === undefined
          ? i
          : { ...i, startMinutes, updatedBy: currentUser.id, updatedAt: now };
      }),
      activityLog: [event, ...t.activityLog],
    }));
    if (snap) void computeTravelForDay(snap, activeDay.id);
    showToast(`Moved ${count} by ${delayMinutes} min`, true);
  }

  function handleSaveItemDetail(
    updated: ItineraryItem,
    changeSummary: string,
    changeDetail?: string,
    isRefetch = false
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: isRefetch ? "field_refetched" : "item_updated",
      dayId: updated.dayId,
      entityTitle: updated.title,
      summary: changeSummary,
      detail: changeDetail,
    });

    const snap = mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => (i.id === updated.id ? updated : i)),
      activityLog: [event, ...t.activityLog],
    }));

    if (snap) {
      void computeTravelForDay(snap, updated.dayId);
    }
    showToast(changeSummary, true);
  }

  function handleDeleteItem(item: ItineraryItem) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_deleted",
      dayId: item.dayId,
      entityTitle: item.title,
      summary: `removed ${item.title} from itinerary`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.filter((i) => i.id !== item.id),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${item.title}`, true);
  }

  function handleSaveTravelSegment(
    segment: TravelSegment,
    summary: string,
    detail?: string,
    isRefetch = false
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: isRefetch ? "field_refetched" : "travel_updated",
      dayId: activeDay.id,
      summary,
      detail,
    });
    mutateActiveTrip((t) => ({
      ...t,
      travelSegments: {
        ...t.travelSegments,
        [segment.id]: segment,
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(summary, true);
  }

  function handleAddDay() {
    const lastDay = activeTrip.days[activeTrip.days.length - 1];
    const nextDate = new Date(`${lastDay?.date ?? activeTrip.startDate}T00:00:00`);
    nextDate.setDate(nextDate.getDate() + 1);
    const iso = nextDate.toISOString().slice(0, 10);

    const newDay: TripDay = {
      id: `day-${Date.now()}`,
      dayNumber: activeTrip.days.length + 1,
      date: iso,
      city: lastDay?.transferToCity || lastDay?.city || "Destination",
    };

    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: newDay.id,
      summary: `added Day ${newDay.dayNumber} (${newDay.city})`,
    });

    mutateActiveTrip((t) => ({
      ...t,
      endDate: iso,
      days: [...t.days, newDay],
      activityLog: [event, ...t.activityLog],
    }));
    setActiveDayId(newDay.id);
    showToast(`Added Day ${newDay.dayNumber} · ${newDay.city}`, true);
  }

  function handleUpdateDay(updatedDay: TripDay) {
    const label = updatedDay.transferToCity
      ? `${updatedDay.city} → ${updatedDay.transferToCity}`
      : updatedDay.city;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: updatedDay.id,
      summary: `updated Day ${updatedDay.dayNumber} location to ${label}`,
    });

    mutateActiveTrip((t) => ({
      ...t,
      days: t.days.map((d) => (d.id === updatedDay.id ? updatedDay : d)),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Updated Day ${updatedDay.dayNumber} (${label})`, true);
  }

  function handleLogEmailInvite(
    email: string,
    role: Exclude<MemberRole, "owner">
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_invited",
      summary: `sent an invite email to ${email} (${role})`,
      detail: "Sent via email",
    });

    mutateActiveTrip(
      (t) => ({
        ...t,
        activityLog: [event, ...t.activityLog],
      }),
      false
    );
    showToast(`Sent invite email to ${email}`);
  }

  function handleCreateList(name: string, description: string, color: string) {
    const now = new Date().toISOString();
    const newList: PlaceList = {
      id: `list-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      description: description || undefined,
      color,
      createdBy: currentUser.id,
      createdAt: now,
    };
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_created",
      entityTitle: name,
      summary: `created place list "${name}"`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: [...(t.placeLists ?? []), newList],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Created list "${name}"`, true);
  }

  function handleCreateListsBatch(
    entries: Array<{ name: string; description: string; color: string }>
  ) {
    if (entries.length === 0) return;
    const now = new Date().toISOString();
    const created: PlaceList[] = entries.map((e, i) => ({
      id: `list-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      name: e.name,
      description: e.description || undefined,
      color: e.color,
      createdBy: currentUser.id,
      createdAt: now,
    }));
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_created",
      summary: `added ${created.length} template lists (${created
        .map((c) => c.name)
        .join(", ")})`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: [...(t.placeLists ?? []), ...created],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Added ${created.length} template lists`, true);
  }

  function handleUpdateList(updatedList: PlaceList) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_updated",
      entityTitle: updatedList.name,
      summary: `updated place list "${updatedList.name}"`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: (t.placeLists ?? []).map((l) =>
        l.id === updatedList.id ? updatedList : l
      ),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Updated list "${updatedList.name}"`, true);
  }

  function handleDeleteList(list: PlaceList) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_deleted",
      entityTitle: list.name,
      summary: `deleted place list "${list.name}"`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: (t.placeLists ?? []).filter((l) => l.id !== list.id),
      savedPlaces: t.savedPlaces.map((p) => ({
        ...p,
        listIds: (p.listIds ?? []).filter((id) => id !== list.id),
      })),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Deleted list "${list.name}"`, true);
  }

  function handleTogglePlaceList(placeId: string, listId: string) {
    const place = activeTrip.savedPlaces.find((p) => p.id === placeId);
    const list = (activeTrip.placeLists ?? []).find((l) => l.id === listId);
    if (!place || !list) return;

    const hasIt = Boolean(place.listIds?.includes(listId));
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_list_updated",
      entityTitle: place.name,
      summary: hasIt
        ? `removed ${place.name} from "${list.name}"`
        : `added ${place.name} to "${list.name}"`,
    });

    mutateActiveTrip((t) => ({
      ...t,
      savedPlaces: t.savedPlaces.map((p) => {
        if (p.id !== placeId) return p;
        const current = p.listIds ?? [];
        return {
          ...p,
          listIds: hasIt
            ? current.filter((id) => id !== listId)
            : [...current, listId],
        };
      }),
      activityLog: [event, ...t.activityLog],
    }));
  }

  function handleAddFlight(flight: FlightDetail) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_added",
      entityTitle: `${flight.airline} ${flight.flightNumber}`.trim(),
      summary: `logged ${flight.label} flight ${flight.fromCode} → ${flight.toCode}`,
      detail: `${flight.airline} ${flight.flightNumber}${flight.bookingRef ? ` · PNR ${flight.bookingRef}` : ""}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: [...(t.details?.flights ?? []), flight],
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Added flight ${flight.fromCode} → ${flight.toCode}`, true);
  }

  function handleRemoveFlight(flight: FlightDetail) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_removed",
      summary: `removed flight ${flight.fromCode} → ${flight.toCode}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: (t.details?.flights ?? []).filter((f) => f.id !== flight.id),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed flight ${flight.fromCode} → ${flight.toCode}`, true);
  }

  function handleAddLink(link: SharedLink) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_shared",
      entityTitle: link.title,
      summary: `shared link "${link.title}"`,
      detail: link.note,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        links: [link, ...(t.details?.links ?? [])],
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Shared "${link.title}"`, true);
  }

  function handleRemoveLink(link: SharedLink) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_removed",
      entityTitle: link.title,
      summary: `removed shared link "${link.title}"`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        links: (t.details?.links ?? []).filter((l) => l.id !== link.id),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed "${link.title}"`, true);
  }

  function handleUpdateGeneralNotes(notes: string) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "trip_notes_updated",
      summary: "updated shared trip notes",
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        generalNotes: notes,
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast("Saved trip notes", true);
  }

  function handleUpdatePreTripChecklist(nextItems: ItemChecklistEntry[]) {
    mutateActiveTrip(
      (t) => ({
        ...t,
        details: {
          ...(t.details ?? {
            flights: [],
            links: [],
            generalNotes: "",
            checklist: [],
          }),
          checklist: nextItems.map((c) => ({
            ...c,
            addedBy: c.addedBy ?? currentUser.id,
          })),
        },
      }),
      false
    );
  }

  function handleUpdatePlaceAttachments(
    placeId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) {
    const place = activeTrip.savedPlaces.find((p) => p.id === placeId);
    const event = addedLabel
      ? createActivityEvent({
          tripId: activeTrip.id,
          actorId: currentUser.id,
          actionType: "place_list_updated",
          entityTitle: place?.name,
          summary: `uploaded photo "${addedLabel}" to ${place?.name ?? "place"}`,
        })
      : null;

    mutateActiveTrip(
      (t) => ({
        ...t,
        savedPlaces: t.savedPlaces.map((p) =>
          p.id === placeId ? { ...p, attachments } : p
        ),
        activityLog: event ? [event, ...t.activityLog] : t.activityLog,
      }),
      false
    );
    if (addedLabel) showToast(`Added photo "${addedLabel}"`);
  }

  function handleUpdateFlightAttachments(
    flightId: string,
    attachments: ImageAttachment[],
    addedLabel?: string
  ) {
    const flt = activeTrip.details?.flights.find((f) => f.id === flightId);
    const event = addedLabel
      ? createActivityEvent({
          tripId: activeTrip.id,
          actorId: currentUser.id,
          actionType: "flight_added",
          entityTitle: flt ? `${flt.airline} ${flt.flightNumber}` : undefined,
          summary: `attached "${addedLabel}" to flight ${flt?.fromCode ?? ""}→${flt?.toCode ?? ""}`,
        })
      : null;

    mutateActiveTrip(
      (t) => ({
        ...t,
        details: {
          ...(t.details ?? {
            flights: [],
            links: [],
            generalNotes: "",
            checklist: [],
          }),
          flights: (t.details?.flights ?? []).map((f) =>
            f.id === flightId ? { ...f, attachments } : f
          ),
        },
        activityLog: event ? [event, ...t.activityLog] : t.activityLog,
      }),
      false
    );
    if (addedLabel) showToast(`Attached "${addedLabel}" to flight`);
  }

  function handleUpdateBookingScreenshots(
    attachments: ImageAttachment[],
    addedLabel?: string
  ) {
    const event = addedLabel
      ? createActivityEvent({
          tripId: activeTrip.id,
          actorId: currentUser.id,
          actionType: "trip_notes_updated",
          summary: `uploaded booking screenshot "${addedLabel}"`,
        })
      : null;

    mutateActiveTrip(
      (t) => ({
        ...t,
        details: {
          ...(t.details ?? {
            flights: [],
            links: [],
            generalNotes: "",
            checklist: [],
          }),
          bookingScreenshots: attachments,
        },
        activityLog: event ? [event, ...t.activityLog] : t.activityLog,
      }),
      false
    );
    if (addedLabel) showToast(`Uploaded "${addedLabel}"`);
  }

  async function handleJoinViaInvite(name: string) {
    const codeToJoin = joinInviteCode?.trim().toUpperCase();
    const trimmedName = name.trim();
    const resolvedEmail =
      (authUser && !authUser.isAnonymous && authUser.email) ||
      joinInviteEmail?.trim() ||
      "";

    if (!codeToJoin) {
      showToast("An invite link is required to join");
      return;
    }
    if (!trimmedName) {
      showToast("Please enter your display name");
      return;
    }
    if (
      isFirebaseConfigured() &&
      (!authUser || authUser.isAnonymous || !authUser.email)
    ) {
      showToast("Please sign in to join this trip");
      setIdentityModalOpen(true);
      return;
    }

    const trimmedEmail = resolvedEmail;
    if (trimmedEmail) {
      saveUserProfile({ name: trimmedName, email: trimmedEmail });
    }

    const assignedRole: Exclude<MemberRole, "owner"> =
      joinInviteRole === "viewer" ? "viewer" : "editor";
    const initials = computeInitials(trimmedName, "TR");
    const color =
      MEMBER_COLORS[activeTrip.members.length % MEMBER_COLORS.length];

    if (isFirebaseConfigured()) {
      let uid = firebaseUidRef.current;
      if (!uid) {
        try {
          const user = await ensureAnonymousAuth();
          if (user) {
            uid = user.uid;
            firebaseUidRef.current = uid;
            setFirebaseUid(uid);
          }
        } catch (err) {
          console.error("[Troupe] Auth failed while joining trip:", err);
          showToast("Could not connect to join trip — please try again");
          return;
        }
      }

      if (uid) {
        const newId = `u-${uid.slice(0, 12)}`;
        const newMember: TripMember = {
          id: newId,
          uid,
          name: trimmedName,
          initials,
          color,
          role: assignedRole,
          email: trimmedEmail,
          joinedAt: new Date().toISOString(),
        };
        const cloudJoinEvent = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          actorId: newId,
          actionType: "member_invited" as const,
          summary: `joined via invite link (${codeToJoin})`,
          createdAt: new Date().toISOString(),
        };
        try {
          const joined = await resolveAndJoinTripByInviteCode({
            inviteCode: codeToJoin,
            uid,
            newMember,
            joinEvent: cloudJoinEvent,
          });
          if (!joined) {
            setPendingInviteInfo({ code: codeToJoin, status: "not_found" });
            showToast("Invite link is invalid or expired");
            return;
          }
          pendingJoinedRef.current = {
            tripId: joined.tripId,
            memberId: joined.alreadyMember ? undefined : newId,
          };
          setActiveTripId(joined.tripId);
          if (!joined.alreadyMember) {
            setCurrentUserId(newId);
          }
          setJoinInviteCode(null);
          setJoinInviteEmail(null);
          setJoinInviteRole("editor");
          setPendingInviteInfo(null);
          clearJoinUrlParams();
          showToast(
            joined.alreadyMember
              ? `You're already in "${joined.tripTitle}" (live sync active)`
              : `Joined "${joined.tripTitle}" as ${trimmedName} (live sync active)`
          );
          return;
        } catch (err) {
          console.error("[Troupe] Failed to join trip via invite code:", err);
          showToast("Could not join trip right now — please try again");
          return;
        }
      }
    }

    // Offline / local-only mode: only join a local trip matching the invite code
    const matchedLocalTrip = tripsRef.current.find(
      (t) => t.inviteCode?.toUpperCase() === codeToJoin
    );
    if (!matchedLocalTrip) {
      setPendingInviteInfo({ code: codeToJoin, status: "not_found" });
      showToast("Invite code not found");
      return;
    }

    const existingMember = matchedLocalTrip.members.find(
      (m) => m.email?.toLowerCase() === trimmedEmail.toLowerCase()
    );
    const localColor =
      MEMBER_COLORS[matchedLocalTrip.members.length % MEMBER_COLORS.length];

    if (existingMember) {
      const updatedTrip: Trip = {
        ...matchedLocalTrip,
        members: matchedLocalTrip.members.map((m) =>
          m.id === existingMember.id
            ? { ...m, name: trimmedName, initials, email: trimmedEmail }
            : m
        ),
      };
      updateTripsState(
        tripsRef.current.map((t) =>
          t.id === matchedLocalTrip.id ? updatedTrip : t
        )
      );
      setActiveTripId(matchedLocalTrip.id);
      setCurrentUserId(existingMember.id);
      showToast(`Signed in to "${matchedLocalTrip.title}" as ${trimmedName}`);
    } else {
      const newId = `u-${Date.now()}`;
      const newMember: TripMember = {
        id: newId,
        name: trimmedName,
        initials,
        color: localColor,
        role: assignedRole,
        email: trimmedEmail,
        joinedAt: new Date().toISOString(),
      };
      const event = createActivityEvent({
        tripId: matchedLocalTrip.id,
        actorId: newId,
        actionType: "member_invited",
        summary: `joined ${matchedLocalTrip.title} via invite link`,
      });
      const updatedTrip: Trip = {
        ...matchedLocalTrip,
        members: [...matchedLocalTrip.members, newMember],
        activityLog: [event, ...matchedLocalTrip.activityLog],
      };
      updateTripsState(
        tripsRef.current.map((t) =>
          t.id === matchedLocalTrip.id ? updatedTrip : t
        )
      );
      setActiveTripId(matchedLocalTrip.id);
      setCurrentUserId(newId);
      showToast(`Joined "${matchedLocalTrip.title}" as ${trimmedName}`);
    }

    setJoinInviteCode(null);
    setJoinInviteEmail(null);
    setJoinInviteRole("editor");
    setPendingInviteInfo(null);
    clearJoinUrlParams();
  }

  function handleEnsureInviteSynced(): string {
    const docMeta = activeTrip as Partial<FirestoreTripDoc>;
    if (
      isFirebaseConfigured() &&
      (activeTrip.id === "trip-japan-26" ||
        activeTrip.id === "trip-japan-2026") &&
      !docMeta.ownerUid
    ) {
      const cloned = mutateActiveTrip((t) => t, false);
      return cloned?.inviteCode ?? activeTrip.inviteCode;
    }
    persistTripToCloud(activeTrip);
    return activeTrip.inviteCode;
  }

  function handleAuthSuccess(
    summary: FirebaseAuthSummary,
    upgradedAnonymous: boolean
  ) {
    if (summary.email) {
      const saved = loadSavedUserProfile();
      saveUserProfile({
        name:
          summary.displayName ||
          saved?.name ||
          summary.email.split("@")[0] ||
          "Traveler",
        email: summary.email,
      });
    }

    if (upgradedAnonymous && resolvedTrip) {
      const docMeta = resolvedTrip as Partial<FirestoreTripDoc>;
      const isUntouchedSample =
        (resolvedTrip.id === "trip-japan-26" ||
          resolvedTrip.id === "trip-japan-2026") &&
        !docMeta.ownerUid;
      if (!isUntouchedSample) {
        const myMember = resolveMemberForTrip(
          resolvedTrip,
          currentUserId,
          summary.uid
        );
        if (
          myMember &&
          summary.email &&
          (!myMember.email || myMember.email === "alex@troupe.app")
        ) {
          const nextName = summary.displayName || myMember.name;
          mutateActiveTrip(
            (t) => ({
              ...t,
              members: t.members.map((m) =>
                m.id === myMember.id
                  ? {
                      ...m,
                      uid: summary.uid,
                      name: nextName,
                      email: summary.email!,
                      initials: computeInitials(nextName, m.initials || "TR"),
                    }
                  : m
              ),
            }),
            false
          );
        }
      }
    }

    showToast(
      summary.email
        ? `Signed in as ${summary.email} — trips sync across devices`
        : "Signed in — trips sync across devices"
    );
  }

  async function handleSignOut() {
    signedOutSwitchRef.current = true;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(IDENTITY_STORAGE_KEY);
    } catch {
      // ignore
    }
    pendingCloudSavesRef.current.clear();
    setUndoStack([]);
    updateTripsState(SEED_TRIPS);
    setActiveTripId(SEED_TRIPS[0].id);
    setActiveDayId(SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id);
    setCurrentUserId("u-you");
    await signOutUser();
    showToast("Signed out");
  }

  function handleUpdateCurrentUser(newName: string) {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      showToast("Please enter your display name");
      return;
    }

    const resolvedEmail =
      (authUser && !authUser.isAnonymous && authUser.email) ||
      currentUser.email ||
      "";

    if (resolvedEmail) {
      saveUserProfile({ name: trimmedName, email: resolvedEmail });
    }
    void updateAuthDisplayName(trimmedName).catch(() => {
      // non-fatal if offline
    });
    const initials = computeInitials(trimmedName, currentUser.initials || "TR");
    const uid = firebaseUidRef.current;

    mutateActiveTrip(
      (t) => ({
        ...t,
        members: t.members.map((m) =>
          m.id === currentUser.id
            ? {
                ...m,
                name: trimmedName,
                email: resolvedEmail,
                initials,
                ...(uid ? { uid } : {}),
              }
            : m
        ),
      }),
      false
    );
    showToast("Updated your profile");
  }

  function handleDeleteTripConfirmed(targetTrip: Trip) {
    const member = resolveMemberForTrip(targetTrip, currentUserId, firebaseUid);
    if (!isUserTripOwner(targetTrip, member, firebaseUid)) {
      showToast("Only the trip owner can delete this trip");
      return;
    }

    const remaining = tripsRef.current.filter((t) => t.id !== targetTrip.id);
    updateTripsState(remaining);
    setUndoStack((stack) => stack.filter((s) => s.id !== targetTrip.id));
    if (firebaseUidRef.current) {
      void deleteTripFromFirestore(targetTrip.id, targetTrip.inviteCode).catch(
        (err) => {
          console.error("[Troupe] Failed to delete trip from Firestore:", err);
        }
      );
    }
    if (remaining.length > 0) {
      setActiveTripId(remaining[0].id);
      setActiveDayId(remaining[0].days[0]?.id ?? "");
    } else {
      setActiveTripId("");
      setActiveDayId("");
    }
    setConfirmTripAction(null);
    setTripSwitcherOpen(false);
    showToast(`Deleted trip "${targetTrip.title}"`);
  }

  function handleLeaveTripConfirmed(targetTrip: Trip) {
    const leavingMember =
      targetTrip.members.find((m) => m.id === currentUserId) ??
      targetTrip.members[0];
    if (!leavingMember) return;

    const remainingMembers = targetTrip.members.filter(
      (m) => m.id !== leavingMember.id
    );

    // If this was the sole member, remove the trip cleanly
    if (remainingMembers.length === 0) {
      const remainingTrips = tripsRef.current.filter(
        (t) => t.id !== targetTrip.id
      );
      updateTripsState(remainingTrips);
      if (firebaseUidRef.current) {
        void deleteTripFromFirestore(
          targetTrip.id,
          targetTrip.inviteCode
        ).catch((err) => {
          console.error("[Troupe] Failed to delete empty trip from Firestore:", err);
        });
      }
      setActiveTripId(remainingTrips[0]?.id ?? "");
      setActiveDayId(remainingTrips[0]?.days[0]?.id ?? "");
      setConfirmTripAction(null);
      setTripSwitcherOpen(false);
      showToast(`Left and removed empty trip "${targetTrip.title}"`);
      return;
    }

    // Remove trip from the leaving user's workspace (and transfer ownership if owner left)
    const remainingTrips = tripsRef.current.filter(
      (t) => t.id !== targetTrip.id
    );
    const nextOwner =
      leavingMember.role === "owner"
        ? remainingMembers.find((m) => m.role === "editor") ??
          remainingMembers[0]
        : null;

    const uid = firebaseUidRef.current;
    if (uid) {
      const cloudDoc = targetTrip as Partial<FirestoreTripDoc>;
      if (cloudDoc.memberUids) {
        const nextOwnerUid =
          cloudDoc.ownerUid === uid
            ? cloudDoc.memberUids.find((u) => u !== uid)
            : cloudDoc.ownerUid;
        void leaveTripInFirestore(
          cloudDoc as FirestoreTripDoc,
          uid,
          nextOwnerUid
        ).catch((err) => {
          console.error("[Troupe] Failed to leave trip in Firestore:", err);
        });
      }
    }

    updateTripsState(remainingTrips);
    setUndoStack((stack) => stack.filter((s) => s.id !== targetTrip.id));
    if (remainingTrips.length > 0) {
      setActiveTripId(remainingTrips[0].id);
      setActiveDayId(remainingTrips[0].days[0]?.id ?? "");
    } else {
      setActiveTripId("");
      setActiveDayId("");
    }
    setConfirmTripAction(null);
    setTripSwitcherOpen(false);
    showToast(
      nextOwner
        ? `Left "${targetTrip.title}" (ownership transferred to ${nextOwner.name})`
        : `Left "${targetTrip.title}"`
    );
  }

  const tripMetrics = computeTripMetrics(activeTrip, rates.toPhp);
  const selectedItem = selectedItemId
    ? activeTrip.items.find((i) => i.id === selectedItemId) ?? null
    : null;
  const selectedItemDay = activeTrip.days.find((d) => d.id === selectedItem?.dayId);
  const selectedItemPrevious = (() => {
    if (!selectedItem || selectedItem.isAllDay) return null;
    const timed = getSortedDayTimedItems(activeTrip, selectedItem.dayId);
    const idx = timed.findIndex((i) => i.id === selectedItem.id);
    return idx > 0 ? timed[idx - 1] : null;
  })();
  const selectedItemTravelSegment =
    selectedItem && selectedItemPrevious
      ? resolveTravelSegment(activeTrip, selectedItemPrevious, selectedItem)
      : null;
  const segFromItem = selectedSegmentCtx
    ? activeTrip.items.find((i) => i.id === selectedSegmentCtx.fromId) ?? null
    : null;
  const segToItem = selectedSegmentCtx
    ? activeTrip.items.find((i) => i.id === selectedSegmentCtx.toId) ?? null
    : null;

  const navItems: Array<{
    id: MainTab;
    label: string;
    icon: typeof CalendarDays;
    badge?: number;
  }> = [
    { id: "calendar", label: "Calendar", icon: CalendarDays },
    {
      id: "places",
      label: "Places",
      icon: MapPin,
      badge: activeTrip.savedPlaces.length,
    },
    { id: "details", label: "Details", icon: Briefcase },
    { id: "overview", label: "Overview", icon: BarChart3 },
    {
      id: "activity",
      label: "Activity",
      icon: History,
      badge: activeTrip.activityLog.length,
    },
  ];

  return (
    <div className="min-h-dvh flex flex-col">
      {/* STICKY MOBILE-FIRST TOP HEADER */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5">
          {/* Brand + Trip Selector */}
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-xs">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-teal-700">
                  Troupe
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                  {formatPhp(tripMetrics.phpPerPerson)}/pax
                </span>
                {syncStatus === "live" && (
                  <span
                    title="Real-time Firebase Firestore sync active"
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 ring-1 ring-emerald-200/80"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                  </span>
                )}
                {syncStatus === "connecting" && (
                  <span
                    title="Connecting to Firebase Firestore"
                    className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-600 ring-1 ring-slate-200/80"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-pulse" />
                    Syncing…
                  </span>
                )}
                {syncStatus === "error" && (
                  <span
                    title={syncError ?? "Cloud sync error — changes saved locally"}
                    className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold text-rose-700 ring-1 ring-rose-200/80"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    Sync error
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTripSwitcherOpen(true)}
                aria-label="Switch or create trip"
                className="group inline-flex max-w-[12.5rem] items-center gap-1 rounded-lg py-0.5 pr-1 text-left text-sm font-extrabold text-slate-900 transition hover:text-teal-800 sm:max-w-[17rem]"
              >
                <span className="truncate">{activeTrip.title}</span>
                <ChevronDown
                  className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-teal-700"
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* Desktop Navigation Pills */}
          <nav
            aria-label="Primary trip navigation"
            className="hidden lg:flex items-center gap-1 rounded-xl bg-slate-100 p-1"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-white text-teal-800 shadow-2xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Actions: Export + Active Companion + Quick Add */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setExportInitialTab("images");
                setExportModalOpen(true);
              }}
              aria-label="Export PNG, PDF, Google Slides, or Copy for Chat"
              title="Export PNG, PDF, Google Slides, or Copy for Chat"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 transition hover:border-teal-400 hover:text-teal-800"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span className="hidden md:inline">Export</span>
            </button>

            <button
              type="button"
              onClick={() => setIdentityModalOpen(true)}
              title={
                authUser && !authUser.isAnonymous
                  ? `Signed in as ${authUser.email ?? currentUser.name} (synced across devices)`
                  : "Sign in to sync your trips across devices, or edit profile"
              }
              className="relative inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 p-1 sm:pr-2.5 text-[11px] font-bold text-slate-700 transition hover:border-teal-400 hover:bg-teal-50/50"
            >
              <span
                style={{ backgroundColor: currentUser.color }}
                className="relative inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
              >
                {currentUser.initials}
                {authUser && !authUser.isAnonymous && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                  />
                )}
              </span>
              <span className="hidden sm:inline max-w-[5.5rem] truncate">
                {isFirebaseConfigured() && (!authUser || authUser.isAnonymous)
                  ? "Sign in"
                  : currentUser.name}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAddPlaceMode("places");
                setAddPlaceOpen(true);
              }}
              aria-label="Add destination or Klook activity"
              className="inline-flex h-9 items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Add</span>
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-3.5 pt-3.5 sm:px-5">
        {activeTab === "calendar" && (
          <CalendarTab
            trip={activeTrip}
            activeDayId={activeDay.id}
            rates={rates}
            onSelectDay={setActiveDayId}
            onAddDay={handleAddDay}
            onUpdateDay={handleUpdateDay}
            onSelectItem={(item) => setSelectedItemId(item.id)}
            onSelectSegment={(from, to, segment) =>
              setSelectedSegmentCtx({ fromId: from.id, toId: to.id, segment })
            }
            onScheduleSavedPlace={handleScheduleSavedPlace}
            onMoveItemTime={handleMoveItemTime}
            onDelayDay={handleDelayDay}
            onOpenAddPlace={(m = "places") => {
              setAddPlaceMode(m);
              setAddPlaceOpen(true);
            }}
          />
        )}

        {activeTab === "places" && (
          <PlacesTab
            trip={activeTrip}
            tripCities={activeTripCities}
            firebaseUid={firebaseUid}
            currentUserId={currentUser.id}
            rates={rates}
            onOpenAddPlace={(m = "places", defaultListId = null) => {
              setAddPlaceMode(m);
              setAddPlaceDefaultListId(defaultListId);
              setAddPlaceOpen(true);
            }}
            onSavePlace={handleSavePlace}
            onSavePlacesBatch={handleSavePlacesBatch}
            onSchedulePlace={handleScheduleSavedPlace}
            onRemovePlace={handleRemovePlace}
            onUpdatePlaceAttachments={handleUpdatePlaceAttachments}
            onCreateList={handleCreateList}
            onCreateListsBatch={handleCreateListsBatch}
            onUpdateList={handleUpdateList}
            onDeleteList={handleDeleteList}
            onTogglePlaceList={handleTogglePlaceList}
            onOpenReels={openReels}
          />
        )}

        {activeTab === "details" && (
          <DetailsTab
            trip={activeTrip}
            firebaseUid={firebaseUid}
            currentUserId={currentUser.id}
            onAddFlight={handleAddFlight}
            onRemoveFlight={handleRemoveFlight}
            onUpdateFlightAttachments={handleUpdateFlightAttachments}
            onUpdateBookingScreenshots={handleUpdateBookingScreenshots}
            onAddLink={handleAddLink}
            onRemoveLink={handleRemoveLink}
            onUpdateGeneralNotes={handleUpdateGeneralNotes}
            onUpdateChecklist={handleUpdatePreTripChecklist}
            onOpenReels={openReels}
          />
        )}

        {activeTab === "overview" && (
          <OverviewTab
            trip={activeTrip}
            rates={rates}
            refreshingRates={refreshingRates}
            onRefreshRates={() => void fetchRates()}
            onSelectItem={(item) => setSelectedItemId(item.id)}
          />
        )}

        {activeTab === "activity" && (
          <ActivityTab
            trip={activeTrip}
            currentUserId={currentUser.id}
            isOwner={isCurrentTripOwner}
            canUndo={undoStack.length > 0}
            onOpenIdentityModal={() => setIdentityModalOpen(true)}
            onLogEmailInvite={handleLogEmailInvite}
            onUndo={handleUndo}
            onRequestLeaveTrip={(t) =>
              setConfirmTripAction({ kind: "leave", trip: t })
            }
            onRequestDeleteTrip={(t) =>
              setConfirmTripAction({ kind: "delete", trip: t })
            }
            onBeforeCopyInvite={handleEnsureInviteSynced}
          />
        )}
      </main>

      {/* TOAST FEEDBACK */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-xl lg:bottom-6"
        >
          <span>{toast.message}</span>
          {toast.canUndo && undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex items-center gap-1 rounded-full bg-teal-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-teal-500"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Undo
            </button>
          )}
        </div>
      )}

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav
        aria-label="Mobile trip navigation"
        className="bottom-nav-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-0.5 pt-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition ${
                  active
                    ? "text-teal-700 bg-teal-50/80"
                    : "text-slate-500 hover:text-slate-900"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* MODALS (Native <dialog> bottom sheets) */}
      <AddPlaceModal
        open={addPlaceOpen}
        onClose={() => setAddPlaceOpen(false)}
        activeCity={activeCityForModal}
        tripCities={activeTripCities}
        days={activeTrip.days}
        activeDayId={activeDay.id}
        activeDayLabel={`Day ${activeDay?.dayNumber ?? 1}`}
        currentUserId={currentUser.id}
        rates={rates}
        placeLists={activeTrip.placeLists ?? []}
        defaultListId={addPlaceDefaultListId}
        initialMode={addPlaceMode}
        onSavePlace={handleSavePlace}
      />

      <ItemDetailModal
        open={Boolean(selectedItem)}
        tripId={activeTrip.id}
        firebaseUid={firebaseUid}
        item={selectedItem}
        previousItem={selectedItemPrevious}
        issues={
          selectedItem && selectedItemDay
            ? getItemIssues(activeTrip, selectedItemDay, selectedItem)
            : []
        }
        guideInSeason={inGuideSeason(activeTrip)}
        onWatchReel={(code) => openReels(`https://www.instagram.com/p/${code}/`)}
        travelSegment={selectedItemTravelSegment}
        days={activeTrip.days}
        members={activeTrip.members}
        currentUserId={currentUser.id}
        rates={rates}
        onClose={() => setSelectedItemId(null)}
        onSave={handleSaveItemDetail}
        onSaveSegment={handleSaveTravelSegment}
        onDelete={handleDeleteItem}
      />

      <ReelsViewer
        open={reels.open}
        startId={reels.startId}
        onClose={() => setReels((r) => ({ ...r, open: false }))}
        trip={activeTrip}
        tripCities={activeTripCities}
        currentUserId={currentUser.id}
        onSavePlace={handleSavePlace}
      />

      <TravelSegmentModal
        open={Boolean(selectedSegmentCtx && segFromItem && segToItem)}
        fromItem={segFromItem}
        toItem={segToItem}
        segment={selectedSegmentCtx?.segment ?? null}
        members={activeTrip.members}
        currentUserId={currentUser.id}
        rates={rates}
        onClose={() => setSelectedSegmentCtx(null)}
        onSave={handleSaveTravelSegment}
      />

      <NewTripModal
        open={newTripOpen}
        onClose={() => setNewTripOpen(false)}
        onCreateTrip={handleCreateTrip}
        firebaseUid={firebaseUid}
        authEmail={authUser && !authUser.isAnonymous ? authUser.email : null}
        requireSignIn={
          isFirebaseConfigured() && (!authUser || authUser.isAnonymous)
        }
        onRequestSignIn={() => setIdentityModalOpen(true)}
        defaultProfile={
          authUser && !authUser.isAnonymous && authUser.email
            ? {
                name:
                  authUser.displayName ||
                  currentUser?.name ||
                  loadSavedUserProfile()?.name ||
                  "",
                email: authUser.email,
              }
            : currentUser
              ? { name: currentUser.name, email: currentUser.email }
              : loadSavedUserProfile()
        }
      />

      {/* EXPORT PNG / PDF / GOOGLE SLIDES MODAL */}
      <ExportShareModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        trip={activeTrip}
        rates={rates}
        initialTab={exportInitialTab}
        onExportDone={(msg) => showToast(msg)}
      />

      {/* TRIP SWITCHER SHEET */}
      <ModalSheet
        open={tripSwitcherOpen}
        onClose={() => setTripSwitcherOpen(false)}
        title="Your Trips"
        subtitle="Switch between trips, leave a shared trip, or start a new getaway"
      >
        <div className="space-y-2.5">
          {trips.map((t) => {
            const isActive = t.id === activeTrip.id;
            const myMember = resolveMemberForTrip(t, currentUserId, firebaseUid);
            const isOwner = isUserTripOwner(t, myMember, firebaseUid);

            return (
              <div
                key={t.id}
                className={`flex items-center justify-between gap-2 rounded-2xl border p-3 transition ${
                  isActive
                    ? "border-teal-600 bg-teal-50/70"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveTripId(t.id);
                    setTripSwitcherOpen(false);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {t.title}
                    </p>
                    {isActive && (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white">
                        <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {t.subtitle || `${t.days.length} days`} · {t.members.length}{" "}
                    companions ·{" "}
                    <span className="capitalize font-semibold text-slate-600">
                      {myMember?.role ?? "member"}
                    </span>
                  </p>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  {(!isOwner || t.members.length > 1) && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmTripAction({ kind: "leave", trip: t })
                      }
                      aria-label={`Leave ${t.title}`}
                      title="Leave trip"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmTripAction({ kind: "delete", trip: t })
                      }
                      aria-label={`Delete ${t.title}`}
                      title="Delete trip (owner only)"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => {
              setTripSwitcherOpen(false);
              if (
                isFirebaseConfigured() &&
                (!authUser || authUser.isAnonymous)
              ) {
                showToast("Please sign in to create a trip");
                setIdentityModalOpen(true);
                return;
              }
              setNewTripOpen(true);
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-teal-400 bg-teal-50/50 py-3 text-xs font-bold text-teal-800 hover:bg-teal-100"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create New Trip</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTripSwitcherOpen(false);
              void handleCreateWinterTrip();
            }}
            className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white py-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Snowflake className="h-4 w-4" aria-hidden="true" />
            <span>Start from {WINTER_TITLE}</span>
          </button>
        </div>
      </ModalSheet>

      {/* CONFIRM DELETE / LEAVE TRIP MODAL */}
      <ModalSheet
        open={Boolean(confirmTripAction)}
        onClose={() => setConfirmTripAction(null)}
        title={
          confirmTripAction?.kind === "delete"
            ? `Delete "${confirmTripAction.trip.title}"?`
            : `Leave "${confirmTripAction?.trip.title ?? ""}"?`
        }
        subtitle={
          confirmTripAction?.kind === "delete"
            ? "Owner action · Cannot be undone"
            : `Signed in as ${currentUser.name}`
        }
      >
        {confirmTripAction && (
          <div className="space-y-4">
            {confirmTripAction.kind === "delete" ? (
              <p className="text-xs leading-relaxed text-slate-600">
                This will permanently delete{" "}
                <strong className="text-slate-900">
                  {confirmTripAction.trip.title}
                </strong>
                , including all scheduled days, saved place lists, flights,
                shared links, and activity history.
              </p>
            ) : (
              <div className="space-y-2 text-xs leading-relaxed text-slate-600">
                <p>
                  You will leave{" "}
                  <strong className="text-slate-900">
                    {confirmTripAction.trip.title}
                  </strong>{" "}
                  and remove it from your trips list on this device.
                </p>
                {confirmTripAction.trip.members.find(
                  (m) => m.id === currentUserId
                )?.role === "owner" &&
                  confirmTripAction.trip.members.length > 1 && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 font-medium text-amber-900">
                      Since you are the owner, ownership will transfer to{" "}
                      <strong>
                        {(
                          confirmTripAction.trip.members.find(
                            (m) =>
                              m.id !== currentUserId && m.role === "editor"
                          ) ??
                          confirmTripAction.trip.members.find(
                            (m) => m.id !== currentUserId
                          )
                        )?.name ?? "another companion"}
                      </strong>
                      .
                    </p>
                  )}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmTripAction(null)}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() =>
                  confirmTripAction.kind === "delete"
                    ? handleDeleteTripConfirmed(confirmTripAction.trip)
                    : handleLeaveTripConfirmed(confirmTripAction.trip)
                }
                className={`flex-1 rounded-xl py-2.5 text-xs font-bold text-white ${
                  confirmTripAction.kind === "delete"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-amber-600 hover:bg-amber-700"
                }`}
              >
                {confirmTripAction.kind === "delete"
                  ? "Delete Trip"
                  : "Leave Trip"}
              </button>
            </div>
          </div>
        )}
      </ModalSheet>

      {/* DEVICE PROFILE SETTINGS / INVITE JOIN MODAL */}
      <IdentityModal
        open={identityModalOpen}
        onClose={() => {
          setIdentityModalOpen(false);
          setJoinInviteCode(null);
          setJoinInviteEmail(null);
          setJoinInviteRole("editor");
          setPendingInviteInfo(null);
        }}
        tripTitle={activeTrip.title}
        currentUser={currentUser}
        joinBannerCode={joinInviteCode}
        inviteTripTitle={
          pendingInviteInfo?.status === "found"
            ? pendingInviteInfo.tripTitle ?? null
            : null
        }
        inviteLookupPending={pendingInviteInfo?.status === "loading"}
        inviteNotFound={pendingInviteInfo?.status === "not_found"}
        prefillEmail={joinInviteEmail}
        inviteRole={joinInviteRole}
        firebaseEnabled={isFirebaseConfigured()}
        authUser={authUser}
        onAuthSuccess={handleAuthSuccess}
        onSignOut={handleSignOut}
        onJoinViaInvite={(name) => void handleJoinViaInvite(name)}
        onUpdateCurrentUser={handleUpdateCurrentUser}
      />
    </div>
  );
}
