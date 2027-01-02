"use client";

import { memo, useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { TransitSheet, type RideDraft, type RideEdits } from "@/components/plan/TransitSheet";
import { AddPlaceModal } from "@/components/AddPlaceModal";
import { EditTripSheet } from "@/components/EditTripSheet";
import { CoverCountry } from "@/components/CoverFlag";
import { useDiscoveryCities } from "@/lib/use-catalog";
import { ExploreTab } from "@/components/ExploreTab";
import type { ExportShareModal } from "@/components/ExportShareModal";
import { IdentityModal } from "@/components/IdentityModal";
import { AddTicketSheet } from "@/components/AddTicketSheet";
import { DriverCard, type DriverCardTarget } from "@/components/DriverCard";
import { ItemDetailModal } from "@/components/ItemDetailModal";
import { Opening } from "@/components/Opening";
import { PassesTab } from "@/components/PassesTab";
import { PassLockSheet } from "@/components/PassLockSheet";
import { PassViewer } from "@/components/PassViewer";
import { SignIn } from "@/components/SignIn";
import { Welcome } from "@/components/Welcome";
import { NewTripModal } from "@/components/NewTripModal";
import { PlaceSheet } from "@/components/PlaceSheet";
import { PlanTab } from "@/components/PlanTab";
import { withFormerRanks, withRanksFromPhone } from "@/lib/place-tiers";
import { CHECK_IN, checkOutOf, nextStart, nightsOf, stayDayBounds, usualCheckIn, withFlightStops, withTimedStays } from "@/lib/bookings";
import { FlightSheet } from "@/components/Flights";
import type { PlanView } from "@/components/plan/ViewMenu";
import { TripMedia } from "./TripMedia";
import { TripTab, type TripSection } from "@/components/TripTab";
import { useReelsView } from "@/components/ReelsSwitch";
import { SavedTab } from "@/components/SavedTab";
import { AccountButton, Navigation } from "@/components/Shell";
import { Toast } from "@/components/Toast";
import { SEED_TRIPS, isUntouchedSample, sampleTrips } from "@/data/seed";
import { fetchExchangeRatesClient } from "@/lib/client-services";
import { guessCurrency, INITIAL_EXCHANGE_RATES, saveCurrency, savedCurrency } from "@/lib/currency";
import {
  isFirebaseConfigured,
  signOutUser,
  updateAuthDisplayName,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import {
  createTripDocInFirestore,
  deleteTripFromFirestore,
  leaveTripInFirestore,
  resolveAndJoinTripByInviteCode,
  saveInviteCode,
  type FirestoreTripDoc,
} from "@/lib/firestore-sync";
import {
  computeInitials,
  loadSavedUserProfile,
  saveUserProfile,
} from "@/lib/invite";
import { CanEdit } from "@/lib/can-edit";
import { newInviteCode, nextOwner, withoutMember, withOwner } from "@/lib/members";
import { movePhotosOut, storeImportedImage } from "@/lib/image-store";
import { readTripFile } from "@/lib/trip-import";
import { getItemIssues, minutesIfToday, nextRideStart } from "@/lib/day-plan";
import { rideEnds } from "@/lib/day-route";
import { suggestRides, type RideSuggestion } from "@/lib/suggest-ride";
import { networksOf } from "@/lib/transit-net";
import { withRidesFollowing } from "@/lib/ride-ends";
import { inGuideSeason } from "@/lib/guide";
import { usePlaceDetails } from "@/lib/place-details";
import { parseReel } from "@/lib/reels";
import { sceneFor, THEME_KEY } from "@/lib/theme";
import { attachmentEdits } from "@/lib/edits/attachments";
import { detailEdits } from "@/lib/edits/details";
import { latestEdit, rememberEdit, type UndoStep } from "@/lib/edits/history";
import { memberEdits } from "@/lib/edits/members";
import { placeEdits } from "@/lib/edits/places";
import { planEdits } from "@/lib/edits/plan";
import { WEATHER_KEY } from "@/lib/use-weather";
import { isUserTripOwner, resolveMemberForTrip } from "@/lib/trip-access";
import { ReelsPage } from "@/components/ReelsPage";
import { ImportTripButton, JoinField } from "@/components/TripEntry";
import { ConfirmTrip, TripSwitcher, type TripAction } from "@/components/TripSwitcher";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  createActivityEvent,
  formatDayShortDate,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import {
  IDENTITY_STORAGE_KEY,
  LAST_OPEN_KEY,
  normalizeStoredTrips,
  serializeTrip,
  STORAGE_KEY,
  UNREAD_KEY,
} from "@/lib/trip-storage";
import { useFirebaseSync } from "@/lib/use-firebase-sync";
import { clearJoinUrlParams, useInviteFlow } from "@/lib/use-invite-flow";
import { useTabNavigation } from "@/lib/use-tab-navigation";
import { useCenterTab } from "@/lib/use-center-tab";
import { keepTripImage } from "@/lib/image-store";
import {
  applyPassCryptoPatches,
  clearAllPassKeys,
  forgetPassKeys,
  getCachedPassKeys,
  pruneUnusedPassKeys,
  reconcilePasses,
  subscribePassKeyChanges,
  tripLockIds,
} from "@/lib/pass-lock";
import { stopName } from "@/lib/day-route";
import { placeStay, type StayBooking, type StayDraft } from "@/lib/stay-reader";
import { allPassPhotos, stayKey, type ActiveStay, type DayPassLine, type PassTicket } from "@/lib/passes";
import { loadHiddenWalletStays, saveHiddenWalletStays } from "@/lib/wallet";
import { steady } from "@/lib/steady";
import { lockedDayTouched } from "@/lib/stops";
import { undoEdit } from "@/lib/sync/cells";
import { isRoomKey, newRoomKey } from "@/lib/sync/room";
import { useSharedTrips } from "@/lib/sync/useSharedTrips";
import {
  getEffectiveField,
  type CurrencyCode,
  type ExchangeRatesState,
  type FlightDetail,
  type ItineraryItem,
  type MemberRole,
  type SavedPlace,
  type Trip,
  type TripMember,
} from "@/types/trip";

const MEMBER_COLORS = [
  "#0f766e",
  "#7c3aed",
  "#ea580c",
  "#2563eb",
  "#db2777",
  "#059669",
];

// Avoid reconciling inactive lists on every itinerary edit. On return, render the latest props.
const RetainedTab = memo(function RetainedTab({ hidden, children }: {
  hidden: boolean;
  children: React.ReactNode;
}) {
  return <div hidden={hidden}>{children}</div>;
}, (prev, next) => prev.hidden && next.hidden);

// A closed sheet shows nothing, so it isn't worked out again until it opens. It draws once more as it closes.
const bothClosed = (prev: { open: boolean }, next: { open: boolean }) => !prev.open && !next.open;
const Sheets = {
  AddPlace: memo(AddPlaceModal, bothClosed),
  Item: memo(ItemDetailModal, bothClosed),
  Place: memo(PlaceSheet, (prev, next) => !prev.place && !next.place),
  NewTrip: memo(NewTripModal, bothClosed),
  EditTrip: memo(EditTripSheet, (prev, next) => !prev.trip && !next.trip),
  Identity: memo(IdentityModal, bothClosed),
  // May still be reading a ticket after it closes, so it always knows the newest trip
  Flight: memo(FlightSheet),
};
const loadExport = () => import("@/components/ExportShareModal").then((m) => m.ExportShareModal);

function citiesOf(trip: Trip): string[] {
  const names = [
    ...trip.days.flatMap((d) => [d.city, d.transferToCity]),
    ...(trip.subtitle ? trip.subtitle.split(/→|,|\//) : []),
  ]
    .map((s) => (s ?? "").trim())
    .filter((s) => Boolean(s) && s.toLowerCase() !== "destination");
  const unique = Array.from(new Set(names));
  return unique.length > 0 ? unique : [trip.title];
}

const dayLockedMessage = (day: Trip["days"][number]) => `${formatDayShortDate(day.date)} is locked. Unlock it in Day view`;

export function TroupeApp() {
  const [trips, setTrips] = useState<Trip[]>(SEED_TRIPS);
  const [hydrated, setHydrated] = useState(false);
  const [activeTripId, setActiveTripId] = useState<string>(SEED_TRIPS[0].id);
  const [activeDayId, setActiveDayId] = useState<string>(
    SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id
  );
  const { activeTab, tapped, turned, visited, scrollRef, showTab } = useTabNavigation();
  const { slot: centerSlot, hasSwapped: centerSwapped, swapTo: swapCenterSlot } = useCenterTab();
  // Store IDs only so live teammate edits and relinks show immediately
  const [passViewerIds, setPassViewerIds] = useState<{
    entries: Array<{ kind: "photo" | "code"; id: string }>;
    index: number;
  } | null>(null);
  const [driverRef, setDriverRef] = useState<
    | { kind: "stop" | "place"; id: string; fallback: DriverCardTarget; fromWalletStay?: ActiveStay }
    | { kind: "raw"; target: DriverCardTarget }
    | null
  >(null);
  const [hiddenWalletStays, setHiddenWalletStays] = useState<string[]>([]);
  const [addTicketStopId, setAddTicketStopId] = useState<string | null | undefined>(undefined);
  const [addTicketStart, setAddTicketStart] = useState<"camera" | File | undefined>();
  const [passLockOpen, setPassLockOpen] = useState(false);
  const [unlockedLockIds, setUnlockedLockIds] = useState<Set<string>>(() => new Set());
  const [passKeyTick, setPassKeyTick] = useState(0);
  const [planView, setPlanView] = useState<PlanView>("day");
  const [tripSection, setTripSection] = useState<TripSection>("details");
  const [dark, setDark] = useState(false);
  const [lastUserId, setCurrentUserId] = useState<string>("u-you");
  /** Who you are in each shared trip */
  const [memberIds, setMemberIds] = useState<Record<string, string>>({});
  const memberIdIn = (tripId: string) => memberIds[tripId] ?? lastUserId;
  const currentUserId = memberIdIn(activeTripId);
  const [undoStack, setUndoStack] = useState<UndoStep[]>([]);
  const undoToken = useRef<symbol | undefined>(undefined);

  // Live multi-currency FX rates -> PHP
  const [liveRates, setRates] = useState<Omit<ExchangeRatesState, "home">>(INITIAL_EXCHANGE_RATES);
  /** The currency this person's totals are shown in */
  const [home, setHome] = useState<CurrencyCode>("PHP");
  const rates = useMemo<ExchangeRatesState>(() => ({ ...liveRates, home }), [liveRates, home]);
  const [refreshingRates, setRefreshingRates] = useState(false);

  const tripsRef = useRef<Trip[]>(trips);
  const updateTripsState = useCallback((next: Trip[]) => {
    tripsRef.current = next;
    setTrips(next);
  }, []);

  /** Told once that signing out would lose unsent edits */
  const warnedUnsentRef = useRef(0);

  // Modals
  const [addPlaceOpen, setAddPlaceOpen] = useState(false);
  /** The time tapped in the schedule */
  const [rideDraft, setRideDraft] = useState<RideDraft | null>(null);
  const [addPlaceStart, setAddPlaceStart] = useState<number | undefined>();
  const [stayDraft, setStayDraft] = useState<StayDraft | null>(null);
  const [addPlaceMode, setAddPlaceMode] = useState<
    "places" | "klook" | "custom"
  >("places");
  const [addPlaceDefaultListId, setAddPlaceDefaultListId] = useState<
    string | null
  >(null);
  const [openedFlightId, setOpenedFlightId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  /** The last stop opened, which stays on its sheet while that slides away */
  const lastItemRef = useRef<{ tripId: string; item: ItineraryItem } | null>(null);
  const [newTripOpen, setNewTripOpen] = useState(false);
  const [tripSwitcherOpen, setTripSwitcherOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState(false);
  const [identityModalOpen, setIdentityModalOpen] = useState(false);
  const [confirmTripAction, setConfirmTripAction] = useState<TripAction | null>(null);
  const reelId = useRef<string | null>(null);
  const [reelsView, setReelsView] = useReelsView(activeTab !== "reels");
  const [openedPlace, setOpenedPlace] = useState<SavedPlace | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  // Few open it, so its code comes in once the app has settled
  const [ExportSheet, setExportSheet] = useState<typeof ExportShareModal | null>(null);
  const [exportInitialTab, setExportInitialTab] = useState<
    "images" | "pdf" | "chat"
  >("images");

  // Toast feedback
  const [toast, setToast] = useState<{
    message: string;
    undo?: symbol;
  } | null>(null);

  const storageFullRef = useRef(false);
  const refusedRef = useRef(false);
  const showToast = useCallback((message: string, canUndo = false) => {
    if (!refusedRef.current) setToast({ message, undo: canUndo ? undoToken.current : undefined });
  }, []);
  const onSyncError = useCallback((message: string) => setToast({ message }), []);
  /** Says why nothing changed. Whatever asked goes on to say it worked, so that's held back. */
  const refuse = useCallback((why = "You can only view this trip") => {
    setToast({ message: why });
    refusedRef.current = true;
    queueMicrotask(() => { refusedRef.current = false; });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  const {
    firebaseUid,
    firebaseUidRef,
    signedOutSwitchRef,
    pendingJoinedRef,
    authUser,
    setAuthUser,
    authKnown,
    allowedIn,
    syncStatus,
    outbox,
    persistTripToCloud,
  } = useFirebaseSync({
    tripsRef,
    updateTripsState,
    setActiveTripId,
    setCurrentUserId,
    setUndoStack,
    showToast,
    onSyncError,
  });

  const {
    joinInviteCode,
    setJoinInviteCode,
    joinInviteEmail,
    setJoinInviteEmail,
    joinInviteRole,
    setJoinInviteRole,
    pendingInviteInfo,
    setPendingInviteInfo,
    setInviteTry,
  } = useInviteFlow({
    tripsRef,
    allowedIn,
    setActiveTripId,
    setIdentityModalOpen,
  });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), Math.max(toast.undo ? 5000 : 1800, toast.message.length * 75));
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  // Hydrate trips from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      // Trips made before there was a choice were all in pesos
      setHome(savedCurrency() ?? (saved ? "PHP" : guessCurrency(Intl.DateTimeFormat().resolvedOptions().timeZone)));
      if (!saved) updateTripsState([]);
      if (saved) {
        const parsed = JSON.parse(saved) as Trip[];
        if (Array.isArray(parsed)) {
          // Backfill placeLists, checklists, and details for older persisted trips
          const normalized = normalizeStoredTrips(parsed);
          const loaded = normalized.map(withTimedStays);
          updateTripsState(loaded);
          for (const trip of loaded) {
            void movePhotosOut(trip).then((lighter) => {
              if (lighter !== trip) {
                updateTripsState(tripsRef.current.map((t) => (t === trip ? lighter : t)));
              }
            });
          }
          if (normalized.length > 0) {
            // Reopen the trip and day last looked at. During the trip, open today.
            const last = JSON.parse(localStorage.getItem(LAST_OPEN_KEY) ?? "{}") as {
              tripId?: string;
              dayId?: string;
            };
            const trip = normalized.find((t) => t.id === last.tripId) ?? normalized[0];
            const day =
              trip.days.find((d) => minutesIfToday(d) !== null) ??
              trip.days.find((d) => d.id === last.dayId) ??
              trip.days[0];
            setActiveTripId(trip.id);
            setActiveDayId(day?.id ?? "");
          }
        }
      }
      // Restore persisted per-device identity & detect invite link (?join=CODE)
      const savedIdentity = localStorage.getItem(IDENTITY_STORAGE_KEY);
      if (savedIdentity) {
        const parsedId = JSON.parse(savedIdentity) as {
          userId?: string;
          memberIds?: Record<string, string>;
        };
        if (parsedId?.userId) {
          setCurrentUserId(parsedId.userId);
        }
        setMemberIds(parsedId.memberIds ?? {});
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
      // The sample would be saved over what couldn't be read, so that's put aside first
      try {
        const unread = localStorage.getItem(STORAGE_KEY);
        if (unread && tripsRef.current === SEED_TRIPS) localStorage.setItem(UNREAD_KEY, unread);
      } catch {
        // No room for a second copy
      }
      if (tripsRef.current === SEED_TRIPS) {
        updateTripsState([]);
        setToast({ message: "Couldn’t open the trips saved on this device" });
      }
    } finally {
      setHydrated(true);
    }
  }, [updateTripsState]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        IDENTITY_STORAGE_KEY,
        JSON.stringify({ userId: lastUserId, memberIds })
      );
    } catch {
      // ignore
    }
  }, [lastUserId, memberIds, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        LAST_OPEN_KEY,
        JSON.stringify({ tripId: activeTripId, dayId: activeDayId })
      );
    } catch {
      // ignore
    }
  }, [activeTripId, activeDayId, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    // Coalesce quick edits and reuse unchanged snapshots in the existing storage format.
    let pending = true;
    const flush = () => {
      if (!pending || tripsRef.current !== trips) return;
      try {
        localStorage.setItem(STORAGE_KEY, "[" + trips.map(serializeTrip).join(",") + "]");
        pending = false;
        storageFullRef.current = false;
      } catch {
        // The last complete copy stays. Say so once, or the changes would vanish unnoticed.
        if (!storageFullRef.current) showToast("Storage full. Changes aren't saving");
        storageFullRef.current = true;
      }
    };
    const hide = () => { if (document.hidden) flush(); };
    const idle = window.requestIdleCallback?.(flush, { timeout: 350 });
    const timer = idle === undefined ? window.setTimeout(flush, 80) : undefined;
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hide);
    if (document.hidden) flush();
    return () => {
      if (idle !== undefined) window.cancelIdleCallback(idle);
      clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hide);
      flush();
    };
  }, [trips, hydrated, showToast]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      // If it fails, opening the sheet tries again
      void loadExport().then((sheet) => setExportSheet(() => sheet)).catch(() => {});
      void import("@/components/PhotoCards").catch(() => {});
    }, 4000);
    return () => clearTimeout(timer);
  }, [hydrated]);

  // Asks the browser not to clear trips when space runs low. Firefox would put up a question.
  useEffect(() => {
    if (hydrated && !/firefox/i.test(navigator.userAgent)) void navigator.storage?.persist?.().catch(() => {});
  }, [hydrated]);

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

  /** Takes a trip off this device, and opens another if it was the one on screen. */
  function dropTrip(gone: Trip) {
    const rest = tripsRef.current.filter((t) => t.id !== gone.id);
    updateTripsState(rest);
    outbox.drop(gone.id);
    setUndoStack((stack) => stack.filter((s) => s.after.id !== gone.id));
    void pruneUnusedPassKeys(rest);
    if (activeTripId === gone.id) {
      setActiveTripId(rest[0]?.id ?? "");
      setActiveDayId(rest[0]?.days[0]?.id ?? "");
    }
  }

  const resolvedTrip = trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null;
  const resolvedDay = resolvedTrip
    ? resolvedTrip.days.find((d) => d.id === activeDayId) ?? resolvedTrip.days[0]
    : null;
  const resolvedUser = resolvedTrip
    ? resolveMemberForTrip(resolvedTrip, currentUserId, firebaseUid)
    : null;

  const { shared, leave: leaveRoom } = useSharedTrips({
    trips,
    tripsRef,
    hydrated: hydrated && allowedIn,
    activeTripId: resolvedTrip?.id ?? "",
    memberId: currentUserId,
    memberIds,
    onTrips: updateTripsState,
    onGone: (gone) => {
      dropTrip(gone);
      showToast(`${gone.title} was deleted by its owner`);
    },
    onOut: (trip) => {
      dropTrip(trip);
      showToast(`You’re no longer in ${trip.title}`);
    },
  });
  const sync = shared?.status ?? syncStatus;
  const accountButton = useMemo(
    () => resolvedUser && <AccountButton member={resolvedUser} sync={sync} onClick={() => setIdentityModalOpen(true)} />,
    [resolvedUser, sync]
  );
  // Work that finishes after a switch (notes, photos, scans) still belongs to
  // its original trip and member. Only refresh handlers within that scope.
  const handlersRef = useMemo(() => ({
    tripId: resolvedTrip?.id, actor: resolvedUser?.id, current: null,
  }), [resolvedTrip?.id, resolvedUser?.id]);
  const visibleTrip = useRef(resolvedTrip?.id);
  useLayoutEffect(() => {
    if (visibleTrip.current === resolvedTrip?.id) return;
    visibleTrip.current = resolvedTrip?.id;
    scrollRef.current = {};
    if (!document.querySelector(".calendar-top[data-held]")) {
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    setRideDraft(null);
    setSelectedItemId(null);
    setOpenedFlightId(null);
    setOpenedPlace(null);
    setAddPlaceOpen(false);
    setEditingTrip(false);
    setExportModalOpen(false);
    reelId.current = null;
  }, [resolvedTrip?.id]);

  const isCurrentTripOwner = resolvedTrip
    ? isUserTripOwner(resolvedTrip, resolvedUser, firebaseUid)
    : false;
  const viewOnly = resolvedUser?.role === "viewer" && !isCurrentTripOwner;

  // The trip's country picks the app's ink, and the phone's status bar follows it
  const activeTripCities = useMemo(() => resolvedTrip ? citiesOf(resolvedTrip) : [], [resolvedTrip]);
  const discoveryCities = useDiscoveryCities(activeTripCities);
  // Everywhere the trip goes, so its photos and closing days are there without a connection too
  usePlaceDetails(useMemo(() => resolvedTrip
    ? [...new Set([
        ...activeTripCities,
        ...[...resolvedTrip.savedPlaces, ...resolvedTrip.items].map((at) => getEffectiveField(at.location)?.city ?? ""),
      ])].filter(Boolean).sort().join("|")
    : "", [resolvedTrip, activeTripCities]));
  const scene = resolvedTrip ? sceneFor(activeTripCities) : null;
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (scene) root.dataset.scene = scene;
    else delete root.dataset.scene;
    const color =
      activeTab === "reels" && reelsView === "videos"
        ? "#090a0c"
        : getComputedStyle(root).getPropertyValue(activeTab === "reels" ? "--bar" : "--cover").trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
  }, [scene, dark, activeTab, reelsView]);

  function changeCurrency(next: CurrencyCode) {
    setHome(next);
    saveCurrency(next);
  }

  function changeTheme(next: boolean) {
    document.documentElement.classList.toggle("dark", next);
    setDark(next);
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      // The choice lasts until the app closes
    }
  }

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

  // A trip changed in another tab isn't written over by this one
  useEffect(() => {
    const follow = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue || !document.hidden) return;
      try {
        const mine = new Map(tripsRef.current.map((t) => [t.syncKey, t]));
        const theirs = JSON.parse(e.newValue) as Trip[];
        updateTripsState(theirs.map((t) => (t.syncKey && mine.get(t.syncKey)) || t));
      } catch {
        // Not a list of trips
      }
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [updateTripsState]);

  // Opened again on a new morning of the trip: show today
  const todayId = () => resolvedTrip?.days.find((d) => minutesIfToday(d) !== null)?.id;
  const latestToday = useRef(todayId);
  latestToday.current = todayId;
  useEffect(() => {
    let shown = latestToday.current();
    const wake = () => {
      const today = latestToday.current();
      if (document.hidden) shown = today;
      else if (today && today !== shown) setActiveDayId(today);
    };
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, []);

  const mutateActiveTrip = useCallback(
    (updater: (trip: Trip) => Trip, pushUndo = true, viewersToo = false): Trip | null => {
      if (!resolvedTrip || !resolvedUser) return null;
      const current = tripsRef.current.find((t) => t.id === resolvedTrip.id);
      const uid = firebaseUidRef.current;
      if (!current || (firebaseUid && uid !== firebaseUid)) return null;
      const member = current.members.find((m) => m.id === resolvedUser.id);
      if (!member || (member.role === "viewer" && !viewersToo && !isUserTripOwner(current, member, uid))) {
        if (visibleTrip.current === current.id) refuse();
        return null;
      }

      let updated = updater(current);
      if (updated === current) return current;
      updated = withRidesFollowing(current, updated, (day) => networksOf(updated, day));
      const lockedDay = lockedDayTouched(current, updated);
      if (lockedDay) {
        if (visibleTrip.current === current.id) refuse(dayLockedMessage(lockedDay));
        return null;
      }
      let before = current;
      let reassignedTripId: string | null = null;

      // If editing the static sample trip for the first time with cloud sync on,
      // give it a unique tripId & inviteCode so users never collide in Firestore.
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
        const newCode = newInviteCode();
        const asOwnTrip = (trip: Trip): Trip => ({
          ...trip,
          id: newId,
          inviteCode: newCode,
          members: uid
            ? trip.members.map((m) =>
                m.id === member.id ? { ...m, uid } : m
              )
            : trip.members,
          activityLog: trip.activityLog.map((ev) => ({
            ...ev,
            tripId: newId,
          })),
          ...(uid ? { ownerUid: uid, memberUids: [uid] } : {}),
        });
        // The first Undo must keep the new trip's identity and invite.
        before = asOwnTrip(current);
        updated = asOwnTrip(updated);
        reassignedTripId = newId;
      }

      const nextTrips = tripsRef.current.map((t) =>
        t.id === current.id ? updated : t
      );
      updateTripsState(nextTrips);
      if (pushUndo) {
        const token = Symbol();
        undoToken.current = token;
        const step = { before, after: updated, actor: member.id, viewersToo, token };
        setUndoStack((stack) => rememberEdit(stack, step));
      }

      if (reassignedTripId && visibleTrip.current === current.id) {
        setActiveTripId(reassignedTripId);
      }
      persistTripToCloud(updated, current);
      return updated;
    },
    [resolvedTrip, resolvedUser, firebaseUid, persistTripToCloud, updateTripsState, refuse]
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
    showTab("plan");
    persistTripToCloud(tripToCreate);
    showToast(`Created trip ${tripToCreate.title}`);
  }

  async function handleImportTrip(file: File) {
    const uid = firebaseUidRef.current;
    let imported: ReturnType<typeof readTripFile>;
    try {
      imported = readTripFile(await file.text(), { uid, email: authUser?.email ?? null });
    } catch {
      showToast("That file isn’t a Troupe trip");
      return;
    }
    const { trip, memberId, photos, droppedLockedCodes } = imported;
    showToast(`Importing ${trip.title}…`);
    let meta: Awaited<ReturnType<typeof createTripDocInFirestore>> = null;
    try {
      // The database only takes photos for a trip it already has
      meta = uid ? await createTripDocInFirestore(trip, uid) : null;
    } catch (err) {
      console.error("[Troupe] Failed to import trip:", err);
      showToast("Couldn’t import the trip. Check your connection and try again");
      return;
    }
    const saved: Trip = meta ? { ...trip, ...meta } : trip;
    // Snapshot before storeImportedImage mutates attachment.cloud in place
    const beforeWithMeta: Trip =
      typeof structuredClone === "function"
        ? structuredClone(saved)
        : (JSON.parse(JSON.stringify(saved)) as Trip);
    let lost = 0;
    for (const { attachment, dataUrl } of photos) {
      await storeImportedImage(saved.id, uid, attachment, dataUrl).catch(() => { lost += 1; });
    }
    updateTripsState([saved, ...tripsRef.current.filter((t) => t.id !== saved.id)]);
    setActiveTripId(saved.id);
    setActiveDayId(saved.days[0].id);
    setCurrentUserId(memberId);
    showTab("plan");
    if (uid && photos.some((p) => p.attachment.cloud)) {
      persistTripToCloud(saved, beforeWithMeta);
    }
    if (uid) {
      // Keep invite code registration out of the import critical path; retry via outbox if transient.
      void saveInviteCode(saved, uid).catch(() => {
        outbox.markInvitePending(saved.id);
        persistTripToCloud(saved, saved);
      });
    }
    const notes: string[] = [];
    if (lost) notes.push(`${lost} photo${lost > 1 ? "s" : ""} didn’t upload`);
    if (droppedLockedCodes) {
      notes.push(`${droppedLockedCodes} locked ticket${droppedLockedCodes > 1 ? "s" : ""} couldn’t be imported`);
    }
    showToast(notes.length ? `Imported ${saved.title} (${notes.join(", ")})` : `Imported ${saved.title}`);
  }

  function openReels(url?: string) {
    reelId.current = (url && parseReel(url)?.id) || null;
    setOpenedPlace(null);
    setSelectedItemId(null);
    setReelsView("videos");
    showTab("reels");
  }

  const identityModal = (
    <Sheets.Identity
      open={identityModalOpen}
      onClose={() => {
        setIdentityModalOpen(false);
        setJoinInviteCode(null);
        setJoinInviteEmail(null);
        setJoinInviteRole("editor");
        setPendingInviteInfo(null);
      }}
      currentUser={resolvedUser}
      joinBannerCode={joinInviteCode}
      inviteTripTitle={
        pendingInviteInfo?.status === "found"
          ? pendingInviteInfo.tripTitle ?? null
          : null
      }
      inviteLookupPending={pendingInviteInfo?.status === "loading"}
      inviteNotFound={pendingInviteInfo?.status === "not_found"}
      inviteOffline={pendingInviteInfo?.status === "offline"}
      onRetryInvite={() => setInviteTry((n) => n + 1)}
      authUser={authUser}
      onSignOut={handleSignOut}
      onJoinViaInvite={handleJoinViaInvite}
      dark={dark}
      onChangeTheme={changeTheme}
      currency={home}
      onChangeCurrency={changeCurrency}
      onUpdateCurrentUser={handleUpdateCurrentUser}
    />
  );

  const memberId = resolvedUser?.id;
  useEffect(() => {
    if (!hydrated || !allowedIn || !memberId) return;
    const mine = (t: Trip) => withFormerRanks(withRanksFromPhone(t, memberId), memberId);
    // Reading the old ranks marks them as moved, so this only runs once. Unchanged, it isn't sent
    const current = tripsRef.current.find((t) => t.id === resolvedTrip?.id);
    const next = current && mine(current);
    if (next && next !== current) mutateActiveTrip((t) => (t === current ? next : mine(t)), false, true);
    // Once for each trip as it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, allowedIn, resolvedTrip?.id, memberId]);

  // Keep pass photos cached in IndexedDB automatically whenever the trip opens online or reconnects
  const passPhotoKey = resolvedTrip
    ? `${resolvedTrip.id}:${allPassPhotos(resolvedTrip).map((p) => p.id).join(",")}`
    : "";
  useEffect(() => {
    if (!hydrated || !allowedIn || !resolvedTrip) return;
    const photos = allPassPhotos(resolvedTrip);
    if (!photos.length) return;
    let cancelled = false;
    const warm = async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      for (const att of photos) {
        if (cancelled) return;
        await keepTripImage(resolvedTrip.id, att.id, att.localDataUrl, att.cloud).catch(() => false);
      }
    };
    void warm();
    const onOnline = () => void warm();
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener("online", onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, allowedIn, passPhotoKey]);

  // Clear older undo steps when passLock changes (preserving a Reset step), and notify if removed by sync
  const lastPassLockRef = useRef<Map<string, string | undefined>>(new Map());
  const localLockActionRef = useRef(false);
  useEffect(() => {
    for (const trip of trips) {
      const prev = lastPassLockRef.current.get(trip.id);
      const curr = trip.passLock?.id;
      if (lastPassLockRef.current.has(trip.id) && prev !== curr) {
        if (prev && !curr && !localLockActionRef.current && trip.id === activeTripId) {
          showToast("Pass lock was turned off");
        }
        setUndoStack((stack) =>
          stack.filter((s) => s.after.id !== trip.id || s.token === undoToken.current && Boolean(s.before.passLock && !s.after.passLock))
        );
      }
      lastPassLockRef.current.set(trip.id, curr);
    }
    localLockActionRef.current = false;
  }, [trips, activeTripId, showToast]);

  // Track which lockIds are cached on this device (also refreshes on cross-tab Lock/Unlock)
  useEffect(() => {
    return subscribePassKeyChanges(() => setPassKeyTick((n) => n + 1));
  }, []);

  const activeLockKey = resolvedTrip
    ? `${resolvedTrip.id}:${tripLockIds(resolvedTrip).join(",")}`
    : "";
  useEffect(() => {
    if (!hydrated || !allowedIn || !resolvedTrip) return;
    let cancelled = false;
    void getCachedPassKeys(tripLockIds(resolvedTrip)).then((keys) => {
      if (cancelled) return;
      setUnlockedLockIds(new Set(keys.keys()));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, allowedIn, activeLockKey, passKeyTick]);

  // Single reconciliation loop: seals offline plain additions, reseals older locks, and strips stray plaintext
  // (never auto-unseals if passLock disappeared!)
  const reconcileKey = resolvedTrip
    ? `${resolvedTrip.id}:${resolvedTrip.passLock?.id ?? "off"}:${(resolvedTrip.details?.savedCodes ?? [])
        .map((c) => `${c.id}:${c.sealed?.lockId ?? "p"}:${c.data ? 1 : 0}`)
        .join(",")}`
    : "";
  useEffect(() => {
    if (!hydrated || !allowedIn || !resolvedTrip || !resolvedUser) return;
    const isEditor =
      resolvedUser.role !== "viewer" ||
      isUserTripOwner(resolvedTrip, resolvedUser, firebaseUidRef.current);
    if (!isEditor) return;
    if (!(resolvedTrip.details?.savedCodes?.length)) return;
    let cancelled = false;
    void (async () => {
      const lockIds = tripLockIds(resolvedTrip);
      const keys = lockIds.length ? await getCachedPassKeys(lockIds) : new Map<string, CryptoKey>();
      if (cancelled) return;
      const patches = await reconcilePasses(resolvedTrip, keys);
      if (cancelled || !patches.length) return;
      const snapshotLockId = resolvedTrip.passLock?.id;
      mutateActiveTrip((t) => {
        if (t.passLock?.id !== snapshotLockId) return t;
        const next = applyPassCryptoPatches(t.details?.savedCodes ?? [], patches);
        if (!next) return t;
        return { ...t, details: { ...t.details, savedCodes: next } };
      }, false);
      void pruneUnusedPassKeys(tripsRef.current);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, allowedIn, reconcileKey, passKeyTick]);

  // Memoized live passes and driver target so PassViewer doesn't re-decrypt on unrelated renders
  const livePasses = useMemo<PassTicket[]>(() => {
    if (!resolvedTrip || !passViewerIds) return [];
    const dayById = new Map(resolvedTrip.days.map((d) => [d.id, d]));
    const itemById = new Map(resolvedTrip.items.map((i) => [i.id, i]));
    const details = resolvedTrip.details ?? { flights: [], links: [], generalNotes: "", checklist: [] };
    const out: PassTicket[] = [];
    for (const entry of passViewerIds.entries) {
      if (entry.kind === "code") {
        const code = (details.savedCodes ?? []).find((c) => c.id === entry.id);
        if (!code) continue;
        const flight = code.flightId ? details.flights.find((f) => f.id === code.flightId) : undefined;
        const stop = code.stopId ? itemById.get(code.stopId) : undefined;
        out.push({
          kind: "code",
          id: code.id,
          label: code.label,
          code,
          flight,
          bookingRef: flight?.bookingRef,
          stop,
          day: stop ? dayById.get(stop.dayId) : undefined,
        });
      } else {
        const booking = (details.bookingScreenshots ?? []).find((a) => a.id === entry.id);
        if (booking) {
          const stop = booking.stopId ? itemById.get(booking.stopId) : undefined;
          out.push({
            kind: "photo",
            id: booking.id,
            label: booking.label,
            attachment: booking,
            stop,
            day: stop ? dayById.get(stop.dayId) : undefined,
          });
          continue;
        }
        for (const f of details.flights) {
          const att = f.attachments?.find((a) => a.id === entry.id);
          if (att) {
            out.push({
              kind: "photo",
              id: att.id,
              label: att.label,
              attachment: att,
              flight: f,
              bookingRef: f.bookingRef,
            });
            break;
          }
        }
      }
    }
    return out;
  }, [resolvedTrip, passViewerIds]);

  const liveDriver = useMemo<DriverCardTarget | null>(() => {
    if (!resolvedTrip || !driverRef) return null;
    if (driverRef.kind === "raw") return driverRef.target;
    const onRemoveFromWallet =
      driverRef.fromWalletStay
        ? () => hideHotelFromWallet(driverRef.fromWalletStay!)
        : undefined;
    if (driverRef.kind === "stop") {
      const stop = resolvedTrip.items.find((i) => i.id === driverRef.id);
      const place = stop?.savedPlaceId
        ? resolvedTrip.savedPlaces.find((p) => p.id === stop.savedPlaceId)
        : undefined;
      const loc =
        (stop && getEffectiveField(stop.location)) ??
        (place && getEffectiveField(place.location)) ??
        driverRef.fallback.location;
      return stop
        ? {
            name: stopName(stop),
            location: loc,
            editTarget: { kind: "stop", id: stop.id },
            onRemoveFromWallet,
          }
        : { ...driverRef.fallback, onRemoveFromWallet };
    }
    const place = resolvedTrip.savedPlaces.find((p) => p.id === driverRef.id);
    const loc = (place && getEffectiveField(place.location)) ?? driverRef.fallback.location;
    return place
      ? { name: place.name, location: loc, editTarget: { kind: "place", id: place.id }, onRemoveFromWallet }
      : { ...driverRef.fallback, onRemoveFromWallet };
  }, [resolvedTrip, driverRef]);

  useEffect(() => {
    setHiddenWalletStays(loadHiddenWalletStays(activeTripId));
  }, [activeTripId]);

  const hiddenWalletStaySet = useMemo(() => new Set(hiddenWalletStays), [hiddenWalletStays]);

  function hideHotelFromWallet(stay: ActiveStay) {
    const key = stayKey(stay);
    setHiddenWalletStays((prev) => {
      if (prev.includes(key)) return prev;
      const next = [...prev, key];
      saveHiddenWalletStays(activeTripId, next);
      return next;
    });
    showToast(`Removed “${stay.title}” from Passes — stays in Plan`);
  }

  function restoreHotelToWallet(stay: ActiveStay) {
    const key = stayKey(stay);
    setHiddenWalletStays((prev) => {
      const next = prev.filter((k) => k !== key);
      saveHiddenWalletStays(activeTripId, next);
      return next;
    });
    showToast(`Showing “${stay.title}” in Passes`);
  }

  // Nothing of anyone's until this phone's own trips are read
  if (!hydrated || (!allowedIn && !authKnown)) {
    return <Opening />;
  }

  if (!allowedIn) {
    return (
      <>
        <SignIn invited={joinInviteCode !== null} onSignedIn={handleSignedIn} />
        <Toast toast={toast && { ...toast, canUndo: false }} onUndo={handleUndo} onDismiss={dismissToast} />
      </>
    );
  }

  if (!resolvedTrip || !resolvedDay || !resolvedUser) {
    return (
      <>
        <Welcome>
          <button
            type="button"
            onClick={() => setNewTripOpen(true)}
            className="primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New trip</span>
          </button>
          <JoinField onJoin={(code) => {
            setJoinInviteCode(code);
            setIdentityModalOpen(true);
          }} />
          <ImportTripButton onFile={(file) => void handleImportTrip(file)} />
          <button
            type="button"
            onClick={() => {
              updateTripsState(sampleTrips());
              setActiveTripId(SEED_TRIPS[0].id);
              setActiveDayId(
                SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id
              );
              setCurrentUserId("u-you");
            }}
            className="min-h-11 text-accent"
          >
            Look around a sample trip
          </button>
          {authUser && (
            <button type="button" onClick={() => void handleSignOut().catch((err: Error) => showToast(err.message))} className="min-h-11 text-sm text-muted">
              Sign out of {authUser.email ?? "Google"}
            </button>
          )}
        </Welcome>

        {identityModal}
        <Sheets.NewTrip
          open={newTripOpen}
          onClose={() => setNewTripOpen(false)}
          onCreateTrip={handleCreateTrip}
          firebaseUid={firebaseUid}
          authEmail={authUser?.email ?? null}
          defaultProfile={
            authUser?.email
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
        <Toast toast={toast && { ...toast, canUndo: false }} onUndo={handleUndo} onDismiss={dismissToast} />
      </>
    );
  }

  const activeTrip = resolvedTrip;
  const activeDay = resolvedDay;
  const currentUser = resolvedUser;
  const edit = {
    activeTrip, activeDay, currentUser, isOwner: isCurrentTripOwner, mutateActiveTrip, setActiveDayId,
    showToast: (message: string, undo?: boolean) => {
      if (visibleTrip.current === activeTrip.id) showToast(message, undo);
    },
  };
  const {
    handleMoveItemTime,
    handleDelayDay,
    handleSaveItemDetail,
    handleSwapBackup,
    handleFindSpot,
    handleFillStay,
    scheduleItem,
    handleDeleteItem,
    handleHideRide,
    handleSaveLocalName,
    handleAddDay,
    handleUpdateDay,
  } = planEdits(edit);
  const {
    handleRank,
    handleTakeRanks,
    handleSavePlace,
    findSaved,
    handleToggleSave,
    handleRemovePlace,
    handleTogglePlaceList,
    handleCreateList,
    handleCreateListsBatch,
    handleUpdateList,
    handleDeleteList,
  } = placeEdits(edit);
  const {
    handleUpdateTrip,
    handleAddFlight,
    handleUpdateFlight,
    handleReadPass,
    handleRemoveFlight,
    handleAddPassCode,
    handleUpdatePassCode,
    handleRemovePassCode,
    handleEnablePassLock,
    handleChangePassLock,
    handleDisablePassLock,
    handleResetPassLock,
    handleUnsealRemainingCodes,
    handleAddLink,
    handleRemoveLink,
    handleUpdateGeneralNotes,
    handleUpdatePreTripChecklist,
  } = detailEdits(edit);
  const {
    handleUpdatePlaceAttachments,
    handleUpdateFlightAttachments,
    handleUpdateBookingScreenshots,
  } = attachmentEdits(edit);
  const {
    handleLogEmailInvite,
    handleChangeRole,
    handleMakeOwner,
    handleRemoveMember,
    handleResetInvite,
  } = memberEdits(edit);

  const draftDay = stayDraft && activeTrip.days.find((d) => d.id === stayDraft.dayId);
  const activeCityForModal =
    activeDay?.city && activeDay.city.toLowerCase() !== "destination"
      ? activeDay.city
      : activeTripCities[0] ?? "Destination";

  const undoStep = latestEdit(undoStack, activeTrip.id, currentUser.id, viewOnly);
  function handleUndo() {
    if (!undoStep) return;
    const { before, after } = undoStep;
    const current = tripsRef.current.find((t) => t.id === activeTrip.id);
    if (!current) return;
    const undone = mutateActiveTrip((t) => undoEdit(t, before, after), false, undoStep.viewersToo);
    if (!undone) return;
    setUndoStack((stack) => stack.filter((step) => step !== undoStep));
    if (undone === current) return showToast("This edit changed again, so Undo skipped it.");
    showToast("Undone");
  }

  /** False when it didn't work and is worth trying again */
  async function handleJoinViaInvite(name: string): Promise<boolean | void> {
    const codeToJoin = joinInviteCode?.trim().toUpperCase();
    const trimmedName = name.trim();
    const resolvedEmail =
      authUser?.email ||
      joinInviteEmail?.trim() ||
      "";

    if (!codeToJoin) {
      showToast("You need an invite link to join");
      return;
    }
    if (!trimmedName) {
      showToast("Enter your name");
      return;
    }
    if (isRoomKey(codeToJoin)) {
      if (pendingInviteInfo?.trip) joinSharedTrip(pendingInviteInfo.trip, trimmedName);
      return;
    }

    const trimmedEmail = resolvedEmail;
    if (trimmedEmail) {
      saveUserProfile({ name: trimmedName, email: trimmedEmail });
    }

    const assignedRole: Exclude<MemberRole, "owner"> =
      joinInviteRole === "viewer" ? "viewer" : "editor";
    const initials = computeInitials(trimmedName, "TR");
    // Someone new has no trip open yet, and can't see this one until they've joined
    const color =
      MEMBER_COLORS[(resolvedTrip?.members.length ?? 1) % MEMBER_COLORS.length];

    if (isFirebaseConfigured()) {
      const uid = firebaseUidRef.current;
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
          summary: "joined the trip",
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
          return false;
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
        summary: "joined the trip",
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

  function joinSharedTrip(found: Trip, name: string) {
    // The same name on another phone is the same person
    const known = found.members.find((m) => m.name.trim().toLowerCase() === name.toLowerCase());
    const id = known?.id ?? `u-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const trip: Trip = known
      ? found
      : {
          ...found,
          members: [
            ...found.members,
            {
              id,
              name,
              initials: computeInitials(name, "TR"),
              color: MEMBER_COLORS[found.members.length % MEMBER_COLORS.length],
              role: "editor",
              email: "",
              joinedAt: new Date().toISOString(),
            },
          ],
          activityLog: [
            createActivityEvent({
              tripId: found.id,
              actorId: id,
              actionType: "member_invited",
              summary: "joined the trip",
            }),
            ...found.activityLog,
          ],
        };
    saveUserProfile({ name, email: loadSavedUserProfile()?.email ?? "" });
    setMemberIds((all) => ({ ...all, [trip.id]: id }));
    // The sample has done its job, unless it's been edited
    updateTripsState([
      trip,
      ...tripsRef.current.filter((t) => t.syncKey || !isUntouchedSample(t)),
    ]);
    setActiveTripId(trip.id);
    setActiveDayId((trip.days.find((d) => minutesIfToday(d) !== null) ?? trip.days[0]).id);
    showTab("plan");
    setJoinInviteCode(null);
    setPendingInviteInfo(null);
    clearJoinUrlParams();
    showToast(`Joined ${trip.title}`);
  }

  function handleEnsureInviteSynced(): string {
    if (!isFirebaseConfigured()) {
      if (activeTrip.syncKey) return activeTrip.syncKey;
      const syncKey = newRoomKey();
      setMemberIds((all) => ({ ...all, [activeTrip.id]: currentUser.id }));
      mutateActiveTrip((t) => ({ ...t, syncKey }), false);
      return syncKey;
    }
    const docMeta = activeTrip as Partial<FirestoreTripDoc>;
    if (
      isFirebaseConfigured() &&
      (activeTrip.id === "trip-japan-26" ||
        activeTrip.id === "trip-japan-2026") &&
      !docMeta.ownerUid
    ) {
      // A new object triggers the sample's first-write identity and invite code.
      const cloned = mutateActiveTrip((t) => ({ ...t }), false);
      return cloned?.inviteCode ?? activeTrip.inviteCode;
    }
    persistTripToCloud(activeTrip);
    return activeTrip.inviteCode;
  }

  function handleSignedIn(
    summary: FirebaseAuthSummary,
    linked: boolean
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

    if (linked && resolvedTrip) {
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
            false,
            true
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

  /** Signing out clears this device, so edits that only exist here are sent first */
  async function handleSignOut() {
    const warned = Date.now() - warnedUnsentRef.current < 60_000;
    if (!(await outbox.sendAll()) && !warned) {
      warnedUnsentRef.current = Date.now();
      throw new Error("Some changes aren’t saved online yet. Connect to the internet first, or sign out again to lose them.");
    }
    warnedUnsentRef.current = 0;
    signedOutSwitchRef.current = true;
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(IDENTITY_STORAGE_KEY);
      localStorage.removeItem(LAST_OPEN_KEY);
      localStorage.removeItem(WEATHER_KEY);
    } catch {
      // ignore
    }
    outbox.clear();
    void clearAllPassKeys();
    setUndoStack([]);
    updateTripsState([]);
    setMemberIds({});
    await signOutUser();
    showToast("Signed out");
  }

  function handleUpdateCurrentUser(newName: string) {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      showToast("Enter your name");
      return;
    }

    const resolvedEmail =
      authUser?.email ||
      currentUser.email ||
      "";

    saveUserProfile({ name: trimmedName, email: resolvedEmail });
    // Firebase doesn't announce a new name, so what was read at sign-in would stay
    setAuthUser((user) => user && { ...user, displayName: trimmedName });
    void updateAuthDisplayName(trimmedName).catch(() => {
      // non-fatal if offline
    });
    if (trimmedName === currentUser.name) return;

    // The same person, whichever trip they open
    const uid = firebaseUidRef.current;
    const before = tripsRef.current;
    const after = before.map((t) => {
      const known = t.id === activeTrip.id ? currentUser.id : memberIdIn(t.id);
      // In a trip with others, never guess who this is
      const id = t.syncKey ? known : resolveMemberForTrip(t, known, uid)?.id;
      if (!t.members.some((m) => m.id === id)) return t;
      return {
        ...t,
        members: t.members.map((m) =>
          m.id === id
            ? {
                ...m,
                name: trimmedName,
                email: resolvedEmail || m.email,
                initials: computeInitials(trimmedName, m.initials || "TR"),
                ...(uid ? { uid } : {}),
              }
            : m
        ),
      };
    });
    updateTripsState(after);
    after.forEach((t, i) => {
      if (t !== before[i]) persistTripToCloud(t, before[i]);
    });
    showToast("Name updated");
  }

  function handleDeleteTripConfirmed(targetTrip: Trip) {
    const member = resolveMemberForTrip(targetTrip, memberIdIn(targetTrip.id), firebaseUid);
    if (!isUserTripOwner(targetTrip, member, firebaseUid)) {
      showToast("Only the trip owner can delete this trip");
      return;
    }

    // Without a connection the database would neither delete it nor say so
    if (firebaseUidRef.current && !navigator.onLine) {
      showToast("Connect to the internet to delete a trip");
      return;
    }

    leaveRoom(targetTrip, targetTrip, true);
    dropTrip(targetTrip);
    if (firebaseUidRef.current) {
      void deleteTripFromFirestore(targetTrip.id, targetTrip.inviteCode).catch(
        (err) => {
          console.error("[Troupe] Failed to delete trip from Firestore:", err);
          if (!tripsRef.current.some((t) => t.id === targetTrip.id)) {
            updateTripsState([targetTrip, ...tripsRef.current]);
          }
          showToast(`Couldn’t delete ${targetTrip.title}. Try again`);
        }
      );
    }
    setConfirmTripAction(null);
    setTripSwitcherOpen(false);
    showToast(`Deleted trip "${targetTrip.title}"`);
  }

  /** Who leaves, and who then owns it. With nobody to take over, the trip is deleted. */
  function leavingFrom(trip: Trip) {
    const member = resolveMemberForTrip(trip, memberIdIn(trip.id), firebaseUid);
    const owner = isUserTripOwner(trip, member, firebaseUid);
    const heir = owner && member ? nextOwner(trip, member.id) : null;
    return { member, heir, last: owner && !heir };
  }

  function handleLeaveTripConfirmed(targetTrip: Trip) {
    const { member, heir, last } = leavingFrom(targetTrip);
    if (last) {
      handleDeleteTripConfirmed(targetTrip);
      return;
    }
    if (!member) return;

    const uid = firebaseUidRef.current;
    const memberUids = (targetTrip as Partial<FirestoreTripDoc>).memberUids;
    if (uid && memberUids && !navigator.onLine) {
      showToast("You're offline. Connect before leaving this trip.");
      return;
    }

    const event = createActivityEvent({
      tripId: targetTrip.id,
      actorId: member.id,
      actionType: "member_left",
      entityTitle: member.name,
      summary: "left the trip",
      detail: heir ? `${heir.name} is the owner now` : undefined,
    });
    const left = withoutMember(heir ? withOwner(targetTrip, heir.id) : targetTrip, member.id);
    const after: Trip = { ...left, activityLog: [event, ...left.activityLog] };
    if (uid && memberUids) {
      const cloud = { ...after, memberUids: memberUids.filter((id) => id !== uid) } as FirestoreTripDoc;
      // Edits not sent yet go along
      const pendingBase = outbox.drop(targetTrip.id);
      void leaveTripInFirestore(pendingBase ?? targetTrip, cloud, uid)
        .then(() => {
          // Leave the room before dropping the trip so useSharedTrips doesn't close it first.
          leaveRoom(targetTrip, after, false);
          dropTrip(targetTrip);
          setConfirmTripAction(null);
          setTripSwitcherOpen(false);
          showToast(heir ? `Left ${targetTrip.title}. ${heir.name} is the owner now` : `Left ${targetTrip.title}`);
        })
        .catch((err) => {
          console.error("[Troupe] Failed to leave trip in Firestore:", err);
          if (!tripsRef.current.some((t) => t.id === targetTrip.id)) {
            updateTripsState([targetTrip, ...tripsRef.current]);
          }
          if (pendingBase !== undefined) {
            outbox.restore(targetTrip, pendingBase);
          }
          showToast(`Couldn’t leave ${targetTrip.title}. Try again`);
        });
      return;
    }

    leaveRoom(targetTrip, after, false);
    dropTrip(targetTrip);
    setConfirmTripAction(null);
    setTripSwitcherOpen(false);
    showToast(heir ? `Left ${targetTrip.title}. ${heir.name} is the owner now` : `Left ${targetTrip.title}`);
  }

  const leaving = confirmTripAction?.kind === "leave" ? leavingFrom(confirmTripAction.trip) : null;
  const selectedItem = selectedItemId
    ? activeTrip.items.find((i) => i.id === selectedItemId) ?? null
    : null;
  if (selectedItem) lastItemRef.current = { tripId: activeTrip.id, item: selectedItem };
  const shownItem = lastItemRef.current?.tripId === activeTrip.id ? lastItemRef.current.item : null;
  const stayBounds = shownItem ? stayDayBounds(activeTrip, shownItem) : undefined;
  const shownItemDay = activeTrip.days.find((d) => d.id === shownItem?.dayId);
  function openRide(start?: number) {
    setRideDraft({ dayId: activeDay.id, start: start ?? nextStart(activeTrip, activeDay, minutesIfToday(activeDay)) });
  }
  /** Dropped into the day: the stops around it say where it goes from and to */
  function dropRide({ dayId, start, exact, suggestion }: { dayId: string; start?: number; exact?: boolean; suggestion?: RideSuggestion }) {
    const day = activeTrip.days.find((d) => d.id === dayId);
    if (!day) return;
    if (day.locked) return showToast(dayLockedMessage(day));
    const at = start ?? nextStart(activeTrip, day, minutesIfToday(day));
    const planned = withFlightStops(activeTrip);
    // Dropped where there's a good way from one stop to the next, it starts as that ride, even one that was hidden
    const before = getSortedDayTimedItems(planned, dayId).filter((s) => s.startMinutes < at).at(-1);
    const found = suggestion ?? (before && suggestRides(planned, day, networksOf(planned, day), true).get(before.id));
    setRideDraft({ dayId, start: at, exact, ...(found ? { from: found.from, to: found.to, mode: found.mode, suggestion: found } : rideEnds(planned, dayId, at)) });
  }
  /** The sheet stays open for the ride after the one just saved */
  function nextRide(saved: ItineraryItem) {
    const { id, dayId, startMinutes, durationMinutes } = saved;
    const previous: RideDraft = { dayId, start: startMinutes, item: saved, previous: rideDraft?.previous };
    const waiting = rideDraft?.next;
    if (waiting?.item) return setRideDraft({ ...waiting, previous });
    const end = startMinutes + durationMinutes;
    const from = saved.ride?.to;
    const { to } = rideEnds(withFlightStops(activeTrip), dayId, end);
    // Follows a change to the ride before it, but never moves a time that was typed
    const timed = waiting?.edits?.depart ?? waiting?.edits?.arrive;
    setRideDraft({
      dayId, start: waiting && timed ? waiting.start : nextRideStart(end), after: id,
      from, to: to === from ? undefined : to, edits: waiting?.edits, previous,
    });
  }
  function previousRide(edits: RideEdits) {
    if (rideDraft?.previous) setRideDraft({ ...rideDraft.previous, next: { ...rideDraft, previous: undefined, edits } });
  }
  function openStop(item: ItineraryItem) {
    if (item.ride) setRideDraft({ dayId: item.dayId, start: item.startMinutes, item });
    else setSelectedItemId(item.id);
  }
  const openAddPlace = (
    mode: "places" | "klook" | "custom" = "places",
    defaultListId: string | null = null,
    startMinutes?: number
  ) => {
    setStayDraft(null);
    setAddPlaceStart(startMinutes);
    setAddPlaceMode(mode);
    setAddPlaceDefaultListId(defaultListId);
    setAddPlaceOpen(true);
  };
  /** A hotel confirmation was uploaded: its pictures go with the stay, which is offered if missing */
  const offerStay = (stay: StayBooking, photoIds: string[]) => {
    const plan = placeStay(activeTrip, stay);
    if (plan.kind === "outside") {
      showToast(`Saved. ${formatDayShortDate(stay.checkIn)} isn’t a night of this trip, so it’s not in the plan`);
    } else if (plan.kind === "there") {
      handleFillStay(plan.itemId, stay, photoIds);
    } else {
      openAddPlace("custom");
      setStayDraft({ ...stay, dayId: plan.dayId, nights: plan.nights, city: plan.city, photoIds });
    }
  };
  const openExport = async () => {
    if (!ExportSheet) {
      try {
        const sheet = await loadExport();
        setExportSheet(() => sheet);
      } catch {
        return showToast("Couldn’t open this. Check your connection");
      }
    }
    setExportInitialTab("images");
    setExportModalOpen(true);
  };
  const on = steady(handlersRef, {
    addDay: handleAddDay,
    dayLocked: (dayId: string) => {
      const day = activeTrip.days.find((d) => d.id === dayId);
      if (day) showToast(dayLockedMessage(day));
    },
    addFlight: handleAddFlight,
    addLink: handleAddLink,
    addPlace: openAddPlace,
    addStop: (start?: number) => openAddPlace("places", null, start),
    addTransit: (at?: Parameters<typeof dropRide>[0]) => (at ? dropRide(at) : openRide()),
    changeCurrency,
    changeFlight: handleUpdateFlight,
    changeRole: handleChangeRole,
    closeFlight: () => setOpenedFlightId(null),
    createList: handleCreateList,
    createListsBatch: handleCreateListsBatch,
    delayDay: handleDelayDay,
    deleteList: handleDeleteList,
    ensureInviteSynced: handleEnsureInviteSynced,
    explore: () => showTab("explore"),
    findSpot: handleFindSpot,
    leave: () => setConfirmTripAction({ kind: "leave", trip: activeTrip }),
    logEmailInvite: handleLogEmailInvite,
    makeOwner: handleMakeOwner,
    moveItem: handleMoveItemTime,
    openDayPasses: (line: DayPassLine) => {
      if (line.single) {
        setPassViewerIds({ entries: [{ kind: line.single.kind, id: line.single.id }], index: 0 });
      } else if (line.hotelOnly?.location) {
        setDriverRef({
          kind: "stop",
          id: line.hotelOnly.item.id,
          fallback: {
            name: line.hotelOnly.title,
            location: line.hotelOnly.location,
            editTarget: { kind: "stop", id: line.hotelOnly.item.id },
          },
        });
      } else {
        showTab("passes");
      }
    },
    openPassesTab: () => showTab("passes"),
    openPassLock: () => setPassLockOpen(true),
    openPassViewer: (passes: PassTicket[], index: number) =>
      setPassViewerIds({ entries: passes.map((p) => ({ kind: p.kind, id: p.id })), index }),
    openDriverTarget: (target: DriverCardTarget) => {
      if (target.editTarget) {
        setDriverRef({ kind: target.editTarget.kind, id: target.editTarget.id, fallback: target });
      } else {
        setDriverRef({ kind: "raw", target });
      }
    },
    openAddTicket: (stopId?: string, start?: "camera" | File) => {
      setAddTicketStart(start);
      setAddTicketStopId(stopId ?? null);
    },
    openStop,
    rank: handleRank,
    takeRanks: handleTakeRanks,
    refreshRates: () => void fetchRates(),
    removeFlight: handleRemoveFlight,
    removeItem: handleDeleteItem,
    removeLink: handleRemoveLink,
    removeMember: handleRemoveMember,
    removePlace: handleRemovePlace,
    resetInvite: handleResetInvite,
    resizeItem: (item: ItineraryItem, durationMinutes: number) =>
      handleSaveItemDetail(
        {
          ...item,
          durationMinutes,
          updatedBy: currentUser.id,
          updatedAt: new Date().toISOString(),
        },
        `Changed ${item.title} to ${formatDuration(durationMinutes)}`
      ),
    saveFlight: (flight: FlightDetail) => handleUpdateFlight(flight),
    readPass: handleReadPass,
    savePlace: handleSavePlace,
    stayBooked: offerStay,
    searchPlaces: () => openAddPlace(),
    swapBackup: handleSwapBackup,
    switchTrip: () => setTripSwitcherOpen(true),
    toggleSave: handleToggleSave,
    undo: handleUndo,
    updateBookingScreenshots: handleUpdateBookingScreenshots,
    updateChecklist: handleUpdatePreTripChecklist,
    updateDay: handleUpdateDay,
    updateFlightAttachments: handleUpdateFlightAttachments,
    updateGeneralNotes: handleUpdateGeneralNotes,
    updateList: handleUpdateList,
    watchReel: (id: string | null) => { reelId.current = id; },
  });

  return (
    <TripMedia key={activeTrip.id} id={activeTrip.id} title={activeTrip.title}
      cities={discoveryCities}>
    <CanEdit.Provider value={!viewOnly}>
    <div className={`app view-${activeTab === "reels" && reelsView === "photos" ? "photos" : activeTab}`}>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <Navigation
        tab={tapped ?? activeTab}
        centerSlot={centerSlot}
        tripId={activeTrip.id}
        savedCount={activeTrip.savedPlaces.length}
        onChange={showTab}
        onSwapCenter={swapCenterSlot}
      />
      <CoverCountry.Provider value={scene}>
      <main id="content" tabIndex={-1} style={{ "--way": turned.way } as React.CSSProperties}>
        {activeTab === "plan" && (
          <PlanTab
            key={activeTrip.id}
            trip={activeTrip}
            tripCities={discoveryCities}
            activeDay={activeDay}
            view={planView}
            currentUserId={currentUser.id}
            tools={accountButton}
            onChangeView={setPlanView}
            onSwitchTrip={on.switchTrip}
            onSelectDay={setActiveDayId}
            onAddDay={on.addDay}
            onUpdateDay={on.updateDay}
            onDayLocked={on.dayLocked}
            onAddTransit={on.addTransit}
            onFindSpot={on.findSpot}
            onSelectItem={on.openStop}
            onAddPlaceToDay={on.savePlace}
            onMoveItem={on.moveItem}
            onRemoveItem={on.removeItem}
            onResizeItem={on.resizeItem}
            onDelayDay={on.delayDay}
            onSwapBackup={on.swapBackup}
            onOpenPlace={setOpenedPlace}
            onOpenAddPlace={on.addStop}
            onOpenFlight={setOpenedFlightId}
            onChangeFlight={on.changeFlight}
            onRemoveFlight={on.removeFlight}
            onOpenDayPasses={on.openDayPasses}
          />
        )}

        {/* Explore stays loaded, so its results and scroll survive a switch */}
        {(activeTab === "explore" || visited.has("explore")) && (
          <RetainedTab key={activeTrip.id + "-explore"} hidden={activeTab !== "explore"}>
            <ExploreTab
              key={activeTrip.id}
              trip={activeTrip}
              tripCities={discoveryCities}
              dayCity={activeDay.city}
              currentUserId={currentUser.id}
              rates={rates}
              tools={accountButton}
              onOpenPlace={setOpenedPlace}
              onToggleSave={on.toggleSave}
              onRank={on.rank}
              onTakeRanks={on.takeRanks}
              onSearch={on.searchPlaces}
            />
          </RetainedTab>
        )}

        {activeTab === "reels" && (
          <ReelsPage
            key={activeTrip.id}
            trip={activeTrip}
            tripCities={discoveryCities}
            stops={activeTripCities}
            view={reelsView}
            onView={setReelsView}
            onShowTab={showTab}
            currentUserId={currentUser.id}
            firebaseUid={firebaseUid}
            startId={reelId.current}
            onWatch={on.watchReel}
            onOpenPlace={setOpenedPlace}
            onToggleSave={on.toggleSave}
            onAddLink={on.addLink}
            onRemoveLink={on.removeLink}
          />
        )}

        {activeTab === "passes" && (
          <PassesTab
            key={activeTrip.id}
            trip={activeTrip}
            tools={accountButton}
            unlockedLockIds={unlockedLockIds}
            showKeepButton={centerSlot === "reels" && !centerSwapped}
            onKeepInBar={() => swapCenterSlot("passes")}
            onOpenPasses={on.openPassViewer}
            onOpenHotelDriver={(stay) => {
              if (!stay.location) return;
              setDriverRef({
                kind: "stop",
                id: stay.item.id,
                fromWalletStay: stay,
                fallback: {
                  name: stay.title,
                  location: stay.location,
                  editTarget: { kind: "stop", id: stay.item.id },
                },
              });
            }}
            onOpenAddTicket={on.openAddTicket}
            onOpenPassLock={on.openPassLock}
            hiddenStayIds={hiddenWalletStaySet}
            onHideHotel={hideHotelFromWallet}
            onRestoreHotel={restoreHotelToWallet}
            onRemoveCode={handleRemovePassCode}
            onRemovePhoto={(photoId) =>
              handleUpdateBookingScreenshots({ kind: "remove", id: photoId })
            }
            onRemoveFlightPhoto={(flightId, photoId) =>
              handleUpdateFlightAttachments(flightId, { kind: "remove", id: photoId })
            }
          />
        )}

        {(activeTab === "saved" || visited.has("saved")) && (
          <RetainedTab key={activeTrip.id + "-saved"} hidden={activeTab !== "saved"}>
          <SavedTab
            trip={activeTrip}
            rates={rates}
            tools={accountButton}
            onOpenAddPlace={on.addPlace}
            onOpenPlace={setOpenedPlace}
            onExplore={on.explore}
            currentUserId={currentUser.id}
            onRank={on.rank}
            onRemovePlace={on.removePlace}
            onCreateList={on.createList}
            onCreateListsBatch={on.createListsBatch}
            onUpdateList={on.updateList}
            onDeleteList={on.deleteList}
          />
          </RetainedTab>
        )}

        {(activeTab === "trip" || visited.has("trip")) && (
          <RetainedTab key={activeTrip.id + "-trip"} hidden={activeTab !== "trip"}>
            <TripTab
              trip={activeTrip}
              section={tripSection}
              onChangeSection={setTripSection}
              tripSwitcherOpen={tripSwitcherOpen}
              onSwitchTrip={() => setTripSwitcherOpen(true)}
              onOpenExport={() => void openExport()}
              tools={accountButton}
              firebaseUid={firebaseUid}
              currentUserId={currentUser.id}
              isOwner={isCurrentTripOwner}
              rates={rates}
              refreshingRates={refreshingRates}
              canUndo={Boolean(undoStep)}
              online={shared?.online}
              onRefreshRates={on.refreshRates}
              onChangeCurrency={on.changeCurrency}
              onSelectItem={on.openStop}
              onOpenFlight={setOpenedFlightId}
              onAddFlight={on.addFlight}
              onUpdateFlight={on.saveFlight}
              onReadPass={on.readPass}
              onRemoveFlight={on.removeFlight}
              onUpdateFlightAttachments={on.updateFlightAttachments}
              onUpdateBookingScreenshots={on.updateBookingScreenshots}
              onStayBooked={on.stayBooked}
              onUpdateGeneralNotes={on.updateGeneralNotes}
              onUpdateChecklist={on.updateChecklist}
              onLogEmailInvite={on.logEmailInvite}
              onUndo={on.undo}
              onBeforeCopyInvite={on.ensureInviteSynced}
              onChangeRole={on.changeRole}
              onMakeOwner={on.makeOwner}
              onRemoveMember={on.removeMember}
              onResetInvite={on.resetInvite}
              onLeave={
                !isCurrentTripOwner || activeTrip.members.length > 1
                  ? on.leave
                  : undefined
              }
              onOpenPasses={on.openPassesTab}
            />
          </RetainedTab>
        )}
      </main>
      </CoverCountry.Provider>

      <Toast
        toast={toast && (!toast.undo || toast.undo === undoStep?.token)
          ? { message: toast.message, canUndo: Boolean(toast.undo) } : null}
        onUndo={on.undo}
        onDismiss={dismissToast}
      />

      {/* MODALS (Native <dialog> bottom sheets) */}
      {rideDraft && (
        <TransitSheet
          trip={activeTrip}
          draft={rideDraft}
          userId={currentUser.id}
          onClose={() => setRideDraft(null)}
          onNext={nextRide}
          onBack={previousRide}
          onRemove={handleDeleteItem}
          onHide={handleHideRide}
          onSave={(item, moved) => {
            if (rideDraft.item) {
              const change = Boolean(item.locked) === Boolean(rideDraft.item.locked) ? "Updated" : item.locked ? "Locked" : "Unlocked";
              handleSaveItemDetail(item, `${change} ${item.title}`, undefined, false, undefined, undefined, moved);
            } else scheduleItem(item, true, moved);
            if (activeTab === "plan") setActiveDayId(item.dayId);
          }}
        />
      )}
      <Sheets.AddPlace
        open={addPlaceOpen}
        onAddTransit={activeTab === "plan" ? () => {
          setAddPlaceOpen(false);
          openRide(addPlaceStart);
        } : undefined}
        onClose={() => setAddPlaceOpen(false)}
        activeCity={stayDraft?.city ?? activeCityForModal}
        tripCities={discoveryCities}
        // Opened from a day, it adds to that day without asking which
        days={draftDay ? [draftDay] : activeTab === "plan" ? [activeDay] : activeTrip.days}
        draft={stayDraft}
        tripDays={activeTrip.days}
        checkInStart={draftDay ? usualCheckIn(activeTrip, draftDay) : addPlaceStart ?? (activeTab === "plan" ? usualCheckIn(activeTrip, activeDay) : CHECK_IN)}
        activeDayId={(draftDay || activeDay).id}
        activeDayLabel={[
          formatDayShortDate((draftDay || activeDay).date),
          addPlaceStart !== undefined && formatMinutesToTime(addPlaceStart),
        ]
          .filter(Boolean)
          .join(", ")}
        atTime={activeTab === "plan" && addPlaceStart !== undefined}
        savedPlaces={activeTrip.savedPlaces}
        currentUserId={currentUser.id}
        rates={rates}
        placeLists={activeTrip.placeLists ?? []}
        defaultListId={addPlaceDefaultListId}
        initialMode={addPlaceMode}
        onSavePlace={(place, dayId, nights, checkOutStart, checkInStart) => {
          const stopId = handleSavePlace(place, dayId, checkInStart ?? addPlaceStart, nights, checkOutStart);
          if (stopId && stayDraft) handleFillStay(stopId, stayDraft, stayDraft.photoIds);
        }}
      />

      <Sheets.Item
        open={Boolean(selectedItemId && shownItem?.id === selectedItemId)}
        removed={Boolean(selectedItemId && !selectedItem)}
        earliestDay={stayBounds?.first}
        latestDay={stayBounds?.last}
        tripId={activeTrip.id}
        firebaseUid={firebaseUid}
        item={shownItem}
        placeName={activeTrip.savedPlaces.find((p) => p.id === shownItem?.savedPlaceId)?.name}
        issues={
          shownItem && shownItemDay
            ? getItemIssues(activeTrip, shownItemDay, shownItem)
            : []
        }
        guideInSeason={inGuideSeason(activeTrip)}
        onWatchReel={(code) => openReels(`https://www.instagram.com/p/${code}/`)}
        days={activeTrip.days}
        savedPlaces={activeTrip.savedPlaces}
        members={activeTrip.members}
        currentUserId={currentUser.id}
        rates={rates}
        onClose={() => setSelectedItemId(null)}
        nights={shownItem ? nightsOf(activeTrip, shownItem) : 0}
        checkOutStart={shownItem ? checkOutOf(activeTrip, shownItem)?.startMinutes : undefined}
        onSave={handleSaveItemDetail}
        onCopy={item => scheduleItem(item, false)}
        onDelete={handleDeleteItem}
        onShowDriver={on.openDriverTarget}
        onAddTicket={(stopId) => {
          setSelectedItemId(null);
          setAddTicketStopId(stopId);
        }}
      />

      <Sheets.Flight
        open={openedFlightId !== null}
        flightId={openedFlightId}
        trip={activeTrip}
        firebaseUid={firebaseUid}
        currentUserId={currentUser.id}
        onClose={on.closeFlight}
        onSave={on.saveFlight}
        onReadPass={on.readPass}
        onRemove={on.removeFlight}
        onUpdateAttachments={on.updateFlightAttachments}
      />

      <Sheets.Place
        trip={activeTrip}
        place={openedPlace && (findSaved(openedPlace) ?? openedPlace)}
        saved={Boolean(openedPlace && findSaved(openedPlace))}
        day={activeTab === "plan" ? activeDay : null}
        firebaseUid={firebaseUid}
        currentUserId={currentUser.id}
        rates={rates}
        onClose={() => setOpenedPlace(null)}
        onToggleSave={handleToggleSave}
        onAddToDay={handleSavePlace}
        onRemoveStop={(id) => {
          const stop = activeTrip.items.find((i) => i.id === id);
          if (stop) handleDeleteItem(stop);
        }}
        onOpenStop={setSelectedItemId}
        onToggleList={handleTogglePlaceList}
        onUpdateAttachments={handleUpdatePlaceAttachments}
        onWatchReel={(code) => openReels(`https://www.instagram.com/p/${code}/`)}
        onShowDriver={on.openDriverTarget}
      />

      <PassViewer
        open={Boolean(passViewerIds && livePasses.length > 0)}
        trip={activeTrip}
        passes={livePasses}
        initialIndex={passViewerIds?.index ?? 0}
        onClose={() => setPassViewerIds(null)}
        onOpenStop={(id) => {
          setPassViewerIds(null);
          setSelectedItemId(id);
        }}
        onOpenFlight={(id) => {
          setPassViewerIds(null);
          setOpenedFlightId(id);
        }}
        onUnlocked={(_key, persisted) => {
          setPassKeyTick((n) => n + 1);
          showToast(persisted ? "Passes unlocked" : "Unlocked until you close Troupe");
        }}
        onUpdateCode={handleUpdatePassCode}
        onRemoveCode={(codeId) => {
          handleRemovePassCode(codeId);
          setPassViewerIds((prev) => {
            if (!prev) return null;
            const entries = prev.entries.filter((e) => !(e.kind === "code" && e.id === codeId));
            return entries.length ? { entries, index: Math.min(prev.index, entries.length - 1) } : null;
          });
        }}
        onUpdatePhoto={(photoId, label, stopId) => {
          handleUpdateBookingScreenshots({ kind: "update", id: photoId, label, stopId });
        }}
        onRemovePhoto={(photoId) => {
          handleUpdateBookingScreenshots({ kind: "remove", id: photoId });
          setPassViewerIds((prev) => {
            if (!prev) return null;
            const entries = prev.entries.filter((e) => !(e.kind === "photo" && e.id === photoId));
            return entries.length ? { entries, index: Math.min(prev.index, entries.length - 1) } : null;
          });
        }}
        onUpdateFlightPhoto={(flightId, photoId, label) => {
          handleUpdateFlightAttachments(flightId, { kind: "rename", id: photoId, label });
        }}
        onRemoveFlightPhoto={(flightId, photoId) => {
          handleUpdateFlightAttachments(flightId, { kind: "remove", id: photoId });
          setPassViewerIds((prev) => {
            if (!prev) return null;
            const entries = prev.entries.filter((e) => !(e.kind === "photo" && e.id === photoId));
            return entries.length ? { entries, index: Math.min(prev.index, entries.length - 1) } : null;
          });
        }}
      />

      <DriverCard
        target={liveDriver}
        onClose={() => setDriverRef(null)}
        onSaveLocal={handleSaveLocalName}
      />

      <AddTicketSheet
        open={addTicketStopId !== undefined}
        trip={activeTrip}
        firebaseUid={firebaseUid}
        currentUserId={currentUser.id}
        initialStopId={addTicketStopId ?? undefined}
        start={addTicketStart}
        onClose={() => setAddTicketStopId(undefined)}
        onUnlocked={(_key, persisted) => {
          setPassKeyTick((n) => n + 1);
          showToast(persisted ? "Passes unlocked" : "Unlocked until you close Troupe");
        }}
        onSaveCode={handleAddPassCode}
        onSavePhoto={(photo) =>
          handleUpdateBookingScreenshots({ kind: "add", photos: [photo], limit: 40 })
        }
        onSaveFlightPhoto={(flightId, photo) =>
          handleUpdateFlightAttachments(flightId, { kind: "add", photos: [photo], limit: 40 })
        }
        onOpenExisting={(existing) => {
          setPassViewerIds({ entries: [{ kind: "code", id: existing.id }], index: 0 });
        }}
      />

      <PassLockSheet
        open={passLockOpen}
        trip={activeTrip}
        unlocked={Boolean(activeTrip.passLock && unlockedLockIds.has(activeTrip.passLock.id))}
        unlockedLockIds={unlockedLockIds}
        onClose={() => setPassLockOpen(false)}
        onEnableLock={(nextLock, sealed, expected) => {
          localLockActionRef.current = true;
          const ok = handleEnablePassLock(nextLock, sealed, expected);
          if (ok) {
            setUndoStack((stack) => stack.filter((s) => s.after.id !== activeTrip.id));
            setPassKeyTick((n) => n + 1);
          } else {
            localLockActionRef.current = false;
          }
          return ok;
        }}
        onChangeLock={(oldLockId, nextLock, resealed, expected) => {
          localLockActionRef.current = true;
          const ok = handleChangePassLock(oldLockId, nextLock, resealed, expected);
          if (ok) {
            setUndoStack((stack) => stack.filter((s) => s.after.id !== activeTrip.id));
            setPassKeyTick((n) => n + 1);
            void pruneUnusedPassKeys(tripsRef.current);
          } else {
            localLockActionRef.current = false;
          }
          return ok;
        }}
        onDisableLock={(oldLockId, unsealed, expected) => {
          localLockActionRef.current = true;
          const ok = handleDisablePassLock(oldLockId, unsealed, expected);
          if (ok) {
            setUndoStack((stack) => stack.filter((s) => s.after.id !== activeTrip.id));
            setPassKeyTick((n) => n + 1);
            void pruneUnusedPassKeys(tripsRef.current);
          } else {
            localLockActionRef.current = false;
          }
          return ok;
        }}
        onUnsealRemaining={handleUnsealRemainingCodes}
        onResetLock={(lostLockId) => {
          localLockActionRef.current = true;
          handleResetPassLock(lostLockId);
          setPassKeyTick((n) => n + 1);
          void pruneUnusedPassKeys(tripsRef.current);
        }}
        onLockHere={() => {
          const ids = tripLockIds(activeTrip);
          if (!ids.length) return;
          void forgetPassKeys(ids).then((cleared) => {
            showToast(cleared ? "Locked on this phone" : "Couldn’t lock this phone. Try again.");
          });
        }}
        onUnlocked={(_key, persisted) => {
          setPassKeyTick((n) => n + 1);
          showToast(persisted ? "Passes unlocked" : "Unlocked until you close Troupe");
        }}
      />

      <Sheets.NewTrip
        open={newTripOpen}
        onClose={() => setNewTripOpen(false)}
        onCreateTrip={handleCreateTrip}
        firebaseUid={firebaseUid}
        authEmail={authUser?.email ?? null}
        defaultProfile={
          authUser?.email
            ? {
                name:
                  authUser.displayName ||
                  currentUser?.name ||
                  loadSavedUserProfile()?.name ||
                  "",
                email: authUser.email,
              }
            : currentUser && !SEED_TRIPS.some((t) => t.id === activeTrip.id)
              ? { name: currentUser.name, email: currentUser.email }
              : loadSavedUserProfile()
        }
      />

      {/* EXPORT PNG / PDF / CALENDAR / FILE MODAL */}
      {ExportSheet && (
        <ExportSheet
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          trip={activeTrip}
          rates={rates}
          initialTab={exportInitialTab}
          onExportDone={(msg) => showToast(msg)}
        />
      )}

      <Sheets.EditTrip
        trip={editingTrip ? activeTrip : null}
        onClose={() => setEditingTrip(false)}
        onSave={handleUpdateTrip}
      />

      <TripSwitcher
        open={tripSwitcherOpen}
        onClose={() => setTripSwitcherOpen(false)}
        trips={trips}
        activeTripId={activeTrip.id}
        isOwner={(t) => isUserTripOwner(t, resolveMemberForTrip(t, memberIdIn(t.id), firebaseUid), firebaseUid)}
        onOpenTrip={setActiveTripId}
        onEdit={() => setEditingTrip(true)}
        onNew={() => setNewTripOpen(true)}
        onJoin={(code) => {
          setJoinInviteCode(code);
          setIdentityModalOpen(true);
        }}
        onImport={(file) => void handleImportTrip(file)}
        onConfirm={setConfirmTripAction}
      />
      <ConfirmTrip
        action={confirmTripAction}
        leaving={leaving}
        onClose={() => setConfirmTripAction(null)}
        onDelete={handleDeleteTripConfirmed}
        onLeave={handleLeaveTripConfirmed}
      />

      {identityModal}
    </div>
    </CanEdit.Provider>
    </TripMedia>
  );
}
