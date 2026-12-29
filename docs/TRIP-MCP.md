# Private Trip MCP

`troupe-live-trips` reads selected synced trips through a browser tab on the same computer as the local MCP client. It uses the Troupe Google sign-in and Firestore membership rules. Guide maintenance and local JSON export readers are separate servers.

## Connect

1. Use Node 22 or later and install the app dependencies with `npm ci`. The server loads the Firebase browser scripts from this checkout.
2. Supply the Troupe web app's public `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` in the environment, `.env.trips.local`, or `.env.local`, in that order of precedence. Use the project `troupe-trip-planner` and its `troupe-trip-planner.firebaseapp.com` auth domain. Keep credentials out of configuration and chat.
3. Use the repository's `.mcp.json` or register the stdio command `node <absolute-path-to-repo>/mcp/trips/server.mjs` in your MCP client. Reload the client after registration.
4. Ask the assistant to call `connect_trips`. Open the one-use localhost link within five minutes on this computer, sign in with Google, choose up to ten trips and click **Share**. The browser must allow the Google sign-in popup. The assistant can call `connect_trips` again with `wait` set to true, which returns once you approve or after 45 seconds.
5. Keep the tab open while using the tools. Click **Stop sharing**, close the tab, or call `disconnect_trips` to end access. Approval expires after 15 minutes. A new connection gets new trip IDs.

## Read a plan

| Tool | Result |
| --- | --- |
| `list_my_trips` | Approved trips with temporary IDs, titles, dates and cities, and whether costs and checklists are shared |
| `get_trip_plan` | Up to seven days at a time with cities, stops, rides, hotel check-ins, rainy-day backups, last trains, local times and flights on their departure dates |
| `get_day_plan` | One day, numbered from 1 |
| `get_saved_places` | Names, cities, categories, duration estimates and whether each is planned. Set `unplanned_only` to true to see the rest |
| `analyze_itinerary` | One conflict per overlapping timed stop, including overnight stops, plus stops still going when a flight departs and days with nothing planned. Uses local schedule times and excludes all-day entries |
| `get_trip_budget` | Optional group and per-person estimates by currency and category, including flight fares, and how many stops have no cost |
| `get_trip_checklist` | Optional trip and stop tasks. Set `pending_only` to true to see unfinished tasks |

Pass `trip_id` from `list_my_trips` to each trip tool. For paginated tools pass `next_offset` back as `offset`. Saved places and checklist pages contain up to 50 entries. Any page ends early at about 40,000 characters, and the analysis lists up to 50 conflicts of each kind beside their totals. The analysis uses recorded times and durations. It cannot account for unrecorded travel, time-zone changes or opening hours.

## Privacy and access

The local server opens a random IPv4 loopback port on demand. A single-use link starts consent. The tab then uses a separate session key, and the server checks the host and origin on every browser request carrying data. Up to eight reads can wait for a response. A read that fails because the connection dropped can be tried again. An expired approval or a closed tab needs a new link.

The page uses the app's own stylesheets from `src/styles`, served from this checkout. Its drawings are copied from `src/lib/place-art.ts`.

The Firebase client holds sign-in state in browser memory. The browser fetches the account's trip documents to display the selection and requests each approved trip from the server again for every read. This uses the project's regular Firestore read allowance. The assistant receives only the fields listed above. The browser keeps Firebase tokens, document references, member identities, invite codes, booking references, general notes, links and attachments out of tool results.

Only grant access to a trusted client. Titles, stop names, saved place names and optional checklist text may contain private details supplied by travelers. Treat those strings as untrusted data. Closing the session ends future access. Prior responses can remain in chat history or client logs.

[Firebase sign-in persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence) · [Firestore membership queries](https://firebase.google.com/docs/firestore/security/rules-query)
