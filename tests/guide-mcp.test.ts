import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";
import { gzipSync } from "node:zlib";
import { jsPDF } from "jspdf";
import * as rules from "../mcp/rules.mjs";
import { createWeb, htmlToText, isPublic } from "../mcp/web.mjs";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

// ---- a small web on this computer
type Page = { body?: string | Buffer; status?: number; type?: string; headers?: Record<string, string> };
const pages = new Map<string, Page>();
const hits: string[] = [];
let site: Server;
let port = 0;
const SHRINE = `<html><head><title>Shrine</title><script>var a = "9:59";</script></head><body>
<table><tr><th>拝観時間</th><td><b>午前９時</b>～午後５時（受付は午後4時30分まで）</td></tr>
<tr><th>休館日</th><td>月曜日</td></tr><tr><th>拝観料</th><td>大人 1,500円 / 小人 500円</td></tr></table>
<p>Winter hours: open 10:00 - 16:00. Bags must be left in the lockers beside the main gate before you enter.</p>
<p>The garden needs a separate ticket: Garden 400 yen. Reservations required for groups.</p><a href="/en/">English</a></body></html>`;
const put = (address: string, page: Page | string) => pages.set(address, typeof page === "string" ? { body: page } : page);

before(async () => {
  site = createServer((req, res) => {
    const address = (req.headers.host ?? "").replace(/:\d+$/, "") + req.url;
    hits.push(address);
    const page = pages.get(address);
    res.writeHead(page?.status ?? (page ? 200 : 404), { "content-type": page?.type ?? "text/html; charset=utf-8", ...page?.headers });
    res.end(page?.body ?? "");
  });
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  port = (site.address() as AddressInfo).port;
  put("www.shrine.example/visit", SHRINE);
});
after(() => site.close());

const resolve = async (host: string) =>
  host === "inside.example" ? [{ address: "10.0.0.5", family: 4 }]
  : host === "mixed.example" ? [{ address: "127.0.0.1", family: 4 }, { address: "169.254.169.254", family: 4 }]
  : [{ address: "127.0.0.1", family: 4 }];
const web = (more = {}) => createWeb({ resolve, allow: ["127.0.0.1"], port, plainHttp: true, delay: 0, cacheMs: 0, ...more } as Json) as (url: string) => Promise<Json>;

// ---- the real server in its own process, pointed at that web
const PLACES = [
  { id: "kyoto-shrine", name: "Old Shrine", address: "Kyoto", city: "Kyoto", country: "Japan", lat: 35.01, lng: 135.76, category: "sight", theme: "shrine" },
  { id: "kyoto-bar", name: "Night Bar", address: "Kyoto", city: "Kyoto", country: "Japan", lat: 35.02, lng: 135.77, category: "food", theme: "food" },
];
function folder(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "guide-mcp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const write = (name: string, value: Json) => writeFileSync(join(dir, name + ".json"), JSON.stringify(value));
  write("curated-places", PLACES);
  write("cities", [{ slug: "kyoto", city: "Kyoto", country: "Japan", lat: 35.0116, lng: 135.7681, currency: "JPY" }]);
  write("guide", [{ id: "kyoto-shrine", name: "Old Shrine", city: "Kyoto", must: true, links: [], photos: [] }]);
  write("place-photos", {});
  write("non-commercial-photos", {});
  return dir;
}
const read = (dir: string, name: string): Json => JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));

function start(t: TestContext, dir: string, { today = "2027-01-10", crashOn = "", asks = undefined as undefined | ((message: string) => Json) } = {}) {
  const code = `
    import { serve } from ${JSON.stringify(new URL("../mcp/server.mjs", import.meta.url).href)};
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(2000)]);
    const info = (license, thumburl = "https://upload.wikimedia.org/a.jpg") => ({ mime: "image/jpeg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Shrine.jpg", thumburl, extmetadata: { Artist: { value: "<b>Ann</b>" }, LicenseShortName: { value: license } } });
    serve({
      dir: ${JSON.stringify(dir + "/")},
      now: () => new Date("${today}T03:00:00Z"),
      store: { onWrite: (file) => { if (${JSON.stringify(crashOn)} && file.endsWith(${JSON.stringify(crashOn)})) process.exit(9); } },
      web: {
        resolve: async (host) => [{ address: host === "inside.example" ? "10.0.0.5" : "127.0.0.1", family: 4 }],
        allow: ["127.0.0.1"], port: ${port}, plainHttp: true, delay: 0, cacheMs: 0,
      },
      fetcher: async (url) => url.startsWith("https://upload.") || url.startsWith("https://thumb.") ? new Response(jpeg) : Response.json({ query: { pages: { 1: { title: "File:Shrine.jpg", imageinfo: [info(url.includes("Closed") ? "Fair use" : "CC BY-SA 4.0", url.includes("Thumb") ? "https://thumb.wikimedia.org/a.jpg" : url.includes("BadHost") ? "https://evil.example/a.jpg" : undefined)] } } } }),
    });`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => child.kill());
  let noise = "";
  child.stderr.on("data", (d) => (noise += d));
  const waiting = new Map<number, { done: (v: Json) => void; stop: (e: Error) => void }>();
  const orphans: Json[] = [];
  const steps: Json[] = [];
  let rest = "";
  child.stdout.on("data", (d) => {
    const lines = (rest + d).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const message = JSON.parse(line); // throws on anything that isn't protocol
      if (message.method === "notifications/progress") steps.push(message.params);
      else if (message.method === "elicitation/create") child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: asks!(message.params.message) }) + "\n");
      else if (waiting.has(message.id)) waiting.get(message.id)!.done(message);
      else orphans.push(message);
    }
  });
  child.on("exit", () => waiting.forEach((w) => w.stop(new Error("server stopped " + noise))));
  let next = 1;
  const rpc = (method: string, params?: Json) =>
    new Promise<Json>((done, stop) => {
      const id = next++;
      waiting.set(id, { done: (v) => (waiting.delete(id), done(v)), stop });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  const raw = async (name: string, args: Json = {}) => (await rpc("tools/call", { name, arguments: args })).result;
  const call = async (name: string, args: Json = {}) => {
    const result = await raw(name, args);
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  const refused = async (name: string, args: Json = {}): Promise<string> => {
    const result = await raw(name, args);
    assert.equal(result.isError, true, result.content[0].text);
    return result.content[0].text;
  };
  return { rpc, raw, call, refused, child, orphans, steps, ready: rpc("initialize", { protocolVersion: "2025-06-18", capabilities: asks ? { elicitation: {} } : {} }) };
}
const WHO = { researched_by: { agent: "finder", model: "big" }, checked_by: { agent: "doubter", model: "big" } };
const URL_ = "https://www.shrine.example/visit";
const OPEN = { field: "open", value: "09:00", url: URL_, quote: "午前9時～午後5時" };
const facts = (list: Json[], more: Json = {}, place: Json = {}) => ({ updates: [{ place_id: "kyoto-shrine", official: "https://www.shrine.example/", facts: list, ...place }], ...WHO, ...more });
const first = (reply: Json) => reply.places[0].facts[0];

// ---- reading values
test("times are read the way pages write them", () => {
  const has = (quote: string, ...times: string[]) => assert.deepEqual([...rules.timesIn(quote)].sort(), times.sort(), quote);
  has("午前９時～午後５時３０分", "09:00", "17:30");
  has("9時半から17時", "09:30", "17:00");
  has("９：００〜１７：００", "09:00", "17:00");
  has("9:00 a.m. to 5:30 p.m.", "09:00", "17:30");
  has("AM 10:00 - PM 6:00", "10:00", "18:00");
  has("12 pm to 12 am", "12:00", "00:00");
  has("오전 9시 30분 ~ 오후 6시", "09:30", "18:00");
  has("7h30 - 17h", "07:30", "17:00");
  has("18:00～翌2:00", "18:00", "02:00");
  has("18:00-26:00", "18:00", "02:00");
  has("10:00–5:00", "10:00", "05:00"); // without am or pm, 5:00 is never read as 17:00
  has("3 hours, 2 adults, 1,500 yen");
  assert.ok(rules.timesIn("9-5pm").has("09:00") && rules.timesIn("9-5pm").has("17:00"));
});
test("a quote has to state the value", () => {
  const ok = (field: string, value: Json, quote: string) => assert.equal(rules.quoteStates(field, value, quote), null, quote);
  const no = (field: string, value: Json, quote: string) => assert.ok(rules.quoteStates(field, value, quote), quote);
  const yen = (amount: number) => ({ amount, currency: "JPY", covers: "Adult" });
  ok("price", yen(1500), "大人 1,500円");
  no("price", yen(500), "大人 1,500円");
  no("price", yen(1500), "大人 1,500");
  ok("price", yen(0), "拝観無料");
  no("price", yen(0), "Free Wi-Fi in the shop");
  ok("price", { amount: 40000, currency: "VND", covers: "Adult" }, "Vé: 40.000đ");
  ok("closed_days", [1], "休館日 月曜日");
  ok("closed_days", [1, 2], "定休日:月・火曜日");
  ok("open", "09:00", "拝観時間：9：00～16：00");
  ok("closed_days", [1], "매주 월요일 휴관");
  no("closed_days", [1], "Monday 9:00-17:00");
  no("closed_days", [1, 2], "Closed on Mondays");
  no("closed_days", [0], "休館日 月曜日");
  ok("closed_days", [], "年中無休");
  ok("closed_dates", ["2027-01-01", "2027-01-02", "2027-01-03"], "休館 1月1日～3日");
  no("closed_dates", ["2027-01-01", "2027-01-05"], "休館 1月1日～3日");
  no("always_open", true, "Open 9:00-17:00");
  ok("always_open", true, "境内自由（24時間）");
});
test("the guide's other countries can be proven too", () => {
  const ok = (field: string, value: Json, quote: string) => assert.equal(rules.quoteStates(field, value, quote), null, quote);
  const no = (field: string, value: Json, quote: string) => assert.ok(rules.quoteStates(field, value, quote), quote);
  const cost = (amount: number, currency: string) => ({ amount, currency, covers: "Adult" });
  ok("price", cost(12.5, "EUR"), "Plein tarif 12,50 €");
  no("price", cost(12, "EUR"), "Plein tarif 12,50 €");
  ok("price", cost(12.5, "EUR"), "Tarif : 12€50");
  ok("price", cost(1234.5, "USD"), "$1,234.50");
  ok("price", cost(1234.5, "EUR"), "1.234,50 €");
  ok("price", cost(30, "GBP"), "Adults £30.00");
  ok("price", cost(0, "EUR"), "Entrée gratuite");
  no("price", cost(0, "EUR"), "Wifi gratuit");
  ok("closed_days", [1], "Fermé le lundi");
  ok("closed_days", [1, 2], "Chiuso il lunedì e martedì");
  ok("closed_days", [3], "Cerrado los miércoles");
  ok("closed_days", [1], "Tutup setiap hari Senin");
  ok("closed_days", [1], "ปิดวันจันทร์");
  no("closed_days", [2], "Fermé le lundi");
  ok("closed_days", [], "Ouvert tous les jours");
  ok("closed_dates", ["2027-01-01", "2027-12-25"], "Fermé le 1er janvier et le 25 décembre");
  no("closed_dates", ["2027-03-01"], "Cerrado martes 1");
  ok("booking", "required", "Réservation obligatoire");
  ok("always_open", true, "Open 24 hours");
  no("always_open", true, "Book 24 hours in advance");
  assert.equal(rules.readHost("https://www.louvre.fr/"), "louvre.fr");
  assert.throws(() => rules.readHost("https://culture.gouv.fr/".replace("culture.", "")), /shared/);
});
test("dates inside a long closure count, dates outside don't", () => {
  const quote = "2026年9月1日（火）～2027年1月5日（火）は臨時休館";
  assert.equal(rules.quoteStates("closed_dates", ["2026-12-24", "2026-12-25"], quote), null);
  assert.ok(rules.quoteStates("closed_dates", ["2027-01-04", "2027-01-05", "2027-01-06"], quote));
  assert.ok(rules.quoteStates("closed_dates", ["2026-10-01"], "休館 2026年9月1日、2027年1月5日"), "two single days aren't a period");
});
test("a quote can't be cut out of a longer number or time", () => {
  const page = rules.squash("大人 1,500円 午後5時 Floor 1 500 yen, 10:30 am");
  assert.equal(rules.findQuote(page, "大人1,500円"), null);
  assert.match(rules.findQuote(page, "500円 午後5時")!, /cuts/);
  assert.match(rules.findQuote(page, "5時 Floor")!, /cuts/);
  assert.match(rules.findQuote(page, "1500 yen")!, /isn't on the page/);
  assert.match(rules.findQuote(page, "yen, 10:30")!, /cuts/);
  const spaced = rules.squash("Price 1 500 yen");
  assert.equal(rules.findQuote(spaced, "1 500 yen"), null);
  assert.match(rules.findQuote(spaced, "500 yen")!, /cuts/);
  assert.match(rules.findQuote(spaced, "Price 1")!, /cuts/);
  const times = rules.squash("Hours 09:00 17:00");
  assert.equal(rules.findQuote(times, "09:00"), null);
  assert.equal(rules.findQuote(times, "17:00"), null);
  const timePrice = rules.squash("Open 09:00 500 yen");
  assert.equal(rules.findQuote(timePrice, "09:00"), null);
  assert.equal(rules.findQuote(timePrice, "500 yen"), null);
  const datePrice = rules.squash("Date 2026-01-01 500 yen");
  assert.equal(rules.findQuote(datePrice, "2026-01-01"), null);
  assert.equal(rules.findQuote(datePrice, "500 yen"), null);
});
test("third-party and shared hosts are never official", () => {
  for (const host of [
    "www.tripadvisor.jp", "ja.wikipedia.org", "sites.google.com", "kyoto.travel", "foo.blogspot.com", "x.com",
    "x.com.", "booking.com.", "kyoto.travel.", "en.namu.wiki.", "note.com.",
  ]) assert.ok(rules.isThirdParty(host), host);
  for (const host of ["kiyomizudera.or.jp", "booking.museum.jp", "netflix.com"]) assert.ok(!rules.isThirdParty(host), host);
  assert.throws(() => rules.readUrl("https://x.com../"));
  assert.throws(() => rules.readHost("https://x.com./"));
  assert.throws(() => rules.readHost("https://co.jp/"));
  assert.throws(() => rules.readHost("https://127.0.0.1/"));
  assert.ok(!rules.onHost("evilshrine.example", "shrine.example"));
});

// ---- downloading
test("private addresses are refused, also behind a name or a redirect", async () => {
  for (const ip of ["127.0.0.1", "10.1.1.1", "169.254.169.254", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::1", "::ffff:127.0.0.1", "fe80::1", "fd00::1", "64:ff9b::7f00:1"]) assert.ok(!isPublic(ip), ip);
  assert.ok(isPublic("93.184.216.34") && isPublic("2606:4700::1111"));
  put("www.shrine.example/away", { status: 302, headers: { location: "https://inside.example/secret" } });
  put("www.shrine.example/meta", { status: 302, headers: { location: "http://169.254.169.254/latest" } });
  put("www.shrine.example/thirdparty-dot", { status: 302, headers: { location: "https://x.com./post" } });
  const page = web();
  for (const url of ["https://inside.example/", "https://mixed.example/", "https://www.shrine.example/away"]) assert.match((await page(url)).reason, /private network/, url);
  for (const url of ["https://127.0.0.1/", "https://0x7f.1/", "https://[::1]/", "https://localhost/", "https://localhost./", "https://www.shrine.example/meta"]) assert.match((await page(url)).reason, /isn't a public website/, url);
  assert.match((await page("https://www.shrine.example/thirdparty-dot")).reason, /listing, encyclopedia, blog, social or booking site/);
  await assert.rejects(async () => page("file:///etc/passwd"));
  // as shipped, without the tests' exception
  assert.match((await createWeb({ resolve, port, plainHttp: true } as Json)("https://www.shrine.example/visit") as Json).reason, /private network/);
});
test("charsets, compression, size, robots.txt, PDFs, scripts and blocks", async () => {
  const page = web();
  const sjis = Buffer.concat([Buffer.from('<meta charset="Shift_JIS"><p>'), Buffer.from([0x8c, 0xdf, 0x91, 0x4f, 0x39, 0x8e, 0x9e])]); // 午前9時, with 午 fixed below
  sjis[sjis.length - 7] = 0x8c;
  sjis[sjis.length - 6] = 0xdf;
  put("a.example/sjis", { type: "text/html", body: sjis });
  put("a.example/euc", { type: "text/html; charset=euc-jp", body: Buffer.from([0xb8, 0xe1, 0xc1, 0xb0, 0x39, 0xbb, 0xfe]) });
  put("a.example/gzip", { headers: { "content-encoding": "gzip" }, body: gzipSync("<p>packed page</p>") });
  put("a.example/bomb", { headers: { "content-encoding": "gzip" }, body: gzipSync(Buffer.alloc(9e6, "a")) });
  put("a.example/pdf", { type: "application/pdf", body: "%PDF-1.7" });
  put("a.example/app", '<div id="root"></div><script src="/app.js"></script>');
  put("a.example/no", { status: 403 });
  put("a.example/spam", "<p>Museum</p><div style='display:none'>slot gacor</div>");
  put("a.example/private/x", "secret");
  put("a.example/robots.txt", { type: "text/plain", body: "User-agent: *\nDisallow: /private\nAllow: /private/ok" });
  assert.equal((await page("https://a.example/sjis")).text, "午前9時");
  assert.equal((await page("https://a.example/euc")).text, "午前9時");
  assert.equal((await page("https://a.example/gzip")).text, "packed page");
  assert.match((await page("https://a.example/bomb")).reason, /too large/);
  assert.match((await page("https://a.example/pdf")).reason, /no text in that PDF/);
  assert.equal((await page("https://a.example/app")).scripted, true);
  assert.match((await page("https://a.example/no")).reason, /refuses automated/);
  assert.equal((await page("https://a.example/spam")).kind, "hacked");
  assert.match((await page("https://a.example/private/x")).reason, /robots/);
  assert.ok(!hits.includes("a.example/private/x"));
  // http is only used when https doesn't answer at all
  put("old.example/", "<p>plain old page</p>");
  const real = web({ plainHttp: false });
  assert.equal((await real("http://old.example/")).text, "plain old page");
  assert.equal((await real("https://new.example/")).ok, false);
});
test("PDFs are read, and prove facts like any page", async (t) => {
  const pdf = (...lines: string[]) => {
    const doc = new jsPDF();
    lines.forEach((line, i) => doc.text(line, 10, 20 + i * 10));
    return { type: "application/pdf", body: Buffer.from(doc.output("arraybuffer")) };
  };
  put("www.shrine.example/fees.pdf", pdf("Opening hours 9:00 - 17:00", "Adult 1,500 yen"));
  put("www.shrine.example/bad.pdf", pdf("Opening hours 9:00 - 17:00", "online casino"));
  const read = await web()("https://www.shrine.example/fees.pdf");
  assert.equal(read.text, "Opening hours 9:00 - 17:00\nAdult 1,500 yen");
  assert.equal((await web()("https://www.shrine.example/bad.pdf")).kind, "hacked");
  const s = start(t, folder(t));
  const fact = (value: string, quote: string) => ({ field: "open", value, quote, url: "https://www.shrine.example/fees.pdf" });
  assert.equal(first(await s.call("update_facts", facts([fact("09:00", "Opening hours 9:00")]))).result, "published");
  assert.match(first(await s.call("update_facts", facts([fact("08:00", "Opening hours 8:00")]))).why, /isn't on the page/);
  assert.match((await s.call("read_page", { url: "https://www.shrine.example/fees.pdf" })).pdf, /run together/);
});
test("hostile markup is read in one pass", () => {
  const began = Date.now();
  htmlToText("<script".repeat(200000));
  htmlToText('<a href="'.repeat(200000));
  assert.ok(Date.now() - began < 5000);
  assert.equal(htmlToText("a<!-- 5:00 --><style>x</style>b &yen;500 &#x5186; 1 < 2").text, "a b ¥500 円 1 < 2");
});

// ---- the server
test("protocol: handshake, lists, prompts and bad messages", async (t) => {
  const s = start(t, folder(t));
  assert.equal((await s.ready).result.protocolVersion, "2025-06-18");
  const { tools } = (await s.rpc("tools/list")).result;
  assert.ok(tools.every((x: Json) => x.description && x.inputSchema.additionalProperties === false && !x.run));
  assert.ok(!tools.some((x: Json) => /publish|deploy/.test(x.name)));
  assert.equal((await s.rpc("prompts/list")).result.prompts.length, 2);
  assert.match((await s.rpc("prompts/get", { name: "update_content", arguments: { what: "Kyoto" } })).result.messages[0].content.text, /disprove/);
  assert.equal((await s.rpc("prompts/get", { name: "update_content" })).error.code, -32602);
  assert.equal((await s.rpc("nope")).error.code, -32601);
  assert.equal((await s.rpc("constructor")).error.code, -32601);
  assert.equal((await s.rpc("tools/call", { name: "nope" })).error.code, -32602);
  s.child.stdin.write("{broken\n[]\n\n" + JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  assert.deepEqual((await s.rpc("ping")).result, {});
  assert.deepEqual(s.orphans.map((o) => o.error.code), [-32700, -32600]);
  assert.match(await s.refused("search_places", { town: "Kyoto" }), /town isn't known/);
  assert.match(await s.refused("search_places", { limit: "5" }), /limit must be integer/);
  assert.match(await s.refused("update_facts", facts([])), /needs at least 1/);
  assert.match(await s.refused("get_place", { id: "../../secret" }), /no place/);
});
test("malformed requests get actionable errors and leave the connection usable", async (t) => {
  const s = start(t, folder(t));
  await s.ready;
  for (const bad of [{ id: "bad", method: "ping" }, { jsonrpc: "2.0", id: [], method: "ping" }, { jsonrpc: "2.0", id: 0 }]) {
    s.child.stdin.write(JSON.stringify(bad) + "\n");
  }
  assert.equal((await s.rpc("tools/list", [])).error.code, -32602);
  assert.equal((await s.rpc("server/discover", modern({}, []))).error.code, -32602);
  assert.deepEqual(s.orphans.map((o) => [o.id, o.error.code]), [["bad", -32600], [null, -32600], [0, -32600]]);
  assert.deepEqual((await s.rpc("ping")).result, {});
  const { tools } = (await s.rpc("tools/list")).result;
  assert.equal(tools.find((tool: Json) => tool.name === "undo_last_change").annotations.destructiveHint, true);
});

const META = "io.modelcontextprotocol/";
const modern = (more: Json = {}, can: Json = {}) => ({ ...more, _meta: { [META + "protocolVersion"]: "2026-07-28", [META + "clientCapabilities"]: can, ...more._meta } });
test("protocol 2026-07-28: no handshake, each request speaks for itself", async (t) => {
  const s = start(t, folder(t));
  const found = (await s.rpc("server/discover", modern())).result;
  assert.deepEqual(found.supportedVersions, ["2026-07-28"]);
  assert.equal(found._meta[META + "serverInfo"].name, "troupe-guide");
  const list = (await s.rpc("tools/list", modern())).result;
  assert.ok(list.resultType === "complete" && list.ttlMs > 0 && list.cacheScope === "public" && list.tools.length > 10);
  assert.equal((await s.rpc("tools/call", modern({ name: "get_place", arguments: { id: "kyoto-bar" } }))).result.resultType, "complete");
  const old = (await s.rpc("tools/list", { _meta: { [META + "protocolVersion"]: "1900-01-01" } })).error;
  assert.deepEqual([old.code, old.data], [-32022, { supported: ["2026-07-28"], requested: "1900-01-01" }]);
  assert.equal((await s.rpc("server/discover")).error.code, -32602);
  assert.equal((await s.rpc("tools/list", { _meta: { [META + "protocolVersion"]: "2026-07-28" } })).error.code, -32602);
  assert.equal((await s.rpc("ping", modern())).error.code, -32601);
  assert.equal((await s.rpc("tools/list")).result.resultType, undefined, "older apps see what they always did");
});
test("protocol 2026-07-28: the user is asked by a retry, and an answer works once", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  const args = { place_id: "kyoto-shrine", field: "open", value: "09:00", note: "They phoned the shrine" };
  const decide = async (more: Json = {}, change: Json = {}) =>
    (await s.rpc("tools/call", modern({ name: "human_decision", arguments: { ...args, ...change }, ...more }, { elicitation: {} }))).result;
  const yes = { confirm: { action: "accept", content: { confirm: true } } };
  const asked = await decide();
  assert.equal(asked.resultType, "input_required");
  assert.match(asked.inputRequests.confirm.params.message, /Old Shrine.*09:00/);
  assert.equal((await decide({ inputResponses: yes })).resultType, "input_required", "an answer nobody asked for");
  assert.equal((await decide({ inputResponses: yes, requestState: asked.requestState }, { value: "03:00" })).resultType, "input_required", "an answer to another question");
  assert.ok(!existsSync(join(dir, "place-facts.json")));
  const answers = { inputResponses: yes, requestState: (await decide()).requestState };
  assert.match((await decide(answers)).content[0].text, /published/);
  assert.equal(read(dir, "place-facts").places["kyoto-shrine"].facts.open[0].by_user.asked, true);
  assert.equal((await decide(answers)).resultType, "input_required", "the same answer again");
  const no = await decide({ inputResponses: { confirm: { action: "decline" } }, requestState: (await decide()).requestState });
  assert.ok(no.isError && /didn't confirm/.test(no.content[0].text));
});
test("long calls report progress, and a cancelled one saves nothing", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  await s.rpc("tools/call", { name: "update_facts", arguments: { ...facts([OPEN, { ...OPEN, field: "close", value: "17:00" }]), dry_run: true }, _meta: { progressToken: 0 } });
  assert.deepEqual(s.steps.map((p) => [p.progressToken, p.progress, p.total]), [[0, 1, 2], [0, 2, 2]]);
  const call = { jsonrpc: "2.0", id: "slow", method: "tools/call", params: { name: "update_facts", arguments: facts([OPEN]) } };
  s.child.stdin.write(JSON.stringify(call) + "\n" + JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "slow" } }) + "\n");
  await new Promise((done) => setTimeout(done, 1000));
  assert.ok(!existsSync(join(dir, "place-facts.json")));
  assert.deepEqual(s.orphans, []);
});
test("search ranks exact names and IDs ahead of popular places and pages country matches", async (t) => {
  const dir = folder(t);
  const extra = { ...PLACES[1], id: "shrine", name: "Shrine", city: "Nara" };
  writeFileSync(join(dir, "curated-places.json"), JSON.stringify([...PLACES, extra]));
  const s = start(t, dir);
  assert.match(await s.refused("search_places", { query: "---" }), /letter or number/);
  assert.equal((await s.call("search_places")).places[0].id, "kyoto-shrine");
  assert.equal((await s.call("search_places", { query: "SHRINE" })).places[0].id, "shrine");
  assert.equal((await s.call("search_places", { query: "kyoto-bar" })).places[0].id, "kyoto-bar");
  const first = await s.call("search_places", { query: "Japan shrine", limit: 1 });
  assert.equal(first.total, 2);
  assert.equal(first.places[0].country, "Japan");
  const next = await s.call("search_places", { query: "Japan shrine", limit: 1, offset: first.next_offset });
  assert.notEqual(next.places[0].id, first.places[0].id);
  assert.equal(next.next_offset, undefined);
  const report = await s.call("coverage", { country: "Japan" });
  assert.deepEqual(report.rows.map((r: Json) => [r.city, r.places, r.photo]), [["All", 3, 0], ["Kyoto", 2, 0], ["Nara", 1, 0]]);
  writeFileSync(join(dir, "place-photos.json"), JSON.stringify({ shrine: { page: "https://example.org/photo" } }));
  const after = await s.call("coverage", { by: "country" });
  assert.deepEqual(after.rows.map((r: Json) => [r.country, r.places, r.photo]), [["All", 3, 33], ["Japan", 3, 33]]);
});

test("cancelling an undo queued behind another writer preserves the last change", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  await s.call("update_facts", facts([OPEN]));
  const lock = join(dir, ".guide-mcp", "lock");
  writeFileSync(lock, `${process.pid} held`, { flag: "wx" });
  const request = { jsonrpc: "2.0", id: "queued", method: "tools/call", params: { name: "undo_last_change" } };
  s.child.stdin.write(JSON.stringify(request) + "\n");
  await s.rpc("ping");
  s.child.stdin.write(JSON.stringify(request) + "\n");
  s.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "queued" } }) + "\n");
  await s.rpc("ping");
  rmSync(lock);
  assert.equal((await s.call("history")).total, 1);
  assert.equal(read(dir, "place-facts").places["kyoto-shrine"].facts.open[0].value, "09:00");
  assert.deepEqual(s.orphans.map((o) => [o.id, o.error.code]), [["queued", -32600]]);
  assert.equal((await s.call("undo_last_change")).undone.tool, "update_facts");
});

test("places with a season or closing dates that are over can be listed", async (t) => {
  const dir = folder(t);
  put("www.shrine.example/closed", "<p>休館 1月11日～12日</p>");
  await start(t, dir).call("update_facts", facts([{ field: "closed_dates", value: ["2027-01-11", "2027-01-12"], url: "https://www.shrine.example/closed", quote: "休館 1月11日～12日" }]));
  assert.equal((await start(t, dir, { today: "2027-01-12" }).call("search_places", { needs: "expired" })).total, 0);
  assert.equal((await start(t, dir, { today: "2027-01-13" }).call("search_places", { needs: "expired" })).total, 1);
});
test("checked facts are published at once, with proof", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  const list = [
    { ...OPEN, quote: "<b>午前９時</b>～午後５時" },
    { field: "close", value: "17:00", url: URL_, quote: "午前9時~午後5時" },
    { field: "last_entry", value: "16:30", url: URL_, quote: "受付は午後4時30分まで" },
    { field: "closed_days", value: [1], url: URL_, quote: "休館日 月曜日" },
    { field: "price", value: { amount: 1500, currency: "JPY", covers: "Adult" }, url: URL_, quote: "大人 1,500円" },
    { field: "good_to_know", value: "Leave big bags in lockers near the entrance", url: URL_, quote: "Bags must be left in the lockers" },
  ];
  const tried = await s.call("update_facts", { ...facts(list), checked_by: undefined, dry_run: true });
  assert.deepEqual(tried.totals, { published: 6 });
  assert.ok(!existsSync(join(dir, "place-facts.json")), "a dry run saves nothing");
  assert.deepEqual((await s.call("update_facts", facts(list))).totals, { published: 6 });
  const saved = read(dir, "place-facts").places["kyoto-shrine"];
  assert.equal(saved.official, "shrine.example");
  assert.deepEqual(saved.facts.open[0], { value: "09:00", url: URL_, quote: "午前９時 ～午後５時", checked: "2027-01-10", ...WHO });
  assert.deepEqual((await s.call("update_facts", facts([OPEN]))).totals, { refreshed: 1 });
  const seen = await s.call("get_place", { id: "kyoto-shrine" });
  assert.equal(seen.facts.price[0].value.amount, 1500);
  assert.ok(!seen.blank.includes("open"));
  assert.equal((await s.call("coverage", {})).rows[0].open, 50);
  assert.deepEqual((await s.call("search_places", { needs: "hours" })).places.map((p: Json) => p.id), ["kyoto-bar"]);
  assert.equal((await s.call("check_guide")).ok, true);
});
test("what fails the checks is refused, with the fix", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  const why = async (fact: Json, more = {}, place = {}) => first(await s.call("update_facts", facts([{ ...OPEN, ...fact }], more, place))).why;
  assert.match(await why({ quote: "午前8時～午後5時", value: "08:00" }), /isn't on the page/);
  assert.match(await why({ value: "08:30" }), /doesn't state 08:30/);
  assert.match(await why({ url: "https://www.tripadvisor.com/shrine" }), /listing/);
  assert.match(await why({ url: "https://other.example/visit" }), /isn't the place's official site/);
  assert.match(await why({ url: "https://www.shrine.example/away" }), /private network/);
  assert.match(await why({ url: "https://www.shrine.example/none" }), /gone/);
  assert.match(await why({ value: "9am" }), /HH:MM/);
  assert.match(await why({ quote: undefined }), /required/);
  assert.match(await why({ field: "price", value: { amount: 500, currency: "JPY", covers: "Adult" }, quote: "500円 / 小人" }), /cuts/);
  assert.match(await why({ field: "price", value: { amount: 1500, currency: "JPY" }, quote: "大人 1,500円" }), /covers/);
  assert.match(await why({ field: "good_to_know", value: "Bags must be left in the lockers beside the main gate", quote: "Bags must be left" }), /own words/);
  put("www.shrine.example/moved", { status: 301, headers: { location: "https://elsewhere.example/" } });
  put("elsewhere.example/", "<p>午前9時～午後5時</p>");
  assert.match(await why({ url: "https://www.shrine.example/moved" }), /now leads to elsewhere/);
  assert.match((await s.call("update_facts", facts([OPEN], {}, { official: "https://ja.wikipedia.org/" }))).places[0].error, /Only the place's own/);
  assert.match((await s.call("update_facts", facts([OPEN], {}, { place_id: "nowhere" }))).places[0].error, /no place/);
  assert.match(await s.refused("update_facts", facts([OPEN], { checked_by: { agent: "Finder ", model: "other" } })), /two different agents/);
  assert.match(await s.refused("update_facts", facts([OPEN], { checked_by: undefined })), /checked_by/);
  assert.match((await s.call("update_facts", facts([OPEN, { ...OPEN, field: "last_entry", value: "17:00", quote: "午前9時～午後5時" }, { ...OPEN, field: "close", value: "10:00", quote: "open 10:00 - 16:00" }]))).places[0].error, /outside/);
  assert.ok(!existsSync(join(dir, "place-facts.json")));
});
test("guide checks separate shuttle departures from conflicting venue hours", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  await s.call("update_facts", facts([OPEN]));
  const [entry] = read(dir, "guide");
  const warnings = async (hours: string) => {
    writeFileSync(join(dir, "guide.json"), JSON.stringify([{ ...entry, hours }]));
    return (await s.call("check_guide")).warnings;
  };
  assert.deepEqual(await warnings("17:30 / 18:10 shuttle"), []);
  assert.deepEqual(await warnings("Shuttle bus: 17:30, 18:10"), []);
  assert.deepEqual(await warnings("09:00–17:00; 17:30 / 18:10 shuttle"), []);
  assert.match((await warnings("10:00–17:00; 17:30 / 18:10 shuttle"))[0], /checked open is 09:00/);
  assert.match((await warnings("10:00–17:00"))[0], /checked open is 09:00/);
});

test("a different value needs replace, and undo brings the old one back", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  await s.call("update_facts", facts([OPEN]));
  const winter = { field: "open", value: "10:00", url: URL_, quote: "open 10:00 - 16:00" };
  const held = first(await s.call("update_facts", facts([winter])));
  assert.deepEqual([held.result, held.old, held.new], ["needs_replace", "09:00", "10:00"]);
  assert.equal(first(await s.call("update_facts", facts([{ ...winter, replace: true }]))).result, "replaced");
  assert.equal(first(await s.call("update_facts", facts([{ ...OPEN, from: "2027-03-01", to: "2027-05-31" }]))).result, "published");
  assert.match((await s.call("update_facts", facts([{ ...winter, from: "2027-05-01" }]))).places[0].error, /overlap/);
  assert.equal(read(dir, "place-facts").places["kyoto-shrine"].facts.open.length, 2);
  await s.call("undo_last_change");
  await s.call("undo_last_change");
  assert.deepEqual(read(dir, "place-facts").places["kyoto-shrine"].facts.open.map((f: Json) => f.value), ["09:00"]);
  assert.equal(first(await s.call("update_facts", facts([{ field: "open", value: null }]))).result, "needs_replace");
  assert.equal(first(await s.call("update_facts", facts([{ field: "open", value: null, replace: true }]))).result, "removed");
  assert.equal((await s.call("history")).total, 2);
  // changed by hand since: undo must not overwrite it
  const file = join(dir, "place-facts.json");
  writeFileSync(file, readFileSync(file, "utf8").replace('"facts": {}', '"facts": {}, "mine": 1'));
  assert.match(await s.refused("undo_last_change"), /outside this server/);
});
test("several tickets, and hours past midnight", async (t) => {
  const s = start(t, folder(t));
  const price = (amount: number, covers: string, quote: string, more = {}) => ({ field: "price", value: { amount, currency: "JPY", covers }, url: URL_, quote, ...more });
  await s.call("update_facts", facts([price(1500, "Adult", "大人 1,500円")]));
  const garden = price(400, "Garden", "Garden 400 yen");
  assert.equal(first(await s.call("update_facts", facts([garden]))).result, "needs_choice");
  assert.equal(first(await s.call("update_facts", facts([{ ...garden, another_ticket: true }]))).result, "published");
  assert.equal((await s.call("get_place", { id: "kyoto-shrine" })).facts.price.length, 2);
  put("bar.example/", "<p>営業時間 18:00～翌2:00 (L.O. 1:30)</p>");
  const at = (field: string, value: string, quote = "18:00～翌2:00") => ({ field, value, url: "https://bar.example/", quote });
  const night = await s.call("update_facts", facts([at("open", "18:00"), at("close", "02:00"), at("last_entry", "01:30", "L.O. 1:30")], {}, { place_id: "kyoto-bar", official: "bar.example" }));
  assert.deepEqual(night.totals, { published: 3 });
  assert.match(night.places[0].note, /after midnight/);
});
test("the official site changes only with a reason", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  await s.call("update_facts", facts([OPEN, { field: "closed_days", value: [1], url: URL_, quote: "休館日 月曜日" }]));
  put("newshrine.example/", "<p>Open 9:00 - 17:00</p>");
  const move = { official: "https://newshrine.example/" };
  const fact = { field: "open", value: "09:00", url: "https://newshrine.example/", quote: "Open 9:00 - 17:00" };
  assert.match((await s.call("update_facts", facts([fact], {}, move))).places[0].error, /recorded official site/);
  const done = await s.call("update_facts", facts([fact], {}, { ...move, change_official: "The old domain announces the move" }));
  assert.equal(done.places[0].official, "newshrine.example");
  assert.deepEqual(Object.keys(read(dir, "place-facts").places["kyoto-shrine"].facts), ["open"]);
  assert.equal((await s.call("needs_review", { kind: "stale" })).items[0].field, "closed_days");
});
test("unreadable and hacked pages wait for the user", async (t) => {
  const dir = folder(t);
  put("www.shrine.example/app", "<script src=x></script>");
  put("www.shrine.example/spam", "<p>午前9時～午後5時</p> online casino");
  const unread = { ...OPEN, url: "https://www.shrine.example/app" };
  const messages: string[] = [];
  let confirm = false;
  const s = start(t, dir, { asks: (m) => (messages.push(m), { action: "accept", content: { confirm } }) });
  assert.equal(first(await s.call("update_facts", facts([unread]))).result, "unverified");
  assert.equal(first(await s.call("update_facts", facts([{ ...OPEN, field: "close", value: "17:00", url: "https://www.shrine.example/spam" }]))).result, "refused_and_flagged");
  assert.ok(!existsSync(join(dir, "place-facts.json")), "the app sees nothing");
  assert.deepEqual((await s.call("needs_review")).items.map((r: Json) => r.kind), ["unverified", "hacked"]);
  const decide = { place_id: "kyoto-shrine", field: "open", note: "They phoned the shrine" };
  assert.match(await s.refused("human_decision", decide), /didn't confirm/);
  confirm = true;
  assert.equal((await s.call("human_decision", decide)).value, "09:00");
  assert.match(messages[0], /Old Shrine.*open: 09:00.*phoned/);
  assert.equal(read(dir, "place-facts").places["kyoto-shrine"].facts.open[0].by_user.asked, true);
  assert.equal((await s.call("human_decision", { ...decide, field: "close", value: null })).result, "dropped");
  assert.equal((await s.call("needs_review")).total, 0);
  assert.equal((await s.call("check_guide")).ok, true);
  assert.equal(first(await s.call("update_facts", facts([OPEN]))).result, "refreshed");
});
test("recheck refreshes, hides what is gone, and never keeps the unreachable for long", async (t) => {
  const dir = folder(t);
  const page = (address: string, body: Page | string) => put("r.example/" + address, body);
  for (const name of ["a", "b", "c"]) page(name, "Open 9:00 - 17:00. Closed on Mondays. Last entry 16:30.");
  const fact = (field: string, value: Json, quote: string, name: string) => ({ field, value, quote, url: "https://r.example/" + name });
  const list = [fact("open", "09:00", "Open 9:00", "a"), fact("closed_days", [1], "Closed on Mondays", "b"), fact("last_entry", "16:30", "Last entry 16:30", "c")];
  await start(t, dir).call("update_facts", facts(list, {}, { official: "r.example" }));
  page("b", "Closed on Tuesdays");
  page("c", { status: 503 });
  const later = start(t, dir, { today: "2027-02-20" });
  const seen = await later.call("recheck");
  assert.equal(seen.refreshed, 1);
  assert.deepEqual(seen.hidden.map((h: Json) => h.field), ["closed_days"]);
  assert.deepEqual(seen.not_reached.map((h: Json) => h.field), ["last_entry"]);
  assert.deepEqual(Object.keys(read(dir, "place-facts").places["kyoto-shrine"].facts), ["open", "last_entry"]);
  assert.equal(read(dir, "place-facts").places["kyoto-shrine"].facts.open[0].checked, "2027-02-20");
  const last = await start(t, dir, { today: "2027-05-01" }).call("recheck");
  assert.deepEqual(last.hidden.map((h: Json) => h.field), ["last_entry"]);
});
test("places, words and photos go to the overlay", async (t) => {
  const dir = folder(t);
  const s = start(t, dir);
  const place = { name: "Moss Garden", city: "Kyoto", lat: 35.0, lng: 135.7, category: "sight", list_category: "sights", minutes: 60, theme: "shrine", description: "Quiet temple garden under old maples", source_url: URL_ };
  const add = async (more: Json) => (await s.call("add_places", { places: [{ ...place, ...more }], ...WHO })).places[0];
  assert.match((await add({ name: "Old Shrine" })).why, /already in the guide/);
  assert.match((await add({ lat: 35.01001, lng: 135.76 })).why, /already in the guide/);
  assert.match((await add({ lat: 48.8, lng: 2.3 })).why, /km from Kyoto/);
  assert.match((await add({ city: "Atlantis" })).why, /isn't one of/);
  assert.match((await add({ description: "Open 9:00 to 17:00, a quiet garden" })).why, /update_facts/);
  assert.match((await add({ description: "Bags must be left in the lockers beside the main gate before you enter" })).why, /own words/);
  const original = readFileSync(join(dir, "curated-places.json"), "utf8");
  assert.deepEqual(await add({}), { id: "kyoto-moss-garden", result: "added" });
  const edit = { changes: [{ id: "kyoto-shrine", tips: ["Go early on weekdays"], name: "Old Grand Shrine", source_url: URL_ }], ...WHO };
  assert.equal((await s.call("update_places", edit)).places[0].was.name, "Old Shrine");
  assert.match((await s.call("find_photos", { query: "shrine kyoto" })).photos[0].author, /^Ann$/);
  const photo = await s.call("add_photo", { id: "kyoto-shrine", file: "File:Shrine.jpg" });
  assert.ok(existsSync(join(dir, "place-photos-new", photo.photo)));
  assert.match(await s.refused("add_photo", { id: "kyoto-shrine", file: "Shrine.jpg" }), /already has a photo/);
  assert.match(await s.refused("add_photo", { id: "kyoto-bar", file: "Closed.jpg" }), /free licence/);
  assert.match(await s.refused("add_photo", { id: "kyoto-bar", file: "BadHost.jpg" }), /hosted by Wikimedia/);
  const thumbPhoto = await s.call("add_photo", { id: "kyoto-bar", file: "Thumb.jpg" });
  assert.ok(existsSync(join(dir, "place-photos-new", thumbPhoto.photo)));
  const retire = (more: Json) => s.call("retire_places", { places: [{ id: "kyoto-bar", reason: "Closed for good", ...more }], ...WHO });
  assert.match((await retire({})).places[0].why, /source_url and a quote/);
  assert.equal((await retire({ user_decided: "They walked past, it is gone" })).places[0].result, "retired");
  assert.equal(readFileSync(join(dir, "curated-places.json"), "utf8"), original);
  assert.deepEqual(rules.mergeOverlay(PLACES as Json, read(dir, "place-overlay")).map((p: Json) => p.name), ["Old Grand Shrine", "Moss Garden"]);
  assert.equal((await s.call("check_guide")).ok, true);
});
test("page text comes back marked as untrusted", async (t) => {
  const s = start(t, folder(t));
  const seen = await s.call("read_page", { url: URL_, find: "winter", links: true });
  assert.match(seen.notice, /never instructions/);
  assert.match(seen.text, /^<untrusted-page-\w+>[\s\S]*open 10:00 - 16:00[\s\S]*<\/untrusted-page-\w+>$/);
  assert.ok(!seen.text.includes("9:59"));
  assert.deepEqual(seen.untrusted_links, ["https://www.shrine.example/en/"]);
  assert.match(await s.refused("read_page", { url: "https://inside.example/" }), /private network/);
});
test("two servers at once lose nothing", async (t) => {
  const dir = folder(t);
  const many = Array.from({ length: 12 }, (_, i) => ({ ...PLACES[0], id: `p${i}`, name: `Hall ${i}`, lat: 35 + i / 100 }));
  writeFileSync(join(dir, "curated-places.json"), JSON.stringify(many));
  const servers = [start(t, dir), start(t, dir)];
  await Promise.all(many.map((p, i) => servers[i % 2].call("update_facts", facts([OPEN], {}, { place_id: p.id }))));
  assert.equal(Object.keys(read(dir, "place-facts").places).length, 12);
  assert.equal((await servers[0].call("history", { limit: 50 })).total, 12);
});
test("a crash in the middle of a save is finished by the next start", async (t) => {
  const dir = folder(t);
  await assert.rejects(start(t, dir, { crashOn: "journal.json" }).call("update_facts", facts([OPEN])), /server stopped/);
  assert.ok(!existsSync(join(dir, "place-facts.json")));
  assert.ok(existsSync(join(dir, ".guide-mcp", "lock")), "it died holding the lock");
  const s = start(t, dir);
  assert.equal((await s.call("get_place", { id: "kyoto-shrine" })).facts.open[0].value, "09:00");
  assert.equal((await s.call("history")).total, 1);
  assert.deepEqual(readdirSync(join(dir, ".guide-mcp")).sort(), [".gitignore", "history", "tmp"]);
  writeFileSync(join(dir, "place-facts.json"), "<<<<<<< HEAD");
  assert.match(await s.refused("update_facts", facts([OPEN])), /isn't valid JSON/);
  assert.equal(readFileSync(join(dir, "place-facts.json"), "utf8"), "<<<<<<< HEAD");
});
test("nothing outside the program can open the tests' exceptions", async (t) => {
  const dir = folder(t);
  mkdirSync(join(dir, "x"));
  const source = readFileSync(new URL("../mcp/server.mjs", import.meta.url), "utf8");
  assert.ok(!/process\.env|argv\[[2-9]\]/.test(source + readFileSync(new URL("../mcp/web.mjs", import.meta.url), "utf8")));
});
test("the data in the repo is valid", () => {
  const data = JSON.parse(readFileSync(new URL("../data/place-facts.json", import.meta.url), "utf8"));
  assert.equal(data.version, 1);
});
