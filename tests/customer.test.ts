import assert from "node:assert/strict";
import test from "node:test";
import { addCity, namedCities, spreadCities, suggestCities } from "@/lib/city-suggest";
import { notOnThen } from "@/lib/guide";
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

test("each city counts once, by its proper name", () => {
  assert.deepEqual(namedCities(" kyoto ,Kyoto,, osaka"), ["Kyoto", "Osaka"]);
  assert.deepEqual(namedCities("Obama"), ["Obama"]);
});

test("every city gets a day, or the last day goes on to it", () => {
  assert.deepEqual(spreadCities(["Osaka", "Kyoto"], 4), [
    { city: "Osaka" }, { city: "Osaka", transferToCity: "Kyoto" }, { city: "Kyoto" }, { city: "Kyoto" },
  ]);
  assert.deepEqual(spreadCities(["Osaka", "Kobe"], 1), [{ city: "Osaka", transferToCity: "Kobe" }]);
  assert.deepEqual(spreadCities(["Osaka"], 2), [{ city: "Osaka" }, { city: "Osaka" }]);
});

test("a winter event is only suggested for the winter it was checked for", () => {
  const march = { startDate: "2027-03-20", endDate: "2027-03-25" }, february = { startDate: "2027-02-01", endDate: "2027-02-05" };
  assert.ok(notOnThen("jp-nara-rurie", march));
  assert.ok(!notOnThen("jp-nara-rurie", february));
  assert.ok(!notOnThen("nara-todai-ji", march));
  // Shut from December to March
  assert.ok(notOnThen("jp-godaimatsu", march));
  assert.ok(notOnThen("jp-godaimatsu", { startDate: "2026-12-28", endDate: "2027-01-03" }));
  assert.ok(!notOnThen("jp-godaimatsu", { startDate: "2027-03-30", endDate: "2027-04-02" }));
});
