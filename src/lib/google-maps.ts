import { formatCurrency, formatPhp, getBudgetPhpPerPerson } from "@/lib/currency";
import {
  getEffectiveField,
  type CurrencyCode,
  type LocationValue,
  type PlaceList,
  type SavedPlace,
} from "@/types/trip";

export function buildSinglePlaceMapsUrl(
  name: string,
  loc: LocationValue | null
): string {
  const query = loc ? `${name}, ${loc.address || loc.city}` : name;
  return `https://www.google.com/maps/search/?api=1&hl=en&query=${encodeURIComponent(
    query
  )}`;
}

/**
 * Builds a $0 Google Maps multi-stop route URL (supports up to 10 places: origin + 8 waypoints + destination).
 */
export function buildMultiStopMapsUrl(places: SavedPlace[]): string | null {
  const valid = places
    .map((p) => ({
      name: p.name,
      loc: getEffectiveField(p.location),
    }))
    .filter((x): x is { name: string; loc: LocationValue } => Boolean(x.loc))
    .slice(0, 10);

  if (valid.length === 0) return null;
  if (valid.length === 1) {
    return buildSinglePlaceMapsUrl(valid[0].name, valid[0].loc);
  }

  const encodeStop = (item: { name: string; loc: LocationValue }) =>
    `${item.loc.lat},${item.loc.lng}`;

  const origin = encodeStop(valid[0]);
  const destination = encodeStop(valid[valid.length - 1]);
  const waypoints = valid
    .slice(1, -1)
    .map(encodeStop)
    .join("|");

  const params = new URLSearchParams({
    api: "1",
    hl: "en",
    origin,
    destination,
    travelmode: "transit",
  });
  if (waypoints) {
    params.set("waypoints", waypoints);
  }

  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates a standard .KML file importable into Google My Maps (100% free)
 * so all pins appear inside the native Google Maps app under You → Maps.
 */
export function buildKmlForPlaces(params: {
  documentName: string;
  lists: PlaceList[];
  places: SavedPlace[];
  travelerCount: number;
  ratesToPhp: Record<CurrencyCode, number>;
}): string {
  const { documentName, lists, places, travelerCount, ratesToPhp } = params;

  const renderPlacemark = (place: SavedPlace) => {
    const loc = getEffectiveField(place.location);
    if (!loc) return "";
    const budget = getEffectiveField(place.budget);
    const phpVal = getBudgetPhpPerPerson(budget, travelerCount, ratesToPhp);

    const descLines: string[] = [];
    if (loc.address) descLines.push(`Address: ${loc.address}`);
    if (budget && budget.amount > 0) {
      descLines.push(
        `Est. Budget: ${formatCurrency(budget.amount, budget.currency)} (≈ ${formatPhp(phpVal)}/pax)`
      );
    }
    if (place.notes) descLines.push(`Notes: ${place.notes}`);
    if (place.klookUrl) descLines.push(`Klook: ${place.klookUrl}`);

    return `      <Placemark>
        <name>${escapeXml(place.name)}</name>
        <description>${escapeXml(descLines.join("\n"))}</description>
        <Point>
          <coordinates>${loc.lng},${loc.lat},0</coordinates>
        </Point>
      </Placemark>`;
  };

  // Group into folders if multiple lists are included; otherwise single folder
  const foldersXml: string[] = [];
  if (lists.length > 0) {
    const covered = new Set<string>();
    for (const list of lists) {
      const members = places.filter((p) => p.listIds?.includes(list.id));
      if (members.length === 0) continue;
      for (const m of members) covered.add(m.id);
      const placemarks = members.map(renderPlacemark).filter(Boolean).join("\n");
      if (placemarks) {
        foldersXml.push(`    <Folder>
      <name>${escapeXml(list.name)}</name>
${placemarks}
    </Folder>`);
      }
    }
    const unlisted = places.filter((p) => !covered.has(p.id));
    if (unlisted.length > 0) {
      const placemarks = unlisted.map(renderPlacemark).filter(Boolean).join("\n");
      if (placemarks) {
        foldersXml.push(`    <Folder>
      <name>Other Saved Places</name>
${placemarks}
    </Folder>`);
      }
    }
  } else {
    const placemarks = places.map(renderPlacemark).filter(Boolean).join("\n");
    foldersXml.push(`    <Folder>
      <name>${escapeXml(documentName)}</name>
${placemarks}
    </Folder>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(documentName)}</name>
${foldersXml.join("\n")}
  </Document>
</kml>
`;
}

export function downloadKmlFile(filename: string, kmlContent: string): void {
  const safeName =
    filename
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "troupe-places";
  const blob = new Blob([kmlContent], {
    type: "application/vnd.google-earth.kml+xml;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeName}.kml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
