import {
  convertToPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import {
  collectTripChecklist,
  collectTripQuickLinks,
} from "@/lib/export-helpers";
import type { ExportOptions } from "@/lib/export-image";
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
  type CurrencyCode,
  type ExchangeRatesState,
  type Trip,
} from "@/types/trip";

/**
 * Standard PDF built-in Helvetica supports Latin-1; sanitize peso/yen/arrow symbols
 * into crisp ASCII labels so PDF viewers on iOS, Android & macOS never show garbled glyphs.
 */
function pdfSafe(text: string): string {
  return text
    .replace(/→/g, "->")
    .replace(/–|—/g, "-")
    .replace(/₱/g, "PHP ")
    .replace(/¥/g, "JPY ")
    .replace(/₩/g, "KRW ")
    .replace(/฿/g, "THB ")
    .replace(/₫/g, "VND ")
    .replace(/•/g, "-")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E\n]/g, "");
}

function pdfPhp(amount: number): string {
  return `PHP ${Math.round(amount).toLocaleString("en-US")}`;
}

function pdfCurr(amount: number, code: CurrencyCode): string {
  const rounded =
    code === "USD" || code === "SGD" || code === "EUR" || code === "GBP" || code === "AUD"
      ? Math.round(amount * 100) / 100
      : Math.round(amount);
  return `${code} ${rounded.toLocaleString("en-US")}`;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "troupe-itinerary"
  );
}

export async function downloadTripSummaryPdf(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<string> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 14; // margin mm
  const contentW = pageW - M * 2;
  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);

  let y = 0;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // --- HEADER BANNER ---
  doc.setFillColor(15, 118, 110); // Teal #0f766e
  doc.rect(0, 0, pageW, 38, "F");

  doc.setTextColor(153, 246, 228);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.text("TROUPE  |  AT-A-GLANCE TRAVEL SUMMARY", M, 11);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.text(pdfSafe(trip.title), M, 21);

  doc.setTextColor(204, 251, 241);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  const routeLine = `${trip.subtitle || `${trip.days.length} Days`}  |  ${formatDayShortDate(
    trip.startDate
  )} - ${formatDayShortDate(trip.endDate)}  |  ${travelerCount} companions (${trip.members
    .map((m) => m.name.split(" ")[0])
    .join(", ")})`;
  doc.text(pdfSafe(routeLine), M, 29.5);

  y = 45;

  // --- KPI SUMMARY BOXES ---
  const kpiCards = [
    ...(options.includeBudget
      ? [
          { label: "EST. BUDGET / PAX", value: pdfPhp(metrics.phpPerPerson) },
          {
            label: `GROUP TOTAL (${travelerCount} PAX)`,
            value: pdfPhp(metrics.phpGroupTotal),
          },
        ]
      : []),
    { label: "PLANNED STOPS", value: `${metrics.totalStops} stops (${trip.days.length}d)` },
    { label: "COMPUTED TRANSIT", value: formatDuration(metrics.totalTravelMinutes) },
  ];

  const cardGap = 3;
  const cardW = (contentW - cardGap * (kpiCards.length - 1)) / kpiCards.length;

  kpiCards.forEach((card, i) => {
    const cx = M + i * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cx, y, cardW, 16, 2.5, 2.5, "FD");

    doc.setTextColor(100, 116, 139);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.text(card.label, cx + 3, y + 5.5);

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(pdfSafe(card.value), cx + 3, y + 12.2);
  });

  y += 21;

  // Multi-currency breakdown line
  if (options.includeBudget) {
    const currEntries = (
      Object.entries(metrics.byCurrencyPerPerson) as Array<[CurrencyCode, number]>
    ).filter(([, amt]) => (amt ?? 0) > 0);

    if (currEntries.length > 0) {
      const breakdown = currEntries
        .map(
          ([code, amt]) =>
            `${pdfCurr(amt, code)} (~${pdfPhp(convertToPhp(amt, code, rates.toPhp))})`
        )
        .join("  +  ");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      const lines = doc.splitTextToSize(
        pdfSafe(`Per-person currencies: ${breakdown}`),
        contentW
      ) as string[];
      doc.text(lines, M, y);
      y += lines.length * 4 + 3;
    }
  }

  // --- FLIGHTS ---
  const flights = options.includeFlights ? trip.details?.flights ?? [] : [];
  if (flights.length > 0) {
    ensureSpace(14 + flights.length * 14);
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(186, 230, 253);
    const boxH = 10 + flights.length * 12;
    doc.roundedRect(M, y, contentW, boxH, 2.5, 2.5, "FD");

    doc.setTextColor(3, 105, 161);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text("FLIGHT DETAILS", M + 3.5, y + 6);

    let fy = y + 12;
    for (const flt of flights) {
      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text(
        pdfSafe(
          `${flt.label.toUpperCase()}: ${flt.fromCode} -> ${flt.toCode}  (${flt.airline} ${flt.flightNumber})`
        ),
        M + 3.5,
        fy
      );

      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      const meta = [
        `${formatDayShortDate(flt.date)} ${flt.departTime}-${flt.arriveTime}`,
        flt.terminal ? `Terminal: ${flt.terminal}` : "",
        flt.bookingRef ? `PNR: ${flt.bookingRef}` : "",
      ]
        .filter(Boolean)
        .join("  |  ");
      doc.text(pdfSafe(meta), M + 3.5, fy + 4.3);
      fy += 12;
    }

    y += boxH + 6;
  }

  // --- DAY-BY-DAY ITINERARY ---
  for (const day of trip.days) {
    const dm = computeDayMetrics(trip, day.id, rates.toPhp);
    const allDay = getDayAllDayItems(trip, day.id);
    const timed = getSortedDayTimedItems(trip, day.id);

    ensureSpace(26);

    // Day Header Strip
    doc.setFillColor(240, 244, 242);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(M, y, contentW, 10, 2, 2, "FD");

    const cityLabel = day.transferToCity
      ? `${day.city} -> ${day.transferToCity}`
      : day.city;
    doc.setTextColor(15, 118, 110);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(
      pdfSafe(
        `DAY ${day.dayNumber}: ${cityLabel}  (${formatDayWeekday(day.date)}, ${formatDayShortDate(
          day.date
        )})`
      ),
      M + 3,
      y + 6.5
    );

    const rightStat = options.includeBudget
      ? `${pdfPhp(dm.phpPerPerson)}/pax  |  ${formatDuration(dm.totalTravelMinutes)}`
      : `${dm.itemCount} stops  |  ${formatDuration(dm.totalTravelMinutes)}`;
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8);
    doc.text(pdfSafe(rightStat), pageW - M - 3, y + 6.3, { align: "right" });

    y += 13;

    if (day.notes && options.includeNotes) {
      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      const nLines = doc.splitTextToSize(
        pdfSafe(`Day Note: ${day.notes}`),
        contentW - 4
      ) as string[];
      ensureSpace(nLines.length * 4 + 2);
      doc.text(nLines, M + 2, y);
      y += nLines.length * 4 + 2;
    }

    for (const pin of allDay) {
      ensureSpace(9);
      doc.setFillColor(238, 242, 255);
      doc.roundedRect(M, y - 3.5, contentW, 7.5, 1.5, 1.5, "F");
      doc.setTextColor(55, 48, 163);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text(pdfSafe(`ALL-DAY: ${pin.title}`), M + 2.5, y + 1.2);

      if (options.includeBudget) {
        const php = getBudgetPhpPerPerson(
          getEffectiveField(pin.budget),
          travelerCount,
          rates.toPhp
        );
        if (php > 0) {
          doc.text(`${pdfPhp(php)}/pax`, pageW - M - 2.5, y + 1.2, {
            align: "right",
          });
        }
      }
      y += 9;
    }

    if (timed.length === 0 && allDay.length === 0) {
      doc.setTextColor(148, 163, 184);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.text("No scheduled stops for this day yet.", M + 3, y + 1);
      y += 8;
    } else {
      timed.forEach((item, idx) => {
        const effLoc = getEffectiveField(item.location);
        const effBudget = getEffectiveField(item.budget);
        const phpVal = getBudgetPhpPerPerson(
          effBudget,
          travelerCount,
          rates.toPhp
        );
        const noteText =
          options.includeNotes && item.notes?.trim() ? item.notes.trim() : "";
        const noteLines = noteText
          ? (doc.splitTextToSize(pdfSafe(`Note: ${noteText}`), contentW - 34) as string[])
          : [];

        const rowH = 11 + (effLoc?.address ? 4 : 0) + noteLines.length * 3.8;
        ensureSpace(rowH + 6);

        // Time column
        doc.setTextColor(15, 118, 110);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8.5);
        doc.text(formatMinutesToTime(item.startMinutes), M + 2, y + 3.5);

        doc.setTextColor(148, 163, 184);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.text(formatDuration(item.durationMinutes), M + 2, y + 7.5);

        // Title
        doc.setTextColor(15, 23, 42);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.5);
        const titleLines = doc.splitTextToSize(
          pdfSafe(item.title),
          contentW - 68
        ) as string[];
        doc.text(titleLines[0] ?? "", M + 26, y + 3.5);

        // Price right
        if (options.includeBudget && effBudget && effBudget.amount > 0) {
          doc.setTextColor(15, 118, 110);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.5);
          doc.text(`${pdfPhp(phpVal)}/pax`, pageW - M - 2, y + 3.5, {
            align: "right",
          });

          if (effBudget.currency !== "PHP") {
            doc.setTextColor(100, 116, 139);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7);
            const srcPrefix = item.budget.source === "klook" ? "Klook | " : "";
            doc.text(
              pdfSafe(`${srcPrefix}${pdfCurr(effBudget.amount, effBudget.currency)}`),
              pageW - M - 2,
              y + 7.3,
              { align: "right" }
            );
          }
        }

        let subY = y + 7.6;
        if (effLoc?.address) {
          doc.setTextColor(100, 116, 139);
          doc.setFont("helvetica", "normal");
          doc.setFontSize(7.5);
          const addrLines = doc.splitTextToSize(
            pdfSafe(effLoc.address),
            contentW - 68
          ) as string[];
          doc.text(addrLines[0] ?? "", M + 26, subY);
          subY += 4;
        }

        if (noteLines.length > 0) {
          doc.setTextColor(71, 85, 105);
          doc.setFont("helvetica", "italic");
          doc.setFontSize(7.5);
          doc.text(noteLines.slice(0, 2), M + 26, subY);
          subY += Math.min(2, noteLines.length) * 3.8;
        }

        // Subtle row divider
        doc.setDrawColor(241, 245, 249);
        doc.line(M, subY + 1, pageW - M, subY + 1);
        y = subY + 3.2;

        // Travel connector line to next stop
        const nextItem = timed[idx + 1];
        if (nextItem) {
          const seg = resolveTravelSegment(trip, item, nextItem);
          const segTime = seg ? getEffectiveField(seg.travelTime) : null;
          if (segTime) {
            ensureSpace(5);
            doc.setTextColor(100, 116, 139);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7.3);
            doc.text(
              pdfSafe(
                `  -> Travel to next: ${formatDuration(segTime.minutes)} (${segTime.mode})`
              ),
              M + 26,
              y + 1.5
            );
            y += 5;
          }
        }
      });
    }

    y += 4;
  }

  // --- SHARED NOTES, CHECKLIST & QUICK LINKS ---
  const generalNotes = options.includeNotes
    ? trip.details?.generalNotes?.trim()
    : "";
  const checklist = options.includeChecklist ? collectTripChecklist(trip) : [];
  const quickLinks = options.includeLinks ? collectTripQuickLinks(trip) : [];

  if (generalNotes) {
    ensureSpace(22);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(M, y, contentW, 8, 2, 2, "FD");
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("SHARED TRIP NOTES", M + 3, y + 5.4);
    y += 12;

    doc.setTextColor(51, 65, 85);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    const lines = doc.splitTextToSize(pdfSafe(generalNotes), contentW - 4) as string[];
    ensureSpace(lines.length * 4 + 4);
    doc.text(lines, M + 2, y);
    y += lines.length * 4 + 5;
  }

  if (checklist.length > 0) {
    const doneCount = checklist.filter((c) => c.isComplete).length;
    ensureSpace(20);
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(153, 246, 228);
    doc.roundedRect(M, y, contentW, 8, 2, 2, "FD");
    doc.setTextColor(15, 118, 110);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(
      `CHECKLIST  (${doneCount}/${checklist.length} DONE)`,
      M + 3,
      y + 5.4
    );
    y += 12;

    for (const c of checklist) {
      const meta = [c.context, c.assigneeSummary].filter(Boolean).join(" | ");
      const mainLines = doc.splitTextToSize(
        pdfSafe(`${c.statusText} ${c.text}`),
        contentW - 4
      ) as string[];
      ensureSpace(mainLines.length * 4.2 + (meta ? 4 : 0) + 2);
      doc.setTextColor(c.isComplete ? 100 : 30, c.isComplete ? 116 : 41, c.isComplete ? 139 : 59);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.text(mainLines, M + 2, y);
      y += mainLines.length * 4.1;
      if (meta) {
        doc.setTextColor(100, 116, 139);
        doc.setFontSize(7.2);
        doc.text(pdfSafe(`    ${meta}`), M + 2, y);
        y += 3.8;
      }
      y += 1.2;
    }
    y += 4;
  }

  if (quickLinks.length > 0) {
    ensureSpace(22);
    doc.setFillColor(253, 244, 255);
    doc.setDrawColor(245, 208, 254);
    doc.roundedRect(M, y, contentW, 8, 2, 2, "FD");
    doc.setTextColor(162, 28, 175);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(`QUICK LINKS  (${quickLinks.length})`, M + 3, y + 5.4);
    y += 12;

    for (const lnk of quickLinks) {
      const heading = pdfSafe(`[${lnk.tag.toUpperCase()}] ${lnk.title}`);
      const headingLine = (doc.splitTextToSize(heading, contentW - 4) as string[])[0] ?? heading;
      const urlLines = doc.splitTextToSize(pdfSafe(lnk.url), contentW - 8) as string[];
      const subText = [lnk.context, lnk.note].filter(Boolean).join(" | ");
      const subLines = subText
        ? (doc.splitTextToSize(pdfSafe(subText), contentW - 8) as string[]).slice(0, 2)
        : [];
      ensureSpace(6 + urlLines.length * 3.6 + subLines.length * 3.6 + 2);

      doc.setTextColor(15, 118, 110);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.3);
      doc.textWithLink(headingLine, M + 2, y, { url: lnk.url });
      y += 4;

      doc.setTextColor(71, 85, 105);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.text(urlLines, M + 4, y);
      y += urlLines.length * 3.5;

      if (subLines.length > 0) {
        doc.setTextColor(100, 116, 139);
        doc.setFont("helvetica", "italic");
        doc.text(subLines, M + 4, y);
        y += subLines.length * 3.5;
      }
      y += 2;
    }
  }

  // Page Numbers Footer
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setTextColor(148, 163, 184);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.text(
      pdfSafe(`${trip.title}  |  Generated with Troupe`),
      M,
      pageH - 7
    );
    doc.text(`Page ${p} of ${pageCount}`, pageW - M, pageH - 7, {
      align: "right",
    });
  }

  const filename = `${slugify(trip.title)}-itinerary.pdf`;
  doc.save(filename);
  return filename;
}
