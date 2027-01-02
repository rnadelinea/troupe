/** Airline codes as printed on tickets. Text is only read as a flight number with one of these. */
export const CARRIERS: Record<string, string> = {
  "5J": "Cebu Pacific", DG: "Cebgo", PR: "Philippine Airlines", "2P": "PAL Express",
  Z2: "Philippines AirAsia", AK: "AirAsia", D7: "AirAsia X", FD: "Thai AirAsia",
  XJ: "Thai AirAsia X", QZ: "Indonesia AirAsia", JL: "Japan Airlines", NH: "ANA",
  MM: "Peach", GK: "Jetstar Japan", JQ: "Jetstar", "3K": "Jetstar Asia", BC: "Skymark",
  HD: "Air Do", "6J": "Solaseed Air", "7G": "StarFlyer", IJ: "Spring Japan", ZG: "ZIPAIR",
  KE: "Korean Air", OZ: "Asiana Airlines", "7C": "Jeju Air", LJ: "Jin Air", TW: "T'way Air",
  BX: "Air Busan", ZE: "Eastar Jet", CI: "China Airlines", BR: "EVA Air", JX: "Starlux",
  IT: "Tigerair Taiwan", CX: "Cathay Pacific", UO: "HK Express", HX: "Hong Kong Airlines",
  NX: "Air Macau", CA: "Air China", MU: "China Eastern", CZ: "China Southern",
  HO: "Juneyao Air", "9C": "Spring Airlines", SQ: "Singapore Airlines", TR: "Scoot",
  TG: "Thai Airways", VZ: "Thai Vietjet", VN: "Vietnam Airlines", VJ: "VietJet Air",
  QH: "Bamboo Airways", MH: "Malaysia Airlines", OD: "Batik Air Malaysia", GA: "Garuda Indonesia",
  QF: "Qantas", VA: "Virgin Australia", NZ: "Air New Zealand", EK: "Emirates",
  QR: "Qatar Airways", EY: "Etihad Airways", SV: "Saudia", TK: "Turkish Airlines",
  BA: "British Airways", AF: "Air France", KL: "KLM", LH: "Lufthansa", AY: "Finnair",
  IB: "Iberia", VY: "Vueling", UA: "United Airlines", DL: "Delta Air Lines",
  AA: "American Airlines", AC: "Air Canada", HA: "Hawaiian Airlines", AS: "Alaska Airlines",
};

/** The city a traveller would say they are flying to */
export const AIRPORT_CITY: Record<string, string> = Object.fromEntries(
  Object.entries({
    Manila: "MNL", Clark: "CRK", Cebu: "CEB", Davao: "DVO", Iloilo: "ILO", Kalibo: "KLO",
    Boracay: "MPH", Bohol: "TAG", "Puerto Princesa": "PPS", Siargao: "IAO",
    Tokyo: "NRT HND", Nagoya: "NGO", Osaka: "KIX ITM", Fukuoka: "FUK", Sapporo: "CTS OKD",
    Okinawa: "OKA", Kobe: "UKB", Hiroshima: "HIJ", Sendai: "SDJ", Hakodate: "HKD",
    Kagoshima: "KOJ", Kumamoto: "KMJ", Nagasaki: "NGS", Komatsu: "KMQ", Matsuyama: "MYJ",
    Takamatsu: "TAK", Hanoi: "HAN", "Ho Chi Minh City": "SGN", "Da Nang": "DAD",
    "Nha Trang": "CXR", "Phu Quoc": "PQC", "Da Lat": "DLI", Hue: "HUI",
    Seoul: "ICN GMP", Busan: "PUS", Jeju: "CJU", Taipei: "TPE TSA", Kaohsiung: "KHH", Taichung: "RMQ", Tainan: "TNN",
    "Hong Kong": "HKG", Macau: "MFM", Singapore: "SIN", Bangkok: "BKK DMK",
    "Chiang Mai": "CNX", Phuket: "HKT", "Kuala Lumpur": "KUL", Bali: "DPS",
    London: "LHR LGW", Paris: "CDG ORY", Rome: "FCO", Barcelona: "BCN",
    Sydney: "SYD", Melbourne: "MEL", "New York": "JFK EWR LGA",
  }).flatMap(([city, codes]) => codes.split(" ").map((c) => [c, city]))
);
