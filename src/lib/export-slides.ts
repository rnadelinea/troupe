import { airlineOf } from "@/lib/brands";
import { formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { citiesOfTrip, collectTripChecklist, slugify } from "@/lib/export-helpers";
import { EDGE, INK, MUTED, PAPER, type ExportOptions } from "@/lib/export-image";
import { SCENE_INKS, sceneImage } from "@/lib/export-scene";
import { getBasePath } from "@/lib/firebase";
import { timeInAir } from "@/lib/flights";
import { sceneFor } from "@/lib/theme";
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
  addShape: (name: string, opts: Options) => void;
  addImage: (opts: Options) => void;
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

  // Cover
  {
    const slide = deck.addSlide();
    const theme = sceneFor(citiesOfTrip(trip));
    const color = theme ? hex(SCENE_INKS[theme].print) : "FFFFFF";
    slide.background = { color: hex(theme ? SCENE_INKS[theme].sky : "#243a5e") };
    const scene = theme && (await sceneImage(theme));
    if (scene) {
      const canvas = document.createElement("canvas");
      canvas.width = 2000;
      canvas.height = 833;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = SCENE_INKS[theme].sky;
      ctx.fillRect(0, 0, 2000, 833);
      ctx.drawImage(scene, 0, 0, 2000, 833);
      slide.addImage({ data: canvas.toDataURL("image/png"), x: 0, y: 7.5 - 5.555, w: 13.333, h: 5.555 });
    }
    slide.addText(trip.title, { x: LEFT, y: 0.7, w: WIDE, h: 1, margin: 0, fontFace: FONT, fontSize: 54, bold: true, color });
    const { phpPerPerson } = computeTripMetrics(trip, rates.toPhp);
    slide.addText(
      [
        `${formatDayShortDate(trip.startDate)} – ${formatDayShortDate(trip.endDate)}`,
        trip.subtitle,
        options.includeBudget && phpPerPerson > 0 ? `${formatPhp(phpPerPerson)} per person` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      { x: LEFT, y: 1.75, w: 5.2, h: 1.25, margin: 0, valign: "top", fontFace: FONT, fontSize: 19, color }
    );
  }

  // Flights, as tickets
  const flights = options.includeFlights ? (trip.details?.flights ?? []) : [];
  for (const group of chunk(flights, 4)) {
    const slide = page("Flights");
    group.forEach((flight, i) => {
      const w = 5.72;
      const x = LEFT + (i % 2) * (w + 0.29);
      const y = 1.8 + Math.floor(i / 2) * 2.6;
      const at = (text: string, dx: number, dy: number, width: number, more: Options) =>
        slide.addText(text, { x: x + dx, y: y + dy, w: width, h: 0.35, margin: 0, fontFace: FONT, fontSize: 15, color: ink, ...more });
      slide.addShape("roundRect", { x, y, w, h: 2.35, rectRadius: 0.1, fill: { color: "FFFFFF" }, line: { color: "FFFFFF" } });
      at(airlineOf(flight.flightNumber, flight.airline).name, 0.3, 0.2, 3, { bold: true });
      at(`${formatDayWeekday(flight.date)}, ${formatDayShortDate(flight.date)}`, 3.3, 0.2, 2.12, { align: "right" });
      const air = timeInAir(flight);
      at(flight.fromCode, 0.3, 0.65, 1.7, { h: 0.55, fontSize: 32, bold: true });
      at(flight.toCode, 3.72, 0.65, 1.7, { h: 0.55, fontSize: 32, bold: true, align: "right" });
      at(air.label, 2, 0.75, 1.72, { align: "center", fontSize: 12, color: muted });
      at(flight.departTime, 0.3, 1.2, 1.7, {});
      at(flight.arriveTime + (air.nextDay ? " +1 day" : ""), 3.72, 1.2, 1.7, { align: "right" });
      slide.addShape("line", { x: x + 0.15, y: y + 1.68, w: w - 0.3, h: 0, line: { color: hex(EDGE), width: 1, dashType: "dash" } });
      at(flight.flightNumber, 0.3, 1.84, 2.5, { color: muted });
      at(flight.bookingRef ?? "", 2.92, 1.84, 2.5, { align: "right", bold: true });
    });
  }

  for (const day of trip.days) {
    const items = [...getDayAllDayItems(trip, day.id), ...getSortedDayTimedItems(trip, day.id)];
    const { phpPerPerson } = computeDayMetrics(trip, day.id, rates.toPhp);
    const title = `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}`;
    const city = day.transferToCity ? `${day.city} → ${day.transferToCity}` : day.city;
    const total = options.includeBudget && phpPerPerson > 0 ? formatPhp(phpPerPerson) : "";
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
            { text: options.includeBudget && php > 0 ? formatPhp(php) : "", options: { align: "right", bold: true } },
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
