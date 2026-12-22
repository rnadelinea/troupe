import type { ExportOptions } from "@/lib/export-image";
import type { ExchangeRatesState, Trip } from "@/types/trip";

/**
 * Calls the server-side /api/export/slides route to build a styled 16:9 Google Slides–ready
 * .pptx presentation without bloating the browser bundle.
 */
export async function downloadGoogleSlidesDeck(
  trip: Trip,
  rates: ExchangeRatesState,
  options: ExportOptions
): Promise<{ filename: string; slideCount: number }> {
  const res = await fetch("/api/export/slides", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trip, rates, options }),
  });

  if (!res.ok) {
    throw new Error(`Slides export failed (${res.status})`);
  }

  const blob = await res.blob();
  const filename =
    res.headers.get("X-Export-Filename") || "troupe-google-slides.pptx";
  const slideCount = Number(res.headers.get("X-Slide-Count") || "0") || 1;

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return { filename, slideCount };
}
