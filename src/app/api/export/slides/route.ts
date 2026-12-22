import { NextResponse } from "next/server";
import PptxGenJS from "pptxgenjs";
import {
  convertToPhp,
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import type { ExportOptions } from "@/lib/export-image";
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

export const runtime = "nodejs";

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "troupe-trip-deck"
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      trip?: Trip;
      rates?: ExchangeRatesState;
      options?: ExportOptions;
    };

    const trip = body.trip;
    const rates = body.rates;
    const options: ExportOptions = body.options ?? {
      includeBudget: true,
      includeNotes: true,
      includeFlights: true,
    };

    if (!trip || !rates) {
      return NextResponse.json(
        { error: "Missing trip or exchange rates" },
        { status: 400 }
      );
    }

    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in (16:9 Google Slides standard)
    pptx.author = "Troupe Trip Planner";
    pptx.title = `${trip.title} — Trip Presentation`;
    pptx.subject = trip.subtitle || "Collaborative Trip Itinerary";

    const TEAL = "0F766E";
    const TEAL_DARK = "115E59";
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

    // =========================================================================
    // SLIDE 1: EDITORIAL COVER SLIDE
    // =========================================================================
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
          color: "CCFBF1",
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

      const names = trip.members.map((m) => m.name).join("  ·  ");
      s.addText(`Companions: ${names}`, {
        x: 0.75,
        y: 6.35,
        w: 11.8,
        h: 0.45,
        fontSize: 12,
        color: "99F6E4",
        fontFace: "Helvetica",
      });
    }

    // =========================================================================
    // SLIDE 2: TRIP OVERVIEW & PHP BUDGET SUMMARY
    // =========================================================================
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
        {
          label: "PLANNED STOPS",
          val: `${metrics.totalStops} stops`,
          accent: false,
        },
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

      // Left Card: Multi-City Day Breakdown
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

      const routeRows: PptxGenJS.TableRow[] = [
        [
          { text: "Day", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
          { text: "City / Route", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
          { text: "Stops", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT } } },
          { text: "Est. PHP/pax", options: { bold: true, color: MUTED, fill: { color: TEAL_SOFT }, align: "right" } },
        ],
        ...trip.days.slice(0, 7).map((d): PptxGenJS.TableRow => {
          const dm = computeDayMetrics(trip, d.id, rates.toPhp);
          return [
            { text: `D${d.dayNumber} · ${formatDayShortDate(d.date)}` },
            { text: d.transferToCity ? `${d.city} → ${d.transferToCity}` : d.city, options: { bold: true } },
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

      // Right Card: Multi-Currency & Category Breakdown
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
        const currRows: PptxGenJS.TableRow[] = [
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
            .map(([code, amt]): PptxGenJS.TableRow => [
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
            .map(([cat, phpAmt]): PptxGenJS.TableRow => [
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
      } else {
        s.addText("Budget estimates omitted in export options.", {
          x: 7.25,
          y: 4.1,
          w: 5.1,
          h: 0.5,
          fontSize: 12,
          color: MUTED,
          fontFace: "Helvetica",
        });
      }
    }

    // =========================================================================
    // SLIDE 3: FLIGHTS, SHARED NOTES & PRE-TRIP CHECKLIST (if present)
    // =========================================================================
    const flights = options.includeFlights ? trip.details?.flights ?? [] : [];
    const generalNotes = options.includeNotes
      ? trip.details?.generalNotes?.trim() ?? ""
      : "";
    const checklist = trip.details?.checklist ?? [];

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

      if (flights.length === 0) {
        s.addText("No flights logged yet.", {
          x: 0.9,
          y: 2.3,
          w: 5.5,
          h: 0.4,
          fontSize: 12,
          color: MUTED,
          fontFace: "Helvetica",
        });
      } else {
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
          s.addText(
            `${flt.label.toUpperCase()}  ·  ${flt.fromCode} → ${flt.toCode}`,
            {
              x: 1.1,
              y: fy + 0.12,
              w: 3.4,
              h: 0.32,
              fontSize: 13,
              bold: true,
              color: INK,
              fontFace: "Helvetica",
            }
          );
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
      }

      s.addShape("roundRect", {
        x: 7.0,
        y: 1.5,
        w: 5.65,
        h: 5.35,
        fill: { color: WHITE },
        line: { color: BORDER, width: 1 },
        rectRadius: 0.14,
      });
      s.addText("Shared Notes & Pre-Trip Checklist", {
        x: 7.25,
        y: 1.72,
        w: 5.15,
        h: 0.35,
        fontSize: 14,
        bold: true,
        color: TEAL,
        fontFace: "Helvetica",
      });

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
        const checkLines = checklist.slice(0, 6).map((c) => {
          const assignees = c.assigneeIds ?? [];
          const checked = c.checkedByIds ?? [];
          const status =
            assignees.length > 0
              ? `[${checked.length}/${assignees.length}]`
              : c.done
                ? "[✓]"
                : "[ ]";
          return `${status} ${c.text}`;
        });
        s.addText(checkLines.join("\n"), {
          x: 7.25,
          y: rightY,
          w: 5.15,
          h: 2.6,
          fontSize: 11,
          color: INK,
          valign: "top",
          paraSpaceAfter: 6,
          fontFace: "Helvetica",
        });
      }
    }

    // =========================================================================
    // SLIDES 4..N: ONE DEDICATED SLIDE PER DAY
    // =========================================================================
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
        const rows: PptxGenJS.TableRow[] = [
          [
            { text: "Time", options: { bold: true, color: MUTED, fill: { color: "EEF2F0" } } },
            { text: "Stop & Details", options: { bold: true, color: MUTED, fill: { color: "EEF2F0" } } },
            { text: "Next Travel", options: { bold: true, color: MUTED, fill: { color: "EEF2F0" } } },
            {
              text: options.includeBudget ? "Est. Cost / Pax" : "Category",
              options: { bold: true, color: MUTED, fill: { color: "EEF2F0" }, align: "right" },
            },
          ],
          ...timed.slice(0, 8).map((item, idx): PptxGenJS.TableRow => {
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

    // =========================================================================
    // FINAL SLIDE: SAVED PLACES & SHARED REELS / LINKS
    // =========================================================================
    const links = trip.details?.links ?? [];
    if (trip.savedPlaces.length > 0 || links.length > 0) {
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
      s.addText("Saved Places & Shared Reels / Links", {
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
      s.addText(`Shared Links & Reels (${links.length})`, {
        x: 7.25,
        y: 1.72,
        w: 5.15,
        h: 0.35,
        fontSize: 14,
        bold: true,
        color: "A21CAF",
        fontFace: "Helvetica",
      });

      if (links.length === 0) {
        s.addText("No shared links or reels added yet.", {
          x: 7.25,
          y: 2.25,
          w: 5.15,
          h: 0.4,
          fontSize: 11.5,
          color: MUTED,
          fontFace: "Helvetica",
        });
      } else {
        links.slice(0, 6).forEach((lnk, idx) => {
          const ly = 2.2 + idx * 0.72;
          s.addText(
            [
              {
                text: `${lnk.title} ↗`,
                options: {
                  hyperlink: { url: lnk.url },
                  color: TEAL,
                  bold: true,
                  fontSize: 11,
                },
              },
              ...(lnk.note
                ? [
                    {
                      text: `\n${lnk.note.slice(0, 80)}`,
                      options: { color: MUTED, fontSize: 9.5 },
                    },
                  ]
                : []),
            ],
            {
              x: 7.25,
              y: ly,
              w: 5.15,
              h: 0.65,
              fontFace: "Helvetica",
            }
          );
        });
      }
    }

    const buffer = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
    const filename = `${slugify(trip.title)}-google-slides.pptx`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Slide-Count": String(slideCount),
        "X-Export-Filename": filename,
      },
    });
  } catch (err) {
    console.error("Google Slides export error:", err);
    return NextResponse.json(
      { error: "Unable to generate presentation deck" },
      { status: 500 }
    );
  }
}
