# Troupe storage

A Cloudflare Worker in front of a private R2 bucket. It holds what the site and Firestore hold badly:

| What | Before | Here |
| --- | --- | --- |
| Reels (240p and 480p) | Not in git, so the GitHub Pages build had none | Uploaded once, downloaded by signed-in travelers through Trip downloads |
| Trip photos, tickets and screenshots | Base64 text inside Firestore documents, a third bigger, sharing its 1 GB | Real image files. Firestore is still used if an upload here fails |
| Guide and place photos, catalog, thumbnails | Files on GitHub Pages (about 85 MB) | Not moved. They're already free there and work offline |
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

## Google photos

Places without a free photo can show one from Google when they're opened. Google gives 1,000 a month free and
then charges, so the Worker stops at 900 a month, and 60 a day per person (`wrangler.jsonc`). Finding the place is
free without limit. Nothing from Google is stored, as its terms require. Off until there's a key:

1. In Google Cloud, turn on **Places API (New)**. It needs billing, even for free use.
2. Create an API key that can only use Places API (New). Nobody else sees it: it stays in the Worker.
3. Under Quotas for that API, limit photo requests to 100 a day, as a second line of defense.
4. `npx wrangler secret put GOOGLE_PLACES_KEY`, then `npx wrangler deploy`

`GET /v1/usage` with the admin token shows how many were used this month. This count only covers this Worker, so don't
use the key anywhere else.

## Setting it up

Steps 1 to 6 are done. The Worker is live at `https://troupe-storage.troupe-07d.workers.dev`, in its own
Cloudflare account named Troupe. To set it up somewhere else, change `account_id` in `wrangler.jsonc` and
run them all in this folder.

1. In the Cloudflare dashboard, open **R2** and activate it. It asks for a payment method even for free use.
2. `npm install`, then `npx wrangler login`
3. `npx wrangler r2 bucket create troupe-media`
4. `npx wrangler d1 create troupe-storage-ledger`, and add the `database_id` it prints to `wrangler.jsonc`
5. `npx wrangler d1 migrations apply troupe-storage-ledger --remote`
6. `npx wrangler deploy`, which prints the Worker's address
7. `npx wrangler secret put ADMIN_TOKEN`, with a long random password you keep. It allows reel uploads.
8. Set `NEXT_PUBLIC_STORAGE_URL` to the Worker's address, in `.env.local` and in the Actions variables of
   the repository that publishes the site (`rnadelinea/troupe`), then rebuild it.

If npm or wrangler stops on `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`, run `export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` first.

To update it, run steps 5 and 6 again.

A site at a new address has to be added to `ALLOWED_ORIGINS`.

## Uploading reels

Only upload clips you have permission to share. From the project folder, after `npm run reels:prepare`:

    STORAGE_URL=https://… ADMIN_TOKEN=… npm run reels:upload

Then commit `data/cloud-reels.json`, which tells the build what's stored.

`npm test` runs the Worker locally against stand-ins for Google and Firestore.
