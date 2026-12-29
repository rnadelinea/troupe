import assert from "node:assert/strict";
import test from "node:test";
import {
  addLocalNames,
  bundledLocalName,
  driverSpecForCity,
  formatLocalAddress,
  matchesLocalCandidate,
} from "@/lib/local-name";

test("formatLocalAddress orders Japan and Korea largest to smallest", () => {
  const jp = formatLocalAddress(
    {
      province: "京都府",
      city: "京都市",
      city_district: "北区",
      quarter: "金閣寺町",
      house_number: "1",
    },
    "Japan"
  );
  assert.equal(jp, "京都府京都市北区金閣寺町1");

  const kr = formatLocalAddress(
    {
      city: "서울특별시",
      borough: "중구",
      road: "명동10길",
      house_number: "29",
    },
    "South Korea"
  );
  assert.equal(kr, "서울특별시 중구 명동10길 29");
});

test("matchesLocalCandidate rejects wrong hotels, annexes, uncomparable native-only, and distant results", () => {
  const ichiranPin = { lat: 34.6691, lng: 135.503 };
  // Reject Ichiran annex
  assert.equal(
    matchesLocalCandidate("Ichiran Dotonbori", ichiranPin, {
      lat: "34.6692",
      lon: "135.5032",
      name: "一蘭 道頓堀店別館",
      namedetails: { name: "一蘭 道頓堀店別館", "name:en": "Ichiran Dotonbori Annex" },
    }),
    false
  );

  // Reject Dotonbori Konamon Museum for Ichiran Dotonbori
  assert.equal(
    matchesLocalCandidate("Ichiran Dotonbori", ichiranPin, {
      lat: "34.6690",
      lon: "135.5028",
      name: "道頓堀コナモンミュージアム",
      namedetails: { name: "道頓堀コナモンミュージアム", "name:en": "Dotonbori Konamon Museum" },
    }),
    false
  );

  // Reject Kyoto Tower Hotel for Hotel Granvia Kyoto
  assert.equal(
    matchesLocalCandidate("Hotel Granvia Kyoto", { lat: 34.9858, lng: 135.7588 }, {
      lat: "34.9875",
      lon: "135.7592",
      name: "京都タワーホテル",
      namedetails: { name: "京都タワーホテル", "name:en": "Kyoto Tower Hotel" },
    }),
    false
  );

  // Reject native-only result that cannot be compared
  assert.equal(
    matchesLocalCandidate("Hotel Granvia Kyoto", { lat: 34.9858, lng: 135.7588 }, {
      lat: "34.9858",
      lon: "135.7588",
      name: "何か違う店",
      namedetails: { name: "何か違う店" },
    }),
    false
  );

  // Accept actual Kinkaku-ji within 300 m
  assert.equal(
    matchesLocalCandidate("Kinkaku-ji", { lat: 35.0394, lng: 135.7292 }, {
      lat: "35.0394",
      lon: "135.7292",
      name: "金閣寺",
      namedetails: { name: "金閣寺", "name:ja": "金閣寺", "name:en": "Kinkaku-ji" },
    }),
    true
  );

  // Reject match over 300 m away
  assert.equal(
    matchesLocalCandidate("Kinkaku-ji", { lat: 35.0394, lng: 135.7292 }, {
      lat: "35.0450",
      lon: "135.7292",
      name: "金閣寺",
      namedetails: { name: "金閣寺", "name:en": "Kinkaku-ji" },
    }),
    false
  );
});

test("driverSpecForCity returns local phrase for supported countries and null elsewhere", () => {
  assert.equal(driverSpecForCity("Kyoto")?.phrase, "ここまでお願いします。");
  assert.equal(driverSpecForCity("Seoul")?.lang, "ko");
  assert.equal(driverSpecForCity("Taipei")?.phrase, "請載我到這裡，謝謝。");
  assert.equal(driverSpecForCity("Bangkok")?.lang, "th");
  assert.equal(driverSpecForCity("Da Nang")?.lang, "vi");
  assert.equal(driverSpecForCity("London"), null);
});

test("bundledLocalName returns entries added per city", () => {
  addLocalNames("Kyoto", [
    { name: "Fushimi Inari Taisha", localName: "伏見稲荷大社", localAddress: "京都府京都市伏見区深草薮之内町68" },
  ]);
  const hit = bundledLocalName("Kyoto", "Fushimi Inari Taisha");
  assert.equal(hit?.localName, "伏見稲荷大社");
  assert.equal(hit?.source, "bundled");
});
