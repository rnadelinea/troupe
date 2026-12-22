"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarPlus, ExternalLink, MapPin, Ticket, X } from "lucide-react";
import {
  formatCurrency,
  formatPhp,
  getBudgetPhpPerPerson,
} from "@/lib/currency";
import { getBasePath } from "@/lib/firebase";
import { buildSinglePlaceMapsUrl } from "@/lib/google-maps";
import {
  getEffectiveField,
  type ExchangeRatesState,
  type PlaceList,
  type SavedPlace,
} from "@/types/trip";

interface PlacesMapViewProps {
  places: SavedPlace[];
  placeLists: PlaceList[];
  activeListColor?: string;
  targetDayNumber: number;
  travelerCount: number;
  rates: ExchangeRatesState;
  onSchedulePlace: (place: SavedPlace) => void;
}

const OPENFREEMAP_STYLE_URL = "https://tiles.openfreemap.org/styles/bright";

/**
 * Forces every OpenMapTiles symbol label layer to prefer English (`name:en`),
 * falling back to romanized Latin (`name:latin`) and finally native `name`,
 * while preserving numeric road shields and non-name symbols.
 */
function enforceEnglishLabels(map: import("maplibre-gl").Map) {
  const style = map.getStyle();
  if (!style?.layers) return;

  for (const layer of style.layers) {
    if (layer.type !== "symbol") continue;
    const textField = layer.layout?.["text-field"];
    if (!textField) continue;

    // Only rewrite layers that render place/road/POI name properties (skip pure ref/highway shields)
    const serialized = JSON.stringify(textField);
    if (!serialized.includes("name")) continue;

    try {
      map.setLayoutProperty(layer.id, "text-field", [
        "coalesce",
        ["get", "name:en"],
        ["get", "name:latin"],
        ["get", "name_en"],
        ["get", "name"],
      ]);
    } catch {
      // Ignore layers whose expression grammar differs
    }
  }
}

export function PlacesMapView({
  places,
  placeLists,
  activeListColor,
  targetDayNumber,
  travelerCount,
  rates,
  onSchedulePlace,
}: PlacesMapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const markersRef = useRef<import("maplibre-gl").Marker[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<SavedPlace | null>(null);

  const mappable = places.filter((p) => {
    const loc = getEffectiveField(p.location);
    return loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng);
  });

  useEffect(() => {
    if (selectedPlace && !mappable.some((p) => p.id === selectedPlace.id)) {
      setSelectedPlace(null);
    }
  }, [mappable, selectedPlace]);

  // Initialize MapLibre GL + OpenFreeMap once
  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!containerRef.current || mapRef.current) return;
      const maplibregl = await import("maplibre-gl");
      if (cancelled || !containerRef.current) return;

      maplibregl.setWorkerUrl(`${getBasePath()}/maplibre-gl-worker.mjs`);

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: OPENFREEMAP_STYLE_URL,
        center: [139.6503, 35.6762],
        zoom: 10,
      });

      map.addControl(
        new maplibregl.NavigationControl({ showCompass: false }),
        "top-left"
      );

      const applyEnglish = () => enforceEnglishLabels(map);
      map.on("style.load", applyEnglish);
      map.on("load", applyEnglish);

      mapRef.current = map;
    }

    void initMap();

    return () => {
      cancelled = true;
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, []);

  // Sync numbered pins & bounds whenever filtered places or list colors change
  useEffect(() => {
    let cancelled = false;

    async function syncMarkers() {
      const maplibregl = await import("maplibre-gl");
      if (cancelled) return;

      // Wait briefly if map is still mounting
      let attempts = 0;
      while (!mapRef.current && attempts < 20) {
        await new Promise((r) => setTimeout(r, 50));
        if (cancelled) return;
        attempts++;
      }

      const map = mapRef.current;
      if (!map) return;

      for (const m of markersRef.current) m.remove();
      markersRef.current = [];

      const bounds = new maplibregl.LngLatBounds();

      mappable.forEach((place, idx) => {
        const loc = getEffectiveField(place.location);
        if (!loc) return;

        const firstList = place.listIds?.[0]
          ? placeLists.find((l) => l.id === place.listIds?.[0])
          : undefined;
        const pinColor = activeListColor || firstList?.color || "#0f766e";

        const el = document.createElement("button");
        el.type = "button";
        el.setAttribute("aria-label", `${place.name} pin`);
        el.style.cssText = `
          display:flex;align-items:center;justify-content:center;
          width:30px;height:30px;border-radius:9999px;cursor:pointer;
          background:${pinColor};color:#ffffff;font-weight:800;font-size:11px;
          border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.35);
          padding:0;
        `;
        el.textContent = String(idx + 1);
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          setSelectedPlace(place);
        });

        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([loc.lng, loc.lat])
          .addTo(map);

        markersRef.current.push(marker);
        bounds.extend([loc.lng, loc.lat]);
      });

      if (mappable.length === 1) {
        const onlyLoc = getEffectiveField(mappable[0].location);
        if (onlyLoc) {
          map.flyTo({ center: [onlyLoc.lng, onlyLoc.lat], zoom: 13.5, duration: 400 });
        }
      } else if (mappable.length > 1) {
        map.fitBounds(bounds, { padding: 48, maxZoom: 13.5, duration: 400 });
      }
    }

    void syncMarkers();

    return () => {
      cancelled = true;
    };
  }, [mappable, placeLists, activeListColor]);

  const selectedLoc = selectedPlace
    ? getEffectiveField(selectedPlace.location)
    : null;
  const selectedBudget = selectedPlace
    ? getEffectiveField(selectedPlace.budget)
    : null;
  const selectedPhp = getBudgetPhpPerPerson(
    selectedBudget,
    travelerCount,
    rates.toPhp
  );

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs">
      <div
        ref={containerRef}
        aria-label="English OpenStreetMap view of saved places"
        className="h-[24rem] w-full sm:h-[29rem]"
      />

      {/* Top-right pill count (clear of top-left zoom controls) */}
      <div className="pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-slate-700 shadow-sm border border-slate-200/80">
        <MapPin className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
        <span>
          {mappable.length} {mappable.length === 1 ? "pin" : "pins"} · English OSM
        </span>
      </div>

      {/* Selected Pin Bottom Floating Card */}
      {selectedPlace && (
        <div className="absolute inset-x-3 bottom-3 z-20 rounded-2xl border border-slate-200 bg-white/98 p-3.5 shadow-xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {selectedPlace.klookUrl && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-[#ff5b00]">
                    <Ticket className="h-2.5 w-2.5" aria-hidden="true" />
                    Klook
                  </span>
                )}
                {selectedLoc && (
                  <span className="text-[11px] font-semibold text-teal-700">
                    {selectedLoc.city}
                  </span>
                )}
              </div>
              <h3 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                {selectedPlace.name}
              </h3>
              {selectedLoc && (
                <p className="truncate text-[11px] text-slate-500">
                  {selectedLoc.address}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedPlace(null)}
              aria-label="Close pin details"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="tabular-nums text-xs">
              {selectedBudget && selectedBudget.amount > 0 ? (
                <span className="font-bold text-slate-900">
                  {formatCurrency(selectedBudget.amount, selectedBudget.currency)}{" "}
                  <span className="text-teal-700">
                    (≈ {formatPhp(selectedPhp)}/pax)
                  </span>
                </span>
              ) : (
                <span className="text-slate-400">Free / TBD</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <a
                href={buildSinglePlaceMapsUrl(selectedPlace.name, selectedLoc)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
              >
                <span>Google Maps</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={() => onSchedulePlace(selectedPlace)}
                className="inline-flex items-center gap-1 rounded-xl bg-teal-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-teal-800"
              >
                <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add to Day {targetDayNumber}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
