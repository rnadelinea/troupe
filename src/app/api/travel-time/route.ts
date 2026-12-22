import { NextResponse } from "next/server";
import { estimateTravelBetween } from "@/lib/travel";
import type { LocationValue, TransportMode } from "@/types/trip";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      from: LocationValue;
      to: LocationValue;
      mode?: TransportMode;
    };

    if (!body?.from || !body?.to) {
      return NextResponse.json(
        { error: "Missing from/to locations" },
        { status: 400 }
      );
    }

    const fallback = estimateTravelBetween(body.from, body.to, body.mode);
    const chosenMode = body.mode ?? fallback.travelTime.mode;

    // For drive or walk, attempt live OSRM road/foot routing
    if (chosenMode === "drive" || chosenMode === "walk") {
      try {
        const profile = chosenMode === "walk" ? "foot" : "driving";
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const url = `https://router.project-osrm.org/route/v1/${profile}/${body.from.lng},${body.from.lat};${body.to.lng},${body.to.lat}?overview=false`;
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);

        if (res.ok) {
          const json = (await res.json()) as {
            routes?: Array<{ duration: number; distance: number }>;
          };
          const route = json.routes?.[0];
          if (route && route.duration > 0) {
            const minutes = Math.max(3, Math.round(route.duration / 60));
            const distanceKm = Math.max(0.1, Math.round((route.distance / 1000) * 10) / 10);
            return NextResponse.json({
              travelTime: {
                minutes,
                distanceKm,
                mode: chosenMode,
                summary: `${distanceKm.toFixed(1)} km ${chosenMode === "walk" ? "walk" : "drive"}`,
              },
              estimatedFare: fallback.estimatedFare,
              source: "maps",
              sourceLabel: "Live Route (OSRM)",
              fetchedAt: new Date().toISOString(),
            });
          }
        }
      } catch {
        // fall through to smart estimate
      }
    }

    return NextResponse.json({
      travelTime: fallback.travelTime,
      estimatedFare: fallback.estimatedFare,
      source: "maps",
      sourceLabel: chosenMode === "transit" ? "Transit Estimate" : "Route Estimate",
      fetchedAt: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid travel time request" },
      { status: 400 }
    );
  }
}
