import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import zlib from "node:zlib";
import { pdfText } from "./pdf.mjs";
import { isThirdParty, looksHacked, readUrl, squash } from "./rules.mjs";

// Downloads pages for checking quotes. Addresses come from agents and pages, so nothing here trusts them.
const AGENT = "TroupeGuideChecker/1.0";
const PRIVATE = new BlockList();
for (const range of (
  "0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.0.2.0/24 192.88.99.0/24 " +
  "192.168.0.0/16 198.18.0.0/15 198.51.100.0/24 203.0.113.0/24 224.0.0.0/4 240.0.0.0/4"
).split(" ")) {
  const [net, bits] = range.split("/");
  PRIVATE.addSubnet(net, +bits, "ipv4");
}
const PUBLIC6 = new BlockList();
PUBLIC6.addSubnet("2000::", 3, "ipv6");
const SPECIAL6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]]) SPECIAL6.addSubnet(net, bits, "ipv6");
export const isPublic = (ip) =>
  isIP(ip) === 4 ? !PRIVATE.check(ip, "ipv4") : isIP(ip) === 6 && PUBLIC6.check(ip, "ipv6") && !SPECIAL6.check(ip, "ipv6");

/**
 * Why a page can't be used. kind: "refused" (never allowed), "gone", "retry" (try later),
 * "unreadable" (a person could read it, this server can't) or "hacked".
 */
class Unusable extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// ---- HTML to text, in one pass, so a hostile page can't make it slow
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", yen: "¥", euro: "€", pound: "£", ndash: "–", mdash: "—", minus: "−", hellip: "…", middot: "·", bull: "•", copy: "©", reg: "®", times: "×", laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", rarr: "→", zwnj: "", zwj: "", shy: "" };
const decode = (text) =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));?/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = hex ? parseInt(hex, 16) : +dec;
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
function tagEnd(html, from) {
  let quote = "";
  for (let i = from; i < html.length && i < from + 20000; i++) {
    const c = html[i];
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return i;
  }
  const end = html.indexOf(">", from);
  return end < 0 ? html.length : end;
}
export function htmlToText(html) {
  const out = [];
  const links = [];
  for (let i = 0; i < html.length; ) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out.push(html.slice(i));
      break;
    }
    out.push(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (!/[a-z!/?]/i.test(html[lt + 1] ?? "")) {
      out.push("<");
      i = lt + 1;
      continue;
    }
    const end = tagEnd(html, lt + 1);
    const name = /^\/?([a-z][a-z\d]*)/i.exec(html.slice(lt + 1, lt + 20))?.[1].toLowerCase();
    i = end + 1;
    if (html[lt + 1] !== "/" && ["script", "style", "template", "noscript", "iframe"].includes(name)) {
      const close = new RegExp(`</${name}`, "gi");
      close.lastIndex = i;
      const found = close.exec(html);
      i = found ? tagEnd(html, found.index + 2) + 1 : html.length;
    }
    if (name === "a" && links.length < 500) {
      const href = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(html.slice(lt, Math.min(end, lt + 2000)));
      if (href) links.push(decode(href[1] ?? href[2] ?? href[3]));
    }
    out.push(/^(?:p|div|br|li|tr|h\d|dt|dd|table|section|article|header|footer|ul|ol|title)$/.test(name) ? "\n" : " ");
  }
  const text = decode(out.join("")).replace(/[^\S\n]+/g, " ").replace(/\n\s+/g, "\n").trim();
  return { text, links };
}
/** For a page with scripts and hardly any text, when what was looked for isn't there. */
export const SCRIPTED = "The page seems to be built by JavaScript, which the server can't see. Look for a plain page with the same fact.";
/** Agents often copy a quote out of the page's source, tags and all. */
export const cleanQuote = (quote) => htmlToText(quote).text.replace(/\s+/g, " ");

function charsetOf(type, body) {
  if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return "utf-8";
  const head = body.subarray(0, 4096).toString("latin1");
  return (
    /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ??
    /<meta[^>]{0,200}charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] ??
    /<\?xml[^>]{0,100}encoding=["']([\w-]+)/i.exec(head)?.[1] ??
    "utf-8"
  );
}

function robotsRules(text) {
  const groups = [];
  let group = null;
  let open = false;
  for (const line of text.slice(0, 500000).split(/\r\n?|\n/)) {
    const m = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!open) groups.push((group = { agents: [], rules: [], delay: 0 }));
      group.agents.push(value.toLowerCase());
      open = true;
    } else if (group) {
      open = false;
      if ((key === "allow" || key === "disallow") && value) group.rules.push({ allow: key === "allow", path: value });
      if (key === "crawl-delay") group.delay = Math.min(10, Number(value) || 0) * 1000;
    }
  }
  const own = groups.filter((g) => g.agents.some((a) => a && a !== "*" && AGENT.toLowerCase().startsWith(a)));
  const mine = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  return { rules: mine.flatMap((g) => g.rules), delay: Math.max(0, ...mine.map((g) => g.delay)) };
}
/** Matches "/a*b$" without a regular expression, which a hostile file could make slow. */
function robotsMatch(pattern, path) {
  const exact = pattern.endsWith("$");
  const parts = (exact ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const part of parts.slice(1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return !exact || at === path.length || (parts.length > 1 && path.endsWith(parts.at(-1)));
}
function robotsAllow(rules, path) {
  let best = { path: "", allow: true };
  for (const rule of rules) {
    if (robotsMatch(rule.path, path) && (rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow))) best = rule;
  }
  return best.allow;
}

/**
 * The options exist for the tests, which run a small site on this computer. The server passes none,
 * and reads none from tool calls, arguments or the environment.
 */
export function createWeb({ resolve, allow = [], port, plainHttp = false, delay = 1500, cacheMs = 600000, timeout = 15000, maxBytes = 3e6, maxPdf = 12e6 } = {}) {
  const find = resolve ?? ((host) => dnsLookup(host, { all: true }));
  const cache = new Map();
  const robots = new Map();
  const noHttps = new Set();
  const lanes = new Map();
  const waits = new Map();

  async function dial(url, secure) {
    const host = url.hostname;
    if (isIP(host.replace(/^\[|\]$/g, "")) || !host.includes(".") || /(?:^|\.)(?:local|localhost|internal|lan|home|arpa)\.?$/.test(host)) {
      throw new Unusable("refused", "That address isn't a public website.");
    }
    const answers = await find(host).catch(() => {
      throw new Unusable("refused", `${host} can't be found. Check the address.`);
    });
    if (!answers.length || !answers.every((a) => isPublic(a.address) || allow.includes(a.address))) {
      throw new Unusable("refused", `${host} points to a private network address, so it was refused.`);
    }
    // The checked address is the one used: the name is never looked up a second time.
    const pinned = answers[0];
    const lib = secure && !plainHttp ? https : http;
    return new Promise((done, stop) => {
      const request = lib.request(
        {
          host,
          servername: host,
          port: port ?? (secure ? 443 : 80),
          path: url.pathname + url.search,
          headers: { "user-agent": AGENT, accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8", "accept-language": "ja,ko,en;q=0.8", "accept-encoding": "gzip, deflate, br" },
          lookup: (_name, options, cb) => (options.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family)),
          agent: false,
          signal: AbortSignal.timeout(timeout),
          maxHeaderSize: 32768,
        },
        (response) => {
          const status = response.statusCode;
          const headers = response.headers;
          response.on("error", stop);
          if (status >= 300 && status < 400 && headers.location) {
            response.destroy();
            return done({ status, headers, body: Buffer.alloc(0) });
          }
          const unzip = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[
            headers["content-encoding"]?.trim().toLowerCase()
          ]?.();
          const stream = unzip ? response.pipe(unzip) : response;
          const chunks = [];
          const most = /pdf/i.test(headers["content-type"] ?? "") ? maxPdf : maxBytes;
          let size = 0;
          stream.on("error", stop);
          stream.on("data", (chunk) => {
            size += chunk.length;
            if (size > most) {
              stop(new Unusable("unreadable", "That page is too large to check."));
              return request.destroy();
            }
            chunks.push(chunk);
          });
          stream.on("end", () => done({ status, headers, body: Buffer.concat(chunks) }));
        },
      );
      request.on("error", stop);
      request.end();
    });
  }
  /** One request at a time to a host, with a rest in between. */
  function gently(host, work) {
    const lane = lanes.get(host) ?? { tail: Promise.resolve(), last: 0 };
    lanes.set(host, lane);
    const task = lane.tail.then(async () => {
      const rest = lane.last + Math.max(delay, waits.get(host) ?? 0) - Date.now();
      if (rest > 0) await pause(rest);
      try {
        return await work();
      } finally {
        lane.last = Date.now();
      }
    });
    lane.tail = task.catch(() => {});
    return task;
  }
  /** Plain http is only used for a host that doesn't answer over https at all. */
  async function get(url) {
    if (!noHttps.has(url.host)) {
      try {
        return await gently(url.hostname, () => dial(url, true));
      } catch (error) {
        const none = /^(?:ECONNREFUSED|EPROTO|ERR_SSL.*|ERR_TLS_CERT_ALTNAME_INVALID)$/.test(error.code ?? "");
        if (url.protocol !== "http:" || !none) throw error;
        noHttps.add(url.host);
      }
    }
    if (url.protocol !== "http:") throw new Unusable("refused", "That site doesn't answer over https. Try its http address.");
    return gently(url.hostname, () => dial(url, false));
  }
  const goesTo = ({ status, headers }) => status >= 300 && status < 400 && headers.location;
  async function robotsFor(url) {
    const known = robots.get(url.host);
    if (known && Date.now() - known.at < 36e5) return known.rules;
    let rules = [];
    let at = new URL("/robots.txt", url);
    for (let hops = 0; hops < 4; hops++) {
      const reply = await get(at);
      if (goesTo(reply)) {
        at = readUrl(new URL(reply.headers.location, at).href);
        continue;
      }
      if (reply.status >= 500) throw new Unusable("retry", "The site's robots.txt can't be read right now, so the page was left alone. Try another day.");
      if (reply.status === 200) {
        const read = robotsRules(reply.body.toString("utf8"));
        rules = read.rules;
        waits.set(url.hostname, read.delay);
      }
      break;
    }
    robots.set(url.host, { at: Date.now(), rules });
    return rules;
  }
  function checkSpam(text) {
    const spam = looksHacked(text);
    if (spam) throw new Unusable("hacked", `The page carries spam text ("${spam}"), so the site looks hacked. Nothing on it can be trusted for now.`);
  }
  async function download(start) {
    let url = start;
    for (let hops = 0; hops < 6; hops++) {
      if (isThirdParty(url.hostname)) throw new Unusable("refused", `${url.hostname} is a listing, encyclopedia, blog, social or booking site, so it can't be a source.`);
      if (!robotsAllow(await robotsFor(url), url.pathname + url.search)) throw new Unusable("unreadable", "The site's robots.txt asks tools not to read this page.");
      const reply = await get(url);
      if (goesTo(reply)) {
        url = readUrl(new URL(reply.headers.location, url).href, "The redirect");
        continue;
      }
      const { status, headers, body } = reply;
      if (status === 404 || status === 410) throw new Unusable("gone", `The page is gone (${status}).`);
      if ([401, 403, 407, 429, 451].includes(status)) throw new Unusable("unreadable", `The site refuses automated reading (${status}). Don't work around it.`);
      if (status !== 200) throw new Unusable("retry", `The site answered with an error (${status}). Try another day.`);
      const type = headers["content-type"] ?? "";
      if (/pdf/i.test(type) || body.subarray(0, 5).toString("latin1") === "%PDF-") {
        const text = await pdfText(body);
        if (!text) throw new Unusable("unreadable", "The server found no text in that PDF. It may be a scan. Look for the same fact on a web page.");
        checkSpam(text);
        return { url: url.href, host: url.hostname, text, norm: squash(text), links: [], scripted: false, pdf: true };
      }
      if (type && !/html|xml|text\/plain/i.test(type)) throw new Unusable("unreadable", "The server can't verify that kind of file. Use a web page.");
      let html;
      try {
        html = new TextDecoder(charsetOf(type, body)).decode(body);
      } catch {
        throw new Unusable("unreadable", "The page uses an unknown text encoding.");
      }
      const { text, links } = htmlToText(html);
      if (text.length < 1500 && /captcha|just a moment|are you (?:a )?(?:human|robot)|verify you are|access denied|cf-challenge/i.test(html)) {
        throw new Unusable("unreadable", "The site shows a check for robots. Don't work around it.");
      }
      checkSpam(text);
      const scripted = text.length < 200 && /<script/i.test(html);
      return { url: url.href, host: url.hostname, text, norm: squash(text), links, scripted };
    }
    throw new Unusable("refused", "Too many redirects.");
  }

  /** The page, or why it couldn't be read. Never throws for anything a site does. */
  return function page(address) {
    const url = readUrl(address);
    const known = cache.get(url.href);
    if (known && (known.pending || Date.now() - known.at < cacheMs)) return known.reply;
    const entry = { at: Date.now(), pending: true };
    entry.reply = download(url)
      .then((p) => ({ ok: true, ...p }))
      .catch((error) => {
        if (error.kind) return { ok: false, kind: error.kind, reason: error.message };
        const slow = /Timeout|Abort/.test(error.name + error.cause?.name);
        return { ok: false, kind: "retry", reason: slow ? "The site took too long to answer. Try again later." : `The page couldn't be downloaded (${error.code ?? error.message}).` };
      })
      .then((result) => {
        entry.pending = false;
        entry.at = Date.now();
        if (!result.ok && cache.get(url.href) === entry) cache.delete(url.href);
        return result;
      });
    cache.set(url.href, entry);
    if (cache.size > 60) cache.delete(cache.keys().next().value);
    return entry.reply;
  };
}
