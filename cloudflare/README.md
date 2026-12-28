# Troupe storage

A Cloudflare Worker in front of an R2 bucket. It holds what the site and Firestore hold badly:

| What | Before | Here |
| --- | --- | --- |
| Trip photos, tickets and screenshots | Base64 text inside Firestore documents, a third bigger, sharing its 1 GB | Real image files. Firestore is still used if an upload here fails |
| Guide and place photos, with their thumbnails | Files on GitHub Pages, about 340 MB of its 1 GB | Public, under `photos/`. Only the admin can change them |
| Catalog and other site files | GitHub Pages | Not moved. They're small, and work offline |
| Trips, members, changes | Firestore | Not moved. They need its live updates and rules |

## Staying free

R2 doesn't stop at its free allowance; it bills. So the Worker stops first (`wrangler.jsonc`):

| Free each month | What holds it |
| --- | --- |
| 10 GB stored | Uploads stop at 8 GB, and at 500 MB per person |
| 1 million writes | Uploads stop at 100,000 a month, and at 500 a day per person |
| 10 million reads | The free Workers plan stops at 100,000 requests a day, one read each at most |

This holds while the account is on the **Workers Free** plan, and nothing else in the account uses much R2.
Files put in the bucket another way, such as the dashboard or `wrangler r2 object put`, aren't counted.
As a second line of defense, add a budget alert under Billing in the dashboard.

Trip photos are checked against `firestore.rules`: the Worker asks Firestore for the trip as the person
asking, so only members get in. Saving a photo costs one Firestore read. Looking at them costs about one a minute per trip, since the Worker
remembers the answer that long, and phones then keep a copy. Only the trip's owner can delete all its photos.

## Setting it up

Steps 1 to 6 are done. The Worker is live at `https://troupe-storage.troupe-07d.workers.dev`, in its own
Cloudflare account named Troupe. To set it up somewhere else, change `account_id` in `wrangler.jsonc` and
run them all in this folder.

1. In the Cloudflare dashboard, open **R2** and activate it. It asks for a payment method even for free use.
2. `npm install`, then `npx wrangler login`
3. `npx wrangler r2 bucket create troupe-media`
4. `npx wrangler d1 create troupe-storage-ledger`, and add the `database_id` it prints to `wrangler.jsonc`
5. `npx wrangler d1 migrations apply troupe-storage-ledger --remote`
6. `npm run deploy`, which sends both Workers and prints the storage Worker's address
7. `npx wrangler secret put ADMIN_TOKEN`, with a long random password you keep. It allows admin uploads.
8. Set `NEXT_PUBLIC_STORAGE_URL` to the Worker's address, in `.env.local` and in the Actions variables of
   the repository that publishes the site (`rnadelinea/troupe`), then rebuild it.

If npm or wrangler stops on `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, run `export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` first.

To update it, run steps 5 and 6 again. For the reel lookup alone, `npx wrangler deploy -c wrangler.reels.jsonc`.

A site at a new address has to be added to `ALLOWED_ORIGINS`.

## The guide's photos

`data/photos.json` lists every photo and thumbnail with its size and version. The files are in
`photos/`, which git ignores. On a new computer, `npm run photos:download` fills it.

To add or change some, put them in `photos/places/` (or `photos/guide/`, `photos/non-commercial-photos/`), then:

1. `node scripts/thumbnail-assets.mjs` and `npm run photos:colors`
2. `npm run photos:index`, which updates the list
3. `npm run photos:upload`, which stores what is missing or changed and checks every file against the list

The upload reads the admin password from `~/.config/troupe/admin-token`. It belongs there and in the Worker's
`ADMIN_TOKEN`, never in this repository. Phones may show a changed photo's old version for up to a week.

The app gets its photos here. `NEXT_PUBLIC_PHOTOS_URL` changes the address.

`npm test` runs the Worker locally against stand-ins for Google and Firestore.

`GET /v1/reel?url=` finds the caption, cover and full link of an Instagram, TikTok or Facebook video for someone signed in,
up to `MAX_USER_REELS_PER_DAY`. A second Worker, `troupe-reels`, asks those sites from near Tokyo, since Facebook wants
a sign-in when asked from Singapore. Only the storage Worker can reach it. When a site changes its page or blocks the
Worker, the caption is empty and the app names the reel after its creator or whoever added it.
