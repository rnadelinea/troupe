// The catalog and transit jobs only read public data, including their POST queries.
import { setTimeout as sleep } from "node:timers/promises";

const USER_AGENT = "TroupeRefresh/1.0 (https://github.com/rnadelinea/troupe)";
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const MAX_ATTEMPTS = 3;
const retryAfter = new Map();

// A busy server stays busy across cities. Use another mirror or fall back to local data.
function rememberCooldown(host, response, hasMirror) {
  const value = response?.headers.get("retry-after");
  const until = /^\d+$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
  const minimum = hasMirror || response?.status === 429 ? Date.now() + 15_000 : 0;
  retryAfter.set(host, Math.max(minimum, until || 0));
}

export async function download(urls, { timeoutMs, read, headers, ...init }) {
  const endpoints = urls.map((url) => new URL(url));
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const now = Date.now();
    const wait = (url) => Math.max(0, (retryAfter.get(url.host) || 0) - now);
    endpoints.sort((a, b) => wait(a) - wait(b));
    const url = endpoints.shift();
    if (wait(url) > 20_000) throw new Error(`${url.host} rate limited, no mirror available`);
    const backoff = attempt > 1 ? 1000 * 2 ** (attempt - 1) + Math.random() * 1000 : 0;
    const delay = Math.max(backoff, wait(url));
    if (delay) await sleep(delay);

    let response;
    try {
      response = await fetch(url, {
        ...init,
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      // Read inside the retry loop so a broken download gets another chance.
      return await read(response);
    } catch (err) {
      rememberCooldown(url.host, response, urls.length > 1);
      const status = response?.status;
      const permanent = status >= 400 && status < 500 && ![408, 429].includes(status);
      if (!permanent) endpoints.push(url);
      const reason = err instanceof SyntaxError ? "Invalid JSON" : err.cause?.code || err.message;
      const failure = `${url.host} (attempt ${attempt}): ${reason}`;
      if (!endpoints.length || attempt === MAX_ATTEMPTS) throw new Error(failure, { cause: err });
      console.warn(`[retry] ${failure}`);
    }
  }
}

export function requestJson(urls, { timeoutMs, body, validate }) {
  return download(urls, {
    timeoutMs,
    method: body ? "POST" : "GET",
    body,
    headers: { Accept: "application/json", ...(typeof body === "string" && { "Content-Type": "application/json" }) },
    async read(response) {
      const data = await response.json();
      validate(data);
      return data;
    },
  });
}

export async function overpass(query, seconds, minimum = 0) {
  const data = await requestJson(OVERPASS, {
    body: new URLSearchParams({ data: `[out:json][timeout:${seconds}];\n${query}` }),
    // Allow for 15 seconds in the queue before the query starts.
    timeoutMs: (seconds + 20) * 1000,
    validate(result) {
      if (result?.remark || !Array.isArray(result?.elements) || result.elements.length < minimum) {
        throw new Error("Incomplete Overpass results");
      }
    },
  });
  return data.elements;
}
