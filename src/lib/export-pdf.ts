import { slugify } from "@/lib/export-helpers";
import { renderTripPages, type ExportOptions } from "@/lib/export-image";
import type { ExchangeRatesState, Trip } from "@/types/trip";

/** The PDF's built-in font only knows Latin letters. It is only used for search and copying. */
const plain = (text: string) =>
  text
    .replace(/→/g, "to")
    .replace(/[–—]/g, "-")
    .replace(/₱/g, "PHP ")
    .replace(/¥/g, "JPY ")
    .replace(/₩/g, "KRW ")
    .replace(/฿/g, "THB ")
    .replace(/₫/g, "VND ")
    .replace(/€/g, "EUR ")
    .replace(/£/g, "GBP ")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, "...")
    .replace(/·/g, "-")
    .replace(/[^\x20-\x7E]/g, "");

export async function downloadTripSummaryPdf(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<string> {
  const [{ jsPDF }, pages] = await Promise.all([
    import("jspdf"),
    renderTripPages(trip, rates, options),
  ]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  doc.setProperties({ title: trip.title });
  const wide = doc.internal.pageSize.getWidth();
  const tall = doc.internal.pageSize.getHeight();
  pages.forEach((page, i) => {
    if (i > 0) doc.addPage();
    doc.addImage(page.canvas.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, wide, tall);
    // The words again, unseen, so the page can be searched and copied from
    const mm = wide / page.width;
    for (const { text, x, y, size } of page.texts) {
      const words = plain(text).trim();
      if (!words) continue;
      doc.setFontSize((size * mm * 72) / 25.4);
      doc.text(words, x * mm, y * mm, { renderingMode: "invisible" });
    }
  });
  const filename = `${slugify(trip.title)}.pdf`;
  doc.save(filename);
  return filename;
}
