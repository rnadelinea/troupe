import assert from "node:assert/strict";
import test from "node:test";
import { findReel } from "@/lib/reel-lookup";
import { ScanError, scanTicket } from "@/lib/scan";

test("findReel fetches YouTube oEmbed titles and degrades gracefully on errors", async () => {
  const originalFetch = globalThis.fetch;
  const ytUrl = "https://www.youtube.com/shorts/abc123def45";

  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ title: "Kyoto in winter" }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await findReel(ytUrl), { url: ytUrl, title: "Kyoto in winter" });

    globalThis.fetch = (async () => new Response("nope", { status: 404 })) as typeof fetch;
    assert.deepEqual(await findReel(ytUrl), { url: ytUrl, title: "" });

    globalThis.fetch = (async () => {
      throw new TypeError("Offline");
    }) as typeof fetch;
    assert.deepEqual(await findReel(ytUrl), { url: ytUrl, title: "" });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("findReel keeps original URL and empty title when cloud lookup is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const igUrl = "https://www.instagram.com/reel/Cxyz12345/";

  try {
    globalThis.fetch = (async () => new Response("not found", { status: 404 })) as typeof fetch;
    assert.deepEqual(await findReel(igUrl), { url: igUrl, title: "", cover: undefined });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ScanError is a distinct Error subclass and scanTicket rejects unreadable images with ScanError", async () => {
  const err = new ScanError("Bad file");
  assert.ok(err instanceof Error);
  assert.ok(err instanceof ScanError);
  assert.equal(err.message, "Bad file");

  const originalBitmap = (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap = async () => {
    throw new Error("Unsupported format");
  };
  try {
    const file = new File([new Uint8Array([1, 2, 3])], "ticket.jpg", { type: "image/jpeg" });
    await assert.rejects(
      () => scanTicket(file, "2027-01-10"),
      (thrown: unknown) => thrown instanceof ScanError && thrown.message.includes("Can’t open that file")
    );
  } finally {
    if (originalBitmap === undefined) delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap;
    else (globalThis as { createImageBitmap?: unknown }).createImageBitmap = originalBitmap;
  }
});
