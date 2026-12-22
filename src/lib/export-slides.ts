import {
  convertToPhp,
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import {
  collectTripChecklist,
  collectTripQuickLinks,
} from "@/lib/export-helpers";
import type { ExportOptions } from "@/lib/export-image";
import { getBasePath } from "@/lib/firebase";
import { formatDuration, formatMinutesToTime } from "@/lib/travel";
import {
  CATEGORY_STYLE,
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
  type CurrencyCode,
  type ExchangeRatesState,
  type PlaceCategory,
  type Trip,
} from "@/types/trip";

type PptxConstructor = new () => {
  layout: string;
  author: string;
  title: string;
  subject: string;
  addSlide: () => {
    background: { color: string };
    addShape: (name: string, opts: Record<string, unknown>) => void;
    addText: (
      text: string | Array<{ text: string; options?: Record<string, unknown> }>,
      opts: Record<string, unknown>
    ) => void;
    addTable: (
      rows: Array<Array<{ text: string; options?: Record<string, unknown> }>>,
      opts: Record<string, unknown>
    ) => void;
  };
  writeFile: (opts: { fileName: string }) => Promise<string>;
};

let pptxLoaderPromise: Promise<PptxConstructor> | null = null;

function loadPptxGenBrowserBundle(): Promise<PptxConstructor> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Slides export runs in the browser"));
  }
  const win = window as unknown as { PptxGenJS?: PptxConstructor };
  if (win.PptxGenJS) return Promise.resolve(win.PptxGenJS);
  if (pptxLoaderPromise) return pptxLoaderPromise;

  pptxLoaderPromise = new Promise<PptxConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${getBasePath()}/pptxgen.bundle.js`;
    script.async = true;
    script.onload = () => {
      const loaded = (window as unknown as { PptxGenJS?: PptxConstructor })
        .PptxGenJS;
      if (loaded) resolve(loaded);
      else reject(new Error("PptxGenJS bundle loaded without global export"));
    };
    script.onerror = () =>
      reject(new Error("Failed to load PptxGenJS browser bundle"));
    document.head.appendChild(script);
  });

  return pptxLoaderPromise;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "troupe-trip-deck"
  );
}

/**
 * Generates a styled 16:9 Google Slides–ready .pptx deck 100% client-side
 * (works on static GitHub Pages with zero server required).
 */
export async function downloadGoogleSlidesDeck(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<{ filename: string; slideCount: number }> {
  const PptxGenJS = await loadPptxGenBrowserBundle();
  const pptx = new PptxGenJS();

  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Troupe Trip Planner";
  pptx.title = `${trip.title} — Trip Presentation`;
  pptx.subject = trip.subtitle || "Collaborative Trip Itinerary";

  const TEAL = "21365F";
  const TEAL_DARK = "1B2C52";
  const TEAL_SOFT = "E6F4F1";
  const BG = "F6F8F7";
  const INK = "0F172A";
  const MUTED = "475569";
  const BORDER = "DCE4E1";
  const ORANGE = "EA580C";
  const WHITE = "FFFFFF";

  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);
  let slideCount = 0;

  // SLIDE 1: COVER
  {
    const s = pptx.addSlide();
    slideCount++;
    s.background = { color: TEAL };

    s.addShape("ellipse", {
      x: 9.6,
      y: -1.4,
      w: 5.2,
      h: 5.2,
      fill: { color: TEAL_DARK, transparency: 40 },
      line: { color: TEAL_DARK, transparency: 100 },
    });
    s.addShape("roundRect", {
      x: 0.75,
      y: 0.8,
      w: 2.0,
      h: 0.36,
      fill: { color: WHITE, transparency: 85 },
      line: { color: WHITE, transparency: 100 },
      rectRadius: 0.18,
    });
    s.addText("TROUPE TRIP DECK", {
      x: 0.75,
      y: 0.83,
      w: 2.0,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: "99F6E4",
      align: "center",
      fontFace: "Helvetica",
    });

    s.addText(trip.title, {
      x: 0.75,
      y: 1.6,
      w: 10.8,
      h: 1.3,
      fontSize: 44,
      bold: true,
      color: WHITE,
      fontFace: "Helvetica",
    });

    s.addText(
      `${trip.subtitle || `${trip.days.length}-Day Itinerary`}   ·   ${formatDayShortDate(
        trip.startDate
      )} – ${formatDayShortDate(trip.endDate)}`,
      {
        x: 0.75,
        y: 3.0,
        w: 10.8,
        h: 0.55,
        fontSize: 18,
        color: "DFE6EA",
        fontFace: "Helvetica",
      }
    );

    const coverStats = [
      `${trip.days.length} Days`,
      `${metrics.totalStops} Planned Stops`,
      ...(options.includeBudget
        ? [`Est. ${formatPhp(metrics.phpPerPerson)} / pax`]
        : []),
      `${travelerCount} Companions`,
    ];

    coverStats.forEach((stat, idx) => {
      const bx = 0.75 + idx * 2.85;
      s.addShape("roundRect", {
        x: bx,
        y: 4.15,
        w: 2.65,
        h: 0.75,
        fill: { color: WHITE, transparency: 86 },
        line: { color: WHITE, transparency: 70 },
        rectRadius: 0.12,
      });
      s.addText(stat, {
        x: bx + 0.15,
        y: 4.3,
        w: 2.35,
        h: 0.45,
        fontSize: 14,
        bold: true,
        color: WHITE,
        align: "center",
        fontFace: "Helvetica",
      });
    });

    s.addText(`Companions: ${trip.members.map((m) => m.name).join("  ·  ")}`, {
      x: 0.75,
      y: 6.35,
      w: 11.8,
      h: 0.45,
      fontSize: 12,
      color: "99F6E4",
      fontFace: "Helvetica",
    });
  }

  // SLIDE 2: OVERVIEW & PHP BUDGET
  {
    const s = pptx.addSlide();
    slideCount++;
    s.background = { color: BG };

    s.addText("TRIP OVERVIEW & BUDGET (PHP)", {
      x: 0.65,
      y: 0.45,
      w: 8,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: TEAL,
      fontFace: "Helvetica",
    });
    s.addText(`${trip.title} — At a Glance`, {
      x: 0.65,
      y: 0.75,
      w: 11.5,
      h: 0.55,
      fontSize: 26,
      bold: true,
      color: INK,
      fontFace: "Helvetica",
    });

    const kpis = [
      {
        label: "EST. BUDGET / PAX",
        val: options.includeBudget ? formatPhp(metrics.phpPerPerson) : "Hidden",
        accent: true,
      },
      {
        label: `GROUP TOTAL (${travelerCount} PAX)`,
        val: options.includeBudget ? formatPhp(metrics.phpGroupTotal) : "Hidden",
        accent: false,
      },
      { label: "PLANNED STOPS", val: `${metrics.totalStops} stops`, accent: false },
      {
        label: "COMPUTED TRANSIT",
        val: formatDuration(metrics.totalTravelMinutes),
        accent: false,
      },
    ];

    kpis.forEach((k, i) => {
      const kx = 0.65 + i * 3.05;
      s.addShape("roundRect", {
        x: kx,
        y: 1.5,
        w: 2.85,
        h: 1.2,
        fill: { color: k.accent ? TEAL : WHITE },
        line: { color: k.accent ? TEAL : BORDER, width: 1 },
        rectRadius: 0.14,
      });
      s.addText(k.label, {
        x: kx + 0.2,
        y: 1.66,
        w: 2.45,
        h: 0.28,
        fontSize: 9,
        bold: true,
        color: k.accent ? "99F6E4" : MUTED,
        fontFace: "Helvetica",
      });
      s.addText(k.val, {
        x: kx + 0.2,
        y: 2.02,
        w: 2.45,
        h: 0.5,
        fontSize: 22,
        bold: true,
        color: k.accent ? WHITE : INK,
        fontFace: "Helvetica",
      });
    });

    s.addShape("roundRect", {
      x: 0.65,
      y: 3.0,
      w: 6.1,
      h: 3.85,
      fill: { color: WHITE },
      line: { color: BORDER, width: 1 },
      rectRadius: 0.14,
    });
    s.addText("Multi-City Day Breakdown", {
      x: 0.9,
      y: 3.2,
      w: 5.6,
      h: 0.35,
      fontSize: 13,
      bold: true,
      color: INK,
      fontFace: "Helvetica",
    });

    const routeRows = [
      [
        { text: "Day", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
        { text: "City / Route", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
        { text: "Stops", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
        { text: "Est. PHP/pax", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT }, align: "right" } },
      ],
      ...trip.days.slice(0, 7).map((d) => {
        const dm = computeDayMetrics(trip, d.id, rates.toPhp);
        return [
          { text: `D${d.dayNumber} · ${formatDayShortDate(d.date)}` },
          {
            text: d.transferToCity ? `${d.city} → ${d.transferToCity}` : d.city,
            options: { bold: true },
          },
          { text: `${dm.itemCount}` },
          {
            text: options.includeBudget ? formatPhp(dm.phpPerPerson) : "—",
            options: { align: "right", bold: true, color: TEAL },
          },
        ];
      }),
    ];

    s.addTable(routeRows, {
      x: 0.9,
      y: 3.65,
      w: 5.6,
      fontSize: 10.5,
      fontFace: "Helvetica",
      color: INK,
      border: { type: "solid", pt: 0.5, color: "E2E8F0" },
      margin: [0.06, 0.08, 0.06, 0.08],
      colW: [1.35, 2.25, 0.75, 1.25],
    });

    s.addShape("roundRect", {
      x: 7.0,
      y: 3.0,
      w: 5.65,
      h: 3.85,
      fill: { color: WHITE },
      line: { color: BORDER, width: 1 },
      rectRadius: 0.14,
    });
    s.addText("Multi-Currency & Category Estimates (Per Pax)", {
      x: 7.25,
      y: 3.2,
      w: 5.15,
      h: 0.35,
      fontSize: 13,
      bold: true,
      color: INK,
      fontFace: "Helvetica",
    });

    if (options.includeBudget) {
      const currRows = [
        [
          { text: "Currency / Category", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
          { text: "Amount", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT }, align: "right" } },
          { text: "PHP Equiv.", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT }, align: "right" } },
        ],
        ...(
          Object.entries(metrics.byCurrencyPerPerson) as Array<[CurrencyCode, number]>
        )
          .filter(([, amt]) => (amt ?? 0) > 0)
          .slice(0, 3)
          .map(([code, amt]) => [
            { text: `Currency: ${code}`, options: { bold: true } },
            { text: formatCurrency(amt, code), options: { align: "right" } },
            {
              text: formatPhp(convertToPhp(amt, code, rates.toPhp)),
              options: { align: "right", bold: true, color: TEAL },
            },
          ]),
        ...(
          Object.entries(metrics.byCategoryPhpPerPerson) as Array<
            [PlaceCategory, number]
          >
        )
          .filter(([, amt]) => amt > 0)
          .slice(0, 4)
          .map(([cat, phpAmt]) => [
            { text: `Category: ${CATEGORY_STYLE[cat].label}` },
            { text: "—", options: { align: "right", color: MUTED } },
            {
              text: formatPhp(phpAmt),
              options: { align: "right", bold: true, color: INK },
            },
          ]),
      ];

      s.addTable(currRows, {
        x: 7.25,
        y: 3.65,
        w: 5.15,
        fontSize: 10.5,
        fontFace: "Helvetica",
        color: INK,
        border: { type: "solid", pt: 0.5, color: "E2E8F0" },
        margin: [0.06, 0.08, 0.06, 0.08],
        colW: [2.25, 1.4, 1.5],
      });
    }
  }

  // SLIDE 3: FLIGHTS, NOTES & CHECKLIST
  const flights = options.includeFlights ? trip.details?.flights ?? [] : [];
  const generalNotes = options.includeNotes
    ? trip.details?.generalNotes?.trim() ?? ""
    : "";
  const checklist = options.includeChecklist ? collectTripChecklist(trip) : [];

  if (flights.length > 0 || generalNotes || checklist.length > 0) {
    const s = pptx.addSlide();
    slideCount++;
    s.background = { color: BG };

    s.addText("TRIP LOGISTICS", {
      x: 0.65,
      y: 0.45,
      w: 6,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: TEAL,
      fontFace: "Helvetica",
    });
    s.addText("Flights, Notes & Pre-Trip Checklist", {
      x: 0.65,
      y: 0.75,
      w: 11.5,
      h: 0.55,
      fontSize: 26,
      bold: true,
      color: INK,
      fontFace: "Helvetica",
    });

    s.addShape("roundRect", {
      x: 0.65,
      y: 1.5,
      w: 6.1,
      h: 5.35,
      fill: { color: WHITE },
      line: { color: BORDER, width: 1 },
      rectRadius: 0.14,
    });
    s.addText("Flight Details", {
      x: 0.9,
      y: 1.72,
      w: 5.5,
      h: 0.35,
      fontSize: 14,
      bold: true,
      color: "0369A1",
      fontFace: "Helvetica",
    });

    flights.slice(0, 3).forEach((flt, idx) => {
      const fy = 2.22 + idx * 1.48;
      s.addShape("roundRect", {
        x: 0.9,
        y: fy,
        w: 5.6,
        h: 1.32,
        fill: { color: "F0F9FF" },
        line: { color: "BAE6FD", width: 1 },
        rectRadius: 0.1,
      });
      s.addText(`${flt.label.toUpperCase()}  ·  ${flt.fromCode} → ${flt.toCode}`, {
        x: 1.1,
        y: fy + 0.12,
        w: 3.4,
        h: 0.32,
        fontSize: 13,
        bold: true,
        color: INK,
        fontFace: "Helvetica",
      });
      if (flt.bookingRef) {
        s.addText(`PNR: ${flt.bookingRef}`, {
          x: 4.55,
          y: fy + 0.12,
          w: 1.75,
          h: 0.32,
          fontSize: 11,
          bold: true,
          color: TEAL,
          align: "right",
          fontFace: "Helvetica",
        });
      }
      s.addText(
        `${flt.airline} ${flt.flightNumber}  ·  ${formatDayShortDate(
          flt.date
        )}  ${flt.departTime}–${flt.arriveTime}`,
        {
          x: 1.1,
          y: fy + 0.48,
          w: 5.2,
          h: 0.28,
          fontSize: 11,
          color: MUTED,
          fontFace: "Helvetica",
        }
      );
      const subInfo = [flt.terminal, flt.notes].filter(Boolean).join(" · ");
      if (subInfo) {
        s.addText(subInfo.slice(0, 110), {
          x: 1.1,
          y: fy + 0.8,
          w: 5.2,
          h: 0.4,
          fontSize: 9.5,
          color: MUTED,
          fontFace: "Helvetica",
        });
      }
    });

    s.addShape("roundRect", {
      x: 7.0,
      y: 1.5,
      w: 5.65,
      h: 5.35,
      fill: { color: WHITE },
      line: { color: BORDER, width: 1 },
      rectRadius: 0.14,
    });
    const doneCount = checklist.filter((c) => c.isComplete).length;
    s.addText(
      checklist.length > 0 && !generalNotes
        ? `Checklist (${doneCount}/${checklist.length} done)`
        : checklist.length > 0
          ? `Notes & Checklist (${doneCount}/${checklist.length} done)`
          : "Shared Trip Notes",
      {
        x: 7.25,
        y: 1.72,
        w: 5.15,
        h: 0.35,
        fontSize: 14,
        bold: true,
        color: TEAL,
        fontFace: "Helvetica",
      }
    );

    let rightY = 2.2;
    if (generalNotes) {
      s.addText(generalNotes.slice(0, 380), {
        x: 7.25,
        y: rightY,
        w: 5.15,
        h: 1.7,
        fontSize: 10.5,
        color: MUTED,
        valign: "top",
        fontFace: "Helvetica",
      });
      rightY += 1.85;
    }

    if (checklist.length > 0) {
      const checkLines = checklist.slice(0, 9).map((c) => {
        const ctx = c.context ? ` (${c.context})` : "";
        return `${c.statusText} ${c.text}${ctx}`;
      });
      s.addText(checkLines.join("\n"), {
        x: 7.25,
        y: rightY,
        w: 5.15,
        h: generalNotes ? 2.6 : 4.4,
        fontSize: 10.5,
        color: INK,
        valign: "top",
        paraSpaceAfter: 6,
        fontFace: "Helvetica",
      });
    }
  }

  // DAY SLIDES
  for (const day of trip.days) {
    const s = pptx.addSlide();
    slideCount++;
    s.background = { color: BG };

    const dm = computeDayMetrics(trip, day.id, rates.toPhp);
    const allDay = getDayAllDayItems(trip, day.id);
    const timed = getSortedDayTimedItems(trip, day.id);
    const cityLabel = day.transferToCity
      ? `${day.city} → ${day.transferToCity}`
      : day.city;

    s.addShape("rect", {
      x: 0,
      y: 0,
      w: 13.33,
      h: 1.15,
      fill: { color: TEAL },
      line: { color: TEAL },
    });
    s.addText(
      `DAY ${day.dayNumber}  ·  ${formatDayWeekday(day.date)}, ${formatDayShortDate(
        day.date
      )}`,
      {
        x: 0.65,
        y: 0.16,
        w: 7,
        h: 0.28,
        fontSize: 10,
        bold: true,
        color: "99F6E4",
        fontFace: "Helvetica",
      }
    );
    s.addText(cityLabel, {
      x: 0.65,
      y: 0.44,
      w: 8.5,
      h: 0.55,
      fontSize: 26,
      bold: true,
      color: WHITE,
      fontFace: "Helvetica",
    });

    const badgeTxt = options.includeBudget
      ? `Est. ${formatPhp(dm.phpPerPerson)}/pax  ·  ${formatDuration(
          dm.totalTravelMinutes
        )} transit`
      : `${dm.itemCount} stops  ·  ${formatDuration(dm.totalTravelMinutes)} transit`;
    s.addText(badgeTxt, {
      x: 8.5,
      y: 0.45,
      w: 4.2,
      h: 0.45,
      fontSize: 13,
      bold: true,
      color: WHITE,
      align: "right",
      fontFace: "Helvetica",
    });

    let curY = 1.38;

    if (day.notes || allDay.length > 0) {
      const stripParts: string[] = [];
      if (allDay.length > 0) {
        stripParts.push(`All-Day: ${allDay.map((a) => a.title).join(" · ")}`);
      }
      if (day.notes && options.includeNotes) {
        stripParts.push(`Note: ${day.notes}`);
      }
      if (stripParts.length > 0) {
        s.addShape("roundRect", {
          x: 0.65,
          y: curY,
          w: 12.03,
          h: 0.52,
          fill: { color: TEAL_SOFT },
          line: { color: "99F6E4", width: 0.75 },
          rectRadius: 0.1,
        });
        s.addText(stripParts.join("   |   ").slice(0, 160), {
          x: 0.85,
          y: curY + 0.08,
          w: 11.63,
          h: 0.36,
          fontSize: 10.5,
          bold: true,
          color: TEAL_DARK,
          fontFace: "Helvetica",
        });
        curY += 0.68;
      }
    }

    if (timed.length === 0) {
      s.addShape("roundRect", {
        x: 0.65,
        y: curY,
        w: 12.03,
        h: 1.4,
        fill: { color: WHITE },
        line: { color: BORDER, width: 1 },
        rectRadius: 0.14,
      });
      s.addText("Open / flexible day — no timed stops scheduled yet.", {
        x: 0.9,
        y: curY + 0.45,
        w: 11.5,
        h: 0.45,
        fontSize: 14,
        color: MUTED,
        align: "center",
        fontFace: "Helvetica",
      });
    } else {
      const rows = [
        [
          { text: "Time", options: { bold: true, color: MUTED, fill: { color: "EEF2F0" } } },
          { text: "Stop & Details", options: { bold: true, color: MUTED, fill: { color: "EEF2F0" } } },
          { text: "Next Travel", options: { bold: true, color: MUTED, fill: { color: "EEF2F0" } } },
          {
            text: options.includeBudget ? "Est. Cost / Pax" : "Category",
            options: { bold: true, color: MUTED, fill: { color: "EEF2F0" }, align: "right" },
          },
        ],
        ...timed.slice(0, 8).map((item, idx) => {
          const effLoc = getEffectiveField(item.location);
          const effBudget = getEffectiveField(item.budget);
          const php = getBudgetPhpPerPerson(effBudget, travelerCount, rates.toPhp);
          const nextItem = timed[idx + 1];
          const seg = nextItem ? resolveTravelSegment(trip, item, nextItem) : null;
          const segTime = seg ? getEffectiveField(seg.travelTime) : null;

          const detailLines = [item.title];
          if (effLoc?.address) detailLines.push(effLoc.address);
          if (options.includeNotes && item.notes?.trim()) {
            detailLines.push(`Note: ${item.notes.trim().slice(0, 90)}`);
          }

          const budgetTxt = !options.includeBudget
            ? CATEGORY_STYLE[item.category].label
            : effBudget && effBudget.amount > 0
              ? `${formatPhp(php)}${
                  effBudget.currency !== "PHP"
                    ? `\n${item.budget.source === "klook" ? "Klook · " : ""}${formatCurrency(
                        effBudget.amount,
                        effBudget.currency
                      )}`
                    : ""
                }`
              : "Free / TBD";

          return [
            {
              text: `${formatMinutesToTime(item.startMinutes)}\n(${formatDuration(
                item.durationMinutes
              )})`,
              options: { bold: true, color: TEAL },
            },
            { text: detailLines.join("\n"), options: { color: INK } },
            {
              text: segTime
                ? `${formatDuration(segTime.minutes)}\n${segTime.mode}`
                : "—",
              options: { color: MUTED },
            },
            {
              text: budgetTxt,
              options: {
                align: "right",
                bold: true,
                color: item.budget.source === "klook" ? ORANGE : INK,
              },
            },
          ];
        }),
      ];

      s.addTable(rows, {
        x: 0.65,
        y: curY,
        w: 12.03,
        fontSize: 10.5,
        fontFace: "Helvetica",
        fill: { color: WHITE },
        border: { type: "solid", pt: 0.6, color: BORDER },
        margin: [0.08, 0.1, 0.08, 0.1],
        colW: [1.65, 6.75, 1.55, 2.08],
      });
    }
  }

  // FINAL SLIDE: SAVED PLACES & QUICK LINKS
  const quickLinks = options.includeLinks ? collectTripQuickLinks(trip) : [];
  if (trip.savedPlaces.length > 0 || quickLinks.length > 0) {
    const s = pptx.addSlide();
    slideCount++;
    s.background = { color: BG };

    s.addText("EXTRA INSPO & SHORTLIST", {
      x: 0.65,
      y: 0.45,
      w: 8,
      h: 0.3,
      fontSize: 10,
      bold: true,
      color: TEAL,
      fontFace: "Helvetica",
    });
    s.addText("Saved Places & Quick Links", {
      x: 0.65,
      y: 0.75,
      w: 11.5,
      h: 0.55,
      fontSize: 26,
      bold: true,
      color: INK,
      fontFace: "Helvetica",
    });

    s.addShape("roundRect", {
      x: 0.65,
      y: 1.5,
      w: 6.1,
      h: 5.35,
      fill: { color: WHITE },
      line: { color: BORDER, width: 1 },
      rectRadius: 0.14,
    });
    s.addText(`Saved Places Pool (${trip.savedPlaces.length})`, {
      x: 0.9,
      y: 1.72,
      w: 5.5,
      h: 0.35,
      fontSize: 14,
      bold: true,
      color: TEAL,
      fontFace: "Helvetica",
    });

    const placeLines = trip.savedPlaces.slice(0, 9).map((p) => {
      const loc = getEffectiveField(p.location);
      const b = getEffectiveField(p.budget);
      const php = getBudgetPhpPerPerson(b, travelerCount, rates.toPhp);
      return `• ${p.name}${loc?.city ? ` (${loc.city})` : ""}${
        options.includeBudget && php > 0 ? ` — ${formatPhp(php)}/pax` : ""
      }`;
    });
    s.addText(
      placeLines.length > 0 ? placeLines.join("\n") : "No saved places yet.",
      {
        x: 0.9,
        y: 2.2,
        w: 5.6,
        h: 4.4,
        fontSize: 11,
        color: INK,
        valign: "top",
        paraSpaceAfter: 6,
        fontFace: "Helvetica",
      }
    );

    s.addShape("roundRect", {
      x: 7.0,
      y: 1.5,
      w: 5.65,
      h: 5.35,
      fill: { color: WHITE },
      line: { color: BORDER, width: 1 },
      rectRadius: 0.14,
    });
    s.addText(`Quick Links & Reels (${quickLinks.length})`, {
      x: 7.25,
      y: 1.72,
      w: 5.15,
      h: 0.35,
      fontSize: 14,
      bold: true,
      color: "A21CAF",
      fontFace: "Helvetica",
    });

    if (quickLinks.length === 0) {
      s.addText(
        options.includeLinks
          ? "No quick links or reels added yet."
          : "Quick links hidden in export options.",
        {
          x: 7.25,
          y: 2.25,
          w: 5.15,
          h: 0.4,
          fontSize: 11.5,
          color: MUTED,
          fontFace: "Helvetica",
        }
      );
    } else {
      quickLinks.slice(0, 7).forEach((lnk, idx) => {
        const ly = 2.2 + idx * 0.64;
        const meta = [lnk.context, lnk.note].filter(Boolean).join(" · ");
        s.addText(
          [
            {
              text: `[${lnk.tag}] ${lnk.title} ↗`,
              options: {
                hyperlink: { url: lnk.url },
                color: TEAL,
                bold: true,
                fontSize: 10.5,
              },
            },
            ...(meta
              ? [
                  {
                    text: `\n${meta.slice(0, 80)}`,
                    options: { color: MUTED, fontSize: 9 },
                  },
                ]
              : []),
          ],
          {
            x: 7.25,
            y: ly,
            w: 5.15,
            h: 0.58,
            fontFace: "Helvetica",
          }
        );
      });
    }
  }

  const filename = `${slugify(trip.title)}-google-slides.pptx`;
  await pptx.writeFile({ fileName: filename });
  return { filename, slideCount };
}
