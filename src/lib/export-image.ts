import {
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import {
  collectTripChecklist,
  collectTripQuickLinks,
  formatCompactUrl,
  type ChecklistExportItem,
  type QuickLinkExportItem,
} from "@/lib/export-helpers";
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
  type PlaceCategory,
  type Trip,
  type TripDay,
} from "@/types/trip";

export interface ExportOptions {
  includeBudget: boolean;
  includeNotes: boolean;
  includeFlights: boolean;
  includeLinks: boolean;
  includeChecklist: boolean;
}

function measureChecklistCardHeight(items: ChecklistExportItem[]): number {
  if (items.length === 0) return 0;
  return (
    72 +
    items.reduce(
      (sum, item) => sum + (item.context || item.assigneeSummary ? 74 : 56),
      0
    ) +
    14
  );
}

function measureQuickLinksCardHeight(items: QuickLinkExportItem[]): number {
  if (items.length === 0) return 0;
  return (
    72 +
    items.reduce(
      (sum, item) => sum + (item.context || item.note ? 96 : 74),
      0
    ) +
    14
  );
}

function drawChecklistCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  title: string,
  items: ChecklistExportItem[],
  fontSans: string
): number {
  if (items.length === 0) return y;
  const doneCount = items.filter((i) => i.isComplete).length;
  const boxH = measureChecklistCardHeight(items);

  drawRoundedRect(ctx, x, y, w, boxH, 22);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#e2e8e6";
  ctx.lineWidth = 2;
  ctx.stroke();

  drawRoundedRect(ctx, x, y, w, 60, 22);
  ctx.fillStyle = "#f0fdfa";
  ctx.fill();

  ctx.fillStyle = "#0f766e";
  ctx.font = `800 22px ${fontSans}`;
  ctx.fillText(title, x + 24, y + 38);

  const countLabel = `${doneCount}/${items.length} DONE`;
  ctx.font = `700 19px ${fontSans}`;
  ctx.fillStyle = "#115e59";
  ctx.fillText(
    countLabel,
    x + w - 24 - ctx.measureText(countLabel).width,
    y + 38
  );

  let ry = y + 74;
  for (const item of items) {
    const meta = [item.context, item.assigneeSummary].filter(Boolean).join(" · ");
    const rowH = meta ? 66 : 48;

    // Checkbox / completion marker
    if (item.isComplete) {
      ctx.fillStyle = "#0f766e";
      drawRoundedRect(ctx, x + 24, ry + 8, 28, 28, 8);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(x + 31, ry + 22);
      ctx.lineTo(x + 36, ry + 27);
      ctx.lineTo(x + 45, ry + 16);
      ctx.stroke();
    } else {
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, x + 24, ry + 8, 28, 28, 8);
      ctx.stroke();
    }

    // Status pill right
    ctx.font = `700 18px ${fontSans}`;
    const badgeW = ctx.measureText(item.statusText).width + 20;
    drawRoundedRect(ctx, x + w - 24 - badgeW, ry + 8, badgeW, 30, 10);
    ctx.fillStyle = item.isComplete ? "#ccfbf1" : "#f1f5f9";
    ctx.fill();
    ctx.fillStyle = item.isComplete ? "#0f766e" : "#475569";
    ctx.fillText(item.statusText, x + w - 24 - badgeW + 10, ry + 29);

    // Task text
    ctx.fillStyle = item.isComplete ? "#64748b" : "#0f172a";
    ctx.font = `600 22px ${fontSans}`;
    const taskLine = wrapText(ctx, item.text, w - badgeW - 104, 1);
    ctx.fillText(taskLine[0] ?? item.text, x + 66, ry + 30);

    if (meta) {
      ctx.fillStyle = "#64748b";
      ctx.font = `500 18px ${fontSans}`;
      const metaLine = wrapText(ctx, meta, w - badgeW - 104, 1);
      ctx.fillText(metaLine[0] ?? meta, x + 66, ry + 56);
    }

    ry += rowH + 8;
  }

  return y + boxH;
}

function drawQuickLinksCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  title: string,
  items: QuickLinkExportItem[],
  fontSans: string
): number {
  if (items.length === 0) return y;
  const boxH = measureQuickLinksCardHeight(items);

  drawRoundedRect(ctx, x, y, w, boxH, 22);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#e2e8e6";
  ctx.lineWidth = 2;
  ctx.stroke();

  drawRoundedRect(ctx, x, y, w, 60, 22);
  ctx.fillStyle = "#fdf4ff";
  ctx.fill();

  ctx.fillStyle = "#a21caf";
  ctx.font = `800 22px ${fontSans}`;
  ctx.fillText(title, x + 24, y + 38);

  const countLabel = `${items.length} ${items.length === 1 ? "LINK" : "LINKS"}`;
  ctx.font = `700 19px ${fontSans}`;
  ctx.fillStyle = "#86198f";
  ctx.fillText(
    countLabel,
    x + w - 24 - ctx.measureText(countLabel).width,
    y + 38
  );

  let ry = y + 74;
  for (const item of items) {
    const sub = [item.context, item.note].filter(Boolean).join(" · ");
    const rowH = sub ? 88 : 66;

    drawRoundedRect(ctx, x + 20, ry, w - 40, rowH - 8, 14);
    ctx.fillStyle = "#f8fafc";
    ctx.fill();

    // Tag pill
    const tagUpper = item.tag.toUpperCase();
    ctx.font = `800 16px ${fontSans}`;
    const tagW = Math.max(76, ctx.measureText(tagUpper).width + 22);
    drawRoundedRect(ctx, x + 34, ry + 14, tagW, 30, 8);
    ctx.fillStyle =
      item.tag === "Klook"
        ? "#fff7ed"
        : item.tag === "Reel"
          ? "#fae8ff"
          : "#e6f4f1";
    ctx.fill();
    ctx.fillStyle =
      item.tag === "Klook"
        ? "#ea580c"
        : item.tag === "Reel"
          ? "#a21caf"
          : "#0f766e";
    ctx.fillText(tagUpper, x + 34 + 11, ry + 35);

    // Link title
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 22px ${fontSans}`;
    const titleLine = wrapText(ctx, item.title, w - tagW - 104, 1);
    ctx.fillText(titleLine[0] ?? item.title, x + 34 + tagW + 14, ry + 36);

    // Compact URL
    const compact = formatCompactUrl(item.url);
    ctx.fillStyle = "#0f766e";
    ctx.font = `600 18px ${fontSans}`;
    const urlLine = wrapText(ctx, compact, w - 76, 1);
    ctx.fillText(urlLine[0] ?? compact, x + 34, ry + 64);

    if (sub) {
      ctx.fillStyle = "#64748b";
      ctx.font = `500 17px ${fontSans}`;
      const subLine = wrapText(ctx, sub, w - 76, 1);
      ctx.fillText(subLine[0] ?? sub, x + 34, ry + 86);
    }

    ry += rowH + 8;
  }

  return y + boxH;
}

const CAT_COLORS: Record<PlaceCategory, string> = {
  activity: "#ea580c",
  food: "#e11d48",
  sight: "#0f766e",
  stay: "#4f46e5",
  transit: "#0284c7",
  other: "#64748b",
};

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "troupe-summary"
  );
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3
): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth - 12) {
      let trimmed = last;
      while (
        trimmed.length > 3 &&
        ctx.measureText(`${trimmed}...`).width > maxWidth
      ) {
        trimmed = trimmed.slice(0, -1);
      }
      lines[maxLines - 1] = `${trimmed}...`;
    }
  }
  return lines;
}

/**
 * Renders a crisp 1080px-wide (phone-friendly, glanceable) PNG Data URL for a single day.
 */
export function renderDayGlancePng(
  trip: Trip,
  day: TripDay,
  rates: ExchangeRatesState,
  options: ExportOptions
): string {
  const W = 1080;
  const PAD = 56;
  const CARD_W = W - PAD * 2;
  const travelerCount = Math.max(1, trip.members.length);
  const dm = computeDayMetrics(trip, day.id, rates.toPhp);
  const allDay = getDayAllDayItems(trip, day.id);
  const timed = getSortedDayTimedItems(trip, day.id);
  const dayChecklist = options.includeChecklist
    ? collectTripChecklist(trip, day.id)
    : [];
  const dayLinks = options.includeLinks
    ? collectTripQuickLinks(trip, day.id)
    : [];

  // Measure pass to compute dynamic canvas height cleanly
  const headerH = 268;
  const dayNoteH = day.notes ? 104 : 0;
  const allDayH = allDay.length > 0 ? allDay.length * 88 + 20 : 0;
  const itemsH =
    timed.length === 0
      ? 140
      : timed.reduce((acc, item, idx) => {
          const hasNote = options.includeNotes && Boolean(item.notes?.trim());
          const cardH = hasNote ? 188 : 138;
          const connectorH = idx < timed.length - 1 ? 56 : 0;
          return acc + cardH + connectorH + 14;
        }, 0);
  const extrasChecklistH =
    dayChecklist.length > 0 ? measureChecklistCardHeight(dayChecklist) + 24 : 0;
  const extrasLinksH =
    dayLinks.length > 0 ? measureQuickLinksCardHeight(dayLinks) + 24 : 0;
  const footerH = 110;
  const totalH = Math.max(
    900,
    headerH + 36 + dayNoteH + allDayH + itemsH + extrasChecklistH + extrasLinksH + footerH
  );

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const fontSans =
    'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  // Background
  ctx.fillStyle = "#f4f7f6";
  ctx.fillRect(0, 0, W, totalH);

  // Top Teal Editorial Banner
  ctx.fillStyle = "#0f766e";
  ctx.fillRect(0, 0, W, headerH);

  // Subtle decorative circle accent in header
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  ctx.beginPath();
  ctx.arc(W - 90, 50, 190, 0, Math.PI * 2);
  ctx.fill();

  // Brand + Trip Title
  ctx.fillStyle = "#99f6e4";
  ctx.font = `700 22px ${fontSans}`;
  ctx.fillText(`TROUPE  ·  ${trip.title.toUpperCase()}`, PAD, 68);

  // Day Headline
  const cityTitle = day.transferToCity
    ? `${day.city} → ${day.transferToCity}`
    : day.city;
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 54px ${fontSans}`;
  ctx.fillText(`Day ${day.dayNumber} · ${cityTitle}`, PAD, 144);

  // Date & Stats Row
  ctx.fillStyle = "#ccfbf1";
  ctx.font = `600 26px ${fontSans}`;
  ctx.fillText(
    `${formatDayWeekday(day.date)}, ${formatDayShortDate(day.date)}   ·   ${dm.itemCount} stops   ·   ${formatDuration(dm.totalTravelMinutes)} transit`,
    PAD,
    196
  );

  // PHP Day Budget Pill (top-right inside banner)
  if (options.includeBudget) {
    const pillText = `Est. ${formatPhp(dm.phpPerPerson)} / pax`;
    ctx.font = `800 26px ${fontSans}`;
    const pillW = Math.max(250, ctx.measureText(pillText).width + 48);
    drawRoundedRect(ctx, W - PAD - pillW, 176, pillW, 56, 28);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(pillText, W - PAD - pillW + 24, 213);
  }

  let y = headerH + 34;

  // Day Notes Banner
  if (day.notes) {
    drawRoundedRect(ctx, PAD, y, CARD_W, 84, 20);
    ctx.fillStyle = "#e6f4f1";
    ctx.fill();
    ctx.strokeStyle = "#99f6e4";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#115e59";
    ctx.font = `600 23px ${fontSans}`;
    const noteLines = wrapText(ctx, `Note: ${day.notes}`, CARD_W - 48, 2);
    noteLines.forEach((line, i) => {
      ctx.fillText(line, PAD + 24, y + 36 + i * 30);
    });
    y += 104;
  }

  // All-Day Pins
  for (const pin of allDay) {
    drawRoundedRect(ctx, PAD, y, CARD_W, 72, 18);
    ctx.fillStyle = "#eef2ff";
    ctx.fill();
    ctx.strokeStyle = "#c7d2fe";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#4338ca";
    ctx.font = `800 18px ${fontSans}`;
    ctx.fillText("ALL-DAY", PAD + 24, y + 32);

    ctx.fillStyle = "#0f172a";
    ctx.font = `700 25px ${fontSans}`;
    ctx.fillText(pin.title.slice(0, 44), PAD + 24, y + 58);

    if (options.includeBudget) {
      const b = getEffectiveField(pin.budget);
      const php = getBudgetPhpPerPerson(b, travelerCount, rates.toPhp);
      if (php > 0) {
        const txt = `${formatPhp(php)}/pax`;
        ctx.font = `800 23px ${fontSans}`;
        ctx.fillStyle = "#3730a3";
        ctx.fillText(txt, W - PAD - 24 - ctx.measureText(txt).width, y + 46);
      }
    }
    y += 88;
  }
  if (allDay.length > 0) y += 10;

  // Timed Stops
  if (timed.length === 0) {
    drawRoundedRect(ctx, PAD, y, CARD_W, 110, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.font = `600 26px ${fontSans}`;
    ctx.fillText("No timed stops scheduled yet for this day.", PAD + 32, y + 64);
    y += 130;
  } else {
    timed.forEach((item, idx) => {
      const hasNote = options.includeNotes && Boolean(item.notes?.trim());
      const cardH = hasNote ? 188 : 138;
      const accent = CAT_COLORS[item.category];
      const effLoc = getEffectiveField(item.location);
      const effBudget = getEffectiveField(item.budget);
      const phpVal = getBudgetPhpPerPerson(effBudget, travelerCount, rates.toPhp);

      // Card Container
      drawRoundedRect(ctx, PAD, y, CARD_W, cardH, 22);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#e2e8e6";
      ctx.lineWidth = 2;
      ctx.stroke();

      // Left Category Accent Bar
      drawRoundedRect(ctx, PAD, y, 12, cardH, 6);
      ctx.fillStyle = accent;
      ctx.fill();

      // Time Range
      const timeRange = `${formatMinutesToTime(item.startMinutes)} – ${formatMinutesToTime(
        item.startMinutes + item.durationMinutes
      )}  ·  ${formatDuration(item.durationMinutes)}`;
      ctx.fillStyle = "#64748b";
      ctx.font = `700 22px ${fontSans}`;
      ctx.fillText(timeRange, PAD + 32, y + 40);

      // Budget (Top-Right)
      if (options.includeBudget && effBudget && effBudget.amount > 0) {
        const phpTxt = `${formatPhp(phpVal)}/pax`;
        ctx.font = `800 26px ${fontSans}`;
        ctx.fillStyle = item.budget.source === "klook" ? "#ea580c" : "#0f766e";
        const wPhp = ctx.measureText(phpTxt).width;
        ctx.fillText(phpTxt, W - PAD - 28 - wPhp, y + 44);

        if (effBudget.currency !== "PHP") {
          const origTxt = `${
            item.budget.source === "klook" ? "Klook · " : ""
          }${formatCurrency(effBudget.amount, effBudget.currency)}`;
          ctx.font = `600 19px ${fontSans}`;
          ctx.fillStyle = "#64748b";
          ctx.fillText(
            origTxt,
            W - PAD - 28 - ctx.measureText(origTxt).width,
            y + 72
          );
        }
      }

      // Title
      ctx.fillStyle = "#0f172a";
      ctx.font = `800 31px ${fontSans}`;
      const titleLines = wrapText(ctx, item.title, CARD_W - 260, 1);
      ctx.fillText(titleLines[0] ?? item.title, PAD + 32, y + 84);

      // Address
      if (effLoc?.address) {
        ctx.fillStyle = "#475569";
        ctx.font = `500 21px ${fontSans}`;
        const addrLines = wrapText(ctx, effLoc.address, CARD_W - 64, 1);
        ctx.fillText(addrLines[0] ?? effLoc.address, PAD + 32, y + 118);
      }

      // Notes pill
      if (hasNote) {
        drawRoundedRect(ctx, PAD + 28, y + 132, CARD_W - 56, 42, 12);
        ctx.fillStyle = "#f8fafc";
        ctx.fill();
        ctx.fillStyle = "#475569";
        ctx.font = `500 20px ${fontSans}`;
        const noteLine = wrapText(ctx, `Note: ${item.notes}`, CARD_W - 84, 1);
        ctx.fillText(noteLine[0] ?? "", PAD + 42, y + 160);
      }

      y += cardH + 12;

      // Travel Connector Pill to Next Stop
      const nextItem = timed[idx + 1];
      if (nextItem) {
        const seg = resolveTravelSegment(trip, item, nextItem);
        const segTime = seg ? getEffectiveField(seg.travelTime) : null;
        if (segTime) {
          const fare = seg?.transitFare
            ? getEffectiveField(seg.transitFare)
            : null;
          const label = `↓  ${formatDuration(segTime.minutes)} ${segTime.mode}${
            fare && fare.amount > 0 && options.includeBudget
              ? `  ·  ${formatCurrency(fare.amount, fare.currency)}`
              : ""
          }`;
          ctx.font = `700 20px ${fontSans}`;
          const pillW = ctx.measureText(label).width + 36;
          drawRoundedRect(ctx, PAD + 28, y + 2, pillW, 38, 19);
          ctx.fillStyle = "#e2e8f0";
          ctx.fill();
          ctx.fillStyle = "#334155";
          ctx.fillText(label, PAD + 46, y + 28);
        }
        y += 54;
      }
    });
  }

  // Day Checklist & Quick Links
  if (dayChecklist.length > 0) {
    y = drawChecklistCard(
      ctx,
      PAD,
      y + 8,
      CARD_W,
      `DAY ${day.dayNumber} CHECKLIST`,
      dayChecklist,
      fontSans
    );
    y += 16;
  }

  if (dayLinks.length > 0) {
    y = drawQuickLinksCard(
      ctx,
      PAD,
      y + 8,
      CARD_W,
      `DAY ${day.dayNumber} QUICK LINKS`,
      dayLinks,
      fontSans
    );
    y += 16;
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 20px ${fontSans}`;
  const memberNames = trip.members.map((m) => m.name.split(" ")[0]).join(" · ");
  ctx.fillText(`Companions: ${memberNames}`, PAD, totalH - 42);

  const brandFoot = "Generated with Troupe";
  ctx.fillText(
    brandFoot,
    W - PAD - ctx.measureText(brandFoot).width,
    totalH - 42
  );

  return canvas.toDataURL("image/png");
}

/**
 * Renders a crisp 1080px-wide Full-Trip At-a-Glance Summary PNG (flights + all days compactly).
 */
export function renderFullTripGlancePng(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): string {
  const W = 1080;
  const PAD = 52;
  const CARD_W = W - PAD * 2;
  const travelerCount = Math.max(1, trip.members.length);
  const metrics = computeTripMetrics(trip, rates.toPhp);
  const flights = options.includeFlights ? trip.details?.flights ?? [] : [];
  const checklist = options.includeChecklist ? collectTripChecklist(trip) : [];
  const quickLinks = options.includeLinks ? collectTripQuickLinks(trip) : [];

  // Pre-calculate height
  const headerH = 290;
  const flightsH = flights.length > 0 ? 74 + flights.length * 70 + 26 : 0;
  const daysH = trip.days.reduce((sum, day) => {
    const stops = [
      ...getDayAllDayItems(trip, day.id),
      ...getSortedDayTimedItems(trip, day.id),
    ];
    const rowsH = Math.max(1, stops.length) * 64;
    return sum + 76 + rowsH + 28;
  }, 0);
  const checklistH =
    checklist.length > 0 ? measureChecklistCardHeight(checklist) + 24 : 0;
  const linksH =
    quickLinks.length > 0 ? measureQuickLinksCardHeight(quickLinks) + 24 : 0;
  const totalH = Math.max(
    960,
    headerH + 34 + flightsH + daysH + checklistH + linksH + 96
  );

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const fontSans =
    'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  ctx.fillStyle = "#f4f7f6";
  ctx.fillRect(0, 0, W, totalH);

  // Header Banner
  ctx.fillStyle = "#0f766e";
  ctx.fillRect(0, 0, W, headerH);

  ctx.fillStyle = "#99f6e4";
  ctx.font = `700 22px ${fontSans}`;
  ctx.fillText("TROUPE  ·  AT-A-GLANCE TRIP SUMMARY", PAD, 64);

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 54px ${fontSans}`;
  ctx.fillText(trip.title, PAD, 134);

  ctx.fillStyle = "#ccfbf1";
  ctx.font = `600 25px ${fontSans}`;
  ctx.fillText(
    `${trip.subtitle || `${trip.days.length} Days`}   ·   ${formatDayShortDate(
      trip.startDate
    )} – ${formatDayShortDate(trip.endDate)}   ·   ${travelerCount} pax`,
    PAD,
    182
  );

  // KPI Pills inside Header
  const kpis = [
    ...(options.includeBudget
      ? [
          `Est. ${formatPhp(metrics.phpPerPerson)} / pax`,
          `Group: ${formatPhp(metrics.phpGroupTotal)}`,
        ]
      : []),
    `${metrics.totalStops} stops`,
    `${formatDuration(metrics.totalTravelMinutes)} transit`,
  ];

  let pillX = PAD;
  ctx.font = `700 22px ${fontSans}`;
  for (const label of kpis) {
    const pw = ctx.measureText(label).width + 34;
    drawRoundedRect(ctx, pillX, 210, pw, 46, 23);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(label, pillX + 17, 240);
    pillX += pw + 14;
  }

  let y = headerH + 34;

  // Flights Box
  if (flights.length > 0) {
    const boxH = 62 + flights.length * 66;
    drawRoundedRect(ctx, PAD, y, CARD_W, boxH, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#bae6fd";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#0369a1";
    ctx.font = `800 21px ${fontSans}`;
    ctx.fillText("FLIGHTS", PAD + 26, y + 40);

    let fy = y + 60;
    for (const flt of flights) {
      drawRoundedRect(ctx, PAD + 22, fy, CARD_W - 44, 52, 12);
      ctx.fillStyle = "#f0f9ff";
      ctx.fill();

      ctx.fillStyle = "#0f172a";
      ctx.font = `800 22px ${fontSans}`;
      ctx.fillText(
        `${flt.label.toUpperCase()}  ${flt.fromCode} → ${flt.toCode}`,
        PAD + 38,
        fy + 34
      );

      ctx.fillStyle = "#475569";
      ctx.font = `600 20px ${fontSans}`;
      ctx.fillText(
        `${flt.airline} ${flt.flightNumber}  ·  ${formatDayShortDate(
          flt.date
        )} ${flt.departTime}–${flt.arriveTime}`,
        PAD + 335,
        fy + 34
      );

      if (flt.bookingRef) {
        const refTxt = `PNR: ${flt.bookingRef}`;
        ctx.fillStyle = "#0f766e";
        ctx.font = `800 20px ${fontSans}`;
        ctx.fillText(
          refTxt,
          W - PAD - 38 - ctx.measureText(refTxt).width,
          fy + 34
        );
      }
      fy += 64;
    }

    y += boxH + 26;
  }

  // Day-by-Day Compact Blocks
  for (const day of trip.days) {
    const dm = computeDayMetrics(trip, day.id, rates.toPhp);
    const allDay = getDayAllDayItems(trip, day.id);
    const timed = getSortedDayTimedItems(trip, day.id);
    const combined = [...allDay, ...timed];
    const cardH = 74 + Math.max(1, combined.length) * 62;

    drawRoundedRect(ctx, PAD, y, CARD_W, cardH, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#e2e8e6";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Day Subheader bar
    drawRoundedRect(ctx, PAD, y, CARD_W, 62, 22);
    ctx.fillStyle = "#f0f4f2";
    ctx.fill();

    const cityLabel = day.transferToCity
      ? `${day.city} → ${day.transferToCity}`
      : day.city;
    ctx.fillStyle = "#0f766e";
    ctx.font = `800 24px ${fontSans}`;
    ctx.fillText(
      `DAY ${day.dayNumber}  ·  ${cityLabel}  (${formatDayShortDate(day.date)})`,
      PAD + 24,
      y + 40
    );

    if (options.includeBudget) {
      const rightTxt = `${formatPhp(dm.phpPerPerson)}/pax  ·  ${formatDuration(
        dm.totalTravelMinutes
      )}`;
      ctx.font = `700 21px ${fontSans}`;
      ctx.fillStyle = "#334155";
      ctx.fillText(
        rightTxt,
        W - PAD - 24 - ctx.measureText(rightTxt).width,
        y + 39
      );
    }

    let ry = y + 78;
    if (combined.length === 0) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = `500 22px ${fontSans}`;
      ctx.fillText("Free day / no stops scheduled yet", PAD + 26, ry + 26);
    } else {
      combined.forEach((item) => {
        const effBudget = getEffectiveField(item.budget);
        const php = getBudgetPhpPerPerson(effBudget, travelerCount, rates.toPhp);

        // Dot
        ctx.fillStyle = CAT_COLORS[item.category];
        ctx.beginPath();
        ctx.arc(PAD + 34, ry + 20, 7, 0, Math.PI * 2);
        ctx.fill();

        // Time
        ctx.fillStyle = "#64748b";
        ctx.font = `700 21px ${fontSans}`;
        const timeTxt = item.isAllDay
          ? "ALL-DAY"
          : formatMinutesToTime(item.startMinutes);
        ctx.fillText(timeTxt, PAD + 56, ry + 27);

        // Title
        ctx.fillStyle = "#0f172a";
        ctx.font = `700 24px ${fontSans}`;
        const titleLine = wrapText(ctx, item.title, CARD_W - 390, 1);
        ctx.fillText(titleLine[0] ?? item.title, PAD + 190, ry + 27);

        // PHP right
        if (options.includeBudget && php > 0) {
          const pTxt = formatPhp(php);
          ctx.fillStyle = item.budget.source === "klook" ? "#ea580c" : "#0f766e";
          ctx.font = `800 22px ${fontSans}`;
          ctx.fillText(pTxt, W - PAD - 26 - ctx.measureText(pTxt).width, ry + 27);
        }

        ry += 62;
      });
    }

    y += cardH + 24;
  }

  // Checklist Card
  if (checklist.length > 0) {
    y = drawChecklistCard(
      ctx,
      PAD,
      y,
      CARD_W,
      "CHECKLIST",
      checklist,
      fontSans
    );
    y += 24;
  }

  // Quick Links Card
  if (quickLinks.length > 0) {
    y = drawQuickLinksCard(
      ctx,
      PAD,
      y,
      CARD_W,
      "QUICK LINKS",
      quickLinks,
      fontSans
    );
    y += 24;
  }

  // Footer
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 20px ${fontSans}`;
  ctx.fillText(
    `Companions: ${trip.members.map((m) => m.name.split(" ")[0]).join(" · ")}`,
    PAD,
    totalH - 36
  );
  const foot = "Troupe · Saved for offline trip glance";
  ctx.fillText(foot, W - PAD - ctx.measureText(foot).width, totalH - 36);

  return canvas.toDataURL("image/png");
}

export function renderLinksAndChecklistPng(
  trip: Trip,
  options: ExportOptions
): string {
  const W = 1080;
  const PAD = 52;
  const CARD_W = W - PAD * 2;
  const checklist = options.includeChecklist ? collectTripChecklist(trip) : [];
  const quickLinks = options.includeLinks ? collectTripQuickLinks(trip) : [];

  const headerH = 236;
  const checklistH =
    checklist.length > 0 ? measureChecklistCardHeight(checklist) + 26 : 0;
  const linksH =
    quickLinks.length > 0 ? measureQuickLinksCardHeight(quickLinks) + 26 : 0;
  const emptyH = checklist.length === 0 && quickLinks.length === 0 ? 150 : 0;
  const totalH = Math.max(
    860,
    headerH + 36 + checklistH + linksH + emptyH + 96
  );

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = totalH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const fontSans =
    'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  ctx.fillStyle = "#f4f7f6";
  ctx.fillRect(0, 0, W, totalH);

  ctx.fillStyle = "#0f766e";
  ctx.fillRect(0, 0, W, headerH);

  ctx.fillStyle = "#99f6e4";
  ctx.font = `700 22px ${fontSans}`;
  ctx.fillText("TROUPE  ·  QUICK LINKS & CHECKLIST", PAD, 64);

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 50px ${fontSans}`;
  ctx.fillText(trip.title, PAD, 132);

  ctx.fillStyle = "#ccfbf1";
  ctx.font = `600 24px ${fontSans}`;
  ctx.fillText(
    `${formatDayShortDate(trip.startDate)} – ${formatDayShortDate(
      trip.endDate
    )}   ·   ${checklist.length} tasks   ·   ${quickLinks.length} links`,
    PAD,
    182
  );

  let y = headerH + 36;
  if (checklist.length > 0) {
    y = drawChecklistCard(
      ctx,
      PAD,
      y,
      CARD_W,
      "CHECKLIST",
      checklist,
      fontSans
    );
    y += 26;
  }

  if (quickLinks.length > 0) {
    y = drawQuickLinksCard(
      ctx,
      PAD,
      y,
      CARD_W,
      "QUICK LINKS",
      quickLinks,
      fontSans
    );
    y += 26;
  }

  if (checklist.length === 0 && quickLinks.length === 0) {
    drawRoundedRect(ctx, PAD, y, CARD_W, 118, 22);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.font = `600 24px ${fontSans}`;
    ctx.fillText(
      "Enable Quick Links or Checklist above, or add items in your trip.",
      PAD + 32,
      y + 68
    );
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 20px ${fontSans}`;
  ctx.fillText(
    `Companions: ${trip.members.map((m) => m.name.split(" ")[0]).join(" · ")}`,
    PAD,
    totalH - 36
  );
  const foot = "Troupe · Quick Links & Checklist";
  ctx.fillText(foot, W - PAD - ctx.measureText(foot).width, totalH - 36);

  return canvas.toDataURL("image/png");
}

export function triggerDataUrlDownload(dataUrl: string, filename: string) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = `${slugify(filename)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
