import { loadCatalogForCities } from "@/lib/catalog-loader";
import {
  catalogPlaceToSearchResult,
  placeResultToSavedPlace,
} from "@/lib/client-services";
import { findGuide, GUIDE_SEASON } from "@/lib/guide";
import { PLACE_LIST_TEMPLATES } from "@/lib/list-templates";
import type { FlightDetail, Trip, TripMember } from "@/types/trip";

export const WINTER_TITLE = "Japan Winter '27";

// City, then where the day ends if that differs
const ROUTE: Array<[string, string?]> = [
  ["Nagoya", "Kyoto"],
  ["Kyoto"],
  ["Kyoto"],
  ["Nara"],
  ["Osaka"],
  ["Kyoto"],
  ["Kyoto", "Takayama"],
  ["Takayama"],
  ["Takayama"],
  ["Takayama", "Nagoya"],
  ["Nagoya"],
];

const FLIGHTS = [
  ["Outbound", "5J 5038", "MNL", "NGO", GUIDE_SEASON.start, "07:35", "12:35"],
  ["Return", "5J 5039", "NGO", "MNL", GUIDE_SEASON.end, "14:05", "17:55"],
] as const;

function shortId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

/** A fresh, editable copy of the winter trip with the guide's must-see places saved. */
export async function buildWinterTrip(owner: TripMember): Promise<Trip> {
  const now = new Date().toISOString();
  const id = `trip-${shortId()}`;
  const start = Date.parse(`${GUIDE_SEASON.start}T00:00:00Z`);

  const placeLists = PLACE_LIST_TEMPLATES.filter((t) => t.isEssential).map((t) => ({
    id: `list-${t.key}-${shortId()}`,
    name: t.name,
    description: t.description,
    color: t.color,
    createdBy: owner.id,
    createdAt: now,
  }));

  const { places } = await loadCatalogForCities([
    ...new Set(ROUTE.flat().filter((c) => c !== undefined)),
  ]);
  const savedPlaces = places
    .filter((p) => findGuide({ guideId: p.id })?.must)
    .map((p) => ({
      ...placeResultToSavedPlace(catalogPlaceToSearchResult(p), {
        memberId: owner.id,
        placeLists,
      }),
      id: `sp-${shortId()}`,
    }));

  const flights: FlightDetail[] = FLIGHTS.map(
    ([label, flightNumber, fromCode, toCode, date, departTime, arriveTime]) => ({
      id: `flt-${shortId()}`,
      label,
      airline: "Cebu Pacific",
      flightNumber,
      fromCode,
      toCode,
      date,
      departTime,
      arriveTime,
      addedBy: owner.id,
      addedAt: now,
    })
  );

  return {
    id,
    title: WINTER_TITLE,
    subtitle: "Kyoto → Nara → Osaka → Takayama → Nagoya",
    startDate: GUIDE_SEASON.start,
    endDate: GUIDE_SEASON.end,
    summaryCurrency: "PHP",
    inviteCode: `TROUPE-${shortId().slice(0, 6).toUpperCase()}`,
    members: [owner],
    days: ROUTE.map(([city, transferToCity], i) => ({
      id: `day-${shortId()}`,
      dayNumber: i + 1,
      date: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
      city,
      ...(transferToCity ? { transferToCity } : {}),
    })),
    placeLists,
    savedPlaces,
    items: [],
    travelSegments: {},
    details: { flights, links: [], generalNotes: "", checklist: [] },
    activityLog: [
      {
        id: `log-${shortId()}`,
        tripId: id,
        actorId: owner.id,
        actionType: "trip_created",
        summary: `Created trip ${WINTER_TITLE}`,
        createdAt: now,
      },
    ],
  };
}
