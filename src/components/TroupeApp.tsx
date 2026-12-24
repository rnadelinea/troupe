"use client";

import { memo, useMemo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, LogOut, Plus } from "lucide-react";
import { TransitSheet, type RideDraft } from "@/components/plan/TransitSheet";
import { Download, Pencil, Trash2 } from "@/components/icons";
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
import { ModalSheet } from "@/components/ModalSheet";
import { PlaceIcon } from "@/components/PlaceIcon";
import { SignIn } from "@/components/SignIn";
import { Welcome } from "@/components/Welcome";
import { NewTripModal } from "@/components/NewTripModal";
import { OverviewTab } from "@/components/OverviewTab";
import { PlaceSheet } from "@/components/PlaceSheet";
import { PlanTab } from "@/components/PlanTab";
import { plainArt } from "@/lib/place-art";
import { withRank, withRanksFromPhone } from "@/lib/place-tiers";
import { newDayId, nextStart, nightsOf, usualNights, withDates, withFlightStops, withNights, withTimedStays } from "@/lib/bookings";
import { FlightSheet } from "@/components/Flights";
import type { PlanView } from "@/components/plan/ViewMenu";
import { Clapperboard } from "./icons";
import { size, TripMedia, TripDownloadRow, useTripMedia } from "./TripMedia";
import { PhotoCards } from "@/components/PhotoCards";
import { ReelsSides } from "@/components/ReelsSides";
import { ReelsSwitchSpace, useReelsView, type ReelsView } from "@/components/ReelsSwitch";
import { ReelsTab } from "@/components/ReelsTab";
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
import { SEED_TRIPS } from "@/data/seed";
import {
  fetchExchangeRatesClient,
  searchPlacesClient,
} from "@/lib/client-services";
import { resolveCityMeta } from "@/lib/city-catalog";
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
  deleteInviteCode,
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
import { hasAccess, newInviteCode, nextOwner, withoutMember, withOwner, withRole } from "@/lib/members";
import { movePhotosOut, storeImportedImage } from "@/lib/image-store";
import { readTripFile } from "@/lib/trip-import";
import { getItemIssues, minutesIfToday } from "@/lib/day-plan";
import { kmBetween, matchByName, rideEnds, spotOf, stopName } from "@/lib/day-route";
import { inGuideSeason } from "@/lib/guide";
import { parseReel } from "@/lib/reels";
import { sceneFor, THEME_KEY } from "@/lib/theme";
import { moveStops, withoutStops } from "@/lib/stops";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  createActivityEvent,
  formatDayShortDate,
} from "@/lib/trip-helpers";
import { steady } from "@/lib/steady";
import { undoEdit } from "@/lib/sync/cells";
import { canShare, isRoomKey, lookUpRoom, newRoomKey } from "@/lib/sync/room";
import { useSharedTrips } from "@/lib/sync/useSharedTrips";
import {
  type CurrencyCode,
  type ExchangeRatesState,
  type FlightDetail,
  type ImageAttachment,
  type ItemChecklistEntry,
  type ItineraryItem,
  type MemberRole,
  type PlaceList,
  type Rank,
  type SavedPlace,
  type SharedLink,
  type Trip,
  type TripDay,
  type TripMember,
  getEffectiveField,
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

/** How far off it is, once it's close enough to count */
function untilTrip(start: string) {
  const now = new Date();
  const days = Math.round(
    (Date.parse(start) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000
  );
  return days === 1 ? ", tomorrow" : days > 1 && days <= 120 ? `, in ${days} days` : "";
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
  const [undoStack, setUndoStack] = useState<Array<{ before: Trip; after: Trip }>>([]);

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
  const lastItemRef = useRef<ItineraryItem | null>(null);
  const [newTripOpen, setNewTripOpen] = useState(false);
  const [tripSwitcherOpen, setTripSwitcherOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState(false);
  const [identityModalOpen, setIdentityModalOpen] = useState(false);
  const [joinInviteCode, setJoinInviteCode] = useState<string | null>(null);
  const [joinInviteEmail, setJoinInviteEmail] = useState<string | null>(null);
  const [joinInviteRole, setJoinInviteRole] =
    useState<Exclude<MemberRole, "owner">>("editor");
  const [confirmTripAction, setConfirmTripAction] = useState<{
    kind: "delete" | "leave";
    trip: Trip;
  } | null>(null);
  const reelId = useRef<string | null>(null);
  const [reelsView, setReelsView] = useReelsView();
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
    canUndo?: boolean;
  } | null>(null);

  const storageFullRef = useRef(false);
  const viewOnlyRef = useRef(false);
  const refusedRef = useRef(false);
  const showToast = useCallback((message: string, canUndo = false) => {
    if (!refusedRef.current) setToast({ message, canUndo });
  }, []);
  /** Tells a viewer why nothing changed. Whatever asked goes on to say it worked, so that's held back. */
  const refuse = useCallback(() => {
    setToast({ message: "You can only view this trip" });
    refusedRef.current = true;
    queueMicrotask(() => { refusedRef.current = false; });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.canUndo ? 4000 : Math.max(1800, toast.message.length * 75));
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
      const sheet = [...document.querySelectorAll("dialog[open]:not([data-closing])")].at(-1);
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
  const handlersRef = useRef(null);
  const [shareable, setShareable] = useState(false);
  useEffect(() => {
    if (tripSection === "group") void canShare().then(setShareable);
  }, [tripSection]);

  const isCurrentTripOwner = resolvedTrip
    ? isUserTripOwner(resolvedTrip, resolvedUser, firebaseUid)
    : false;
  const viewOnly = resolvedUser?.role === "viewer" && !isCurrentTripOwner;
  viewOnlyRef.current = viewOnly;

  // The trip's country picks the app's ink, and the phone's status bar follows it
  const activeTripCities = useMemo(() => resolvedTrip ? citiesOf(resolvedTrip) : [], [resolvedTrip]);
  const discoveryCities = useDiscoveryCities(activeTripCities);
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
      if (!resolvedTrip) return null;
      if (viewOnlyRef.current && !viewersToo) {
        refuse();
        return null;
      }
      const current = tripsRef.current.find((t) => t.id === resolvedTrip.id);
      if (!current) return null;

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
        const newCode = newInviteCode();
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
      if (pushUndo) {
        setUndoStack((stack) => [{ before: current, after: updated }, ...stack].slice(0, 15));
      }

      if (reassignedTripId) {
        setActiveTripId(reassignedTripId);
      }
      persistTripToCloud(updated, current);
      return updated;
    },
    [resolvedTrip, persistTripToCloud, updateTripsState, refuse]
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
    mutateActiveTrip((t) => withRanksFromPhone(t, memberId), false, true);
    // Once for each trip as it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, allowedIn, resolvedTrip?.id, memberId]);

  // Nothing of anyone's until this phone's own trips are read
  if (!hydrated || (!allowedIn && !authKnown)) {
    return (
      <div className="opening" role="status">
        <span className="sr-only">Opening Troupe</span>
        <PlaceIcon art={plainArt("in")} />
      </div>
    );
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
              updateTripsState(SEED_TRIPS);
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



  const activeCityForModal =
    activeDay?.city && activeDay.city.toLowerCase() !== "destination"
      ? activeDay.city
      : activeTripCities[0] ?? "Destination";

  function handleRank(place: string, rank?: Rank) {
    mutateActiveTrip((t) => withRank(t, currentUser.id, place, rank), false, true);
  }

  function handleUndo() {
    if (undoStack.length === 0) return;
    if (viewOnly) return refuse();
    const [{ before, after }, ...rest] = undoStack;
    setUndoStack(rest);
    const current = tripsRef.current.find((t) => t.id === after.id);
    if (!current) return;
    // Only this edit goes back. What companions changed since stays.
    const undone = current === after ? before : undoEdit(current, before, after);
    updateTripsState(tripsRef.current.map((t) => (t === current ? undone : t)));
    persistTripToCloud(undone, current);
    showToast("Undone");
  }

  function handleSavePlace(
    place: SavedPlace,
    scheduleDayId?: string | null | boolean,
    explicitStartMinutes?: number,
    /** For a hotel */
    nights?: number
  ) {
    const resolvedDayId =
      typeof scheduleDayId === "string" && scheduleDayId.trim()
        ? scheduleDayId
        : scheduleDayId === true
          ? activeDay.id
          : null;

    const existingPlace = activeTrip.savedPlaces.find(
      (p) =>
        p.id === place.id ||
        p.name.trim().toLowerCase() === place.name.trim().toLowerCase()
    );
    // One you typed in yourself keeps what you typed, though its name was used before
    const typed = existingPlace && place.id !== existingPlace.id && place.location.source === "manual" ? place : null;
    const elsewhere = typed?.location.manual && (
      typed.location.manual.address !== typed.location.manual.city ||
      typed.location.manual.city !== getEffectiveField(existingPlace!.location)?.city
    );
    const placeToUse: SavedPlace = typed
      ? {
          ...existingPlace!,
          category: typed.category,
          defaultDurationMinutes: typed.defaultDurationMinutes,
          ...(typed.notes ? { notes: typed.notes } : {}),
          ...(typed.budget.manual?.amount ? { budget: typed.budget } : {}),
          ...(elsewhere ? { location: typed.location } : {}),
        }
      : existingPlace ?? place;

    const saveEvent = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_saved",
      entityTitle: placeToUse.name,
      summary: `saved ${placeToUse.name}`,
      detail: placeToUse.klookUrl ? "Source: Klook" : undefined,
    });

    if (!resolvedDayId) {
      if (existingPlace) {
        showToast(`${existingPlace.name} is already saved`);
        return;
      }
      mutateActiveTrip((t) => ({
        ...t,
        savedPlaces: [placeToUse, ...t.savedPlaces],
        activityLog: [saveEvent, ...t.activityLog],
      }));
      showToast(`Saved ${placeToUse.name}`, true);
      return;
    }

    const targetDay =
      activeTrip.days.find((d) => d.id === resolvedDayId) ?? activeDay;

    // Save (if new) + schedule onto the chosen day in one atomic step
    const startMinutes =
      explicitStartMinutes ?? nextStart(activeTrip, targetDay, minutesIfToday(targetDay));

    const isStay = placeToUse.category === "stay";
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
      // Without a chosen time, a hotel's check-in finds its own
      ...(isStay && explicitStartMinutes === undefined ? { isAllDay: true } : {}),
      // Only what someone wrote. The guide's own words stay on the place
      notes: placeToUse.location.source === "manual" ? placeToUse.notes ?? "" : "",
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
      summary: `added ${newItem.title} to ${formatDayShortDate(targetDay.date)}`,
      detail: isStay ? targetDay.city : `${formatMinutesToTime(startMinutes)} · ${targetDay.city}`,
    });

    const snap = mutateActiveTrip((t) => {
      const next: Trip = {
        ...t,
        savedPlaces: existingPlace ? t.savedPlaces : [placeToUse, ...t.savedPlaces],
        items: [...t.items, newItem],
        activityLog: existingPlace
          ? [schedEvent, ...t.activityLog]
          : [schedEvent, saveEvent, ...t.activityLog],
      };
      return isStay
        ? withNights(next, newItem.id, nights ?? usualNights(next, targetDay.id))
        : next;
    });

    const checkOut = snap?.items.find((i) => i.stayId === newItem.id && i.stay === "out");
    const outDay = snap?.days.find((d) => d.id === checkOut?.dayId);
    showToast(
      outDay
        ? `Added check-in ${formatDayShortDate(targetDay.date)}, check-out ${formatDayShortDate(outDay.date)}`
        : `Added ${placeToUse.name} on ${formatDayShortDate(targetDay.date)}`,
      true
    );
  }

  const findSaved = (place: SavedPlace) =>
    activeTrip.savedPlaces.find(
      (p) =>
        p.id === place.id ||
        p.name.trim().toLowerCase() === place.name.trim().toLowerCase()
    );

  function handleToggleSave(place: SavedPlace) {
    const saved = findSaved(place);
    if (saved) handleRemovePlace(saved);
    else handleSavePlace(place);
  }

  function handleRemovePlace(place: SavedPlace) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "place_removed",
      entityTitle: place.name,
      summary: `removed ${place.name} from Saved`,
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
    newDayId?: string,
    /** Later stops that make room for it */
    pushed?: Map<string, number>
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
        ? `moved ${existing.title} to ${formatDayShortDate(targetDay?.date ?? "")}`
        : `moved ${existing.title}`,
      detail: movedDay
        ? `was ${formatDayShortDate(oldDay?.date ?? "")} at ${formatMinutesToTime(existing.startMinutes)}`
        : `${formatMinutesToTime(existing.startMinutes)} to ${formatMinutesToTime(newStartMinutes)}`,
    });

    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) =>
        i.id === itemId
          ? {
              ...i,
              dayId: targetDayId,
              startMinutes: newStartMinutes,
              updatedAt: new Date().toISOString(),
            }
          : pushed?.has(i.id)
            ? {
                ...i,
                startMinutes: pushed.get(i.id)!,
                updatedBy: currentUser.id,
                updatedAt: new Date().toISOString(),
              }
            : i
      ),
      activityLog: [event, ...t.activityLog],
    }));

    if (movedDay && targetDay) {
      setActiveDayId(targetDay.id);
    }
    showToast(
      movedDay
        ? `Moved to ${formatDayShortDate(targetDay?.date ?? "")} at ${formatMinutesToTime(newStartMinutes)}`
        : `Moved to ${formatMinutesToTime(newStartMinutes)}`,
      true
    );
  }

  function handleMoveStops(ids: string[], dayId: string, shift: number) {
    const day = activeTrip.days.find((d) => d.id === dayId);
    if (!day) return;
    const count = `${ids.length} ${ids.length === 1 ? "stop" : "stops"}`;
    const by = `${formatDuration(Math.abs(shift))} ${shift < 0 ? "earlier" : "later"}`;
    const what = dayId === activeDay.id ? `${count} ${by}` : `${count} to ${formatDayShortDate(day.date)}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId,
      summary: `moved ${what}`,
      detail: dayId !== activeDay.id && shift ? by : undefined,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: moveStops(t.items, ids, { dayId, shift, by: currentUser.id, at: new Date().toISOString() }),
      activityLog: [event, ...t.activityLog],
    }));
    setActiveDayId(dayId);
    showToast(`Moved ${what}`, true);
  }

  function handleRemoveStops(ids: string[]) {
    const count = `${ids.length} ${ids.length === 1 ? "stop" : "stops"}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_deleted",
      dayId: activeDay.id,
      summary: `removed ${count} from the plan`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: withoutStops(t.items, ids),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${count}`, true);
  }

  function handleDelayDay(startTimes: Map<string, number>, delayMinutes: number) {
    const now = new Date().toISOString();
    const count = `${startTimes.size} ${startTimes.size === 1 ? "stop" : "stops"}`;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_moved",
      dayId: activeDay.id,
      summary: `moved ${count} on ${formatDayShortDate(activeDay.date)} by ${delayMinutes} min`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => {
        const startMinutes = startTimes.get(i.id);
        return startMinutes === undefined
          ? i
          : { ...i, startMinutes, updatedBy: currentUser.id, updatedAt: now };
      }),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Moved ${count} by ${delayMinutes} min`, true);
  }

  function handleSaveItemDetail(
    updated: ItineraryItem,
    changeSummary: string,
    changeDetail?: string,
    isRefetch = false,
    /** Moves a hotel's check-out, or adds one */
    nights?: number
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

    mutateActiveTrip((t) => {
      const next: Trip = {
        ...t,
        items: t.items.map((i) => (i.id === updated.id ? updated : i)),
        activityLog: [event, ...t.activityLog],
      };
      return nights === undefined ? next : withNights(next, updated.id, nights);
    });

    showToast(changeSummary, true);
  }

  /** Looks up where a stop typed by hand is, so it can go on the map. */
  async function handleFindSpot(item: ItineraryItem): Promise<boolean> {
    const city = getEffectiveField(item.location)?.city || activeTrip.days.find((d) => d.id === item.dayId)?.city || "";
    const center = resolveCityMeta(city);
    const { results } = await searchPlacesClient({ q: stopName(item), city });
    const near = results.filter((place) => spotOf(place) && (!center || kmBetween(center, place) < 100));
    const found = matchByName(stopName(item), city, near);
    if (!found) return false;
    const { address, lat, lng } = found;
    mutateActiveTrip((t) => ({
      ...t,
      items: t.items.map((i) => i.id !== item.id ? i : {
        ...i,
        location: {
          auto: { address, city: found.city, lat, lng },
          manual: null,
          isOverridden: false,
          source: "nominatim",
          sourceLabel: "OSM / Web",
          fetchedAt: new Date().toISOString(),
        },
        updatedBy: currentUser.id,
        updatedAt: new Date().toISOString(),
      }),
    }));
    showToast(address || `Found ${stopName(item)}`, true);
    return true;
  }

  function scheduleItem(draft: ItineraryItem, addingRide: boolean) {
    const day = activeTrip.days.find((d) => d.id === draft.dayId);
    if (!day) return;
    const copy: ItineraryItem = addingRide ? draft : {
      ...draft,
      id: `it-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      checklist: draft.checklist?.map((entry) => ({
        ...entry,
        done: false,
        checkedByIds: [],
      })),
      addedBy: currentUser.id,
    };
    delete copy.stay;
    delete copy.stayId;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_scheduled",
      dayId: day.id,
      entityTitle: copy.title,
      summary: `${addingRide ? "added" : "copied"} ${copy.title} to ${formatDayShortDate(day.date)}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: [...t.items, copy],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`${addingRide ? "Added" : "Copied"} ${copy.title} to ${formatDayShortDate(day.date)}`, true);
  }

  function handleDeleteItem(item: ItineraryItem) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "item_deleted",
      dayId: item.dayId,
      entityTitle: item.title,
      summary: `removed ${item.title} from the plan`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: withoutStops(t.items, [item.id]),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${item.title}`, true);
  }

  function handleAddDay() {
    const lastDay = activeTrip.days[activeTrip.days.length - 1];
    const nextDate = new Date(`${lastDay?.date ?? activeTrip.startDate}T00:00:00Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);
    const iso = nextDate.toISOString().slice(0, 10);

    const newDay: TripDay = {
      id: newDayId(activeTrip.days, iso),
      dayNumber: activeTrip.days.length + 1,
      date: iso,
      city: lastDay?.transferToCity || lastDay?.city || "Destination",
    };

    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: newDay.id,
      summary: `added ${formatDayShortDate(newDay.date)}`,
      detail: newDay.city,
    });

    mutateActiveTrip((t) => ({
      ...t,
      endDate: iso,
      days: [...t.days, newDay],
      activityLog: [event, ...t.activityLog],
    }));
    setActiveDayId(newDay.id);
    showToast(`Added ${formatDayShortDate(newDay.date)}`, true);
  }

  function handleUpdateDay(updatedDay: TripDay) {
    const before = activeTrip.days.find((d) => d.id === updatedDay.id);
    const moved =
      before?.city !== updatedDay.city || before?.transferToCity !== updatedDay.transferToCity;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "day_city_updated",
      dayId: updatedDay.id,
      summary: `edited ${formatDayShortDate(updatedDay.date)}`,
      detail: moved ? [updatedDay.city, updatedDay.transferToCity].filter(Boolean).join(" to ") : undefined,
    });

    mutateActiveTrip((t) => ({
      ...t,
      days: t.days.map((d) => (d.id === updatedDay.id ? updatedDay : d)),
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Updated ${formatDayShortDate(updatedDay.date)}`, true);
  }

  function handleLogEmailInvite(
    email: string,
    role: Exclude<MemberRole, "owner">
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_invited",
      summary: `invited ${email}`,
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
      summary: `made the list ${name}`,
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
      summary: `added ${created.length} lists`,
      detail: created.map((c) => c.name).join(", "),
    });
    mutateActiveTrip((t) => ({
      ...t,
      placeLists: [...(t.placeLists ?? []), ...created],
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Added ${created.length} lists`, true);
  }

  function handleUpdateList(updatedList: PlaceList) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "list_updated",
      entityTitle: updatedList.name,
      summary: `edited the list ${updatedList.name}`,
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
      summary: `deleted the list ${list.name}`,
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
        ? `took ${place.name} out of ${list.name}`
        : `put ${place.name} in ${list.name}`,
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
    // Scanning the boarding pass of a flight that is already here updates it
    if (activeTrip.details?.flights.some((f) => f.id === flight.id)) {
      handleUpdateFlight(flight);
      return;
    }
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_added",
      entityTitle: `${flight.airline} ${flight.flightNumber}`.trim(),
      summary: `added the flight ${flight.fromCode} to ${flight.toCode}`,
      detail: `${flight.airline} ${flight.flightNumber}`.trim(),
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: [...(t.details?.flights ?? []), flight],
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Added ${flight.fromCode} to ${flight.toCode}`, true);
  }

  function handleUpdateFlight(
    flight: FlightDetail,
    message = "Flight updated",
    /** Later stops that make room for it */
    pushed?: Map<string, number>
  ) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_updated",
      entityTitle: `${flight.airline} ${flight.flightNumber}`.trim(),
      summary: `edited the flight ${flight.fromCode} to ${flight.toCode}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      items: pushed?.size
        ? t.items.map((i) =>
            pushed.has(i.id) ? { ...i, startMinutes: pushed.get(i.id)! } : i
          )
        : t.items,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: (t.details?.flights ?? []).map((f) =>
          f.id === flight.id ? { ...flight, attachments: f.attachments } : f
        ),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(message, true);
  }

  function handleRemoveFlight(flight: FlightDetail) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "flight_removed",
      summary: `removed the flight ${flight.fromCode} to ${flight.toCode}`,
    });
    mutateActiveTrip((t) => ({
      ...t,
      details: {
        ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
        flights: (t.details?.flights ?? []).filter((f) => f.id !== flight.id),
      },
      activityLog: [event, ...t.activityLog],
    }));
    showToast(`Removed ${flight.fromCode} to ${flight.toCode}`, true);
  }

  function handleAddLink(link: SharedLink) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_shared",
      entityTitle: link.title,
      summary: `shared ${link.title}`,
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

  function handleUpdateTrip(title: string, startDate: string, dayCount: number) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "trip_updated",
      summary: "edited the trip",
    });
    mutateActiveTrip((t) => ({
      ...withDates(t, startDate, dayCount),
      title,
      activityLog: [event, ...t.activityLog],
    }));
    showToast("Trip updated", true);
  }

  function handleRemoveLink(link: SharedLink) {
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "link_removed",
      entityTitle: link.title,
      summary: `removed the link ${link.title}`,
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
      summary: "edited the notes",
    });
    // One line in the history for a stretch of writing, not one for each pause
    mutateActiveTrip((t) => {
      const last = t.activityLog[0];
      const same = last?.actionType === event.actionType && last.actorId === event.actorId &&
        Date.now() - Date.parse(last.createdAt) < 600_000;
      return {
        ...t,
        details: {
          ...(t.details ?? { flights: [], links: [], generalNotes: "", checklist: [] }),
          generalNotes: notes,
        },
        activityLog: same ? t.activityLog : [event, ...t.activityLog],
      };
    });
  }

  function handleUpdatePreTripChecklist(nextItems: ItemChecklistEntry[]) {
    const removed = activeTrip.details?.checklist.find((c) => !nextItems.some((n) => n.id === c.id));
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
      Boolean(removed)
    );
    if (removed) showToast(`Removed ${removed.text}`, true);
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
          summary: `added a photo to ${place?.name ?? "a place"}`,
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
          summary: `added a photo to the flight ${flt?.fromCode ?? ""} to ${flt?.toCode ?? ""}`,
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
          summary: "added a booking photo",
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
    const untouched = JSON.stringify(SEED_TRIPS.map((t) => t.activityLog));
    updateTripsState([
      trip,
      ...tripsRef.current.filter((t) => !SEED_TRIPS.some((s) => s.id === t.id) || t.syncKey ||
        !untouched.includes(JSON.stringify(t.activityLog)) || t.activityLog.length === 0),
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
      const cloned = mutateActiveTrip((t) => t, false);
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

  function handleChangeRole(member: TripMember, role: Exclude<MemberRole, "owner">) {
    if (!isCurrentTripOwner || member.role === role) return;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_role_changed",
      entityTitle: member.name,
      memberId: member.id,
      summary: `made ${member.name} ${role === "viewer" ? "a viewer" : "an editor"}`,
    });
    mutateActiveTrip((t) => ({ ...withRole(t, member.id, role), activityLog: [event, ...t.activityLog] }), false);
    showToast(role === "viewer" ? `${member.name} can only view now` : `${member.name} can edit now`);
  }

  function handleMakeOwner(member: TripMember) {
    if (!isCurrentTripOwner || !hasAccess(activeTrip, member)) return;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_role_changed",
      entityTitle: member.name,
      memberId: member.id,
      summary: `made ${member.name} the owner`,
    });
    mutateActiveTrip((t) => ({ ...withOwner(t, member.id), activityLog: [event, ...t.activityLog] }), false);
    showToast(`${member.name} is the owner now`);
  }

  /** The old link stops working once its record is gone */
  function retireInvite(code: string) {
    void deleteInviteCode(code).catch((err) => {
      console.error("[Troupe] Failed to turn off the old invite:", err);
      showToast("The old invite link may still work. Reset it again");
    });
  }

  function handleRemoveMember(member: TripMember) {
    if (!isCurrentTripOwner || member.id === currentUser.id) return;
    // Someone who could open the trip also has its link
    const newLink = isFirebaseConfigured() && hasAccess(activeTrip, member);
    const oldCode = activeTrip.inviteCode;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "member_removed",
      entityTitle: member.name,
      memberId: member.id,
      summary: `removed ${member.name} from the trip`,
    });
    mutateActiveTrip((t) => ({
      ...withoutMember(t, member.id),
      ...(newLink ? { inviteCode: newInviteCode() } : {}),
      activityLog: [event, ...t.activityLog],
    }), false);
    showToast(`Removed ${member.name}`);
    if (newLink) retireInvite(oldCode);
  }

  function handleResetInvite() {
    if (!isCurrentTripOwner) return;
    const known = Boolean((activeTrip as Partial<FirestoreTripDoc>).memberUids);
    const oldCode = activeTrip.inviteCode;
    const event = createActivityEvent({
      tripId: activeTrip.id,
      actorId: currentUser.id,
      actionType: "invite_reset",
      summary: "reset the invite link",
    });
    mutateActiveTrip((t) => ({ ...t, inviteCode: newInviteCode(), activityLog: [event, ...t.activityLog] }), false);
    showToast("The old invite link is off");
    if (known) retireInvite(oldCode);
  }

  const leaving = confirmTripAction?.kind === "leave" ? leavingFrom(confirmTripAction.trip) : null;
  const openedFlight =
    activeTrip.details?.flights.find((f) => f.id === openedFlightId) ?? null;
  const selectedItem = selectedItemId
    ? activeTrip.items.find((i) => i.id === selectedItemId) ?? null
    : null;
  if (selectedItem) lastItemRef.current = selectedItem;
  const shownItem = selectedItem ?? lastItemRef.current;
  const shownItemDay = activeTrip.days.find((d) => d.id === shownItem?.dayId);
  function openRide(start?: number) {
    setRideDraft({ dayId: activeDay.id, start: start ?? nextStart(activeTrip, activeDay, minutesIfToday(activeDay)) });
  }
  /** Dropped into the day: the stops around it say where it goes from and to */
  function dropRide({ dayId, start }: { dayId: string; start?: number }) {
    const day = activeTrip.days.find((d) => d.id === dayId);
    if (!day) return;
    const at = start ?? nextStart(activeTrip, day, minutesIfToday(day));
    setRideDraft({ dayId, start: at, ...rideEnds(withFlightStops(activeTrip), dayId, at) });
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
    addFlight: handleAddFlight,
    addLink: handleAddLink,
    addPlace: openAddPlace,
    addStop: (start?: number) => openAddPlace("places", null, start),
    addTransit: (at?: { dayId: string; start?: number }) => (at ? dropRide(at) : openRide()),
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
    moveStops: handleMoveStops,
    removeStops: handleRemoveStops,
    openStop,
    rank: handleRank,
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
    savePlace: handleSavePlace,
    searchPlaces: () => openAddPlace(),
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
            onAddTransit={on.addTransit}
            onFindSpot={on.findSpot}
            onSelectItem={on.openStop}
            onAddPlaceToDay={on.savePlace}
            onMoveItem={on.moveItem}
            onRemoveItem={on.removeItem}
            onMoveStops={on.moveStops}
            onRemoveStops={on.removeStops}
            onResizeItem={on.resizeItem}
            onDelayDay={on.delayDay}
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
              currentUserId={currentUser.id}
              rates={rates}
              tools={accountButton}
              onOpenPlace={setOpenedPlace}
              onToggleSave={on.toggleSave}
              onRank={on.rank}
              onSearch={on.searchPlaces}
            />
          </RetainedTab>
        )}

        {activeTab === "reels" && (
          <DownloadedReels
            key={activeTrip.id}
            trip={activeTrip}
            tripCities={discoveryCities}
            stops={activeTripCities}
            view={reelsView}
            onView={setReelsView}
            onShowTab={showTab}
            currentUserId={currentUser.id}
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
                  canUndo={undoStack.length > 0}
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
        toast={toast && { ...toast, canUndo: Boolean(toast.canUndo) && undoStack.length > 0 }}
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
          onRemove={handleDeleteItem}
          onSave={(item) => {
            if (rideDraft.item) handleSaveItemDetail(item, `Updated ${item.title}`);
            else scheduleItem(item, true);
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
        maxNights={activeTrip.days.length - 1}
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
        onSavePlace={(place, dayId, nights) => handleSavePlace(place, dayId, addPlaceStart, nights)}
      />

      <Sheets.Item
        open={Boolean(selectedItem)}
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
        members={activeTrip.members}
        currentUserId={currentUser.id}
        rates={rates}
        onClose={() => setSelectedItemId(null)}
        nights={shownItem ? nightsOf(activeTrip, shownItem) : 0}
        onSave={handleSaveItemDetail}
        onCopy={item => scheduleItem(item, false)}
        onDelete={handleDeleteItem}
      />

      <Sheets.Flight
        open={openedFlight !== null}
        flight={openedFlight}
        trip={activeTrip}
        firebaseUid={firebaseUid}
        currentUserId={currentUser.id}
        onClose={on.closeFlight}
        onSave={on.saveFlight}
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

      {/* TRIP SWITCHER SHEET */}
      <ModalSheet
        open={tripSwitcherOpen}
        onClose={() => setTripSwitcherOpen(false)}
        title="Your trips"
        footer={
          <div className="grid w-full gap-2">
            <button
              type="button"
              onClick={() => {
                setTripSwitcherOpen(false);
                setNewTripOpen(true);
              }}
              className="primary w-full"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New trip</span>
            </button>
            <JoinField onJoin={(code) => {
              setTripSwitcherOpen(false);
              setJoinInviteCode(code);
              setIdentityModalOpen(true);
            }} />
            <ImportTripButton onFile={(file) => {
              setTripSwitcherOpen(false);
              void handleImportTrip(file);
            }} />
          </div>
        }
      >
        <div className="slip">
          {trips.map((t) => {
            const isActive = t.id === activeTrip.id;
            const myMember = resolveMemberForTrip(t, memberIdIn(t.id), firebaseUid);
            const isOwner = isUserTripOwner(t, myMember, firebaseUid);

            return (
              <div
                key={t.id}
                className="flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveTripId(t.id);
                    setTripSwitcherOpen(false);
                  }}
                  aria-current={isActive ? "true" : undefined}
                  className="min-w-0 flex-1 py-2 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <p className="truncate font-medium text-ink">
                      {t.title}
                    </p>
                    {isActive && (
                      <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={2.5} aria-hidden="true" />
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-muted">
                    {t.subtitle || `${t.days.length} days`}
                    {untilTrip(t.startDate)}
                  </p>
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  {isActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setTripSwitcherOpen(false);
                        setEditingTrip(true);
                      }}
                      aria-label={`Edit ${t.title}`}
                      title="Edit trip"
                      className="inline-flex h-11 w-10 items-center justify-center rounded-lg text-muted hover:text-accent"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  {(!isOwner || t.members.length > 1) && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmTripAction({ kind: "leave", trip: t })
                      }
                      aria-label={`Leave ${t.title}`}
                      title="Leave trip"
                      className="inline-flex h-11 w-10 items-center justify-center rounded-lg text-muted hover:text-danger"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmTripAction({ kind: "delete", trip: t })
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

      {/* CONFIRM DELETE / LEAVE TRIP MODAL */}
      <ModalSheet
        open={Boolean(confirmTripAction)}
        onClose={() => setConfirmTripAction(null)}
        title={
          confirmTripAction?.kind === "delete"
            ? `Delete "${confirmTripAction.trip.title}"?`
            : `Leave "${confirmTripAction?.trip.title ?? ""}"?`
        }
        footer={
          confirmTripAction && (
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setConfirmTripAction(null)}
                className="secondary flex-1"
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
                className="primary sheet-danger flex-1"
              >
                {confirmTripAction.kind === "delete"
                  ? "Delete"
                  : "Leave"}
              </button>
            </>
          )
        }
      >
        {confirmTripAction && (
          <div className="space-y-4">
            {confirmTripAction.kind === "delete" ? (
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

      {identityModal}
    </div>
    </CanEdit.Provider>
    </TripMedia>
  );
}

function ImportTripButton({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="min-h-11 text-accent" onClick={() => input.current?.click()}>
        Import a trip file
      </button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // So the same file can be picked again
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}

/** For an invite that opened in the browser instead of the app on the home screen. */
function JoinField({ onJoin }: { onJoin: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [wrong, setWrong] = useState(false);
  if (!open) {
    return (
      <button type="button" className="secondary w-full" onClick={() => setOpen(true)}>
        Join with a link
      </button>
    );
  }
  const read = (text: string) => {
    const code = (/[?&]join=([^&\s]+)/.exec(text)?.[1] ?? text).trim().toUpperCase();
    // With accounts, codes are shorter, so only a whole link counts
    if (isRoomKey(code) || /[?&]join=TROUPE-\w{3,}/i.test(text)) onJoin(code);
    else setWrong(Boolean(text.trim()));
  };
  return (
    <div>
      <input
        autoFocus
        type="text"
        inputMode="url"
        autoComplete="off"
        aria-label="Invite link"
        aria-invalid={wrong}
        placeholder="Paste the invite link"
        className="sheet-field w-full"
        onChange={(e) => read(e.target.value)}
      />
      {wrong && <p role="alert" className="text-sm text-danger">That isn’t a Troupe invite link</p>}
    </div>
  );
}

const DownloadedReels = memo(function DownloadedReels({ view, onView, stops, onShowTab, ...rest }: Omit<React.ComponentProps<typeof ReelsTab>, "toggle"> & {
  view: ReelsView;
  onView: (view: ReelsView) => void;
  /** The trip's own cities, without the day trips around them */
  stops: string[];
  onShowTab: (tab: MainTab) => void;
}) {
  const { reels, reelBytes, manage } = useTripMedia();
  const props = { ...rest, toggle: <ReelsSwitchSpace /> };
  const photos = () => <PhotoCards {...props} cities={stops} onShowTab={onShowTab} />;
  // With nothing to download, the page is for reels the group shares
  if (reels || reelBytes === 0) return <ReelsSides view={view} onView={onView} photos={photos} videos={() => <ReelsTab {...props} />} />;
  const download = () => (
    <section className="reels-page winter grid place-items-center" aria-label="Reels">
      <div className="reel-filters">{props.toggle}</div>
      <div className="blank reel-blank">
        <Clapperboard aria-hidden="true" />
        <h1>Reels for your trip</h1>
        <p>Download them once and watch without internet</p>
        <button type="button" className="primary" onClick={manage}>
          Download{reelBytes ? `, from ${size(reelBytes)}` : " reels"}
        </button>
      </div>
    </section>
  );
  return <ReelsSides view={view} onView={onView} photos={photos} videos={download} />;
});
