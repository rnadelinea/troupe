import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { parseEnv } from "node:util";

const secret = () => randomBytes(32).toString("hex");
const root = new URL("../../", import.meta.url);
const assets = new Map([
  ["/", "mcp/trips/connect.html"],
  ["/connect.mjs", "mcp/trips/connect.mjs"],
  ["/view.mjs", "mcp/trips/view.mjs"],
  ...["app", "auth", "firestore"].map((name) => ["/" + name + ".js", "node_modules/firebase/firebase-" + name + "-compat.js"]),
]);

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
  if (get("PROJECT_ID") !== projectId || get("AUTH_DOMAIN") !== authDomain || !get("API_KEY") || !get("APP_ID")) {
    throw new Error("Missing Troupe web configuration");
  }
  return { projectId, authDomain, apiKey: get("API_KEY"), appId: get("APP_ID") };
}

const policy = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com",
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.googleapis.com https://apis.google.com",
  "frame-src https://troupe-trip-planner.firebaseapp.com https://accounts.google.com",
  "style-src 'unsafe-inline'", "img-src 'self' data: https://www.gstatic.com",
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

  function close() {
    if (phase === "closed") return;
    phase = "closed";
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
      const file = readFileSync(new URL(assets.get(req.url), root));
      res.setHeader("Content-Type", req.url === "/" ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8");
      return res.end(file);
    }
    if (req.method !== "POST" || req.headers.origin !== origin || req.headers["content-type"] !== "application/json") return send(res, {}, 403);
    const token = req.headers["x-trip-session"];
    if (req.url === "/claim" && phase === "invited" && token === challenge) {
      phase = "choosing";
      return send(res, { key, config: settings });
    }
    if (token !== key || phase === "invited") return send(res, {}, 403);
    if (req.url === "/disconnect") {
      send(res);
      return close();
    }
    if (req.url === "/approve" && phase === "choosing") {
      phase = "approved";
      expire(15 * 60_000);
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
      if (phase === "invited") return { url: origin + "/#" + challenge, instruction: "Open this one-use link on this computer within five minutes. Sign in and choose trips." };
      if (phase === "choosing") return { instruction: "Finish approval in the browser tab." };
      return { connected: phase === "approved", expires: new Date(until).toISOString() };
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
