import { formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import { tripRoute } from "@/lib/trip-route";
import { collectTripChecklist, slugify } from "@/lib/export-helpers";
import { EDGE, INK, MUTED, PAPER, type ExportOptions } from "@/lib/export-image";
import { getBasePath } from "@/lib/firebase";
import { timeInAir } from "@/lib/flights";
import { formatMinutesToTime } from "@/lib/travel";
import {
  computeDayMetrics,
  computeTripMetrics,
  formatDayShortDate,
  formatDayWeekday,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import { getEffectiveField, type ExchangeRatesState, type Trip } from "@/types/trip";

type Options = Record<string, unknown>;
type Cell = { text: string | Array<{ text: string; options?: Options }>; options?: Options };
interface Slide {
  background: { color: string };
  addText: (text: string, opts: Options) => void;
  addTable: (rows: Cell[][], opts: Options) => void;
}
type PptxConstructor = new () => {
  layout: string;
  author: string;
  title: string;
  addSlide: () => Slide;
  writeFile: (opts: { fileName: string }) => Promise<string>;
};

let loading: Promise<PptxConstructor> | null = null;

function loadPptx(): Promise<PptxConstructor> {
  const win = window as unknown as { PptxGenJS?: PptxConstructor };
  if (win.PptxGenJS) return Promise.resolve(win.PptxGenJS);
  loading ??= new Promise<PptxConstructor>((resolve, reject) => {
    const fail = () => {
      loading = null;
      reject(new Error("The slide maker didn't load"));
    };
    const script = document.createElement("script");
    script.src = `${getBasePath()}/pptxgen.bundle.js`;
    script.onload = () => (win.PptxGenJS ? resolve(win.PptxGenJS) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

const hex = (color: string) =>
  color.length === 4
    ? [...color.slice(1)].map((c) => c + c).join("")
    : color.slice(1);
// On Google Fonts, so Google Slides has it. PowerPoint falls back to its own.
const FONT = "Familjen Grotesk";
const LEFT = 0.8;
const WIDE = 11.73;

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** An editable deck in the same style as the images and PDF. */
export async function downloadGoogleSlidesDeck(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<void> {
  const Pptx = await loadPptx();
  const deck = new Pptx();
  deck.layout = "LAYOUT_WIDE";
  deck.author = "Troupe";
  deck.title = trip.title;
  const people = Math.max(1, trip.members.length);
  const ink = hex(INK);
  const muted = hex(MUTED);

  const page = (title: string, note = "", right = "") => {
    const slide = deck.addSlide();
    slide.background = { color: hex(PAPER) };
    slide.addText(title, { x: LEFT, y: 0.5, w: 8.6, h: 0.65, margin: 0, fontFace: FONT, fontSize: 32, bold: true, color: ink });
    if (note) slide.addText(note, { x: LEFT, y: 1.13, w: 8.6, h: 0.4, margin: 0, fontFace: FONT, fontSize: 16, color: muted });
    if (right) slide.addText(right, { x: LEFT + 8.6, y: 0.5, w: WIDE - 8.6, h: 0.65, margin: 0, align: "right", fontFace: FONT, fontSize: 20, bold: true, color: ink });
    return slide;
  };
  const table = (slide: Slide, rows: Cell[][], colW: number[], fontSize = 18) => {
    const none = { type: "none" };
    const rule = { type: "solid", pt: 0.75, color: hex(EDGE) };
    slide.addTable(
      rows.map((row) => row.map((cell) => ({ ...cell, options: { border: [rule, none, none, none], valign: "top", ...cell.options } }))),
      { x: LEFT, y: 1.8, w: WIDE, colW, fontFace: FONT, fontSize, color: ink, margin: [0.09, 0.1, 0.09, 0] }
    );
  };

  // The trip and its flights
  const { phpPerPerson: tripTotal } = computeTripMetrics(trip, rates.toPhp);
  const facts = [
    `${formatDayShortDate(trip.startDate)} – ${formatDayShortDate(trip.endDate)}`,
    tripRoute(trip),
    options.includeBudget && tripTotal > 0 ? `${formatHome(tripTotal, rates)} per person` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const flights = options.includeFlights ? (trip.details?.flights ?? []) : [];
  if (flights.length === 0) page(trip.title, facts);
  for (const group of chunk(flights, 9)) {
    table(
      page(trip.title, facts),
      group.map((flight) => [
        { text: `${formatDayWeekday(flight.date)}, ${formatDayShortDate(flight.date)}`, options: { color: muted } },
        {
          text: `${flight.fromCode} ${flight.departTime} → ${flight.toCode} ${flight.arriveTime}${timeInAir(flight).nextDay ? " +1" : ""}`,
          options: { bold: true },
        },
        { text: [flight.flightNumber, flight.bookingRef].filter(Boolean).join(" · "), options: { align: "right", color: muted } },
      ]),
      [2, 6.13, 3.6]
    );
  }

  for (const day of trip.days) {
    const items = [...getDayAllDayItems(trip, day.id), ...getSortedDayTimedItems(trip, day.id)];
    const { phpPerPerson } = computeDayMetrics(trip, day.id, rates.toPhp);
    const title = `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}`;
    const city = day.transferToCity ? `${day.city} → ${day.transferToCity}` : day.city;
    const total = options.includeBudget && phpPerPerson > 0 ? formatHome(phpPerPerson, rates) : "";
    if (items.length === 0) {
      page(title, city).addText("Nothing planned yet", { x: LEFT, y: 1.8, w: WIDE, h: 0.5, margin: 0, fontFace: FONT, fontSize: 17, color: muted });
    }
    for (const group of chunk(items, 5)) {
      table(
        page(title, city, total),
        group.map((item) => {
          const php = getBudgetPhpPerPerson(getEffectiveField(item.budget), people, rates.toPhp);
          const notes = options.includeNotes ? (item.notes ?? "").trim().replace(/\s+/g, " ") : "";
          const under = [
            getEffectiveField(item.location)?.address,
            notes.length > 100 ? `${notes.slice(0, 99).trimEnd()}…` : notes,
          ].filter(Boolean);
          return [
            { text: item.isAllDay ? "All day" : formatMinutesToTime(item.startMinutes), options: { color: muted } },
            {
              text: [
                { text: item.title, options: { bold: true, breakLine: under.length > 0 } },
                ...under.map((text, i) => ({ text: text!, options: { fontSize: 14, color: muted, breakLine: i < under.length - 1 } })),
              ],
            },
            { text: options.includeBudget && php > 0 ? formatHome(php, rates) : "", options: { align: "right", bold: true } },
          ];
        }),
        [1.3, 8.83, 1.6]
      );
    }
  }

  const notes = options.includeNotes ? trip.details?.generalNotes?.trim() : "";
  if (notes) {
    page("Notes").addText(notes, { x: LEFT, y: 1.6, w: WIDE, h: 5.2, margin: 0, valign: "top", fit: "shrink", fontFace: FONT, fontSize: 17, color: ink });
  }

  const checklist = options.includeChecklist ? collectTripChecklist(trip) : [];
  for (const group of chunk(checklist, 9)) {
    table(
      page("Checklist", `${checklist.filter((i) => i.isComplete).length} of ${checklist.length} done`),
      group.map((item) => [
        { text: item.isComplete ? "☑" : "☐", options: { color: muted } },
        { text: item.text, options: item.isComplete ? { color: muted } : {} },
        { text: [item.assigneeSummary, item.progress].filter(Boolean).join(" · "), options: { align: "right", color: muted, fontSize: 15 } },
      ]),
      [0.45, 8.08, 3.2]
    );
  }

  await deck.writeFile({ fileName: `${slugify(trip.title)}.pptx` });
}
