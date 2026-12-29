import { project, summary } from "./view.mjs";

const MOST = 10;
const element = (id) => document.getElementById(id);
const status = element("status");
const problem = element("problem");
const signIn = element("signin");
const form = element("consent");
const stop = element("stop");
const challenge = location.hash.slice(1);
history.replaceState(null, "", "/");
// Each checkbox, with its trip's document and name
const choices = new Map();
const selected = new Map();
let key;
let auth;
let database;
let uid;
let ended = false;

/** Moves to the next screen: its heading and the line under it */
function show(title, line) {
  element("title").textContent = title;
  status.textContent = line;
  complain();
  scrollTo(0, 0);
  element("title").focus({ preventScroll: true });
}
function complain(text = "") {
  problem.textContent = text;
  problem.hidden = !text;
}
function busy(on) {
  signIn.disabled = on;
  element("busy").toggleAttribute("hidden", !on);
  element("google").toggleAttribute("hidden", on);
}
const written = (value) => new Date(value + "T00:00:00Z");
const dates = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
function when({ start, end }) {
  if (!start) return "";
  return end && end > start ? dates.formatRange(written(start), written(end)) : dates.format(written(start));
}
/** A trip's name over its cities and dates, as in the app's list of trips */
function named(info) {
  const text = document.createElement("span");
  const name = document.createElement("b");
  const about = document.createElement("span");
  name.textContent = info.title || "Untitled trip";
  about.className = "meta";
  about.textContent = [info.cities.join(" → "), when(info)].filter(Boolean).join(", ");
  text.append(name, about);
  return text;
}

async function post(path, body) {
  const response = await fetch("/" + path, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json", "X-Trip-Session": key || challenge },
    body: JSON.stringify(body), keepalive: path === "disconnect",
  });
  if (!response.ok) throw new Error("Connection expired");
  return response.json();
}

function disconnect(message = "You can close this tab.", title = "Sharing has ended") {
  if (ended) return;
  ended = true;
  if (key) void post("disconnect", {}).catch(() => {});
  selected.clear();
  choices.clear();
  element("choices").replaceChildren();
  element("shared").replaceChildren();
  if (auth) void auth.signOut().catch(() => {});
  form.hidden = stop.hidden = element("welcome").hidden = element("shared").hidden = true;
  show(title, message);
}

async function read(request) {
  if (ended || !auth.currentUser || auth.currentUser.uid !== uid) throw new Error("Account changed");
  const { name, args } = request;
  // The assistant supplies only a session handle. Document references originate in the member query.
  async function load(handle) {
    const ref = selected.get(handle);
    if (!ref) return;
    try {
      const snapshot = await ref.get({ source: "server" });
      const trip = snapshot.data();
      if (snapshot.exists && !snapshot.metadata.hasPendingWrites && Array.isArray(trip.memberUids) && trip.memberUids.includes(uid)) return trip;
    } catch (error) {
      if (error.code !== "permission-denied") throw error;
    }
    selected.delete(handle);
  }
  if (name === "list_my_trips") {
    const found = await Promise.all([...selected.keys()].map(async (handle) => {
      const trip = await load(handle);
      return trip && summary(trip, handle);
    }));
    return { trips: found.filter(Boolean), access: grants };
  }
  const trip = await load(args.trip_id);
  if (!trip) return { error: "Trip unavailable or access has ended." };
  return project(trip, name, args, grants);
}

let grants;
async function serve() {
  while (!ended) {
    const request = await post("next", {});
    if (!request.id) continue;
    // A dropped connection fails this one read. The next may work
    const result = await read(request).catch(() => ({ error: "Couldn’t load the trip. Check this computer’s internet connection and try again." }));
    if (ended || auth.currentUser?.uid !== uid) return disconnect();
    await post("answer", { id: request.id, result });
  }
}

form.onchange = () => {
  const boxes = [...choices.keys()];
  const count = boxes.filter((box) => box.checked).length;
  for (const box of boxes) box.disabled = count >= MOST && !box.checked;
  element("share").disabled = !count;
  element("share").textContent = !count ? "Choose a trip" : count === 1 ? "Share 1 trip" : "Share " + count + " trips";
};
form.onsubmit = async (event) => {
  event.preventDefault();
  if (ended || grants) return;
  const entries = [...choices].filter(([box]) => box.checked);
  if (entries.length < 1 || entries.length > MOST) return;
  for (const [, { ref, info }] of entries) {
    selected.set(crypto.randomUUID(), ref);
    const row = document.createElement("div");
    row.className = "pick";
    row.append(named(info));
    element("shared").append(row);
  }
  grants = { budget: element("budget").checked, checklist: element("checklist").checked };
  form.hidden = true;
  try {
    const { until } = await post("approve", {});
    if (ended) return;
    const end = new Date(until).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    element("shared").hidden = false;
    stop.textContent = "Stop sharing";
    show("Go back to your assistant", "Keep this tab open. Sharing ends at " + end + ".");
    setTimeout(() => disconnect("Time’s up. Ask your assistant for a new link to share again."), Math.max(0, until - Date.now()));
    await serve();
  } catch {
    disconnect("Ask your assistant for a new link to share again.");
  }
};
stop.onclick = () => grants ? disconnect() : disconnect("You can close this tab.", "Nothing was shared");
window.addEventListener("pagehide", () => disconnect());

const INVITE = "Sign in and pick the trips it can read for 15 minutes.";
signIn.onclick = async () => {
  busy(true);
  complain();
  try {
    const { user } = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    if (ended) return;
    uid = user.uid;
    status.textContent = "Loading your trips…";
    const result = await database.collection("trips").where("memberUids", "array-contains", uid).get({ source: "server" });
    if (ended) return;
    const found = result.docs
      .filter((doc) => doc.data().memberUids?.includes?.(uid))
      .map((doc) => ({ ref: doc.ref, info: summary(doc.data()) }))
      // The latest trip is the one most likely wanted
      .sort((a, b) => (b.info.start ?? "").localeCompare(a.info.start ?? ""));
    for (const one of found) {
      const box = document.createElement("input");
      box.type = "checkbox";
      const label = document.createElement("label");
      label.className = "pick";
      label.append(box, named(one.info));
      element("choices").append(label);
      choices.set(box, one);
    }
    if (!choices.size) return disconnect(user.email + " has no synced trips. Ask your assistant for a new link to try another account.", "No trips to share");
    element("welcome").hidden = true;
    form.hidden = stop.hidden = false;
    // Smaller, so more trips fit
    element("cards").dataset.small = "";
    show("Choose what to share", "Signed in as " + user.email + (choices.size > MOST ? ". Pick up to " + MOST + " trips." : ""));
  } catch (error) {
    if (ended) return;
    // Nothing is shared yet, so any of these can be tried again on the same link
    status.textContent = INVITE;
    complain(
      ["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error.code) ? "The Google window closed before you signed in."
        : error.code === "auth/popup-blocked" ? "Your browser blocked the Google window. Allow popups for this page and try again."
          : "Couldn’t sign in or load your trips. Check your connection and try again.");
    busy(false);
  }
};

try {
  const session = await post("claim", {});
  key = session.key;
  const app = firebase.initializeApp(session.config, crypto.randomUUID());
  auth = app.auth();
  database = app.firestore();
  await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
  status.textContent = INVITE;
  busy(false);
  setTimeout(() => { if (!grants) disconnect("Ask your assistant for a new one.", "This link has expired"); }, Math.max(0, session.until - Date.now()));
} catch {
  disconnect("Each link opens once. Ask your assistant for a new one.", "This link doesn’t work anymore");
}
