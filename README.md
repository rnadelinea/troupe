# Troupe

**Troupe** is a lightweight, mobile-first collaborative trip planner built for planning multi-city trips with companions. It combines a Google Calendar–style multi-day itinerary, **real-time Firebase Firestore sync**, custom saved location lists, an English OpenStreetMap pin map, **\$0 Google Maps export**, **Klook** activity pricing lookup, and multi-currency budget estimates summarized in **PHP (`₱`)**.

**Live App:** [https://rnadelinea.github.io/troupe/](https://rnadelinea.github.io/troupe/)

---

## Key Features (Phase 1)

### Multi-City Calendar & Drag-and-Drop Itinerary
- **Tier Map:** In Explore, **Map** shows every place where it is, in its tier color, over Kansai's color-coded railway lines (© OpenStreetMap contributors, ODbL; rebuilt with `scripts/build-railways.mjs`).
- **Four Plan Views:** **Day** (stops with photos, transit you add and ideas nearby), **Schedule** (hourly timeline for one day), **Agenda** (the whole trip as a list) and **All days** (multi-column hourly grid with side-by-side overlap lanes).
- **Transit Suggestions:** Between two stops in Seoul, Busan, Osaka, Kyoto, Nagoya or Takayama, the plan offers the subway with its estimated daytime time and fare, and draws its transfers. In Seoul it also weighs up direct buses at that hour, and the transit form shows how long each takes. Walks to and from stations follow real streets to a numbered exit for places in Explore, and are estimated for others. The form fills in the time, line and fare between two stations. When the time isn't known well enough, nothing is offered. Built from open data by Seoul Metro, Busan Transportation Corporation and Korea National Railway (data.go.kr), the Seoul Metropolitan Government (bus times and fares), OpenStreetMap (walks) and Wikidata (CC0). The airport train, Shinbundang and Gyeongui–Jungang lines have no open timetable, so their times were read from Seoul Metro's route planner. In Japan, Kyoto's subway times come from the City of Kyoto's timetable, and those of Nagoya's Higashiyama, Meijo and Meiko lines from the City of Nagoya's. Osaka's, the rest of Nagoya's, and those of JR and the private railways around the three cities are worked out from distances and trains a day (Akira Nishizawa, gtfs-gis.jp), as stopping trains and without a fare. Where an express could be over 10 minutes quicker, nothing is offered. Buses in Nagoya and Takayama are the next one in the published timetable (City of Nagoya, Nohi Bus, Takayama City). Kyoto's and Osaka's buses, JR and private railways aren't covered.
- **Weather & Rainy-Day Backups:** Each day and stop shows its forecast, hour by hour, for the next 16 days (free from Open-Meteo, CC BY 4.0, for non-commercial use only). Each person can turn it off in their profile. A stop can keep one backup, picked in its sheet under **Rainy-day backup**. **Swap** puts it in at the same time, and **Undo** brings the first one back whole.
- **Multi-City Day Headers:** Tag each day with its city or transfer route (e.g., `Tokyo`, `Tokyo → Kyoto`, `Kyoto → Osaka`), add day-level notes, and pin all-day items like hotels or rail passes.
- **Ideas & Saved Places Beside the Plan:** Drag a place onto a day or hour, move stops across days, pull a stop's lower bar to change its length, or tap **+** to add it to the open day. Every change can be undone.
- **Notes on Every Stop:** Attach booking references, tips, or meeting reminders to each itinerary item.

### Custom Place Lists, English OSM Map & \$0 Google Maps Integration
- **Custom Location Lists & Templates:** Organize saved spots into custom lists with a live **Pin Color Picker** (8 presets + custom color picker), or one-tap add from 8 category templates (*Restaurants*, *Activities*, *Sights & Landmarks*, *Shopping*, *Cafes & Coffee*, *Hotels & Stays*, *Transit Hubs*, *Nightlife & Bars*).
- **Built-In English OpenStreetMap (`Map (OSM)`):** Powered by **MapLibre GL + OpenFreeMap** vector tiles (\$0, no API key) with runtime English label enforcement (`name:en`) so destinations like Japan and Korea always render in English.
- **\$0 Google Maps Viewing & `.KML` Export:** Open up to 10 stops from any list directly in Google Maps (`hl=en`), open individual pins in Google Maps, open directions for a ride (with Naver Map as a second choice in Korea), or export a folder-grouped **`.kml`** file for **Google My Maps** (viewable inside the native Google Maps app under **You → Maps**).

### Trip Details (Flights, Shared Reels/Links & Notes)
- **Flight Details:** Log outbound, return, or connecting flights with airline, flight number, route (`MNL → NRT`), times, terminal, baggage notes, and 1-tap **PNR copy**.
- **Shared Links & Reels Dump:** Drop Instagram and Facebook Reels, TikToks, YouTube vlogs, Klook links, or travel guides with category tags and notes.
- **Shared Trip Notes & Multi-Assignee Checklists:** Keep group-wide reminders (visa, eSIM, cash, luggage forwarding) and assign pre-trip or per-itinerary checklist items to multiple companions with per-person completion tracking (`2/4` done).

### Klook Activity Pricing & Multi-Currency PHP (`₱`) Summary
- Search for `Kansai` or `Da Nang` in Add Place → Klook, or paste an activity URL. Matching IDs use cached estimates. Confirm the date, package, pickup point and price on Klook before booking.
- `data/klook-listings.json` adds 1,451 indexed Klook activities, deduplicated by the numeric ID at the start of each slug. The source URL is `https://www.klook.com/activity/{slug}/`. Search results load in groups of 24. A destination can be a stop on a tour or its departure point. The regional search includes Mie.
- The index records sample USD package prices where available. Missing prices and map pins stay blank. Confirm the package and enter your budget manually for these activities. When the page provides no duration, planning defaults to one hour for transit and two hours otherwise.
- The 13 curated listings in `data/klook.json` use USD package estimates from public activity pages. Dates show when the snapshot was collected. Indexed pages can be older. Durations, map pins and group pricing are planning assumptions. The refresh command below only updates this curated file.
- To refresh a listing, save the visible English page text in USD as e.g. `./pages/13283.txt` and run `npm run klook:refresh -- ./pages 13283`. Where automated access is permitted, `npm run klook:refresh -- --live 13283` reads public HTML. Omit IDs to process all snapshot entries. Blocked or unmatched listings retain their previous values. Review changes before rebuilding.
- To add an activity, append a record with its numeric ID as a string, canonical activity URL, location, estimated duration, initial USD price and an exact standalone package heading in `anchor`. The importer reads the next standalone USD price and flags changes over 35% for review.
- **Multi-Currency → PHP (`₱`) Rollups:** Enter or fetch estimates in 12 currencies (`PHP`, `JPY`, `KRW`, `USD`, `SGD`, `THB`, `TWD`, `HKD`, `EUR`, `GBP`, `AUD`, `VND`) and automatically convert per-person and group totals to **PHP** using live exchange rates.
- **Overview Timeline & Responsive Table:** Review total stops, multi-currency breakdowns, and category rollups in either a chronological Timeline or a mobile-stacked Table view.

### Offline Summary Exports (PNG Cards, PDF & Calendar)
- **At-a-Glance PNG Cards:** Render crisp 1080px phone-friendly PNG summary cards (Full Trip Glance or individual Day cards) to save in your photo gallery for instant offline reference while traveling.
- **Offline Travel PDF:** Download a clean multi-page A4 `.pdf` itinerary with PHP multi-currency budget rollups, flights/PNRs, notes, and pre-trip checklists.
- **Calendar File (`.ics`):** Import every stop into a phone calendar in the destination's time zone, with an alert before the last train home.

### Japan Winter Guide & On-the-Day Tools
- **Place Guide:** Checked hours, access, closures, photos and links for winter spots around Kyoto, Nara, Osaka, Takayama, Shiga and Nagoya, shown on matching saved places, suggestions and stops.
- **Tickets:** Flights fill in from a boarding pass photo, screenshot, PDF or pasted email. Reading happens on the device (`src/lib/scan.ts`): the barcode first, then the printed text. The readers and barcode writer are copied into `public/scan/` before `dev` and `build`.
- **Bookings:** The Trip tab keeps pictures and PDFs of bookings. A PDF is saved as a picture of each page (the first 6), so it is shared and opens offline like any photo. When a PDF clearly names a hotel with check-in and check-out dates (`src/lib/stay-reader.ts`), the stay is filled in for you to check and add, with its address and exact spot on the map. The booking ID, phone, room, guests, cancellation terms and what to bring are kept on the booking and in the check-in’s notes. Card and member numbers aren’t.
- **Offline Passes & Stylized QR Codes:** Hold the centre **Reels** tab and drag up (or right on wide screens) to swap it to **Passes** (`#passes`). Works like a phone wallet: today's flights (plus any departing within 24 h), tickets and hotel are open cards you swipe through, and the rest stack below. A tapped card fills the screen in its own colour, with the code, its facts, and the other passes a swipe away. The code is always whole on screen, in its card's colour with small faces in the corners, and is read back before it is saved. Three friends hold on to its top edge and hop when it is tapped. Caches pass photos automatically in IndexedDB, keeps the screen awake while open, and scans QR/Aztec/PDF417/DataMatrix codes from the camera or a screenshot into compact offline-ready SVGs with no photo upload needed.
- **Optional Pass Lock (E2EE):** Editors can turn on a per-trip passphrase in **Passes → Pass lock** to encrypt saved QR/barcode payloads client-side with `AES-256-GCM` (`PBKDF2` SHA-256, 600,000 iterations). Keys stay non-extractable on each unlocked device so passes still open instantly offline at the gate. Photos and flight booking codes stay unencrypted, and older backups/exports aren't changed. Editors can still remove the lock or delete tickets, and phones on older app versions can add unencrypted tickets until they update (sealed automatically once an unlocked editor syncs).
- **Show Driver Card:** Open **Show driver** from any stop, place or tonight's hotel for a full-height high-contrast local-script name, address and polite phrase, using bundled Japan/Korea names, on-demand OpenStreetMap lookups cached locally, or editor corrections.
- **Trip downloads** — In Trip → Details, each traveler can save the guide photos for offline use. Packs cover the catalog countries for that trip and live in this browser’s Cache Storage. Reopening the app checks the media index. Updating reuses unchanged files. Removing a pack leaves trip records and personal attachments alone. This does not provide offline trip sync.
- **Reels** — Links only; no videos are stored. List an Instagram code under `reels` in `data/guide.json`. The page shows YouTube’s cover picture, or Instagram’s, TikTok’s or Facebook’s own embed enlarged to fill the screen, over the place’s photo. Tapping opens the original. A reel someone adds gets its title from YouTube, or from the caption the storage Worker finds (`cloudflare/src/reel.ts`). Covers from TikTok and Facebook are kept with the trip’s photos.
- **Admin media updates** — Rebuild and redeploy after changing the guide or photos. The build regenerates thumbnails and the media index.
- **Cloudflare storage (optional)** — Trip photos can live in a private R2 bucket, capped to stay inside the free allowance. Set it up with [cloudflare/README.md](cloudflare/README.md). Without `NEXT_PUBLIC_STORAGE_URL`, photos stay in Firestore.
- **Trip backups** — `npm run trips:backup` copies every trip in Firestore, with its photos, to a private folder on this computer, and keeps the last 14 days. `npm run trips:restore` lists them; adding a day and a trip's id makes a file for *Import a trip file*, which opens it as a new trip. It needs `TROUPE_BACKUP_DIR` in `.env.local`, a read-only service account key (role: Cloud Datastore Viewer) at `~/.config/troupe/firebase-backup-key.json`, and `npx wrangler login` in `cloudflare/`. Neither the key nor the folder may be inside a git repository.
- **Date Warnings:** Stops are flagged when a place is closed, or when they clash with a flight or the last train home.
- **Running Late:** Push back the rest of a day in one step, keep fixed bookings in place, and undo it.
- **Locked Stops:** Lock a stop you are sure of. Dragging, reordering and Running Late then leave its day and time alone. Lock a whole day by tapping its name: nothing can be added, moved or removed until it is unlocked.
- **Winter Starter Trip:** *Start from Japan Winter '27* in the trip switcher creates an editable copy of the route.

### Smart Manual Override + Re-Fetch
- **Never Locked to Auto-Fetch:** Manually override **budget** or **location** whenever auto-fetched data is inaccurate or you have a custom deal/transfer.
- **One-Tap Re-Fetch:** Manually edited fields display an `✎ Manual` badge alongside a **Re-fetch from Klook / Web / Internet** button so you can compare fresh live values before choosing **Apply Live** or **Keep Mine**.

### Companions & Activity Log
- **Invite Links (with Message) & Email Invitations:** Trip owners and editors can share an invite link (with a fixed invitation message, Copy, and native Share) or send an invite email directly via EmailJS.
- **Managing the Group:** In Trip → Group, the owner taps a companion to make them an editor or a viewer, hand the trip over, or remove them. Removing someone changes the invite link, and the owner can reset it any time. Everyone else can leave there. When the owner leaves, an editor takes over. Viewers can rank places but not change the trip; the app enforces that, `firestore.rules` doesn't.
- **Google Sign-In Required:** In builds with Firebase keys, the whole app sits behind Google sign-in, and `firestore.rules` refuses any other account. Your trips follow you across phones and computers. Builds without the keys have no accounts.
- **Locked Device Profiles:** Account emails come directly from your signed-in account — users can only update their own Display Name on their device (no manual user creation or switching into another companion's profile).
- **Full Change History:** Track who created lists, saved places, scheduled/moved itinerary items, edited notes, overrode fields, or re-fetched live data — complete with member filtering and **Undo**.

---

## Tech Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Styling:** Tailwind CSS v4 + native HTML `<dialog>` bottom sheets & container-query responsive tables
- **Maps:** MapLibre GL JS with OpenFreeMap vector tiles, Photon and Nominatim place search, Google Maps and NAVER Map directions links, and `.KML` export
- **Icons:** Lucide React
- **Real-Time Multi-User Sync:** Firebase Firestore (`onSnapshot`) + Firebase Auth (Google Sign-In only) with member-scoped `firestore.rules` (automatic offline fallback to `localStorage`)
- **Hosting (\$0):** Static Next.js export deployed via GitHub Actions to **GitHub Pages** (`https://rnadelinea.github.io/troupe/`)

---

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser (best experienced at a mobile viewport or on desktop).

### Available Scripts

```bash
npm run dev        # Start local Next.js development server
npm run typecheck  # Run TypeScript type checking (tsc --noEmit)
npm test           # Run unit tests with Node's built-in runner (Node 22.15+)
npm run test:e2e   # Run Playwright tests at phone size (first: npx playwright install chromium webkit)
npm run build      # Create production build
npm run start      # Run production server
```

### Scheduled data refreshes

In GitHub Actions, choose **Refresh Places Catalog** or **Refresh Transit** and select **Run workflow**. Check **Show changes without publishing** to see the changed files and source results in the run summary. Runs on branches other than `main` always use preview mode.

- **Places** runs daily at 03:17 UTC. Cities with at least 15 handpicked places skip web lookups. When one source fails, existing places keep their slots and the other source can fill gaps. The summary lists affected cities. If every live request fails, publication stops.
- **Transit** checks fares on Mondays at 02:20 UTC. On the second day of the month at 02:40 UTC it also rebuilds timetables, buses and walks. For a manual fare check, clear **Timetables, buses and walks too**. A failed part can leave the run red after other valid changes have published.

The workflows queue behind each other. If the source files changed on `main` during a refresh, rerun that workflow. If a data commit landed but the Pages dispatch failed, run **Deploy Troupe to GitHub Pages** on `main` directly. An unchanged refresh skips deployment.

---

## APIs and services

See the [master service inventory](docs/SERVICES.md) for endpoints, quotas, paid plans, free allowances, and trials.

---

## Project Structure

```text
src/
├── app/
│   ├── globals.css          # Tailwind theme mapping, native <dialog> & responsive table styles
│   ├── layout.tsx           # Root layout + PWA manifest metadata
│   └── page.tsx             # App entry point
├── components/
│   ├── TroupeApp.tsx        # Main workspace shell, state persistence, undo & activity logging
│   ├── Shell.tsx            # Navigation, filter bar, headers & account button
│   ├── PlanTab.tsx          # Plan views, day header and the place library beside it
│   ├── plan/                # Date grid, day list, schedule, all-days grid & day editor
│   ├── ExploreTab.tsx       # Guide and place suggestions by city
│   ├── SavedTab.tsx         # Custom location lists, templates, color picker & KML/Maps export
│   ├── PlaceSheet.tsx       # Photos, hours, warnings, lists and scheduling for one place
│   ├── PlacesMapView.tsx    # English OpenStreetMap vector pin map (MapLibre GL + OpenFreeMap)
│   ├── DetailsTab.tsx       # Flight logs, shared Reels/TikTok/link dump, trip notes & checklist
│   ├── OverviewTab.tsx      # PHP multi-currency KPIs, Timeline & responsive Table views
│   ├── ActivityTab.tsx      # Companions management, invite link & filterable Activity Log
│   ├── ChecklistSection.tsx # Reusable multi-assignee collaborative checklist with per-person ticks
│   ├── IdentityModal.tsx    # Locked per-device identity, invite join flow & 2-step profile switch
│   ├── ExportShareModal.tsx # Offline PNG glance cards, PDF itinerary & .ics calendar exporter
│   ├── AddPlaceModal.tsx    # Places search, Klook URL/search & custom place sheet
│   ├── GuideCard.tsx        # Hours, access, alerts and links from the place guide
│   ├── ReelsTab.tsx         # Feed of shared and guide reels
│   ├── RunningLateSheet.tsx # Push back the rest of a day
│   ├── ItemDetailModal.tsx  # 4-card detail sheet (category-aware Klook/budget, pin, travel, notes)
│   ├── NewTripModal.tsx     # Multi-city trip creator with starter category lists
│   └── ModalSheet.tsx       # Accessible native <dialog> bottom-sheet wrapper
├── styles/                  # Design tokens, fonts and per-screen styles
├── data/seed.ts             # Sample multi-city Japan trip, dated from today
├── lib/                     # Currency (PHP), travel heuristics, Google Maps/KML & templates
└── types/trip.ts            # TypeScript domain models & OverridableField provenance type
data/guide.json              # Winter guide entries, matched to catalog places by id
photos/guide/                # Guide photos. All of photos/ is in Cloudflare, not in git (cloudflare/README.md)
data/place-photos.json       # Checked Wikimedia Commons photos for catalog places, with credits
public/details/              # Photo credits, confirmed facts and bookings by city, made from data/ by scripts/place-details.mjs. The app loads those of a trip's cities
public/transit/              # Subway times and fares by city, made by scripts/build-transit.mjs, Seoul's buses, made by scripts/build-buses.mjs, Japan's subways, made by hand with scripts/build-japan-subways.mjs, and its buses, made by scripts/build-timed-buses.mjs, walks to station exits, made by scripts/build-walks.mjs, and dated fares, checked by scripts/check-fares.mjs. .github/workflows/refresh-transit.yml runs them all: fares weekly, the rest monthly. Timetable and bus files have an `until` date: past it the app stops suggesting, until they're rebuilt
photos/places/               # Those photos, named by catalog id
data/non-commercial-photos.json # Photos from other sites, with their pages. No free license: remove them before any commercial use
photos/non-commercial-photos/   # Those photos
tests/                       # Unit tests
e2e/                         # Playwright end-to-end tests, run against a build without accounts
```

---

## Roadmap (Phase 2+)

- Real-time multi-device sync & authentication (Supabase or Firebase)
- Official Klook Affiliate / Partner API integration
- Google Routes API option for live rail/subway line schedules
- Collaborative place voting, flight/hotel auto-import, and expense splitting
