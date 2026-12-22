import { airlineOf } from "@/lib/brands";
import { formatCurrency, formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import { citiesOfTrip, collectTripChecklist, slugify, type ChecklistExportItem } from "@/lib/export-helpers";
import { loadImage, SCENE_INKS, sceneImage } from "@/lib/export-scene";
import { timeInAir } from "@/lib/flights";
import { sceneFor } from "@/lib/theme";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  computeDayMetrics,
  computeTripMetrics,
  formatDayShortDate,
  formatDayWeekday,
  getDayAllDayItems,
  getSortedDayTimedItems,
  resolveTravelSegment,
} from "@/lib/trip-helpers";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type FlightDetail,
  type Trip,
  type TripDay,
} from "@/types/trip";

export interface ExportOptions {
  includeBudget: boolean;
  includeNotes: boolean;
  includeFlights: boolean;
  includeChecklist: boolean;
}

// The app's own light colors
export const PAPER = "#f7f7f4";
export const INK = "#1b2230";
export const MUTED = "#5d6470";
export const EDGE = "#d3d4ce";
const LINE = "#e3e3dd";
const FAMILY = 'Familjen, -apple-system, "Segoe UI", system-ui, sans-serif';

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
  draw: (pen: Pen, y: number) => void;
}
type Weight = 400 | 500 | 600 | 700;

class Pen {
  texts: PlacedText[] = [];
  constructor(readonly ctx: CanvasRenderingContext2D) {}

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
function wrap(
  ctx: CanvasRenderingContext2D,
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
      const longer = line ? `${line} ${word}` : word;
      if (fits(longer)) {
        line = longer;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      // Japanese and long addresses have no spaces to break at
      while (!fits(line)) {
        let cut = line.length - 1;
        while (cut > 1 && !fits(line.slice(0, cut))) cut--;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line) lines.push(line);
  }
  if (lines.length <= max) return lines;
  let last = lines[max - 1];
  while (last && !fits(`${last}…`)) last = last.slice(0, -1);
  return [...lines.slice(0, max - 1), `${last.trimEnd()}…`];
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
  readonly left: number;
  readonly right: number;

  constructor(
    readonly trip: Trip,
    readonly rates: ExchangeRatesState,
    readonly options: ExportOptions,
    readonly width: number
  ) {
    this.left = Math.round(width * 0.06);
    this.right = width - this.left;
  }

  gap(height: number) {
    this.blocks.push({ height, draw: () => {} });
  }

  async header(title: string, facts: string[], share?: number) {
    const { trip, width, left } = this;
    const theme = sceneFor(citiesOfTrip(trip));
    const image = theme && (await sceneImage(theme, share));
    const color = theme ? SCENE_INKS[theme].print : "#fff";
    const titleLines = wrap(this.measure, title, width - left * 2, 74, 700, 2);
    // Narrow enough to stay clear of the mountain
    const lines = facts.flatMap((fact) =>
      wrap(this.measure, fact, image ? width * 0.4 : width - left * 2, 30, 700)
    );
    const textHeight = 66 + titleLines.length * 78 + lines.length * 42;
    const tall = (width * 150) / 360;
    // Room for the words above what stands on the ground, and for the whole sun
    const height = image ? Math.max(textHeight + tall * 0.42 + 24, tall * 1.08) : textHeight + 30;
    this.blocks.push({
      height,
      draw: ({ ctx }, y) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, y, width, height);
        ctx.clip();
        ctx.fillStyle = theme ? SCENE_INKS[theme].sky : "#243a5e";
        ctx.fillRect(0, y, width, height);
        if (image) {
          ctx.drawImage(image, 0, y + height - tall, width, tall);
        }
        ctx.restore();
      },
    });
    // The words go on top, as a block of no height
    this.blocks.push({
      height: 0,
      draw: (pen, y) => {
        let at = y - height + 56;
        for (const line of titleLines) pen.text(line, left, (at += 74), 74, { weight: 700, color });
        at += 12;
        for (const line of lines) {
          pen.text(line, left, (at += 42), 30, { weight: line.startsWith("₱") ? 700 : 500, color });
        }
      },
    });
    this.gap(44);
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

  async flights() {
    const flights = this.options.includeFlights ? (this.trip.details?.flights ?? []) : [];
    if (flights.length === 0) return;
    const drawn = await Promise.all(
      flights.map(async (flight) => {
        const airline = airlineOf(flight.flightNumber, flight.airline);
        return { flight, airline, logo: airline.logo ? await loadImage(airline.logo) : null };
      })
    );
    const between = 20;
    const across = flights.length === 1 ? 1 : 2;
    const wide = (this.right - this.left - between * (across - 1)) / across;
    for (let i = 0; i < drawn.length; i += across) {
      this.blocks.push({
        height: 316,
        draw: (pen, y) =>
          drawn
            .slice(i, i + across)
            .forEach((t, n) => this.ticket(pen, this.left + n * (wide + between), y, wide, t)),
      });
    }
    this.gap(32);
  }

  private ticket(
    pen: Pen,
    x: number,
    y: number,
    width: number,
    { flight, airline, logo }: {
      flight: FlightDetail;
      airline: { id: string; name: string };
      logo: HTMLImageElement | null;
    }
  ) {
    const { ctx } = pen;
    const [height, tear, pad] = [296, 212, 28];
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 14);
    ctx.fill();
    ctx.fillStyle = PAPER;
    for (const edge of [x, x + width]) {
      ctx.beginPath();
      ctx.arc(edge, y + tear, 13, 0, Math.PI * 2);
      ctx.fill();
    }
    pen.line(x + 22, y + tear, x + width - 22, EDGE, [5, 6]);

    const [from, to] = [x + pad, x + width - pad];
    const day = `${formatDayWeekday(flight.date)}, ${formatDayShortDate(flight.date)}`;
    const dayWidth = pen.text(day, to, y + 56, 25, { weight: 600, align: "right" });
    const room = width - pad * 2 - dayWidth - 20;
    if (logo) {
      const ratio = logo.naturalWidth / logo.naturalHeight;
      let tall = airline.id === "airasia" ? 62 : airline.id === "cebu" ? 48 : 36;
      tall = Math.min(tall, room / ratio);
      ctx.drawImage(logo, from, y + 47 - tall / 2, tall * ratio, tall);
    } else {
      pen.text(wrap(ctx, airline.name || "Flight", room, 27, 600, 1)[0], from, y + 56, 27, { weight: 600 });
    }

    const air = timeInAir(flight);
    const a = pen.text(flight.fromCode, from, y + 144, 54, { weight: 700 });
    const b = pen.text(flight.toCode, to, y + 144, 54, { weight: 700, align: "right" });
    pen.text(flight.departTime, from, y + 184, 28, { weight: 600 });
    pen.text(flight.arriveTime + (air.nextDay ? " +1" : ""), to, y + 184, 28, { weight: 600, align: "right" });
    pen.line(from + a + 20, y + 128, to - b - 20, EDGE);
    pen.text(air.label, (from + a + to - b) / 2, y + 114, 21, { color: MUTED, align: "center" });

    pen.text(flight.flightNumber, from, y + 264, 25, { color: MUTED });
    if (flight.bookingRef) pen.text(flight.bookingRef, to, y + 264, 27, { weight: 700, align: "right" });
  }

  /** `detail` adds addresses, notes, the original price and the way to the next stop. */
  day(day: TripDay, detail: boolean) {
    const { trip, rates, options, left } = this;
    const people = Math.max(1, trip.members.length);
    const timed = getSortedDayTimedItems(trip, day.id);
    const items = [...getDayAllDayItems(trip, day.id), ...timed];
    const column = left + 132;

    if (detail && options.includeNotes && day.notes?.trim()) {
      this.paragraph(day.notes, 26, true);
      this.gap(20);
    }
    if (items.length === 0) this.paragraph("Nothing planned yet", 27);

    items.forEach((item) => {
      const budget = getEffectiveField(item.budget);
      const php = options.includeBudget
        ? getBudgetPhpPerPerson(budget, people, rates.toPhp)
        : 0;
      const price = php > 0 ? formatPhp(php) : "";
      const local =
        detail && price && budget && budget.currency !== "PHP"
          ? formatCurrency(budget.amount, budget.currency)
          : "";
      const room = this.right - column;
      const title = wrap(this.measure, item.title, room - (price ? 160 : 0), 29, 600, 2);
      const address = detail ? getEffectiveField(item.location)?.address?.trim() : "";
      const under = address ? wrap(this.measure, address, room - (local ? 160 : 0), 24, 400, 1) : [];
      const notes =
        detail && options.includeNotes && item.notes?.trim()
          ? wrap(this.measure, item.notes, room, 24, 400, 4)
          : [];
      const next = item.isAllDay ? undefined : timed[timed.indexOf(item) + 1];
      const segment = detail && next ? resolveTravelSegment(trip, item, next) : null;
      const travel = segment ? getEffectiveField(segment.travelTime) : null;
      const body = title.length * 37 + (under.length + notes.length) * 32;
      this.blocks.push({
        height: body + (travel ? 78 : detail ? 28 : 18),
        draw: (pen, y) => {
          pen.text(item.isAllDay ? "All day" : formatMinutesToTime(item.startMinutes), left, y + 28, 27, { color: MUTED });
          let at = y - 9;
          for (const line of title) pen.text(line, column, (at += 37), 29, { weight: 600 });
          if (price) pen.text(price, this.right, y + 28, 28, { weight: 600, align: "right" });
          if (local) pen.text(local, this.right, y + 61, 23, { color: MUTED, align: "right" });
          at += 1;
          for (const line of [...under, ...notes]) pen.text(line, column, (at += 32), 24, { color: MUTED });
          if (travel) {
            const text = `${formatDuration(travel.minutes)} ${travel.mode}`;
            const width = pen.text(text, column, y + body + 40, 22, { color: MUTED });
            pen.line(column + width + 16, y + body + 33, this.right);
          }
        },
      });
    });
    this.gap(28);
  }

  dayHeading(day: TripDay) {
    const { phpPerPerson } = computeDayMetrics(this.trip, day.id, this.rates.toPhp);
    this.heading(
      `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}`,
      cityLine(day),
      this.options.includeBudget && phpPerPerson > 0 ? formatPhp(phpPerPerson) : ""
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
          ctx.strokeStyle = ctx.fillStyle = item.isComplete ? MUTED : "#8d939c";
          if (item.isComplete) {
            ctx.fill();
            ctx.strokeStyle = "#fff";
            ctx.lineWidth = 3.5;
            ctx.beginPath();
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
        if (used + needed > pageHeight - margin) {
          sheets.push([]);
          used = margin;
        }
      }
      sheets[sheets.length - 1].push(block);
      used += block.height;
    });
    const height = pageHeight ?? Math.ceil(used + 30);
    // A page holding only the space after the last block
    const kept = sheets.filter((s, i) => i === 0 || s.some((b) => b.draw.length > 0));
    return kept.map((sheet, i) => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(this.width * scale);
      canvas.height = Math.round(height * scale);
      const pen = new Pen(canvas.getContext("2d")!);
      pen.ctx.scale(scale, scale);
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

function tripLines(trip: Trip, rates: ExchangeRatesState, options: ExportOptions): string[] {
  const people = trip.members.length;
  const { phpPerPerson } = computeTripMetrics(trip, rates.toPhp);
  return [
    [dates(trip), people > 1 ? `${people} people` : ""].filter(Boolean).join(" · "),
    trip.subtitle ?? "",
    options.includeBudget && phpPerPerson > 0 ? `${formatPhp(phpPerPerson)} per person` : "",
  ].filter(Boolean);
}

export async function renderTripImage(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<string> {
  await fontsReady();
  const layout = new Layout(trip, rates, options, 1080);
  await layout.header(trip.title, tripLines(trip, rates, options));
  await layout.flights();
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
  const layout = new Layout(trip, rates, options, 1080);
  const index = trip.days.findIndex((d) => d.id === day.id);
  const { phpPerPerson } = computeDayMetrics(trip, day.id, rates.toPhp);
  await layout.header(
    longDay.format(new Date(`${day.date}T12:00:00Z`)),
    [
      `${formatDayShortDate(day.date)} · Day ${index + 1} of ${trip.days.length}`,
      cityLine(day),
      options.includeBudget && phpPerPerson > 0 ? `${formatPhp(phpPerPerson)} per person` : "",
    ].filter(Boolean),
    trip.days.length > 1 ? index / (trip.days.length - 1) : 0.5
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
  await layout.header("Checklist", [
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
  const width = 1440;
  const layout = new Layout(trip, rates, options, width);
  await layout.header(trip.title, tripLines(trip, rates, options));
  await layout.flights();
  for (const day of trip.days) {
    layout.dayHeading(day);
    layout.day(day, true);
  }
  layout.notes();
  if (options.includeChecklist) layout.checklist(collectTripChecklist(trip));
  return layout.pages(1.25, Math.round((width * 297) / 210));
}

export function downloadDataUrl(dataUrl: string, name: string) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${slugify(name)}.png`;
  a.click();
}
