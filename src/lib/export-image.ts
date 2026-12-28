import { tripRoute } from "@/lib/trip-route";
import { withFlightStops } from "@/lib/bookings";
import { formatCurrency, formatHome, getBudgetPhpPerPerson } from "@/lib/currency";
import { collectTripChecklist, slugify, type ChecklistExportItem } from "@/lib/export-helpers";
import { timeInAir } from "@/lib/flights";
import { RIDE_ART, rideFacts, type RideFacts } from "@/lib/ride";
import { formatMinutesToTime } from "@/lib/travel";
import {
  computeDayMetrics,
  computeTripMetrics,
  formatDayShortDate,
  formatDayWeekday,
  getDayAllDayItems,
  getSortedDayTimedItems,
} from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type ItineraryItem,
  type Trip,
  type TripDay,
} from "@/types/trip";

export interface ExportOptions {
  includeBudget: boolean;
  includeNotes: boolean;
  includeFlights: boolean;
  includeChecklist: boolean;
}

// The app's own light colors, on white so it prints without a tint
export const PAPER = "#fff";
export const INK = "#1b2230";
export const MUTED = "#5d6470";
export const EDGE = "#d3d4ce";
const LINE = "#e3e3dd";
const RIDE_INK = "#243a5e";
const FAMILY = 'Familjen, -apple-system, "Segoe UI", system-ui, sans-serif';
export const MAX_CANVAS_AREA = 16_000_000;

/** Caps canvas pixel area under mobile Safari's ~16M px^2 limit. */
export function safeCanvasScale(width: number, height: number, scale = 1): number {
  const area = width * height * scale * scale;
  if (!Number.isFinite(area) || area <= 0 || area <= MAX_CANVAS_AREA) return scale;
  return Math.sqrt(MAX_CANVAS_AREA / (width * height));
}

export interface PlacedText {
  text: string;
  x: number;
  y: number;
  size: number;
}
/** One page: its picture, and where its words are, so a PDF can still be searched. */
export interface ExportPage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  texts: PlacedText[];
}
interface Block {
  height: number;
  /** Stays on the same page as the block after it */
  keep?: boolean;
  /** Vertical spacer only; a page with nothing else is dropped */
  blank?: boolean;
  draw: (pen: Pen, y: number) => void;
}
type Weight = 400 | 500 | 600 | 700;

class Pen {
  texts: PlacedText[] = [];
  readonly ctx: CanvasRenderingContext2D;
  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  text(
    text: string,
    x: number,
    y: number,
    size: number,
    { weight = 400, color = INK, align = "left" }: {
      weight?: Weight;
      color?: string;
      align?: "left" | "right" | "center";
    } = {}
  ) {
    const { ctx } = this;
    ctx.font = `${weight} ${size}px ${FAMILY}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    const width = ctx.measureText(text).width;
    this.texts.push({
      text,
      x: align === "left" ? x : align === "right" ? x - width : x - width / 2,
      y,
      size,
    });
    return width;
  }

  line(x: number, y: number, to: number, color = LINE, dash: number[] = []) {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(to, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Breaks text to a width. Past `max` lines it ends in an ellipsis. */
export function wrap(
  ctx: { font: string; measureText(text: string): { width: number } },
  text: string,
  width: number,
  size: number,
  weight: Weight,
  max = Infinity
): string[] {
  ctx.font = `${weight} ${size}px ${FAMILY}`;
  const fits = (s: string) => ctx.measureText(s).width <= width;
  const lines: string[] = [];
  for (const paragraph of text.split(/\n+/)) {
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      if (!word) continue;
      const longer = line ? `${line} ${word}` : word;
      if (fits(longer)) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      // Japanese and long addresses have no spaces to break at
      while (line.length > 1 && !fits(line)) {
        const chars = [...line];
        if (chars.length <= 1) break;
        let cut = chars.length - 1;
        while (cut > 1 && !fits(chars.slice(0, cut).join(""))) cut--;
        cut = Math.max(1, cut);
        lines.push(chars.slice(0, cut).join(""));
        line = chars.slice(cut).join("");
      }
    }
    if (line) lines.push(line);
  }
  if (lines.length <= max) return lines;
  const lastChars = [...lines[max - 1]];
  while (lastChars.length > 0 && !fits(`${lastChars.join("")}…`)) lastChars.pop();
  return [...lines.slice(0, max - 1), `${lastChars.join("").trimEnd()}…`];
}

const cityLine = (day: TripDay) =>
  day.transferToCity ? `${day.city} → ${day.transferToCity}` : day.city;
const dates = (trip: Trip) =>
  `${formatDayShortDate(trip.startDate)} – ${formatDayShortDate(trip.endDate)}`;
const longDay = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });

/** Lays blocks out for one width. Images use one tall page, a PDF uses A4 pages. */
class Layout {
  readonly blocks: Block[] = [];
  private readonly measure = document.createElement("canvas").getContext("2d")!;
  readonly trip: Trip;
  readonly rates: ExchangeRatesState;
  readonly options: ExportOptions;
  readonly width: number;
  readonly logos: Map<string, HTMLImageElement>;
  readonly left: number;
  readonly right: number;
  private readonly planned: Trip;

  constructor(
    trip: Trip,
    rates: ExchangeRatesState,
    options: ExportOptions,
    width: number,
    logos: Map<string, HTMLImageElement> = new Map()
  ) {
    this.trip = trip;
    this.rates = rates;
    this.options = options;
    this.width = width;
    this.logos = logos;
    this.planned = options.includeFlights ? withFlightStops(trip) : trip;
    this.left = Math.round(width * 0.06);
    this.right = width - this.left;
  }

  gap(height: number, keep = false) {
    this.blocks.push({ height, keep, blank: true, draw: () => {} });
  }

  header(title: string, facts: string[]) {
    const { left } = this;
    const room = this.right - left;
    this.gap(52);
    for (const line of wrap(this.measure, title, room, 52, 700, 2)) {
      this.blocks.push({
        height: 60,
        draw: (pen, y) => void pen.text(line, left, y + 48, 52, { weight: 700 }),
      });
    }
    this.gap(4);
    this.paragraph(facts.join(" · "), 28);
    this.gap(28);
  }

  heading(title: string, note = "", right = "") {
    const { left } = this;
    this.blocks.push({
      height: 74,
      keep: true,
      draw: (pen, y) => {
        const width = pen.text(title, left, y + 40, 38, { weight: 700 });
        if (note) pen.text(note, left + width + 16, y + 40, 28, { color: MUTED });
        if (right) pen.text(right, this.right, y + 40, 28, { weight: 600, align: "right" });
        pen.line(left, y + 60, this.right, EDGE);
      },
    });
  }

  flights() {
    const flights = this.options.includeFlights ? (this.trip.details?.flights ?? []) : [];
    if (flights.length === 0) return;
    this.heading("Flights");
    for (const flight of flights) {
      this.blocks.push({
        height: 46,
        draw: (pen, y) => {
          const { dayOffset } = timeInAir(flight);
          const plus = dayOffset > 0 ? ` +${dayOffset}` : "";
          pen.text(`${formatDayWeekday(flight.date)}, ${formatDayShortDate(flight.date)}`, this.left, y + 28, 27, { color: MUTED });
          pen.text(
            `${flight.fromCode} ${flight.departTime} → ${flight.toCode} ${flight.arriveTime}${plus}`,
            this.left + 190, y + 28, 29, { weight: 600 }
          );
          pen.text(
            [flight.flightNumber, flight.bookingRef].filter(Boolean).join(" · "),
            this.right, y + 28, 26, { color: MUTED, align: "right" }
          );
        },
      });
    }
    this.gap(28);
  }

  /** `detail` adds addresses, notes, the original price and the way to the next stop. */
  day(day: TripDay, detail: boolean) {
    const { trip, rates, options, left } = this;
    const people = Math.max(1, trip.members.length);
    // The flight itself. Check-in and bags are yours to plan, and what runs past midnight was said the day before
    const timed = getSortedDayTimedItems(this.planned, day.id).filter(
      (i) => !i.flightPart || (i.flightPart === "fly" && !i.id.endsWith("~on"))
    );
    const items = [...getDayAllDayItems(trip, day.id), ...timed];
    const column = left + 132;

    if (detail && options.includeNotes && day.notes?.trim()) {
      this.paragraph(day.notes, 26, true);
      this.gap(20, true);
    }
    if (items.length === 0) this.paragraph("Nothing planned yet", 27);

    items.forEach((item, i) => {
      const budget = getEffectiveField(item.budget);
      const php = options.includeBudget
        ? getBudgetPhpPerPerson(budget, people, rates.toPhp)
        : 0;
      const price = php > 0 ? formatHome(php, rates) : "";
      const local =
        detail && price && budget && budget.currency !== "PHP"
          ? formatCurrency(budget.amount, budget.currency)
          : "";
      const ride = rideFacts(item, trip.details?.flights.find((f) => f.id === item.flightId));
      if (ride) {
        this.ride(item, ride, column, price, detail, i === 0, i === items.length - 1);
        return;
      }
      const room = this.right - column;
      const title = wrap(this.measure, item.title, room - (price ? 160 : 0), 29, 600, 2);
      const address = detail ? getEffectiveField(item.location)?.address?.trim() : "";
      const under = address ? wrap(this.measure, address, room - (local ? 160 : 0), 24, 400, 1) : [];
      const notes =
        detail && options.includeNotes && item.notes?.trim()
          ? wrap(this.measure, item.notes, room, 24, 400, 4)
          : [];
      const body = title.length * 37 + (under.length + notes.length) * 32;
      this.blocks.push({
        height: body + (detail ? 28 : 18),
        draw: (pen, y) => {
          pen.text(item.isAllDay ? "All day" : formatMinutesToTime(item.startMinutes), left, y + 28, 27, { color: MUTED });
          let at = y - 9;
          for (const line of title) pen.text(line, column, (at += 37), 29, { weight: 600 });
          if (price) pen.text(price, this.right, y + 28, 28, { weight: 600, align: "right" });
          if (local) pen.text(local, this.right, y + 61, 23, { color: MUTED, align: "right" });
          at += 1;
          for (const line of [...under, ...notes]) pen.text(line, column, (at += 32), 24, { color: MUTED });
        },
      });
    });
    this.gap(28);
  }

  /** One slim line between two places, as in the app: its mark, how long, the way and the times. */
  private ride(item: ItineraryItem, ride: RideFacts, column: number, price: string, detail: boolean, first: boolean, last: boolean) {
    const { left, right, measure } = this;
    const size = 23;
    const known = Boolean(ride.from && ride.to);
    const logo = this.logos.get(item.id);
    const times = `${ride.departs}–${ride.arrives}`;
    const lead = [ride.duration, price].filter(Boolean).join(" · ");
    const inner = column + 42;
    measure.font = `400 ${size}px ${FAMILY}`;
    const timesWidth = measure.measureText(times).width;
    measure.font = `600 ${size}px ${FAMILY}`;
    const start = inner + (lead ? measure.measureText(lead).width + 14 : 0);
    const way = known ? [ride.service, `${ride.from} → ${ride.to}`].filter(Boolean).join(" · ") : ride.service || ride.label;
    // Paper can't be tapped for the rest, so a long one goes on to a second line
    const lines = wrap(measure, way, Math.max(size * 2, right - timesWidth - 24 - start), size, 400, 2);
    const notes = detail && this.options.includeNotes && item.notes?.trim()
      ? wrap(measure, item.notes, right - inner, 22, 400, 2)
      : [];
    const height = (lines.length + notes.length) * 30;
    this.blocks.push({
      height: height + (detail ? 26 : 16),
      draw: (pen, y) => {
        const { ctx } = pen;
        // The way on, under the times of the stops
        ctx.strokeStyle = "#b3b7bf";
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 6]);
        ctx.beginPath();
        // Closed in a ring where the day starts or ends with it
        const ring = y + 15;
        ctx.moveTo(left + 34, first ? ring + 8 : last ? y - 12 : y);
        ctx.lineTo(left + 34, last ? ring - 8 : y + height + (first ? 12 : 0));
        if (!(first && last)) ctx.stroke();
        ctx.setLineDash([]);
        if (first || last) {
          ctx.strokeStyle = MUTED;
          ctx.beginPath();
          ctx.arc(left + 34, ring, 6.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (logo) {
          const by = 28 / Math.max(logo.naturalWidth || 1, logo.naturalHeight || 1);
          const [w, h] = [(logo.naturalWidth || 1) * by, (logo.naturalHeight || 1) * by];
          ctx.drawImage(logo, column + 14 - w / 2, y + 15 - h / 2, w, h);
        } else {
          const { solid, turn } = RIDE_ART[ride.mode];
          ctx.save();
          ctx.translate(column + 14, y + 15);
          if (turn) ctx.rotate((turn * Math.PI) / 180);
          ctx.scale(28 / 24, 28 / 24);
          ctx.translate(-12, -12);
          ctx.fillStyle = RIDE_INK;
          ctx.fill(new Path2D(solid), "evenodd");
          ctx.restore();
        }
        if (lead) pen.text(lead, inner, y + 23, size, { weight: 600, color: RIDE_INK });
        lines.forEach((line, n) => pen.text(line, start, y + 23 + n * 30, size, { color: MUTED }));
        notes.forEach((line, n) => pen.text(line, inner, y + 23 + (lines.length + n) * 30, 22, { color: MUTED }));
        pen.text(times, right, y + 23, size, { color: MUTED, align: "right" });
      },
    });
  }

  dayHeading(day: TripDay) {
    const { phpPerPerson } = computeDayMetrics(this.trip, day.id, this.rates.toPhp);
    this.heading(
      `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}`,
      cityLine(day),
      this.options.includeBudget && phpPerPerson > 0 ? formatHome(phpPerPerson, this.rates) : ""
    );
  }

  paragraph(text: string, size: number, keep = false) {
    for (const line of wrap(this.measure, text, this.right - this.left, size, 400)) {
      this.blocks.push({
        height: size * 1.4,
        keep,
        draw: (pen, y) => void pen.text(line, this.left, y + size, size, { color: MUTED }),
      });
    }
  }

  notes() {
    const notes = this.options.includeNotes && this.trip.details?.generalNotes?.trim();
    if (!notes) return;
    this.heading("Notes");
    this.paragraph(notes, 26);
    this.gap(36);
  }

  checklist(items: ChecklistExportItem[], heading = true) {
    if (items.length === 0) return;
    const { left } = this;
    if (heading) {
      this.heading("Checklist", `${items.filter((i) => i.isComplete).length}/${items.length}`);
    }
    for (const item of items) {
      const lines = wrap(this.measure, item.text, this.right - left - 50, 28, 500, 3);
      const meta = [item.context, item.assigneeSummary, item.progress].filter(Boolean).join(" · ");
      this.blocks.push({
        height: lines.length * 36 + (meta ? 32 : 0) + 20,
        draw: (pen, y) => {
          const { ctx } = pen;
          ctx.beginPath();
          ctx.roundRect(left + 1, y + 6, 26, 26, 6);
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = "#8d939c";
          if (item.isComplete) {
            ctx.moveTo(left + 7, y + 19);
            ctx.lineTo(left + 12, y + 25);
            ctx.lineTo(left + 21, y + 13);
          }
          ctx.stroke();
          let at = y - 8;
          const color = item.isComplete ? MUTED : INK;
          for (const line of lines) pen.text(line, left + 50, (at += 36), 28, { weight: 500, color });
          if (meta) pen.text(wrap(ctx, meta, this.right - left - 50, 23, 400, 1)[0], left + 50, at + 32, 23, { color: MUTED });
        },
      });
    }
    this.gap(28);
  }

  /** With no page height, everything goes on one page as tall as it needs. */
  pages(scale: number, pageHeight?: number): ExportPage[] {
    const margin = 90;
    const sheets: Block[][] = [[]];
    let used = 0;
    this.blocks.forEach((block, i) => {
      if (pageHeight) {
        let needed = block.height;
        for (let n = i; this.blocks[n]?.keep; n++) needed += this.blocks[n + 1]?.height ?? 0;
        if (sheets[sheets.length - 1].length > 0 && used + needed > pageHeight - margin) {
          sheets.push([]);
          used = margin;
        }
      }
      sheets[sheets.length - 1].push(block);
      used += block.height;
    });
    const height = pageHeight ?? Math.ceil(used + 30);
    // A page holding only the space after the last block
    const kept = sheets.filter((s, i) => i === 0 || s.some((b) => !b.blank));
    const effectiveScale = safeCanvasScale(this.width, height, scale);
    return kept.map((sheet, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(this.width * effectiveScale));
      canvas.height = Math.max(1, Math.floor(height * effectiveScale));
      const pen = new Pen(canvas.getContext("2d")!);
      pen.ctx.scale(canvas.width / this.width, canvas.height / height);
      pen.ctx.fillStyle = PAPER;
      pen.ctx.fillRect(0, 0, this.width, height);
      let y = i === 0 ? 0 : margin;
      for (const block of sheet) {
        block.draw(pen, y);
        y += block.height;
      }
      if (pageHeight && kept.length > 1) {
        pen.text(`${i + 1} of ${kept.length}`, this.right, height - 42, 21, { color: MUTED, align: "right" });
        pen.text(this.trip.title, this.left, height - 42, 21, { color: MUTED });
      }
      return { canvas, width: this.width, height, texts: pen.texts };
    });
  }
}

/** Canvas text doesn't wait for a web font, so ask for it first. */
async function fontsReady() {
  await Promise.all(
    [400, 500, 600, 700].map((w) => document.fonts.load(`${w} 30px Familjen`, "A₱–"))
  ).catch(() => {});
}

/** The railways' logos, loaded before anything is drawn. A missing one leaves the plain train. */
async function loadLogos(trip: Trip): Promise<Map<string, HTMLImageElement>> {
  const { railwayLogo } = await import("@/lib/brands");
  const logoOf = (item: ItineraryItem) =>
    item.flightPart || (item.ride && item.ride.mode !== "rail")
      ? undefined
      : railwayLogo(item.ride ? `${item.ride.operator ?? ""} ${item.ride.line ?? ""}` : item.title);
  const transit = trip.items.filter((i) => i.category === "transit");
  const urls = new Set(transit.map(logoOf));
  const byUrl = new Map<string, HTMLImageElement>();
  await Promise.all(
    [...urls].map(async (url) => {
      if (!url) return;
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        byUrl.set(url, image);
      } catch {}
    })
  );
  const loaded = new Map<string, HTMLImageElement>();
  for (const item of transit) {
    const url = logoOf(item);
    const image = url ? byUrl.get(url) : undefined;
    if (image) loaded.set(item.id, image);
  }
  return loaded;
}

function tripLines(trip: Trip, rates: ExchangeRatesState, options: ExportOptions): string[] {
  const people = trip.members.length;
  const { phpPerPerson } = computeTripMetrics(trip, rates.toPhp);
  return [
    [dates(trip), people > 1 ? `${people} people` : ""].filter(Boolean).join(" · "),
    tripRoute(trip),
    options.includeBudget && phpPerPerson > 0 ? `${formatHome(phpPerPerson, rates)} per person` : "",
  ].filter(Boolean);
}

export async function renderTripImage(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<string> {
  await fontsReady();
  const layout = new Layout(trip, rates, options, 1080, await loadLogos(trip));
  layout.header(trip.title, tripLines(trip, rates, options));
  layout.flights();
  for (const day of trip.days) {
    layout.dayHeading(day);
    layout.day(day, false);
  }
  layout.notes();
  if (options.includeChecklist) layout.checklist(collectTripChecklist(trip));
  return layout.pages(1)[0].canvas.toDataURL("image/png");
}

export async function renderDayImage(
  trip: Trip,
  day: TripDay,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<string> {
  await fontsReady();
  const layout = new Layout(trip, rates, options, 1080, await loadLogos(trip));
  const index = trip.days.findIndex((d) => d.id === day.id);
  const { phpPerPerson } = computeDayMetrics(trip, day.id, rates.toPhp);
  layout.header(
    longDay.format(new Date(`${day.date}T12:00:00Z`)),
    [
      `${formatDayShortDate(day.date)} · Day ${index + 1} of ${trip.days.length}`,
      cityLine(day),
      options.includeBudget && phpPerPerson > 0 ? `${formatHome(phpPerPerson, rates)} per person` : "",
    ].filter(Boolean)
  );
  layout.day(day, true);
  if (options.includeChecklist) layout.checklist(collectTripChecklist(trip, day.id));
  return layout.pages(1)[0].canvas.toDataURL("image/png");
}

export async function renderChecklistImage(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<string> {
  await fontsReady();
  const items = collectTripChecklist(trip);
  const layout = new Layout(trip, rates, { ...options, includeBudget: false }, 1080);
  layout.header("Checklist", [
    trip.title,
    `${items.filter((i) => i.isComplete).length} of ${items.length} done`,
  ]);
  layout.checklist(items, false);
  return layout.pages(1)[0].canvas.toDataURL("image/png");
}

/** The whole trip in full, on A4 pages. */
export async function renderTripPages(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<ExportPage[]> {
  await fontsReady();
  const width = 1700;
  const layout = new Layout(trip, rates, options, width, await loadLogos(trip));
  layout.header(trip.title, tripLines(trip, rates, options));
  layout.flights();
  for (const day of trip.days) {
    layout.dayHeading(day);
    layout.day(day, true);
  }
  layout.notes();
  if (options.includeChecklist) layout.checklist(collectTripChecklist(trip));
  return layout.pages(1.1, Math.round((width * 297) / 210));
}

export function downloadDataUrl(dataUrl: string, name: string) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${slugify(name)}.png`;
  a.click();
}
