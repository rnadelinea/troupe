import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { parseEnv } from "node:util";

/** Something the person can fix, in words safe to show */
export class SetupError extends Error {}

const secret = () => randomBytes(32).toString("hex");
const root = new URL("../../", import.meta.url);
const assets = new Map([
  ["/", "mcp/trips/connect.html"],
  ["/connect.mjs", "mcp/trips/connect.mjs"],
  ["/view.mjs", "mcp/trips/view.mjs"],
  ["/connect.css", "mcp/trips/connect.css"],
  ["/theme.js", "mcp/trips/theme.js"],
  ["/troupe.svg", "public/troupe.svg"],
  // The app's own styles, so this page keeps looking like it
  ...["base", "plan", "legal", "sheets", "motion", "opening", "opening-scenes"].map((name) => ["/styles/" + name + ".css", "src/styles/" + name + ".css"]),
  ...["latin", "latin-ext", "vietnamese"].map((set) => "fonts/familjen-grotesk-" + set + "-wght-normal.woff2").map((file) => ["/styles/" + file, "src/styles/" + file]),
  ...["app", "auth", "firestore"].map((name) => ["/" + name + ".js", "node_modules/firebase/firebase-" + name + "-compat.js"]),
]);

const types = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", svg: "image/svg+xml", woff2: "font/woff2" };

function config() {
  const settings = {};
  for (const file of [".env.local", ".env.trips.local"]) {
    try {
      Object.assign(settings, parseEnv(readFileSync(new URL(file, root), "utf8")));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const get = (name) => process.env["NEXT_PUBLIC_FIREBASE_" + name] || settings["NEXT_PUBLIC_FIREBASE_" + name];
  const projectId = "troupe-trip-planner";
  const authDomain = projectId + ".firebaseapp.com";
  const wrong = ["API_KEY", "APP_ID"].filter((name) => !get(name));
  if (get("PROJECT_ID") !== projectId) wrong.push("PROJECT_ID");
  if (get("AUTH_DOMAIN") !== authDomain) wrong.push("AUTH_DOMAIN");
  // Names only. The values never leave this process
  if (wrong.length) throw new SetupError("Set " + wrong.map((name) => "NEXT_PUBLIC_FIREBASE_" + name).join(", ") + " in .env.trips.local. See docs/TRIP-MCP.md.");
  return { projectId, authDomain, apiKey: get("API_KEY"), appId: get("APP_ID") };
}

const policy = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com",
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.googleapis.com https://apis.google.com",
  "frame-src https://troupe-trip-planner.firebaseapp.com https://accounts.google.com",
  "style-src 'self' 'unsafe-inline'", "font-src 'self'", "img-src 'self' data: https://www.gstatic.com",
].join("; ");

function send(res, body = {}, code = 200) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("Response too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export async function openSession() {
  const settings = config();
  const challenge = secret();
  const key = secret();
  const pending = new Map();
  const waiting = new Set();
  let phase = "invited";
  let until;
  let timer;
  let poll;
  let origin;
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 15000 }, (req, res) => {
    handle(req, res).catch(() => { if (!res.headersSent) send(res, {}, 400); });
  });

  function expire(ms) {
    clearTimeout(timer);
    until = Date.now() + ms;
    timer = setTimeout(close, ms);
    timer.unref();
  }

  function settle() {
    for (const done of waiting) done();
  }

  function close() {
    if (phase === "closed") return;
    phase = "closed";
    settle();
    clearTimeout(timer);
    if (poll) send(poll, {}, 410);
    for (const entry of pending.values()) entry.finish({ error: "Session ended." });
    server.close();
    server.closeAllConnections();
  }

  function deliver() {
    if (!poll) return;
    const entry = [...pending.values()].find((job) => !job.sent);
    if (!entry) return;
    entry.sent = true;
    send(poll, entry.request);
    poll = undefined;
  }

  async function handle(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", policy);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    if ("http://" + req.headers.host !== origin || phase === "closed" || Date.now() >= until) return send(res, {}, 403);
    if (req.method === "GET" && assets.has(req.url)) {
      const name = assets.get(req.url);
      const file = readFileSync(new URL(name, root));
      res.setHeader("Content-Type", types[name.split(".").pop()]);
      return res.end(file);
    }
    if (req.method !== "POST" || req.headers.origin !== origin || req.headers["content-type"] !== "application/json") return send(res, {}, 403);
    const token = req.headers["x-trip-session"];
    if (req.url === "/claim" && phase === "invited" && token === challenge) {
      phase = "choosing";
      return send(res, { key, config: settings, until });
    }
    if (token !== key || phase === "invited") return send(res, {}, 403);
    if (req.url === "/disconnect") {
      send(res);
      return close();
    }
    if (req.url === "/approve" && phase === "choosing") {
      phase = "approved";
      expire(15 * 60_000);
      settle();
      return send(res, { until });
    }
    if (phase !== "approved") return send(res, {}, 403);
    if (req.url === "/next" && !poll) {
      poll = res;
      const timeout = setTimeout(() => {
        if (poll === res) {
          poll = undefined;
          send(res);
        }
      }, 15000);
      res.once("close", () => {
        clearTimeout(timeout);
        if (poll === res) poll = undefined;
      });
      return deliver();
    }
    if (req.url === "/answer") {
      const { id, result } = await readBody(req);
      if (phase !== "approved" || Date.now() >= until) return send(res, {}, 403);
      const job = pending.get(id);
      if (job?.sent) job.finish(result);
      return send(res);
    }
    send(res, {}, 404);
  }

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = "http://localhost:" + server.address().port;
  expire(300_000);
  return {
    close,
    get closed() { return phase === "closed"; },
    status() {
      if (phase === "closed") return { connected: false, instruction: "The user cancelled, or the link expired. Call connect_trips again for a new link only if they want one." };
      if (phase === "invited") return { url: origin + "/#" + challenge, instruction: "Open this one-use link on this computer within five minutes. Sign in and choose trips. After showing it, call connect_trips with wait true." };
      if (phase === "choosing") return { instruction: "The link is open. The user still has to choose trips and approve in the browser tab." };
      return { connected: phase === "approved", expires: new Date(until).toISOString() };
    },
    /** Until the user approves or ends it, or the time is up */
    wait(signal, ms = 45_000) {
      if (phase === "approved" || phase === "closed") return Promise.resolve();
      return new Promise((resolve) => {
        const timeout = setTimeout(done, ms);
        function done() {
          clearTimeout(timeout);
          waiting.delete(done);
          signal.removeEventListener("abort", done);
          resolve();
        }
        waiting.add(done);
        signal.addEventListener("abort", done, { once: true });
      });
    },
    request(name, args, signal) {
      if (phase !== "approved" || Date.now() >= until) return { error: "Use connect_trips and approve access in your browser first." };
      if (pending.size >= 8) return { error: "Too many pending reads. Try again shortly." };
      return new Promise((resolve) => {
        const id = randomUUID();
        const cancel = () => finish({ error: "Read cancelled." });
        const timeout = setTimeout(() => finish({ error: "Browser unavailable. Reconnect if the tab closed." }), 30000);
        function finish(result) {
          pending.delete(id);
          clearTimeout(timeout);
          signal.removeEventListener("abort", cancel);
          resolve(result);
        }
        pending.set(id, { request: { id, name, args }, finish, sent: false });
        signal.addEventListener("abort", cancel, { once: true });
        deliver();
      });
    },
  };
}
