import assert from "node:assert/strict";
import test from "node:test";
import { addCity, suggestCities } from "@/lib/city-suggest";
import { placeArt } from "@/lib/place-art";
import { FALLBACK_RATES_TO_PHP as toPhp, formatHome, guessCurrency } from "@/lib/currency";

test("totals show in the chosen currency", () => {
  assert.equal(formatHome(1500, { home: "PHP", toPhp }), "₱1,500");
  assert.equal(formatHome(58.2 * 25.5, { home: "USD", toPhp }), "$25.50");
  assert.equal(formatHome(375, { home: "JPY", toPhp }), "¥1,000");
});

test("the time zone sets the first currency", () => {
  assert.equal(guessCurrency("Asia/Manila"), "PHP");
  assert.equal(guessCurrency("Australia/Sydney"), "AUD");
  assert.equal(guessCurrency("Europe/Paris"), "EUR");
  assert.equal(guessCurrency("Europe/London"), "GBP");
  assert.equal(guessCurrency("America/New_York"), "USD");
});

test("city suggestions follow what is typed and what is picked", () => {
  assert.equal(suggestCities("")[0], "Kyoto");
  assert.deepEqual(suggestCities("Kyo").slice(0, 1), ["Kyoto"]);
  assert.ok(suggestCities("Kyoto, ").slice(0, 3).every((c) => ["Osaka", "Tokyo", "Nara"].includes(c)));
  assert.ok(!suggestCities("Kyoto").includes("Kyoto"));
  assert.deepEqual(suggestCities("Reykjavik"), []);
  assert.equal(addCity("", "Kyoto"), "Kyoto, ");
  assert.equal(addCity("Kyoto, osa", "Osaka"), "Kyoto, Osaka, ");
  assert.equal(addCity("Kyoto", "Nara"), "Kyoto, Nara, ");
});

test("places the guide doesn't know still get a fitting picture", () => {
  assert.deepEqual(placeArt("Golden Gate Bridge"), placeArt("25th of April Bridge"));
  assert.notDeepEqual(placeArt("National Shrine of Christ the King"), placeArt("Some Shrine"));
  assert.equal(placeArt("Quiet corner"), null);
});
