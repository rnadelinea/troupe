import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

let cachedWorker: string | null = null;

export async function GET() {
  try {
    if (!cachedWorker) {
      const workerPath = path.join(
        process.cwd(),
        "node_modules",
        "maplibre-gl",
        "dist",
        "maplibre-gl-worker.mjs"
      );
      cachedWorker = await readFile(workerPath, "utf8");
    }

    return new NextResponse(cachedWorker, {
      status: 200,
      headers: {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to load MapLibre worker bundle" },
      { status: 500 }
    );
  }
}
