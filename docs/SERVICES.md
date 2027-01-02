# Troupe services

Checked 2026-12-29 · USD · **—** means no verified number · Paid prices are provider rates.

| Service | Function | Free quota / app cap | Paid / trial |
| --- | --- | --- | --- |
| [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) | Hosts the app | 1 GB site · 100 GB/month soft · 10 min deploy | — |
| [GitHub Actions](https://docs.github.com/en/actions/reference/limits) | Checks, builds, deploys, refreshes data | $0 public standard runners · 6 h/job · 1,000 token requests/h/repo · app jobs 60 min places, 45 min transit | — |
| [Cloudflare Workers](https://developers.cloudflare.com/workers/platform/pricing/) | Serves photos and looks up reel metadata | 100k requests/day · 10 ms CPU/request · 200k logs/day | $5/month includes 10M requests + 30M CPU-ms · $0.30/M extra requests · $0.02/M extra CPU-ms |
| [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) | Stores guide and trip photos | 10 GB-month · 1M Class A + 10M Class B/month · $0 egress | $0.015/GB-month → $0.0185 on Jan 1, 2027 for new or Mar 15 for existing subscriptions · $4.50/M Class A · $0.36/M Class B |
| Troupe storage API | Caps uploads and reel lookups | 8 GB total · 500 MB/user · 2 MB/image · 100k writes/month · 500 writes/user/day · 100 reel lookups/user/day | — |
| [Cloudflare D1](https://developers.cloudflare.com/d1/platform/pricing/) | Counts storage use, uploads and reel lookups | 5M rows read/day · 100k written/day · 5 GB · 10 databases | Workers Paid includes 25B reads/month, 50M writes/month and 5 GB · $0.001/M extra reads · $1/M extra writes · $0.75/GB-month extra |
| [Firebase Auth](https://firebase.google.com/docs/auth/limits) | Google sign-in and token verification | $0 standard social sign-in · 100 new accounts/IP/h · Identity Platform Spark 3,000 active users/day | [Identity Platform Blaze](https://firebase.google.com/docs/auth/) includes 50k active users/month |
| [Cloud Firestore](https://firebase.google.com/docs/firestore/quotas) | [Creates trips](https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/createDocument), syncs and backs them up, checks membership, stores fallback photos | 1 GiB · 50k reads/day · 20k writes/day · 20k deletes/day · 10 GiB outbound/month | Regional Blaze rates · [eligible Google Cloud trial](https://cloud.google.com/free/docs/free-cloud-features) $300/90 days |
| [Cloud Storage for Firebase](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) | Bucket setting in app config | Varies by bucket | Blaze required |
| [EmailJS](https://www.emailjs.com/pricing/) | Sends trip invites | 200 requests/month · 2 templates · [1 request/s](https://www.emailjs.com/docs/rest-api/send/) | $9/2k · $15/5k · $40/25k per month |
| [Open-Meteo](https://open-meteo.com/en/pricing) | Forecasts weather for trip days and stops | Noncommercial · 600/min · 5k/h · 10k/day · 300k/month · app batches 50 locations and caches 1 h | Commercial plans include 1M, 5M or 50M+ calls/month |
| [ExchangeRate-API](https://www.exchangerate-api.com/docs/free) | Converts prices to PHP | Open endpoint updates daily · separate keyed free plan 1,500 requests/month | [$10/30k or $30/125k per month · 14-day Pro trial](https://www.exchangerate-api.com/) |
| [OpenFreeMap](https://openfreemap.org/) | Serves map tiles | $0 · unlimited published requests | — |
| [Photon](https://github.com/komoot/photon#demo-server) | Searches places and cities | $0 demo · occasional use | — |
| [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | Fallback place search and on-demand local-script lookup for driver cards | $0 · 1 request/s maximum · autocomplete prohibited | — |
| [Overpass](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) and [Private.coffee](https://overpass.private.coffee/) | Finds places and station exits | $0 · main host guidance 10k requests/day and 1 GB/day · mirror fair use | — |
| [FOSSGIS Valhalla](https://valhalla.github.io/valhalla/#demo-server) | Calculates walking times to stations | $0 public demo · app waits 1 s between lookups | — |
| [Wikipedia and Wikimedia Commons](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits) | Finds places, photos and credits | $0 · 10 requests/min unidentified · 200/min for browsers or identified bots | — |
| [Korea Public Data Portal](https://www.data.go.kr/) and [Seoul Open Data](https://data.seoul.go.kr/) | Downloads timetables, bus data and fares | $0 public downloads | — |
| [GTFS Data Repository](https://gtfs-data.jp/), [BODIK](https://data.bodik.jp/) and [Kanazawa Open Data](https://catalog-data.city.kanazawa.ishikawa.jp/) | Download bus timetables for Takayama, Nagoya and Kanazawa | $0 public downloads · CC BY 4.0 | — |
| Osaka Metro, Kyoto City and Nagoya City | Fare pages, read weekly to catch a change | $0 public pages | — |
| [City of Kyoto open data](https://data.city.kyoto.lg.jp/dataset/00692/) | Supplies the bundled subway timetable | $0 public downloads · CC BY 4.0 | — |
| [gtfs-gis.jp](https://gtfs-gis.jp/railway_honsu/) | Supplies bundled train counts and distances for Japan's subways | CC BY 4.0 | — |
| [Wikidata](https://www.wikidata.org/), Korea National Railway and Seoul Metro | Supply bundled station, timetable and local-script place name data | $0 CC0 | — |
| Google Maps and NAVER Map | Open directions | — | — |
| YouTube, Instagram, Facebook and TikTok | Display embeds, covers and reel metadata | — | — |
| Klook | Opens activity listings and refreshes price snapshots | — | Booking prices vary |
| Gmail compose and mailto | Open invite drafts | — | — |
| npm registry and Node.js downloads | Supply build dependencies and runtime | $0 public downloads | — |
| Guide MCP | Checks guide sources and image credits | — | — |
| [Private Trip MCP](TRIP-MCP.md) | Reads approved trip plans through [Firebase Auth](https://firebase.google.com/docs/auth/web/google-signin) and [Firestore](https://firebase.google.com/docs/firestore/security/rules-query) | 5 min to connect · 15 min/session · 10 trips/session · 8 pending reads | — |
| Local sync and export | Syncs rooms and photos, exports trips and scans tickets | 500 rooms · 60k cells and 1,000 photos/room · 8 MiB sync body · 700 KiB photo body | — |
