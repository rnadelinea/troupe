import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import linked from "../data/place-klook.json";
import { klookEntry, klookOptions } from "@/lib/place-klook";
import "./all-details.mjs";

test("Klook options belong to places in the catalog", () => {
  const dir = new URL("../public/catalog/", import.meta.url);
  const names = new Set(
    readdirSync(dir).flatMap((file) => {
      const data = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
      return (Array.isArray(data) ? data : (data.places ?? [])).map((p: { name: string }) => p.name);
    })
  );
  for (const [name, options] of Object.entries(linked.places)) {
    assert.ok(names.has(name), name);
    assert.ok(options.length > 0 && options.length <= 3, name);
    assert.equal(new Set(options.map((o) => o.url)).size, options.length, name);
    for (const o of options) assert.match(o.url, /^https:\/\/www\.klook\.com\/activity\/\d+-/);
  }
});

test("a renamed stop still finds its place's Klook options", () => {
  assert.equal(klookOptions(["Lunch by the fish", "Osaka Aquarium Kaiyukan"])[0].label, "Admission ticket");
  assert.equal(klookOptions(["Osaka Castle"]).length, 0);
});

test("a place added from Klook keeps its own booking page", () => {
  const url = "https://www.klook.com/activity/599-kansai-airport-namba-train-ticket-osaka/";
  assert.deepEqual(klookOptions(["Rapi:t ticket"], url), [{ label: "Booking page", url }]);
  assert.equal(klookOptions(["Osaka Aquarium Kaiyukan"], url)[0].label, "Admission ticket");
  assert.equal(klookOptions(["Lunch"], "https://klook.com.example.org/activity/1-x/").length, 0);
});

test("only a ticket that gets you in stands for a place's price", () => {
  assert.equal(klookEntry(klookOptions(["Osaka Aquarium Kaiyukan"]))?.label, "Admission ticket");
  assert.equal(klookEntry(klookOptions(["Universal Studios Japan (1-Day Pass)"]))?.label, "One-day ticket");
  assert.equal(klookEntry(klookOptions(["Kuromon Ichiba Market"])), undefined);
});
