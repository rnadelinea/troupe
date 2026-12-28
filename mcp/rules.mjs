// What counts as a fact, and what counts as proof of it. No files and no network in here.
export class Problem extends Error {}
export const fail = (message) => {
  throw new Problem(message);
};

export const FIELDS = {
  open: 'Opening time, "HH:MM" on a 24-hour clock. The usual day, main ticketed visit',
  close: 'Closing time, "HH:MM". Midnight is "00:00". Earlier than open means it closes after midnight',
  last_entry: 'Last admission or last order, "HH:MM"',
  always_open: "true, only if the page says it can be visited at any hour. Leave out open and close then",
  closed_days: "Weekdays it shuts every week, a list with 0 for Sunday to 6 for Saturday. [] only if the page says it opens every day",
  closed_dates: "Announced extra closing dates, a list of YYYY-MM-DD, without the weekly closing days",
  price: 'Walk-up price, {"amount":500,"currency":"JPY","covers":"Adult, castle tower"}. covers says which ticket, up to 40 characters. 0 only if the page says it is free',
  booking: '"required", "recommended" or "none", only if the page says so',
  good_to_know: "One practical fact in your own words, up to 90 characters",
};
const EXAMPLES = 'Examples: "09:00", [1], ["2027-01-01"], {"amount":500,"currency":"JPY","covers":"Adult"}.';

// ---- text
/** One look for text whichever way a page wrote it: full-width digits, curly quotes, long dashes. */
export const fold = (text) =>
  String(text)
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/[\u301c\u223c]/g, "~")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
/** Ignores spaces, except between digits, where "1 500" must not become "1500". */
export const squash = (text) => fold(text).replace(/(?<!\d) | (?!\d)/g, "");
export const plain = (text) =>
  String(text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Is the quote on the page, and not cut out of a longer number or time? */
export function findQuote(page, quote) {
  const q = squash(quote);
  if (q.length < 4) return "The quote is too short.";
  let cut = false;
  for (let i = page.indexOf(q); i >= 0; i = page.indexOf(q, i + 1)) {
    const before = page.slice(Math.max(0, i - 6), i);
    const after = page.slice(i + q.length, i + q.length + 6);
    // Reject cuts inside digits, times, or space-separated thousands groups without breaking adjacent times/dates like "09:00 17:00".
    const badStart =
      /^\d/.test(q) &&
      (/(?:[\d.,:]|午前|午後|上午|下午|오전|오후|\b[ap]\.?m\.?)$/.test(before) ||
        (/^\d{3}(?!\d)/.test(q) && /\d $/.test(before) && !/(?::\d{2}|-\d{2}) $/.test(before)));
    const badEnd =
      (/\d$/.test(q) &&
        (/^(?:\d|[.,:]\d|[ap]\.?m|時|시|万|만|千|천)/.test(after) ||
          (/^ \d{3}(?!\d)/.test(after) && !/(?::\d{2}|-\d{2})$/.test(q)))) ||
      (/[時시h]$/.test(q) && /^(?:\d|半|반)/.test(after)) ||
      (/\d€$/.test(q) && /^\d\d(?![\d€])/.test(after));
    if (!badStart && !badEnd) return null;
    cut = true;
  }
  return cut
    ? "The quote cuts a number or time in half on the page. Include all of it, with any am/pm."
    : "The quote isn't on the page. Copy it exactly: read_page with find shows the text as the server sees it.";
}

// ---- reading values out of a quote
const T = String.raw`(?<![\d.,]|\d:)(\d{1,2})(?:\s*(?::|時|시|點|点|giờ|h(?![a-z]))\s*(?:(\d{2})(?!\d)|(半|반)|(\d)(?=[分분]))?\s*[分분]?|\.(\d{2})(?!\d))?`;
const TIME = new RegExp(String.raw`(午前|午後|上午|下午|오전|오후|\b[ap]\.?m\.?)\s*${T}|${T}(?:\s*([ap]\.?\s?m)\b)?`, "g");
/** Every clock time a piece of text states, as "HH:MM". */
export function timesIn(text) {
  const s = fold(text);
  const found = [];
  for (const m of s.matchAll(TIME)) {
    const [h, mm, half, digit, dot] = m[1] ? m.slice(2, 7) : m.slice(7, 12);
    const mark = m[1] ?? m[12];
    const half12 = mark && (/^(?:午前|上午|오전|a)/.test(mark) ? "am" : "pm");
    const bare = !/[:時시點点h]|giờ/.test(m[0]) && !dot;
    // "9-5pm": the 9 counts only as the start of a range
    if (bare && !mark && !/^\s*[-~]\s*\d/.test(s.slice(m.index + m[0].length))) continue;
    found.push({ h: +h, m: half ? 30 : +(mm ?? dot ?? digit ?? 0), half12, bare });
  }
  const marked = found.some((t) => t.half12);
  const out = new Set();
  const add = (h, m) => m < 60 && h < 30 && out.add(`${String(h % 24).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  for (const { h, m, half12, bare } of found) {
    if (half12) add(h > 12 ? h : (h % 12) + (half12 === "pm" ? 12 : 0), m);
    else if (marked && h >= 1 && h <= 12) add(h % 12, m), add((h % 12) + 12, m);
    else if (!bare) add(h, m);
  }
  if (/\bnoon\b|正午|정오/.test(s)) out.add("12:00");
  if (/\bmidnight\b|자정|深夜0時/.test(s)) out.add("00:00");
  return out;
}
/** Every amount a piece of text states. Cents come after a point or a comma, thousands always have three digits. */
export function amountsIn(text) {
  const out = new Set();
  const s = fold(text).replace(/(\d)€(\d\d)(?![\d€])/g, "$1,$2€"); // 12€50
  for (const [, whole, cents, times] of s.matchAll(/(?<![\d.,])(\d+(?:[,.]\d{3})+(?!\d)|\d+)(?:[.,](\d{1,2})(?!\d))?\s*([万만千천])?/g)) {
    out.add(Number(whole.replace(/[,.]/g, "") + "." + (cents ?? 0)) * (!times ? 1 : /[万만]/.test(times) ? 10000 : 1000));
  }
  return out;
}
/** Whole words in any alphabet: \b stops at é and ì. */
const words = (list) => new RegExp(`(?<!\\p{L})(?:${list})(?!\\p{L})`, "u");
// Only currencies the app can show (CURRENCY_META in src/lib/currency.ts)
const MONEY = {
  JPY: /¥|円|\byen\b|jpy|엔/,
  KRW: /₩|원|\bwon\b|krw/,
  VND: /₫|đ|vnd|\bdong\b/,
  TWD: /nt\$|twd|元|圓/,
  THB: /฿|baht|thb|บาท/,
  SGD: /\$|sgd/,
  HKD: /\$|hkd|元/,
  PHP: /₱|php|\bpesos?\b/,
  EUR: /€|\beur(?:os?)?\b/,
  GBP: /£|\bgbp\b|\bpounds?\b/,
  USD: /\$|\busd\b|\bdollars?\b/,
  AUD: /\$|\baud\b|\bdollars?\b/,
};
const SHUT = /休|clos|holiday|shut|휴|nghỉ|đóng cửa|not open|fermé|fermeture|ferme (?:le|les|tous)|clôtur|chius|chiude|cerrad|cierra|tancat|tutup|ปิด/;
const DAILY = /tous les jours|7 ?j(?:ours)? ?(?:\/|sur) ?7|tutti i giorni|ogni giorno|todos los días|cada día|cada dia|tots els dies|setiap hari|ทุกวัน|無休|毎日|every ?day|\bdaily\b|all year|year[- ]round|365|7 days|seven days|연중무휴|매일|hàng ngày|mỗi ngày|每日|每天/;
/** "24 hours in advance" is about booking, not opening */
const NOTICE = /24 ?(?:hours?|hrs?|h|heures?|ore|horas|jam|時間|시간|小時)(?![a-z])[^.。;]{0,12}?(?:advance|before|notice|prior|avant|à l'avance|prima|antes|anticip|antelaci|sebelum|前|전)/g;
const ANY_HOUR = /24 ?h(?:eures)? ?(?:\/|sur) ?24|à toute heure|24 ore(?![a-z])|24 horas|24 jam(?![a-z])|24 ชั่วโมง|24 ?時間|終日|24 ?hours?|24\/7|always open|open at all (?:hours|times)|at any time|any hour|常時|24시간|상시|24 ?小時|24\/24/;
const FREE = /無料|무료|免費|免费|miễn phí|(?<!feel |barrier[- ]|tax[- ]|duty[- ]|wi-?fi |smoke[- ])\bfree\b(?! ?wi-?fi)|(?<!wi-?fi )(?:gratuit|gratis|gratuït)(?! wi-?fi)|percuma|ฟรี/;
const BOOK = /予約|reserv|\bbook|in advance|예약|đặt|預約|预约|réserv|prenota|pemesanan|tempahan|จอง/;
const DAYS = [
  /\bsun(?:days?)?\b|일요일|chủ nhật|(?:週|周|星期|禮拜|礼拜)[日天]/,
  /\bmon(?:days?)?\b|월요일|thứ (?:hai|2)|(?:週|周|星期|禮拜|礼拜)一/,
  /\btue(?:s|sdays?)?\b|화요일|thứ (?:ba|3)|(?:週|周|星期|禮拜|礼拜)二/,
  /\bwed(?:nesdays?)?\b|수요일|thứ (?:tư|4)|(?:週|周|星期|禮拜|礼拜)三/,
  /\bthu(?:rs?|rsdays?)?\b|목요일|thứ (?:năm|5)|(?:週|周|星期|禮拜|礼拜)四/,
  /\bfri(?:days?)?\b|금요일|thứ (?:sáu|6)|(?:週|周|星期|禮拜|礼拜)五/,
  /\bsat(?:urdays?)?\b|토요일|thứ (?:bảy|7)|(?:週|周|星期|禮拜|礼拜)六/,
];
// French; Italian; Spanish; Catalan; Indonesian and Malay; Thai
const MORE_DAYS = [
  "dimanches?|domenic(?:a|he)|domingos?|diumenges?|(?<!per |se|tiap )minggu|ahad",
  "lundis?|lunedì|lunes|dilluns|senin|isnin",
  "mardis?|martedì|martes|dimarts|selasa",
  "mercredis?|mercoledì|miércoles|dimecres|rabu",
  "jeudis?|giovedì|jueves|dijous|kamis|khamis",
  "vendredis?|venerdì|viernes|divendres|jumat|jumaat",
  "samedis?|sabat[oi]|sábados?|dissabtes?|sabtu",
].map(words);
const THAI_DAYS = "อาทิตย์ จันทร์ อังคาร พุธ พฤหัส ศุกร์ เสาร์".split(" ").map((d) => fold("วัน" + d));
const RUN = /\(?(?<![\d年毎])([日月火水木金土일월화수목금토])(?:曜日?|요일)?(?:\s*[・·、,/と]\s*[日月火水木金土일월화수목금토](?:曜日?|요일)?(?!\d))*\)?/g;
export function daysIn(text) {
  const s = fold(text);
  const out = new Set(DAYS.flatMap((re, i) => (re.test(s) || MORE_DAYS[i].test(s) || s.includes(THAI_DAYS[i]) ? [i] : [])));
  for (const [run] of s.matchAll(RUN)) {
    if (!/曜|요일|[・·、,/と]|^\(.*\)$/.test(run)) continue;
    for (const c of run.replace(/曜日?|요일/g, "")) {
      const i = Math.max("日月火水木金土".indexOf(c), "일월화수목금토".indexOf(c));
      if (i >= 0) out.add(i);
    }
  }
  return out;
}
// By how they begin. "mar" is spelled out, since mardi and martes are Tuesdays
const MONTHS = [
  "jan|genn|enero|gener", "feb|fév", "mar(?:s|zo|ch|et|ç)?(?!\\p{L})|mac(?!\\p{L})", "apr|avr|abr", "may|mai(?!\\p{L})|mei(?!\\p{L})|magg|maig", "jun|juin|giugno",
  "jul|juil|luglio", "aug|août|agosto|agost|agustus|ogos", "sep|sett|setembre", "oct|ott|okt", "nov", "dec|déc|dic|desember|desembre|disember",
].map((m) => new RegExp(`(?<!\\p{L})(?:${m})`, "u"));
const THAI_MONTHS = "มกราคม กุมภาพันธ์ มีนาคม เมษายน พฤษภาคม มิถุนายน กรกฎาคม สิงหาคม กันยายน ตุลาคม พฤศจิกายน ธันวาคม".split(" ").map(fold);
function hasDate(text, date) {
  const s = fold(text);
  const [, m, d] = date.split("-").map(Number);
  if (new RegExp(`(?<!\\d)0?${m}\\s?[/.-]\\s?0?${d}(?!\\d)`).test(s)) return true;
  const month = new RegExp(`(?<!\\d)0?${m}\\s?[月월]`).test(s) || MONTHS[m - 1].test(s) || s.includes(THAI_MONTHS[m - 1]);
  return month && new RegExp(`(?<!\\d)0?${d}(?:st|nd|rd|th)?(?!\\d|\\s?[月월:])`).test(s);
}
/** Whether a date falls in the one period a quote gives with both years, as "2026年9月1日～2027年1月5日". */
function inPeriod(text, date) {
  const s = fold(text);
  const found = [...s.matchAll(/(?<!\d)(\d{4})\s?[年년./-]\s?(\d{1,2})\s?[月월./-]\s?(\d{1,2})(?!\d)/g)];
  if (found.length !== 2) return false;
  const between = s.slice(found[0].index + found[0][0].length, found[1].index);
  if (!/^\s?[日일]?\s?(?:\([^()]{1,8}\))?\s?(?:[~-]|から|부터|to|until)\s?$/.test(between)) return false;
  const [from, to] = found.map(([, y, m, d]) => `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`);
  return from <= date && date <= to;
}
const nextDay = (date) => new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10);

/** Null if the quote states the value, otherwise what is missing. */
export function quoteStates(field, value, quote) {
  const s = fold(quote);
  switch (field) {
    case "open":
    case "close":
    case "last_entry":
      return timesIn(quote).has(value) ? null : `The quote doesn't state ${value}. Quote the time itself, with its am/pm.`;
    case "always_open":
      return ANY_HOUR.test(s.replace(NOTICE, "")) ? null : "The quote doesn't say it is open at all hours.";
    case "closed_days": {
      if (!value.length) return DAILY.test(s) ? null : "The quote doesn't say it is open every day.";
      if (!SHUT.test(s)) return "The quote doesn't say it is about closing. Include the word for closed.";
      const days = daysIn(quote);
      return value.every((d) => days.has(d)) ? null : "The quote doesn't name every closing day in the value.";
    }
    case "closed_dates": {
      if (!value.length) return "Leave closed_dates out when none are announced.";
      if (!SHUT.test(s)) return "The quote doesn't say it is about closing. Include the word for closed.";
      const ends = value.filter((d) => !value.includes(nextDay(d)) || !value.some((x) => nextDay(x) === d));
      return ends.every((d) => hasDate(quote, d) || inPeriod(quote, d)) ? null : "The quote doesn't show the first and last closing date in the value.";
    }
    case "price":
      if (value.amount === 0) return FREE.test(s) ? null : "The quote doesn't say it is free.";
      if (!MONEY[value.currency]?.test(s)) return `The quote doesn't show the currency (${value.currency}).`;
      return amountsIn(quote).has(value.amount) ? null : `The quote doesn't state ${value.amount}.`;
    case "booking":
      return BOOK.test(s) ? null : "The quote doesn't mention booking.";
    default:
      return null;
  }
}

// ---- checking values
export const isDate = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const listOf = (v, field, ok) => {
  if (!Array.isArray(v) || !v.every(ok) || new Set(v).size !== v.length) fail(`${field}: ${FIELDS[field]}.`);
  return [...v].sort();
};
/** The value in its one agreed form, so that equal answers compare as equal. */
export function readValue(field, v, { currency, today } = {}) {
  if (!Object.hasOwn(FIELDS, field)) fail(`"${field}" isn't a field. Use ${Object.keys(FIELDS).join(", ")}.`);
  if (typeof v === "string" && !["open", "close", "last_entry", "booking", "good_to_know"].includes(field)) {
    try {
      v = JSON.parse(v);
    } catch {
      fail(`${field} has the wrong kind of value. ${EXAMPLES}`);
    }
  }
  const wrong = () => fail(`${field}: ${FIELDS[field]}.`);
  switch (field) {
    case "open":
    case "close":
    case "last_entry": {
      const m = /^(\d{1,2}):([0-5]\d)$/.exec(v);
      return m && +m[1] < 24 ? `${m[1].padStart(2, "0")}:${m[2]}` : wrong();
    }
    case "always_open":
      return v === true ? true : wrong();
    case "closed_days":
      return listOf(v, field, (d) => Number.isInteger(d) && d >= 0 && d <= 6);
    case "closed_dates":
      if (v?.length > 40) wrong();
      return listOf(v, field, (d) => isDate(d) && (!today || Math.abs(Date.parse(d) - Date.parse(today)) < 400 * 864e5));
    case "price":
      if (!v || typeof v !== "object" || !(v.amount >= 0 && v.amount < 1e8) || typeof v.amount !== "number" || !MONEY[v.currency]) wrong();
      if (currency && v.currency !== currency) fail(`price must be in ${currency}, the local currency.`);
      if (typeof v.covers !== "string" || v.covers.trim().length < 3 || v.covers.length > 40 || /[<>]/.test(v.covers)) fail('price needs covers: which ticket it is, such as "Adult" or "Adult, garden only", up to 40 characters.');
      return { amount: v.amount, currency: v.currency, covers: v.covers.trim() };
    case "booking":
      return ["required", "recommended", "none"].includes(v) ? v : wrong();
    default: {
      if (typeof v !== "string") wrong();
      const text = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").trim();
      if (text.length < 8 || text.length > 90) fail(`good_to_know is ${text.length} characters. Keep it between 8 and 90.`);
      if (/https?:|[<>]/.test(text)) fail("good_to_know must be plain words, without links or markup.");
      return text;
    }
  }
}
/** Text has to be a retelling. True if a long stretch of it is on the page word for word. */
export function isCopied(text, page, run = 45) {
  const t = squash(text);
  const p = squash(page);
  if (t.length <= run) return t.length > 14 && p.includes(t);
  for (let i = 0; i + run <= t.length; i++) if (p.includes(t.slice(i, i + run))) return true;
  return false;
}
/** Hours and prices written into free text would skip the checks. */
export const statesFacts = (text) => timesIn(text).size > 0 || Object.values(MONEY).some((re) => re.test(fold(text)) && amountsIn(text).size > 0);

/** Text that hacked sites carry, often hidden from visitors. A real casino resort's page doesn't match. */
const SPAM =
  /viagra|cialis|slot gacor|judi (?:online|bola|slot)|situs (?:slot|judi|togel)|togel|online casinos?\b|オンラインカジノ|온라인 ?카지노|카지노 ?사이트|바카라 ?사이트|토토 ?사이트|먹튀|porn|payday loan|replica (?:watch|bag)|スーパーコピー|ブランドコピー|nhà cái|cá cược|casino trực tuyến/;
export const looksHacked = (text) => SPAM.exec(fold(text))?.[0] ?? null;

// ---- sources
const THIRD_PARTY = (
  "tiqets headout civitatis musement feverup traveloka parisinfo parisjetaime visitlondon visitbritain spain.info discoverhongkong visitsingapore " +
  "tripadvisor klook kkday viator getyourguide agoda expedia airbnb hotels.com booking.com trip.com hostelworld rakuten jalan ikyu asoview veltra navitime " +
  "google bing yahoo naver kakao daum tabelog gnavi hotpepper retty yelp foursquare opentable catchtable " +
  "wikipedia wikivoyage wikidata wikimedia fandom namu.wiki .wiki openstreetmap " +
  "japan-guide .travel osaka-info visitnara visitkorea visitseoul visitbusan visitjeju matcha-jp livejapan jw-webmagazine byfood timeout lonelyplanet atlasobscura theculturetrip magical-trip " +
  "facebook instagram x.com twitter tiktok youtube youtu.be threads pinterest reddit quora linkedin line.me " +
  "blog blogspot blogger wordpress medium.com tistory note.com ameblo ameba hatenablog livedoor fc2 substack tumblr " +
  "archive.org archive.today archive.ph bit.ly t.co linktr.ee tinyurl chatgpt openai perplexity claude.ai"
).split(" ");
export const isThirdParty = (host) => {
  const h = host.toLowerCase().replace(/\.+$/, "");
  return THIRD_PARTY.some((d) => (d.startsWith(".") ? h.endsWith(d) : d.includes(".") ? h === d || h.endsWith("." + d) : h.split(".").includes(d)));
};
// Shared by unrelated sites, so never one place's own host.
const SHARED = /^(?:(?:co|or|ne|ac|go|lg|ed|gr|ad|com|org|net|gov|gouv|gob|gub|edu|re|pe)\.[a-z]{2}|[a-z-]+\.lg\.jp|wixsite\.com|github\.io|jimdofree\.com|jimdosite\.com|web\.app|netlify\.app|vercel\.app|pages\.dev|weebly\.com|modoo\.at|cafe24\.com|sakura\.ne\.jp|stores\.jp|base\.shop|amebaownd\.com|studio\.site)$/;
export function readUrl(value, label = "url") {
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(`${label} must be a full web address, such as https://www.example.jp/visit.`);
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || url.href.length > 500) fail(`${label} must be a plain https address.`);
  if (url.hostname.endsWith(".")) url.hostname = url.hostname.slice(0, -1);
  if (!url.hostname || url.hostname.endsWith(".")) fail(`${label} must be a plain https address.`);
  url.hash = "";
  return url;
}
/** The official host out of "https://www.example.jp/", as "example.jp". */
export function readHost(value) {
  const host = readUrl(/^https?:/.test(value) ? value : `https://${value}/`, "official").hostname.replace(/^www\./, "").replace(/\.$/, "");
  if (!host.includes(".") || /^[\d.]+$|[[\]:]/.test(host)) fail("official must be the place's own website.");
  if (isThirdParty(host)) fail(`${host} is a listing, encyclopedia, blog, social or booking site. Only the place's own or its operator's site counts.`);
  if (SHARED.test(host)) fail(`${host} is shared by many sites. Give the full host.`);
  return host;
}
export const onHost = (host, official) => host === official || host.endsWith("." + official);
// ---- researchers
export const sameAgent = (a, b) => plain(a.agent) === plain(b.agent);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- places
/** The guide's places with the overlay file applied. The app's build needs exactly this. */
export function mergeOverlay(places, overlay = {}) {
  const changes = overlay.places ?? {};
  const known = new Set(places.map((p) => p.id));
  return [...places, ...Object.keys(changes).filter((k) => changes[k].added && !known.has(k)).map((k) => ({ id: k }))]
    .filter((p) => !changes[p.id]?.retired)
    .map((p) => (changes[p.id] ? { ...p, ...changes[p.id].fields } : p));
}
export function kmBetween(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** The entry a new place repeats, by name or by standing on the same spot under a similar name. */
export function findTwin(place, places) {
  const name = plain(place.name);
  const words = new Set(name.split(" ").filter((w) => w.length > 2));
  return places.find((p) => {
    if (p.id === place.id) return false;
    const other = plain(p.name);
    const km = kmBetween(p, place);
    if (other === name) return plain(p.city) === plain(place.city) || km < 2;
    const shared = other.split(" ").filter((w) => words.has(w)).length;
    return km < 0.03 || (km < 0.25 && (other.includes(name) || name.includes(other) || shared >= 2));
  });
}
