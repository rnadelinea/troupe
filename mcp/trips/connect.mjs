import { project, summary } from "./view.mjs";

const element = (id) => document.getElementById(id);
const status = element("status");
const signIn = element("signin");
const form = element("consent");
const stop = element("stop");
const challenge = location.hash.slice(1);
history.replaceState(null, "", "/");
const choices = new Map();
const selected = new Map();
let key;
let auth;
let database;
let uid;
let ended = false;

async function post(path, body) {
  const response = await fetch("/" + path, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    headers: { "Content-Type": "application/json", "X-Trip-Session": key || challenge },
    body: JSON.stringify(body), keepalive: path === "disconnect",
  });
  if (!response.ok) throw new Error("Connection expired");
  return response.json();
}

function disconnect(message = "Disconnected. You can close this tab.") {
  if (ended) return;
  ended = true;
  if (key) void post("disconnect", {}).catch(() => {});
  selected.clear();
  choices.clear();
  element("choices").replaceChildren();
  if (auth) void auth.signOut().catch(() => {});
  form.hidden = signIn.hidden = stop.hidden = true;
  status.textContent = message;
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
    const trips = [];
    for (const handle of selected.keys()) {
      const trip = await load(handle);
      if (trip) trips.push(summary(trip, handle));
    }
    return { trips };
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
    const result = await read(request);
    if (ended || auth.currentUser?.uid !== uid) return disconnect();
    await post("answer", { id: request.id, result });
  }
}

form.onchange = () => {
  const count = [...choices.keys()].filter((box) => box.checked).length;
  element("share").disabled = count < 1 || count > 10;
  if (count > 10) status.textContent = "Select up to 10 trips.";
};
form.onsubmit = async (event) => {
  event.preventDefault();
  if (ended || grants) return;
  const entries = [...choices].filter(([box]) => box.checked);
  if (entries.length < 1 || entries.length > 10) return;
  for (const [, ref] of entries) selected.set(crypto.randomUUID(), ref);
  grants = { budget: element("budget").checked, checklist: element("checklist").checked };
  form.hidden = true;
  try {
    const { until } = await post("approve", {});
    status.textContent = "Sharing " + selected.size + " trip(s) until " + new Date(until).toLocaleTimeString() + ". Return to your assistant.";
    setTimeout(() => disconnect(), Math.max(0, until - Date.now()));
    await serve();
  } catch {
    disconnect("Access ended. Reconnect from your assistant to continue.");
  }
};
stop.onclick = () => disconnect();
window.addEventListener("pagehide", () => disconnect());

signIn.onclick = async () => {
  signIn.disabled = true;
  try {
    const { user } = await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
    if (ended) return;
    uid = user.uid;
    signIn.hidden = true;
    stop.hidden = false;
    status.textContent = "Loading trips…";
    const result = await database.collection("trips").where("memberUids", "array-contains", uid).get({ source: "server" });
    if (ended) return;
    for (const doc of result.docs) {
      const trip = doc.data();
      if (!Array.isArray(trip.memberUids) || !trip.memberUids.includes(uid)) continue;
      const box = document.createElement("input");
      box.type = "checkbox";
      const label = document.createElement("label");
      const info = summary(trip);
      label.append(box, info.title + " · " + (info.start ?? "") + " – " + (info.end ?? ""));
      element("choices").append(label);
      choices.set(box, doc.ref);
    }
    status.textContent = choices.size ? "Signed in as " + user.email + ". Select up to 10 trips." : "This account has no shared or synced trips.";
    form.hidden = !choices.size;
  } catch (error) {
    if (ended) return;
    if (error.code === "auth/popup-closed-by-user" || error.code === "auth/popup-blocked") {
      status.textContent = "Allow the Google sign-in popup and try again.";
      signIn.disabled = false;
    } else disconnect("Couldn’t verify this Google account or load trips. Reconnect from your assistant.");
  }
};

try {
  const session = await post("claim", {});
  key = session.key;
  const app = firebase.initializeApp(session.config, crypto.randomUUID());
  auth = app.auth();
  database = app.firestore();
  await auth.setPersistence(firebase.auth.Auth.Persistence.NONE);
  status.textContent = "Sign in to choose which trips the assistant can read.";
  signIn.disabled = false;
  setTimeout(() => { if (!grants) disconnect("This invitation expired. Request a new connection."); }, 300_000);
} catch {
  disconnect("This connection is invalid or expired. Request a new link from your assistant.");
}
