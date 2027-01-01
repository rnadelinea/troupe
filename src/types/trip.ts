export type CurrencyCode =
  | "PHP"
  | "JPY"
  | "KRW"
  | "USD"
  | "SGD"
  | "THB"
  | "TWD"
  | "HKD"
  | "EUR"
  | "GBP"
  | "AUD"
  | "VND";

export type PlaceCategory = "activity" | "food" | "sight" | "stay" | "transit" | "other";

export type TransportMode = "bus" | "ferry" | "transit" | "walk" | "drive" | "shinkansen" | "flight";

export type MemberRole = "owner" | "editor" | "viewer";

export type DataSource = "klook" | "maps" | "nominatim" | "estimate" | "manual";

export interface OverridableField<T> {
  auto: T | null;
  manual: T | null;
  isOverridden: boolean;
  source: DataSource;
  sourceLabel?: string;
  sourceUrl?: string;
  fetchedAt?: string;
  editedBy?: string;
  editedAt?: string;
}

export interface LocationValue {
  address: string;
  city: string;
  lat: number;
  lng: number;
  /** Native-script name and address typed by an editor for the driver card */
  localName?: string;
  localAddress?: string;
}

export interface BudgetValue {
  amount: number;
  currency: CurrencyCode;
  unit: "per_person" | "group_total";
}

export interface TravelTimeValue {
  minutes: number;
  distanceKm: number;
  mode: TransportMode;
  summary?: string;
}

export interface TripMember {
  id: string;
  uid?: string;
  name: string;
  initials: string;
  color: string;
  role: MemberRole;
  email: string;
  joinedAt: string;
}

/** The last train home on a day: when it goes, and how long it takes to reach it */
export interface LastTrain {
  time: string; // HH:mm; before 04:00 means just after that day's midnight
  walkMinutes: number;
  from?: string;
}

export type Rank = "S" | "A" | "B" | "C" | "D";

export interface TripDay {
  id: string;
  dayNumber: number;
  date: string; // YYYY-MM-DD
  city: string;
  transferToCity?: string;
  notes?: string;
  lastTrain?: LastTrain;
  /** Suggested rides nobody wants, each by the two stops it's between, as rideKey writes them */
  hiddenRides?: string[];
  /** Its stops stay as they are: none come, go or change time */
  locked?: boolean;
}

export interface PlaceList {
  id: string;
  name: string;
  description?: string;
  color: string;
  createdBy: string;
  createdAt: string;
}

export interface KlookPackageOption {
  id: string;
  name: string;
  description?: string;
  price: number;
  currency: CurrencyCode;
}

export interface ItemChecklistEntry {
  id: string;
  text: string;
  done: boolean;
  assigneeIds?: string[];
  checkedByIds?: string[];
  addedBy?: string;
}

export interface ItemVoucherLink {
  id: string;
  label: string;
  url: string;
}

/** A hotel stay as its booking confirmation words it. Card and member numbers are never kept. */
export interface StayBooking {
  name: string;
  /** The hotel's own script, for the driver card */
  localName?: string;
  address?: string;
  localAddress?: string;
  checkIn: string;
  checkOut: string;
  reference?: string;
  bookedWith?: string;
  phone?: string;
  /** Whose name it is under */
  guest?: string;
  room?: string;
  rooms?: number;
  adults?: number;
  children?: number;
  extraBeds?: number;
  cancellation?: string;
  included?: string;
  requests?: string;
  /** What to have ready at the desk */
  bring?: string;
  cityTax?: true;
}

export interface ImageAttachment {
  id: string;
  label: string;
  mimeType: "image/webp" | "image/jpeg" | "image/png";
  width: number;
  height: number;
  sizeBytes: number;
  uploadedBy: string;
  uploadedAt: string;
  /** Kept in Cloudflare R2. Without it, the photo is in Firestore. */
  cloud?: true;
  /** Optional scheduled stop this booking screenshot belongs to */
  stopId?: string;
  /** What the PDF this came from says about a hotel stay */
  booking?: StayBooking;
  /** Flagged when a flight upload isn't a valid boarding pass, so it stays out of Passes */
  notBoardingPass?: true;
  /** Inline preview / local-only cache (stripped before saving main trip doc to Firestore) */
  localDataUrl?: string;
}

export interface SavedPlace {
  id: string;
  name: string;
  category: PlaceCategory;
  defaultDurationMinutes: number;
  location: OverridableField<LocationValue>;
  budget: OverridableField<BudgetValue>;
  klookUrl?: string;
  klookPackageNote?: string;
  klookPackages?: KlookPackageOption[];
  notes?: string;
  checklist?: ItemChecklistEntry[];
  savedLinks?: ItemVoucherLink[];
  attachments?: ImageAttachment[];
  listIds?: string[];
  /** Entry in data/guide.json */
  guideId?: string;
  addedBy: string;
  addedAt: string;
}

export interface TransitRide {
  mode: "rail" | "bus" | "car" | "walk" | "ferry";
  operator?: string;
  /** A train's line or name, or a bus's number */
  line?: string;
  /** Where a bus is headed, as its sign says */
  route?: string;
  /** Getting to the station or stop, before it departs */
  walkMinutes?: number;
  from: string;
  to: string;
}

/** What a stop is, apart from when. A stop and its backup trade these */
export interface StopPlace {
  title: string;
  category: PlaceCategory;
  savedPlaceId?: string;
  guideId?: string;
  notes: string;
  checklist?: ItemChecklistEntry[];
  savedLinks?: ItemVoucherLink[];
  attachments?: ImageAttachment[];
  location: OverridableField<LocationValue>;
  budget: OverridableField<BudgetValue>;
  klookUrl?: string;
  klookPackages?: KlookPackageOption[];
}

/** Where to go instead if it rains */
export interface StopBackup extends StopPlace {
  /** It was the plan until the two were swapped */
  original?: true;
}

export interface ItineraryItem {
  /** One for each stop at most */
  backup?: StopBackup;
  ride?: TransitRide;
  /** A ride added just as it was suggested. Any change makes it someone's own, and it's no longer removed with its places */
  suggested?: true;
  id: string;
  dayId: string;
  savedPlaceId?: string;
  /** Entry in data/guide.json */
  guideId?: string;
  title: string;
  category: PlaceCategory;
  startMinutes: number; // minutes since 00:00 (e.g. 540 = 09:00)
  durationMinutes: number;
  isAllDay?: boolean;
  /** Settled: nothing moves or removes it until it is unlocked */
  locked?: boolean;
  /** Marked as already booked */
  booked?: boolean;
  /** A hotel is two stops, checking in and checking out, that share a stayId */
  stay?: "in" | "out";
  stayId?: string;
  /** Drawn from a flight while planning, and saved with the flight instead */
  flightPart?: FlightPart;
  flightId?: string;
  notes: string;
  checklist?: ItemChecklistEntry[];
  savedLinks?: ItemVoucherLink[];
  attachments?: ImageAttachment[];
  location: OverridableField<LocationValue>;
  budget: OverridableField<BudgetValue>;
  klookUrl?: string;
  klookPackages?: KlookPackageOption[];
  addedBy: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface TravelSegment {
  id: string; // `${fromItemId}__${toItemId}`
  fromItemId: string;
  toItemId: string;
  travelTime: OverridableField<TravelTimeValue>;
  transitFare?: OverridableField<BudgetValue>;
}

export type FlightPart = "in" | "fly" | "out";

/** Time in an airport. 0 minutes leaves it out of the plan. */
export interface AirportStep {
  /** From departure or landing to when it starts */
  offset: number;
  minutes: number;
}

export interface FlightDetail {
  id: string;
  label: string; // e.g. "Outbound" | "Return" | "Domestic"
  airline: string;
  flightNumber: string;
  fromCode: string; // e.g. "MNL"
  toCode: string; // e.g. "NRT"
  date: string; // YYYY-MM-DD
  departTime: string; // HH:mm
  arriveTime: string; // HH:mm
  bookingRef?: string;
  terminal?: string;
  /** Set once changed from the usual */
  airport?: { in?: AirportStep; out?: AirportStep };
  /** What it costs each person */
  fare?: { amount: number; currency: CurrencyCode };
  notes?: string;
  attachments?: ImageAttachment[];
  addedBy: string;
  addedAt: string;
}

export type SharedLinkTag = "reel" | "food" | "guide" | "booking" | "other";

export interface SharedLink {
  id: string;
  url: string;
  title: string;
  tag: SharedLinkTag;
  /** A video's cover, kept when it was added */
  cover?: ImageAttachment;
  note?: string;
  addedBy: string;
  addedAt: string;
}

export interface TripChecklistItem {
  id: string;
  text: string;
  done: boolean;
  assigneeIds?: string[];
  checkedByIds?: string[];
  addedBy: string;
}

export type PassCodeFormat = "QRCode" | "Aztec" | "PDF417" | "DataMatrix";

export interface PassLock {
  v: 1;
  /** Random 16-byte base64url ID used in AAD instead of trip.id (which changes on import/join) */
  id: string;
  /** Base64 16-byte PBKDF2 salt */
  salt: string;
  iterations: 600000;
  /** Base64 12-byte AES-GCM IV for the check token */
  iv: string;
  /** Base64 AES-GCM encryption of "troupe-pass-lock-v1" with AAD `lock:${id}` */
  check: string;
}

export interface SealedPassPayload {
  v: 1;
  lockId: string;
  /** Base64 12-byte AES-GCM IV */
  iv: string;
  /** Base64 binary payload ciphertext + 16-byte GCM tag */
  ct: string;
}

export interface SavedPassCode {
  id: string;
  label: string;
  format: PassCodeFormat;
  /** Base64 of the exact bytes, as some codes aren't text (empty string when sealed) */
  data: string;
  /** The squares, one bit each, so showing it needs no download (empty string when sealed) */
  modules: string;
  width: number;
  height: number;
  /** Present when encrypted under a trip pass lock */
  sealed?: SealedPassPayload;
  /** One of these at most */
  stopId?: string;
  flightId?: string;
  addedBy: string;
  addedAt: string;
}

export interface TripDetails {
  flights: FlightDetail[];
  links: SharedLink[];
  generalNotes: string;
  checklist: TripChecklistItem[];
  bookingScreenshots?: ImageAttachment[];
  savedCodes?: SavedPassCode[];
}

export type ActivityActionType =
  | "trip_created"
  | "member_invited"
  | "member_left"
  | "member_removed"
  | "member_role_changed"
  | "invite_reset"
  | "day_city_updated"
  | "list_created"
  | "list_updated"
  | "list_deleted"
  | "place_saved"
  | "place_removed"
  | "place_list_updated"
  | "item_scheduled"
  | "item_moved"
  | "item_resized"
  | "item_updated"
  | "item_deleted"
  | "field_overridden"
  | "field_refetched"
  | "travel_updated"
  | "flight_added"
  | "flight_updated"
  | "flight_removed"
  | "link_shared"
  | "link_removed"
  | "trip_updated"
  | "trip_notes_updated";

export interface ActivityEvent {
  id: string;
  tripId: string;
  actorId: string;
  actionType: ActivityActionType;
  dayId?: string;
  entityTitle?: string;
  /** The member it was done to */
  memberId?: string;
  /** The invite code someone joined with. firestore.rules checks it against the trip's current one. */
  code?: string;
  summary: string;
  detail?: string;
  createdAt: string;
}

export interface Trip {
  id: string;
  title: string;
  subtitle?: string;
  startDate: string;
  endDate: string;
  summaryCurrency: "PHP";
  inviteCode: string;
  /** Set once the trip is shared: the room its companions meet in */
  syncKey?: string;
  members: TripMember[];
  days: TripDay[];
  placeLists: PlaceList[];
  savedPlaces: SavedPlace[];
  items: ItineraryItem[];
  /** How each person ranks each place, by member and place */
  tiers?: Record<string, Rank>;
  travelSegments: Record<string, TravelSegment>;
  details: TripDetails;
  /** Top-level so older app versions rebuilding `details` never erase it */
  passLock?: PassLock;
  activityLog: ActivityEvent[];
}

export interface ExchangeRatesState {
  /** What this person's totals are shown in */
  home: CurrencyCode;
  base: "PHP";
  /** Value of 1 unit of foreign currency in PHP (e.g. 1 JPY = 0.375 PHP) */
  toPhp: Record<CurrencyCode, number>;
  updatedAt: string;
  source: "live" | "fallback";
}

export function getEffectiveField<T>(field: OverridableField<T>): T | null {
  if (field.isOverridden && field.manual !== null) {
    return field.manual;
  }
  return field.auto ?? field.manual;
}
