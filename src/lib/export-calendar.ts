import { lastTrainTimes, leaveLabel, toMinutes, walkTo } from "@/lib/day-plan";
import { downloadBlob } from "@/lib/download";
import { addDays, flightInstants } from "@/lib/flights";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import { rideDirectionsUrl, rideFacts, rideRoute } from "@/lib/ride";
import { zonedInstant, zoneForAirport, zoneForCity } from "@/lib/timezones";
import { getEffectiveField, type Trip, type TripDay } from "@/types/trip";

const escapeText = (value: string) =>
  value.replace(/([\\,;])/g, "\\$1").replace(/\r\n?|\n/g, "\\n");

const compact = (date: Date) =>
  date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

const utf8 = new TextEncoder();

/** RFC 5545 lines hold at most 75 bytes. */
function fold(line: string): string {
  let out = "";
  let bytes = 0;
  for (const symbol of line) {
    const size = utf8.encode(symbol).length;
    if (bytes + size > 75) {
      out += "\r\n ";
      bytes = 1;
    }
    out += symbol;
    bytes += size;
  }
  return out;
}

/** With no known zone, the time stays "floating": whatever the phone's clock says. */
function stamp(date: string, minutes: number, zone: string | null): string {
  if (zone) return compact(zonedInstant(date, minutes, zone));
  return compact(
    new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000)
  ).replace("Z", "");
}

const nextDate = (date: string): string => addDays(date, 1);

function event(
  uid: string,
  now: string,
  when: string[],
  text: { title: string; location?: string; details?: Array<string | undefined> },
  extra: string[] = []
): string[] {
  const details = (text.details ?? []).filter(Boolean).join("\n\n");
  return [
    "BEGIN:VEVENT",
    `UID:${uid}@troupe`,
    `DTSTAMP:${now}`,
    ...when,
    `SUMMARY:${escapeText(text.title)}`,
    ...(text.location ? [`LOCATION:${escapeText(text.location)}`] : []),
    ...(details ? [`DESCRIPTION:${escapeText(details)}`] : []),
    ...extra,
    "END:VEVENT",
  ];
}

function lastTrainEvent(trip: Trip, day: TripDay, zone: string | null, now: string) {
  const last = day.lastTrain!;
  const { leave, train } = lastTrainTimes(last);
  const title = `Leave for the last train, ${last.time}`;
  const alarm = (trigger: string, words: string) => [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeText(words)}`,
    `TRIGGER:${trigger}`,
    "END:VALARM",
  ];
  return event(
    `${trip.id}-last-${day.id}`,
    now,
    [
      `DTSTART:${stamp(day.date, leave, zone)}`,
      `DTEND:${stamp(day.date, train, zone)}`,
    ],
    { title, location: last.from },
    [
      ...alarm("-PT15M", "Leave in 15 minutes for the last train"),
      ...alarm("PT0M", title),
    ]
  );
}

export function buildTripCalendar(
  trip: Trip,
  opts: { includeNotes: boolean; includeFlights: boolean },
  at = new Date()
): string {
  const now = compact(at);
  const lines: string[] = [];

  for (const day of trip.days) {
    for (const item of trip.items.filter((i) => i.dayId === day.id)) {
      const loc = getEffectiveField(item.location);
      const zone = zoneForCity(loc?.city) ?? zoneForCity(day.city);
      const when = item.isAllDay
        ? [
            `DTSTART;VALUE=DATE:${day.date.replaceAll("-", "")}`,
            `DTEND;VALUE=DATE:${nextDate(day.date).replaceAll("-", "")}`,
          ]
        : [
            `DTSTART:${stamp(day.date, item.startMinutes, zone)}`,
            `DTEND:${stamp(day.date, item.startMinutes + item.durationMinutes, zone)}`,
          ];
      const ride = rideFacts(item);
      const known = ride && ride.from && ride.to;
      lines.push(
        ...event(`${trip.id}-${item.id}`, now, when, ride ? {
          // The kind of ride comes first, so it stands out from the places around it
          title: `${ride.label}: ${rideRoute(ride)}`,
          location: ride.from || loc?.address,
          details: [
            [known ? ride.service : "", walkTo(item) ? `Leave ${leaveLabel(item)}, ${walkTo(item)} min walk` : "", `${ride.departs}–${ride.arrives}, ${ride.duration}`].filter(Boolean).join("\n"),
            opts.includeNotes ? item.notes : undefined,
            known ? rideDirectionsUrl(ride, day.city) : undefined,
          ],
        } : {
          title: item.title,
          location: loc?.address,
          details: [
            opts.includeNotes ? item.notes : undefined,
            buildSinglePlaceMapsUrl(item.title, loc),
          ],
        })
      );
    }
    if (day.lastTrain) {
      lines.push(...lastTrainEvent(trip, day, zoneForCity(day.city), now));
    }
  }

  if (opts.includeFlights) {
    for (const f of trip.details?.flights ?? []) {
      if (!f.departTime) continue;
      const instants = flightInstants(f);
      const departMin = toMinutes(f.departTime);
      if (!instants && (!Number.isFinite(departMin) || !Number.isFinite(Date.parse(`${f.date}T00:00:00Z`)))) continue;
      const fromZone = zoneForAirport(f.fromCode);
      const who = [f.airline, f.flightNumber].map((s) => s?.trim()).filter(Boolean).join(" ");
      const route = `${f.fromCode} to ${f.toCode}`;
      const title = who ? `${who}, ${route}` : route;
      lines.push(
        ...event(
          `${trip.id}-${f.id}`,
          now,
          instants
            ? [`DTSTART:${compact(instants.left)}`, `DTEND:${compact(instants.landed)}`]
            : [`DTSTART:${stamp(f.date, departMin, fromZone)}`],
          {
            title,
            location: f.fromCode,
            details: [
              f.bookingRef ? `Booking reference: ${f.bookingRef}` : undefined,
              f.terminal,
              opts.includeNotes ? f.notes : undefined,
            ],
          }
        )
      );
    }
  }

  return (
    ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Troupe//Itinerary//EN", ...lines, "END:VCALENDAR"]
      .map(fold)
      .join("\r\n") + "\r\n"
  );
}

export function downloadTripCalendar(
  trip: Trip,
  opts: { includeNotes: boolean; includeFlights: boolean }
): void {
  const filename = `${trip.title.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "trip"}.ics`;
  downloadBlob(
    new Blob([buildTripCalendar(trip, opts)], {
      type: "text/calendar;charset=utf-8",
    }),
    filename
  );
}
