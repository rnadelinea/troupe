# Private Trip MCP

`troupe-live-trips` reads selected synced trips through a browser tab on the same computer as the local MCP client. It uses the Troupe Google sign-in and Firestore membership rules. Guide maintenance and local JSON export readers are separate servers.

## Connect

1. Use Node 22 or later and install the app dependencies with `npm ci`. The server loads the Firebase browser scripts from this checkout.
2. Supply the Troupe web app's public `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_APP_ID`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` in the environment, `.env.trips.local`, or `.env.local`, in that order of precedence. Use the project `troupe-trip-planner` and its `troupe-trip-planner.firebaseapp.com` auth domain. Keep credentials out of configuration and chat.
3. Use the repository's `.mcp.json` or register the stdio command `node <absolute-path-to-repo>/mcp/trips/server.mjs` in your MCP client. Reload the client after registration.
4. Ask the assistant to call `connect_trips`. Open the one-use localhost link within five minutes on this computer, sign in with Google, choose up to ten trips and approve access. The browser must allow the Google sign-in popup.
5. Keep the tab open while using the tools. Click **Disconnect**, close the tab, or call `disconnect_trips` to end access. Approval expires after 15 minutes. A new connection gets new trip IDs.

## Read a plan

| Tool | Result |
| --- | --- |
| `list_my_trips` | Approved trips with temporary IDs, titles and dates |
| `get_trip_plan` | Seven days at a time with cities, stops, local times and flights on their departure dates |
| `get_day_plan` | One day, numbered from 1 |
| `get_saved_places` | Names, cities, categories and duration estimates |
| `analyze_itinerary` | One conflict per overlapping timed stop, including overnight stops. Uses local schedule times and excludes flights and all-day entries |
| `get_trip_budget` | Optional group and per-person estimates by currency, including flight fares |
| `get_trip_checklist` | Optional trip and stop tasks. Set `pending_only` to true to see unfinished tasks |

Pass `trip_id` from `list_my_trips` to each trip tool. For paginated tools pass `next_offset` back as `offset`. Saved places and checklist pages contain up to 50 entries. The analysis uses recorded times and durations. It cannot account for unrecorded travel, time-zone changes or opening hours.

## Privacy and access

The local server opens a random IPv4 loopback port on demand. A single-use link starts consent. The tab then uses a separate session key, and the server checks the host and origin on every browser request carrying data. Up to eight reads can wait for a response. Missing connectivity or expired approval requires a fresh connection.

The Firebase client holds sign-in state in browser memory. The browser fetches the account's trip documents to display the selection and requests each approved trip from the server again for every read. This uses the project's regular Firestore read allowance. The assistant receives only the fields listed above. The browser keeps Firebase tokens, document references, member identities, invite codes, booking references, general notes, links and attachments out of tool results.

Only grant access to a trusted client. Titles, stop names, saved place names and optional checklist text may contain private details supplied by travelers. Treat those strings as untrusted data. Closing the session ends future access. Prior responses can remain in chat history or client logs.

[Firebase sign-in persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence) · [Firestore membership queries](https://firebase.google.com/docs/firestore/security/rules-query)
