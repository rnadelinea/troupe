import type { LngLatBoundsLike, Map as LiveMap, StyleSpecification } from "maplibre-gl";
import { getBasePath } from "@/lib/firebase";

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

const LIGHT = {
  land: "#f4f3ee", town: "#eeede7", park: "#d9e8d3", water: "#c3dcea", building: "#e6e4dc",
  road: "#ffffff", edge: "#dfddd4", rail: "#a9a4b5", border: "#b9b6c2",
  ink: "#1b2230", muted: "#5d6470", sea: "#3f6a86", halo: "#f7f7f4",
};
const DARK: typeof LIGHT = {
  land: "#161d29", town: "#1a2230", park: "#1b332f", water: "#0d2438", building: "#222c3c",
  road: "#303d50", edge: "#1f2938", rail: "#66748c", border: "#55627a",
  ink: "#f1f5fc", muted: "#b5c1d3", sea: "#8db8d8", halo: "#10151e",
};
/** Road numbers and street names say little about where to go */
const CLUTTER = /shield|highway-name|waterway_line_label|label_state|taxiway|_dashline|railway_(service|transit)/;

/** West, south, east, north of the lines in public/rail/<region>.geojson, built by scripts/build-railways.mjs */
const RAILWAYS = {
  kansai: [134.6, 34.2, 136.1, 35.35],
  chubu: [136.5, 34.95, 137.45, 36.7],
  kanto: [139.42, 35.42, 140.05, 35.85],
  korea: [126.3, 34.6, 129.6, 38.6],
  taiwan: [119.9, 21.85, 122.05, 25.35],
};
type Region = keyof typeof RAILWAYS;

type Layer = StyleSpecification["layers"][number];
const isDark = () => document.documentElement.classList.contains("dark");

function fillColor(id: string, c: typeof LIGHT) {
  if (id === "water") return c.water;
  if (/park|wood/.test(id)) return c.park;
  if (id === "building") return c.building;
  return /residential|aeroway/.test(id) ? c.town : c.land;
}

function lineColor(id: string, c: typeof LIGHT) {
  if (id === "waterway") return c.water;
  if (id === "railway") return c.rail;
  if (id.startsWith("boundary")) return c.border;
  if (/casing|subtle/.test(id)) return c.edge;
  return id === "road_pier" ? c.land : c.road;
}

/** One layer in the app's own colors, with its names in English where there are any. */
function dress(layer: Layer, c: typeof LIGHT): Layer {
  const { id } = layer;
  if (layer.type === "background") return { ...layer, paint: { ...layer.paint, "background-color": c.land } };
  if (layer.type === "fill") {
    return {
      ...layer,
      paint: {
        ...layer.paint,
        "fill-color": fillColor(id, c),
        ...(id === "building" ? { "fill-outline-color": c.edge } : {}),
      },
    };
  }
  if (layer.type === "line") {
    const paint = { ...layer.paint, "line-color": lineColor(id, c) };
    // Trains are how the trip moves, so their lines show from a city away
    return id === "railway"
      ? { ...layer, minzoom: 9, paint: { ...paint, "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.6, 14, 1.4] } }
      : { ...layer, paint };
  }
  if (layer.type !== "symbol") return layer;
  const sea = id.startsWith("water");
  return {
    ...layer,
    layout: {
      ...layer.layout,
      "text-transform": "none",
      "text-field": ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name_en"], ["get", "name"]],
    },
    paint: {
      ...layer.paint,
      "text-color": sea ? c.sea : /city|country/.test(id) ? c.ink : c.muted,
      "text-halo-color": sea ? c.water : c.halo,
    },
  };
}

/** A region's railway lines, each in its own color. */
function railways(region: Region, c: typeof LIGHT, font?: string): { lines: Layer[]; names: Layer } {
  const RAIL = `rail-${region}`;
  const round = { "line-cap": "round", "line-join": "round" } as const;
  return {
    lines: [
      {
        id: RAIL + "-edge", type: "line", source: RAIL, minzoom: 9.5, layout: round,
        paint: { "line-color": c.halo, "line-width": ["interpolate", ["linear"], ["zoom"], 9.5, 2.4, 12, 4.5, 15, 8] },
      },
      {
        id: RAIL, type: "line", source: RAIL, minzoom: 8, layout: round,
        paint: {
          "line-color": ["get", c === DARK ? "dark" : "color"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.9, 9.5, 1.4, 12, 2.6, 15, 5],
        },
      },
    ],
    names: {
      id: RAIL + "-name", type: "symbol", source: RAIL, minzoom: 12,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 260, "text-field": ["get", "name"], "text-size": 11,
        ...(font ? { "text-font": [font] } : {}),
      },
      paint: { "text-color": c.ink, "text-halo-color": c.halo, "text-halo-width": 1.6 },
    },
  };
}

/** The whole look, worked out before the map draws so it never shows in other colors first. */
function lookOf(base: StyleSpecification, dark: boolean, regions: Region[]): StyleSpecification {
  const c = dark ? DARK : LIGHT;
  const layers = base.layers.filter((layer) => !CLUTTER.test(layer.id)).map((layer) => dress(layer, c));
  if (!regions.length) return { ...base, layers };
  const fonts = base.layers.flatMap((layer) => (layer.type === "symbol" && layer.layout?.["text-font"]) || []);
  const drawn = regions.map((region) => railways(region, c, typeof fonts[0] === "string" ? fonts[0] : undefined));
  const under = layers.findIndex((layer) => layer.type === "symbol");
  return {
    ...base,
    sources: {
      ...base.sources,
      ...Object.fromEntries(regions.map((region) =>
        [`rail-${region}`, { type: "geojson" as const, data: `${getBasePath()}/rail/${region}.geojson` }])),
    },
    layers: [
      ...layers.slice(0, under), ...drawn.flatMap(({ lines }) => lines),
      ...layers.slice(under), ...drawn.map(({ names }) => names),
    ],
  };
}

let baseStyle: Promise<StyleSpecification> | null = null;
/** Fetched once, so opening a map again is quick. A failed try isn't kept. */
function loadStyle() {
  baseStyle ??= fetch(STYLE_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`Map style ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    })
    .catch((error) => {
      baseStyle = null;
      throw error;
    });
  return baseStyle;
}

/** A map in the app's colors, opened on `bounds`. The library loads only when one is needed. */
export async function openMap(container: HTMLElement, bounds?: LngLatBoundsLike): Promise<LiveMap> {
  // Load MapLibre CSS lazily alongside JS so non-map routes skip it
  const [maplibregl, base] = await Promise.all([
    import("maplibre-gl"),
    loadStyle(),
    // @ts-expect-error -- Next bundles the CSS; assets.d.ts does not declare *.css
    import("maplibre-gl/dist/maplibre-gl.css"),
  ]);
  maplibregl.setWorkerUrl(`${getBasePath()}/maplibre-gl-worker.mjs`);
  let dark = isDark();
  const regions: Region[] = [];
  const map = new maplibregl.Map({
    container,
    style: lookOf(base, dark, regions),
    ...(bounds ? { bounds, fitBoundsOptions: { padding: 44, maxZoom: 14 } } : { center: [139.6503, 35.6762], zoom: 10 }),
    minZoom: 3,
    maxZoom: 18,
    // North stays up: there's nothing here to turn a twisted map back with
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    renderWorldCopies: false,
    // Sharp enough on a 3x phone, for less than half the drawing
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    attributionControl: { compact: true },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");

  const redraw = () => map.setStyle(lookOf(base, dark, regions));
  /** A region's railway file is fetched the first time the map gets there */
  const reachRailways = () => {
    if (map.getZoom() < 8) return;
    const view = map.getBounds();
    const reached = (Object.keys(RAILWAYS) as Region[]).filter((region) => {
      const [west, south, east, north] = RAILWAYS[region];
      return !regions.includes(region) &&
        view.getEast() >= west && view.getNorth() >= south && view.getWest() <= east && view.getSouth() <= north;
    });
    if (!reached.length) return;
    regions.push(...reached);
    redraw();
  };
  map.on("moveend", reachRailways);
  map.once("load", reachRailways);

  const theme = new MutationObserver(() => {
    if (dark === isDark()) return;
    dark = isDark();
    redraw();
  });
  theme.observe(document.documentElement, { attributeFilter: ["class"] });
  // The credits fold into their button once they've been seen
  const fold = setTimeout(() => {
    container.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
  }, 5000);
  map.on("remove", () => {
    theme.disconnect();
    clearTimeout(fold);
  });
  return map;
}
