/** Places found on the web are only shown when a traveler could want to go there. Hand-picked ones skip this. */
/** Fold accents and lowercase while keeping punctuation so patterns like "7-eleven" still match. */
export const foldAccents = (text) =>
  String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
const plain = foldAccents;

// Wikipedia: has to say it's a sight, and nothing that says it isn't
const SIGHT =
  /\b(temples?|shrine|museum|gallery|parks?|gardens?|cathedral|basilica|church|mosque|monastery|pagoda|beach|waterfalls?|mountain|hills|geological|lake|reservoir|bridge|palace|castle|fort|fortress|fortaleza|ruins|remnants|tower|monument|landmark|square|night market|market|shopping (mall|centre|center)|arcade|aviary|zoo|aquarium|opera house|theatre|tourist|woodworking village|nipa palm forest|scenic|arts centre|public baths|sculptural|geopark|popular street|laneway)\b/;
const NOT_SIGHT =
  /\b(station|airport|diocese|archdiocese|parish|prison|stadium|sports|sporting|arena|hotel|college|school|institute|institution|university|earthquake|massacre|coup|province|district|ward|subprefecture|prefecture|department|government|town|township|commune|village in bali|city (in|located)|company|bank|brand|submarine|office|festival|label|organi[sz]ation|exchange|metro|railway|library|convention|housing estate|base camp|latter|jesus chr|burial ground|high-rise|skyscraper in|townhouse|dynasty|clan|was a (large|public square))\b/;

// A name can settle it alone: "Chocolate Hills" is one, though its text only says which province it's in
const SIGHT_NAME =
  /\b(wat|temple|shrine|cathedral|monastery|pagoda|beach|falls|hills|(national|city) park|bridge|palace|castle|night market|river|ancient capital|scenic|woodworking village|museum|former hokkaido government office)\b/;
const NOT_SIGHT_NAME = /\b(station|airport|diocese|archdiocese|delta|transit|hotel|school|college|parks and gardens of|bratislava)\b/;

// OpenStreetMap: chains you have at home, and names that aren't a name
const CHAIN =
  /\b(starbucks|mc ?cafe|mcdonald|7-eleven|domino|tim hortons|highlands coffee|cafe amazon|coffee bean|dean and deluca|pacific coffee|the coffee house|trung nguyen|cong caf|mk restaurants|saizeriya|sushiro|sushi express|toast box|sharetea|dakasi|85.?c|mr\.? brown|barista coffee|ikari coffee|courts|pho hoa|spaghetti house|madame tussaud|tokyu|takasimaya|vincom)/;
const NOT_A_NAME =
  /\b(scam|blocked|closed|chemical|shipping|philippines|day care|archives?|heritage hall|heritage centre|wet market|blk|dai ly|computer|clothes|store|at the end of|stopping point)\b|^(old |love |the )?(night |public |town |suspension |hawker |local |lonely |animal |insect |anthropology |sports |railway |coconut )?(market|square|bridge|centre|center|cave|cafe|museum|viewpoint|road|beach|restaurant|plaza)$|^(herbal tea shop|milk cafe|goat meat restaurant|coffee asian|restaurant viet cuisine|vietnamese cuisine.*|insect specimen museum|entrance zipline|km 0|common three pine|love market|station mall)$/;

export function worthShowing(place) {
  // Same cafe at 39 Nguyen Huu Huan as the curated vn-giang-egg-coffee.
  if (place.id === "ov-hanoi-n4311854914") return false;
  const name = plain(place.name);
  if (place.source === "overpass") return !CHAIN.test(name) && !NOT_A_NAME.test(name);
  if (place.source !== "wikipedia") return true;
  const about = `${name} ${plain(place.notes)}`;
  if (NOT_SIGHT_NAME.test(name) || /\bjesus chr/.test(about)) return false;
  return SIGHT_NAME.test(name) || (SIGHT.test(about) && !NOT_SIGHT.test(about));
}
