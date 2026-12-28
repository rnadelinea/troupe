"use client";

import { memo, useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { TransitSheet, type RideDraft, type RideEdits } from "@/components/plan/TransitSheet";
import { Download } from "@/components/icons";
import { ActivityTab } from "@/components/ActivityTab";
import { AddPlaceModal } from "@/components/AddPlaceModal";
import { EditTripSheet } from "@/components/EditTripSheet";
import { CoverCountry } from "@/components/CoverFlag";
import { DetailsTab } from "@/components/DetailsTab";
import { useDiscoveryCities } from "@/lib/use-catalog";
import { ExploreTab } from "@/components/ExploreTab";
import type { ExportShareModal } from "@/components/ExportShareModal";
import { IdentityModal } from "@/components/IdentityModal";
import { ItemDetailModal } from "@/components/ItemDetailModal";
import { Opening } from "@/components/Opening";
import { SignIn } from "@/components/SignIn";
import { Welcome } from "@/components/Welcome";
import { NewTripModal } from "@/components/NewTripModal";
import { OverviewTab } from "@/components/OverviewTab";
import { PlaceSheet } from "@/components/PlaceSheet";
import { PlanTab } from "@/components/PlanTab";
import { withFormerRanks, withRanksFromPhone } from "@/lib/place-tiers";
import { CHECK_IN, checkOutOf, nextStart, nightsOf, stayDayBounds, usualCheckIn, withFlightStops, withTimedStays } from "@/lib/bookings";
import { FlightSheet } from "@/components/Flights";
import type { PlanView } from "@/components/plan/ViewMenu";
import { TripMedia, TripDownloadRow } from "./TripMedia";
import { useReelsView } from "@/components/ReelsSwitch";
import { turnPage } from "@/lib/motion";
import { SavedTab } from "@/components/SavedTab";
import {
  AccountButton,
  FilterBar,
  IconButton,
  isMainTab,
  placeOfTab,
  Navigation,
  SectionHeader,
  type MainTab,
  type SyncStatus,
} from "@/components/Shell";
import { Toast } from "@/components/Toast";
import { SEED_TRIPS, isUntouchedSample, sampleTrips } from "@/data/seed";
import { fetchExchangeRatesClient } from "@/lib/client-services";
import { guessCurrency, INITIAL_EXCHANGE_RATES, saveCurrency, savedCurrency } from "@/lib/currency";
import {
  isFirebaseConfigured,
  signOutUser,
  subscribeGoogleUser,
  toAuthSummary,
  updateAuthDisplayName,
  type FirebaseAuthSummary,
} from "@/lib/firebase";
import { Outbox, unsentOnDevice, withUnanswered } from "@/lib/cloud-outbox";
import {
  deleteTripFromFirestore,
  leaveTripInFirestore,
  lookupInviteCode,
  resolveAndJoinTripByInviteCode,
  createTripInFirestore,
  saveTripEdits,
  subscribeUserTrips,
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
import { tripRoute } from "@/lib/trip-route";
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
import { steady } from "@/lib/steady";
import { lockedDayTouched } from "@/lib/stops";
import { undoEdit } from "@/lib/sync/cells";
import { canShare, isRoomKey, lookUpRoom, newRoomKey } from "@/lib/sync/room";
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

const STORAGE_KEY = "troupe_trips_v1";
const IDENTITY_STORAGE_KEY = "troupe_identity_v1";
/** Trips that couldn't be read, kept so they can be recovered */
const UNREAD_KEY = "troupe_trips_unread_v1";
const LAST_OPEN_KEY = "troupe_last_open_v1";
const MEMBER_COLORS = [
  "#0f766e",
  "#7c3aed",
  "#ea580c",
  "#2563eb",
  "#db2777",
  "#059669",
];

type TripSection = "details" | "budget" | "group";
const TRIP_SECTIONS: Array<{ id: TripSection; label: string }> = [
  { id: "details", label: "Details" },
  { id: "budget", label: "Budget" },
  { id: "group", label: "Group" },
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

const serializedTrips = new WeakMap<Trip, string>();
function serializeTrip(trip: Trip) {
  let json = serializedTrips.get(trip);
  if (json === undefined) {
    json = JSON.stringify(trip);
    serializedTrips.set(trip, json);
  }
  return json;
}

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

function tabFromUrl(): MainTab {
  const hash = window.location.hash.slice(1);
  return isMainTab(hash) ? hash : "plan";
}

function clearJoinUrlParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("join");
  url.searchParams.delete("email");
  url.searchParams.delete("role");
  window.history.replaceState({}, "", url.toString());
}

const dayLockedMessage = (day: Trip["days"][number]) => `${formatDayShortDate(day.date)} is locked. Unlock it in Day view`;

export function TroupeApp() {
  const [trips, setTrips] = useState<Trip[]>(SEED_TRIPS);
  const [hydrated, setHydrated] = useState(false);
  const [activeTripId, setActiveTripId] = useState<string>(SEED_TRIPS[0].id);
  const [activeDayId, setActiveDayId] = useState<string>(
    SEED_TRIPS[0].days[1]?.id ?? SEED_TRIPS[0].days[0].id
  );
  const [activeTab, setActiveTab] = useState<MainTab>("plan");
  /** The tab just tapped. The bar goes there at once, and the page follows */
  const [tapped, setTapped] = useState<MainTab | null>(null);
  /** The side the page comes in from. On the page itself, since the whole app would have to follow a change on the root */
  const [turned, setTurned] = useState({ tab: activeTab, way: 0 });
  if (turned.tab !== activeTab) {
    setTurned({ tab: activeTab, way: Math.sign(placeOfTab(activeTab) - placeOfTab(turned.tab)) });
  }
  const [visited, setVisited] = useState<Set<MainTab>>(new Set(["plan"]));
  const scrollRef = useRef<Partial<Record<MainTab, number>>>({});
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

  // Firebase Firestore live real-time sync state
  const tripsRef = useRef<Trip[]>(trips);
  const firebaseUidRef = useRef<string | null>(null);
  const prevAuthUidRef = useRef<string | null>(null);
  const signedOutSwitchRef = useRef<boolean>(false);
  const pendingJoinedRef = useRef<{ tripId: string; memberId?: string } | null>(
    null
  );
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<FirebaseAuthSummary | null>(null);
  /** Whether Firebase has said yet if someone is signed in */
  const [authKnown, setAuthKnown] = useState(false);
  // Builds without Firebase have no accounts
  const allowedIn = !isFirebaseConfigured() || authUser !== null;
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => (isFirebaseConfigured() ? "connecting" : "local"));
  const [pendingInviteInfo, setPendingInviteInfo] = useState<{
    code: string;
    status: "loading" | "found" | "not_found" | "offline";
    tripId?: string;
    tripTitle?: string;
    trip?: Trip;
  } | null>(null);
  const [inviteTry, setInviteTry] = useState(0);

  const updateTripsState = useCallback((next: Trip[]) => {
    tripsRef.current = next;
    setTrips(next);
  }, []);

  const outbox = useState(() => new Outbox({
    store: unsentOnDevice,
    current: (id) => tripsRef.current.find((t) => t.id === id),
    send: (base, mine, uid) => (base ? saveTripEdits(base, mine, uid) : createTripInFirestore(mine, uid)),
    onSent: (id, added) => {
      // Who owns a new trip, so the next edit is known to be to one the database has
      if (added) updateTripsState(tripsRef.current.map((t) => (t.id === id ? { ...t, ...added } : t)));
      setSyncStatus("live");
    },
    onFailed: (err, refused) => {
      if (!refused) return setSyncStatus("offline");
      console.error("[Troupe] Failed to save trip to Firestore:", err);
      setSyncStatus("error");
      setToast({ message: "Couldn’t sync. Saved on this device" });
    },
  }))[0];

  /** Told once that signing out would lose unsent edits */
  const warnedUnsentRef = useRef(0);

  // Modals
  const [addPlaceOpen, setAddPlaceOpen] = useState(false);
  /** The time tapped in the schedule */
  const [rideDraft, setRideDraft] = useState<RideDraft | null>(null);
  const [addPlaceStart, setAddPlaceStart] = useState<number | undefined>();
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
  const [joinInviteCode, setJoinInviteCode] = useState<string | null>(null);
  const [joinInviteEmail, setJoinInviteEmail] = useState<string | null>(null);
  const [joinInviteRole, setJoinInviteRole] =
    useState<Exclude<MemberRole, "owner">>("editor");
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
  /** Says why nothing changed. Whatever asked goes on to say it worked, so that's held back. */
  const refuse = useCallback((why = "You can only view this trip") => {
    setToast({ message: why });
    refusedRef.current = true;
    queueMicrotask(() => { refusedRef.current = false; });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), Math.max(toast.undo ? 5000 : 1800, toast.message.length * 75));
    return () => clearTimeout(t);
  }, [toast]);

  // Each section has its own address, so Back and reload keep your place
  const showTab = useCallback((tab: MainTab) => {
    scrollRef.current[tabFromUrl()] = window.scrollY;
    const turns = tab !== tabFromUrl();
    if (turns) {
      const url = new URL(window.location.href);
      url.hash = tab === "plan" ? "" : tab;
      window.history.pushState({}, "", url);
    }
    // Where the address is by then, in case Back came in between
    const change = () => {
      setActiveTab(tabFromUrl());
      setTapped(null);
    };
    if (!turns) return change();
    setTapped(tab);
    turnPage(change);
  }, []);

  useEffect(() => {
    const follow = () => {
      setActiveTab(tabFromUrl());
      setTapped(null);
    };
    // Back closes an open sheet and leaves the tab behind it alone
    const back = () => {
      const selector = "dialog[open]:not([data-closing])";
      const sheet = document.activeElement?.closest(selector) ?? [...document.querySelectorAll(selector)].at(-1);
      if (!sheet) return follow();
      const url = new URL(window.location.href);
      url.hash = shownTabRef.current === "plan" ? "" : shownTabRef.current;
      window.history.pushState({}, "", url);
      sheet.dispatchEvent(new Event("cancel", { cancelable: true }));
    };
    follow();
    setDark(document.documentElement.classList.contains("dark"));
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const shownTabRef = useRef(activeTab);
  shownTabRef.current = activeTab;

  useLayoutEffect(() => {
    setVisited((prev) => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)));
    window.scrollTo({ top: scrollRef.current[activeTab] ?? 0, behavior: "instant" });
  }, [activeTab]);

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

  // Google sign-in + real-time Firestore subscription
  useEffect(() => {
    if (!isFirebaseConfigured()) {
      setSyncStatus("local");
      return;
    }

    let cancelled = false;
    let unsubscribeTrips: (() => void) | null = null;

    setSyncStatus("connecting");

    const unsubscribeAuth = subscribeGoogleUser((user) => {
      if (cancelled) return;
      setAuthKnown(true);

      if (!user) {
        unsubscribeTrips?.();
        unsubscribeTrips = null;
        firebaseUidRef.current = null;
        setFirebaseUid(null);
        setAuthUser(null);
        return;
      }

      // Only a refreshed token
      if (firebaseUidRef.current === user.uid) return;

      const uid = user.uid;
      const summary = toAuthSummary(user);
      const switchedAccount = Boolean(
        prevAuthUidRef.current && prevAuthUidRef.current !== uid
      );

      prevAuthUidRef.current = uid;
      firebaseUidRef.current = uid;
      setFirebaseUid(uid);
      setAuthUser(summary);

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

      if (switchedAccount) {
        outbox.clear();
        setUndoStack([]);
      }

      unsubscribeTrips?.();
      unsubscribeTrips = null;

      void (async () => {
        // Edits left unsent last time go on top of what the database answers
        await outbox.open(uid);
        if (cancelled || firebaseUidRef.current !== uid) return;

        unsubscribeTrips = subscribeUserTrips(
          uid,
          (inDatabase, settled, unconfirmed) => {
            if (cancelled || firebaseUidRef.current !== uid) return;
            const cloudTrips = withUnanswered(
              outbox.over(inDatabase, unconfirmed), tripsRef.current as FirestoreTripDoc[], uid, settled
            );
            // An answer from the phone's own copy says nothing about being connected
            if (settled && !outbox.waiting) setSyncStatus("live");
            // Trips the server had for this account and no longer does
            const lost = settled
              ? (tripsRef.current as Array<Partial<FirestoreTripDoc>>).filter(
                  (t) => t.updatedAt && t.memberUids?.includes(uid) && !cloudTrips.some((c) => c.id === t.id)
                )
              : [];
            for (const { id } of lost) if (id) outbox.drop(id);
            if (lost.length) {
              showToast(`You’re no longer in ${lost.map((t) => t.title).join(", ")}`);
            }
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
              updateTripsState([]);
            } else if (lost.length) {
              updateTripsState(tripsRef.current.filter((t) => !lost.some((l) => l.id === t.id)));
            }
            if (settled) outbox.serverAnswered();
          },
          (err) => {
            if (cancelled || firebaseUidRef.current !== uid) return;
            console.error("[Troupe] Firestore subscription error:", err);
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
  }, [showToast, updateTripsState, outbox]);

  // Signal is back, or the app is: send what waited
  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    const send = () => {
      if (!document.hidden) outbox.flush();
    };
    window.addEventListener("online", send);
    document.addEventListener("visibilitychange", send);
    return () => {
      window.removeEventListener("online", send);
      document.removeEventListener("visibilitychange", send);
    };
  }, [outbox]);

  // Resolve invite code metadata when opening a ?join=CODE link
  useEffect(() => {
    if (!joinInviteCode) {
      setPendingInviteInfo(null);
      return;
    }

    const code = joinInviteCode.trim().toUpperCase();
    if (isRoomKey(code)) {
      const mine = tripsRef.current.find((t) => t.syncKey === code);
      if (mine) {
        // Already on this device
        setActiveTripId(mine.id);
        setIdentityModalOpen(false);
        setJoinInviteCode(null);
        clearJoinUrlParams();
        return;
      }
      let stale = false;
      setPendingInviteInfo({ code, status: "loading" });
      lookUpRoom(code).then(
        (trip) => {
          if (stale) return;
          setPendingInviteInfo(
            trip
              ? { code, status: "found", tripId: trip.id, tripTitle: trip.title, trip }
              : { code, status: "not_found" }
          );
        },
        () => {
          if (!stale) setPendingInviteInfo({ code, status: "offline" });
        }
      );
      return () => {
        stale = true;
      };
    }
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
    // Looked up once they're in
    if (!allowedIn) return;

    async function resolveInvite() {
      try {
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
        setPendingInviteInfo({ code, status: "offline" });
      }
    }

    void resolveInvite();

    return () => {
      cancelled = true;
    };
  }, [joinInviteCode, inviteTry, allowedIn]);

  const persistTripToCloud = useCallback(
    (trip: Trip, previous?: Trip) => {
      if (isFirebaseConfigured()) outbox.edited(trip, previous);
    },
    [outbox]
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

  /** Takes a trip off this device, and opens another if it was the one on screen. */
  function dropTrip(gone: Trip) {
    const rest = tripsRef.current.filter((t) => t.id !== gone.id);
    updateTripsState(rest);
    outbox.drop(gone.id);
    setUndoStack((stack) => stack.filter((s) => s.after.id !== gone.id));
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
  const [shareable, setShareable] = useState(false);
  useEffect(() => {
    if (tripSection === "group") void canShare().then(setShareable);
  }, [tripSection]);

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
      updated = withRidesFollowing(current, updated, networksOf);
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
    const { trip, memberId, photos } = imported;
    showToast(`Importing ${trip.title}…`);
    try {
      // The database only takes photos for a trip it already has
      if (uid) await createTripInFirestore(trip, uid);
    } catch (err) {
      console.error("[Troupe] Failed to import trip:", err);
      showToast("Couldn’t import the trip. Check your connection and try again");
      return;
    }
    let lost = 0;
    for (const { attachment, dataUrl } of photos) {
      await storeImportedImage(trip.id, uid, attachment, dataUrl).catch(() => { lost += 1; });
    }
    updateTripsState([trip, ...tripsRef.current.filter((t) => t.id !== trip.id)]);
    setActiveTripId(trip.id);
    setActiveDayId(trip.days[0].id);
    setCurrentUserId(memberId);
    showTab("plan");
    persistTripToCloud(trip);
    showToast(lost ? `Imported ${trip.title}, but ${lost} photo${lost > 1 ? "s" : ""} didn’t upload` : `Imported ${trip.title}`);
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
    scheduleItem,
    handleDeleteItem,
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
    leaveRoom(targetTrip, after, false);

    const uid = firebaseUidRef.current;
    const memberUids = (after as Partial<FirestoreTripDoc>).memberUids;
    if (uid && memberUids) {
      const cloud = { ...after, memberUids: memberUids.filter((id) => id !== uid) } as FirestoreTripDoc;
      // Edits not sent yet go along
      void leaveTripInFirestore(outbox.drop(targetTrip.id) ?? targetTrip, cloud, uid).catch((err) => {
        console.error("[Troupe] Failed to leave trip in Firestore:", err);
        showToast(`Couldn’t leave ${targetTrip.title}. Try again`);
      });
    }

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
  function dropRide({ dayId, start, suggestion }: { dayId: string; start?: number; suggestion?: RideSuggestion }) {
    const day = activeTrip.days.find((d) => d.id === dayId);
    if (!day) return;
    if (day.locked) return showToast(dayLockedMessage(day));
    const at = start ?? nextStart(activeTrip, day, minutesIfToday(day));
    const planned = withFlightStops(activeTrip);
    // Dropped where there's a good way from one stop to the next, it starts as that ride
    const before = getSortedDayTimedItems(planned, dayId).filter((s) => s.startMinutes < at).at(-1);
    const found = suggestion ?? (before && suggestRides(planned, day, networksOf(day)).get(before.id));
    setRideDraft({ dayId, start: at, ...(found ? { from: found.from, to: found.to, mode: found.mode, suggestion: found } : rideEnds(planned, dayId, at)) });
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
    setAddPlaceStart(startMinutes);
    setAddPlaceMode(mode);
    setAddPlaceDefaultListId(defaultListId);
    setAddPlaceOpen(true);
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
        tripId={activeTrip.id}
        savedCount={activeTrip.savedPlaces.length}
        onChange={showTab}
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
          <section className="guide" aria-label="Trip">
            <SectionHeader
              title={
                <button
                  type="button"
                  aria-haspopup="dialog"
                  title="Switch or create a trip"
                  onClick={() => setTripSwitcherOpen(true)}
                >
                  <i className="min-w-0 truncate not-italic">{activeTrip.title}</i>
                  <ChevronDown className="trip-chevron" data-open={tripSwitcherOpen ? "" : undefined} aria-hidden="true" />
                </button>
              }
              tools={
                <>
                  <IconButton icon={Download} label="Export or share" onClick={() => void openExport()} />
                  {accountButton}
                </>
              }
            >
              {tripRoute(activeTrip) && <p className="trip-route">{tripRoute(activeTrip)}</p>}
              <FilterBar
                label="Trip sections"
                options={TRIP_SECTIONS}
                value={tripSection}
                onChange={(id) => {
                  setTripSection(id);
                  window.scrollTo(0, 0);
                }}
              />
            </SectionHeader>
            <div className="trip-body">
              {tripSection === "details" && (
                <>
                <div className="slip mb-5"><TripDownloadRow /></div>
                <DetailsTab
                  key={activeTrip.id}
                  trip={activeTrip}
                  firebaseUid={firebaseUid}
                  currentUserId={currentUser.id}
                  onAddFlight={on.addFlight}
                  onUpdateFlight={on.saveFlight}
                  onReadPass={on.readPass}
                  onRemoveFlight={on.removeFlight}
                  onUpdateFlightAttachments={on.updateFlightAttachments}
                  onUpdateBookingScreenshots={on.updateBookingScreenshots}
                  onUpdateGeneralNotes={on.updateGeneralNotes}
                  onUpdateChecklist={on.updateChecklist}
                />
                </>
              )}
              {tripSection === "budget" && (
                <OverviewTab
                  trip={activeTrip}
                  rates={rates}
                  refreshingRates={refreshingRates}
                  onRefreshRates={on.refreshRates}
                  onChangeCurrency={on.changeCurrency}
                  onSelectItem={on.openStop}
                  onOpenFlight={setOpenedFlightId}
                />
              )}
              {tripSection === "group" && (
                <ActivityTab
                  trip={activeTrip}
                  currentUserId={currentUser.id}
                  isOwner={isCurrentTripOwner}
                  canUndo={Boolean(undoStep)}
                  onLogEmailInvite={on.logEmailInvite}
                  onUndo={on.undo}
                  onBeforeCopyInvite={on.ensureInviteSynced}
                  canShare={isFirebaseConfigured() || shareable}
                  online={shared?.online}
                  accounts={isFirebaseConfigured()}
                  onChangeRole={on.changeRole}
                  onMakeOwner={on.makeOwner}
                  onRemove={on.removeMember}
                  onResetInvite={on.resetInvite}
                  onLeave={
                    !isCurrentTripOwner || activeTrip.members.length > 1
                      ? on.leave
                      : undefined
                  }
                />
              )}
            </div>
          </section>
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
          onSave={(item, moved) => {
            if (rideDraft.item) {
              const change = Boolean(item.locked) === Boolean(rideDraft.item.locked) ? "Updated" : item.locked ? "Locked" : "Unlocked";
              handleSaveItemDetail(item, `${change} ${item.title}`);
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
        activeCity={activeCityForModal}
        tripCities={discoveryCities}
        // Opened from a day, it adds to that day without asking which
        days={activeTab === "plan" ? [activeDay] : activeTrip.days}
        tripDays={activeTrip.days}
        checkInStart={addPlaceStart ?? (activeTab === "plan" ? usualCheckIn(activeTrip, activeDay) : CHECK_IN)}
        activeDayId={activeDay.id}
        activeDayLabel={[
          formatDayShortDate(activeDay.date),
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
        onSavePlace={(place, dayId, nights, checkOutStart, checkInStart) =>
          handleSavePlace(place, dayId, checkInStart ?? addPlaceStart, nights, checkOutStart)}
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

      {/* EXPORT PNG / PDF / GOOGLE SLIDES MODAL */}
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
