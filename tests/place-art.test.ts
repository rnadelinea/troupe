import assert from "node:assert/strict";
import { test } from "node:test";
import places from "../data/curated-places.json" with { type: "json" };
import { placeArt } from "@/lib/place-art";
import { checkedPhoto } from "@/lib/place-photos";
import "./all-details.mjs";

test("every place in the catalog has a photo or its own drawing", () => {
  const missing = places
    .filter((p) => !checkedPhoto(p.name, p.city)?.url && !placeArt(p.name))
    .map((p) => p.name);
  assert.deepEqual(missing, []);
});

test("places that share a name keep the photo of their own city", () => {
  assert.match(checkedPhoto("Panthéon", "Paris")?.url ?? "", /paris-pantheon/);
  assert.match(checkedPhoto("Pantheon", "Rome")?.url ?? "", /rome-pantheon/);
  assert.equal(checkedPhoto("Pantheon"), null);
});

test("places people type in themselves are recognised too", () => {
  for (const name of ["teamLab Planets TOKYO", "Universal Studios Japan", "Senso-ji Temple", "Tokyo Disneyland"]) {
    assert.ok(placeArt(name), name);
  }
  assert.equal(placeArt("Lunch with Ana"), null);
});

test("a place that mentions another one keeps its own picture", () => {
  const beach = placeArt("My Khe Beach & Son Tra Peninsula (Lady Buddha)");
  assert.notDeepEqual(placeArt("Hai San Be Man (My Khe Beachfront Seafood)"), beach);
  assert.notDeepEqual(
    placeArt("Ninh Binh Full-Day Tour (Trang An, Hoa Lu & Mua Cave)"),
    placeArt("Trang An Scenic Landscape Boat Tour")
  );
});
