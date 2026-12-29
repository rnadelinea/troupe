# Troupe

Mobile-first group trip planner. Next.js 15 static export, React 19, Firebase, no server. Features are described in `README.md`.

## Commands

- `npm run typecheck` and `npm test`: run both before every commit
- `npm run dev`. It shares `.next` with `npm run build`, so stop one before the other
- `npm run test:e2e`: builds without accounts and runs `e2e/` in Chromium and WebKit at phone size. Stop `npm run dev` first. Pull requests and the deploy run it too
- A push to `main` tests, builds and deploys to https://rnadelinea.github.io/troupe/ in a few minutes

The unit tests don't draw components, and `e2e/` covers only the main flows. After changing one, open the app with a saved trip and use it at phone size.

## Where things are

| To change | Look in |
| --- | --- |
| What an edit does (stops, places, flights, members) | `src/lib/edits/` |
| Trip state, saving, undo, sign-in, joining, tabs | `src/components/TroupeApp.tsx` |
| Switching, deleting and leaving trips | `src/components/TripSwitcher.tsx` |
| The plan and its views | `src/components/PlanTab.tsx`, `src/components/plan/` |
| Dragging and swiping | `src/components/plan/drag.ts`, `src/lib/use-day-swipe.ts` |
| Any sheet | `src/components/ModalSheet.tsx` |
| Explore | `ExploreTab.tsx`, `ExploreBrowse.tsx`, `src/lib/use-catalog.ts` |
| Photos, facts and bookings of places | `src/lib/place-details.ts` loads them by city, from `scripts/place-details.mjs`. A component that shows them calls `usePlaceDetails()` |
| Transit times and fares (subway in Seoul, Busan, Osaka, Kyoto and Nagoya, buses in Seoul, Nagoya and Takayama) | `src/lib/transit.ts`, `buses.ts` and `timed-buses.ts` (published timetables) each find a way, `fares.ts` prices it for the day, `suggest-ride.ts` picks between them, `transit-net.ts` loads `public/transit/`, from `scripts/build-transit.mjs`, `build-buses.mjs`, `build-timed-buses.mjs`, `build-walks.mjs` and `check-fares.mjs`, which `refresh-transit.yml` runs, and `build-japan-subways.mjs`, run by hand. `build-kyoto-buses.mjs` waits for an `ODPT_TOKEN`, and its licence allows only averages in public files. Unsure means no suggestion |
| Weather on days and stops | `src/lib/weather.ts` reads a forecast, `use-weather.ts` loads and keeps it, `plan/Weather.tsx` draws it. No forecast means no icon |
| Passes, stylized QR codes and Show driver card | `src/lib/passes.ts`, `src/lib/pass-code.ts`, `src/lib/pass-lock.ts`, `src/lib/local-name.ts`, `src/lib/wallet.ts` (which cards, their order, words and colours), `card-lift.ts`, `CenterTab.tsx`, `PassesTab.tsx`, `WalletCards.tsx`, `PassViewer.tsx`, `PassCode.tsx`, `PassUnlock.tsx`, `PassLockSheet.tsx`, `AddTicketSheet.tsx`, `DriverCard.tsx`, `src/styles/passes.css`, `data/place-local-names.json` |
| A stop's rainy-day backup and Swap | `withBackupIn` in `src/lib/stops.ts`, `BackupPicker.tsx`, `handleSwapBackup` in `edits/plan.ts` |
| What happens to a ride when a place next to it changes | `src/lib/ride-ends.ts`, which `mutateActiveTrip` runs after every edit |
| Directions in Google Maps and Naver Map | `src/lib/map-links.ts`. Plain links only: map APIs cost money |
| Live sharing | `src/lib/sync/` |
| Trip types | `src/types/trip.ts` |
| The startup characters and loading dots | `Opening.tsx`, `Dots.tsx`, and `scripts/opening-scenes.mjs`, which writes `opening-scenes.css` |
| Shared motion | `src/lib/motion.ts`, `src/styles/motion.css` |

## Read these in parts, never whole

- `src/components/TroupeApp.tsx`: search for `function handle` and read the one you need
- `src/lib/place-art.ts`: 190 KB of drawings. Components get them from `use-place-art.ts`, so they stay out of the first load
- `data/*.json`, `public/catalog/*.json`, `public/rail/*`: query them with a short Node script

## How edits work

- Every trip edit goes through `mutateActiveTrip`, which saves, syncs and adds the undo step. One action is one call
- Put the rule in a pure function in `src/lib` with a test, as in `stops.ts`. Its handler goes in `src/lib/edits/`, which adds the history line and the message
- Hooks go above every early return in `TroupeApp`. One below them crashes the app when a saved trip opens
- Viewers can't edit. `useCanEdit()` says who can
- Handlers passed to memoized views go through `steady()`

## Style

- Colors, spacing and easing come from the variables in `src/styles/base.css`
- Every animation has to stop for reduced motion: `calm()` in code, the media query in CSS
- Plain, short wording on screen. No new visible control where an existing sheet or gesture can hold it
- Comments say why, in a line
