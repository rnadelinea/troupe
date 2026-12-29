# Guide MCP server

Lets AI agents research and maintain the travel guide. Plain Node 22+: `mcp/server.mjs`. It needs no packages, except the app's own `pdfjs-dist` to read PDFs. Without it, PDFs count as unreadable.

It speaks MCP 2026-07-28, and the older versions with a handshake back to 2024-11-05.

## Connect

Claude Code picks up `.mcp.json` in this repo and asks once whether to trust it. Elsewhere:

    claude mcp add troupe-guide -- node <repo>/mcp/server.mjs

The old `trip-guide` server edits the old app. Don't mix them up.

## How an update works

Run the `update_content` prompt (or just ask). A strong model researches with web search, a second agent tries to disprove every claim, then the main agent writes with `update_facts`. The server trusts neither of them. It downloads the cited page itself and publishes a fact only if:

- the exact quote is on the page, and not cut out of a longer number or time
- the quote states the value (time, price with currency, weekday, dates, booking)
- the page is on the place's official site, set the first time and changed only with a reason. Listings, encyclopedias, blogs, social and booking sites are never official
- two different agents are named, as researcher and checker

A different value already there comes back as old and new, and needs `replace: true`. Pages the server can't read (scans, JavaScript, blocked) are saved as unverified and hidden; `human_decision` publishes one only when the user decided it. Hacked pages are refused and flagged. `monthly_recheck` refreshes what still holds and hides what doesn't. Facts that can't be reached for 90 days are hidden too.

Quotes are understood in English, Japanese, Korean, Chinese, Vietnamese, French, Italian, Spanish, Catalan, Indonesian, Malay and Thai. Prices can only be in a currency the app shows (`CURRENCY_META`), so rupiah, ringgit and pataca are refused.

`search_places` accepts words from the name, ID, city, country or address. An exact ID or name takes priority over popularity. Combine a query such as `Japan shrine` with `city` or `needs` to narrow the results. Omit the query to browse by popularity. Pass `next_offset` back as `offset` for the next page.

`search_places` with `needs: "expired"` lists places whose season or closing dates are over. `coverage` reports percentages by city or country. `check_guide` flags conflicting venue hours and skips separately labeled lists of shuttle departures.

## What it can't promise

- PDF tables lose their columns, so a price can sit next to the wrong ticket. The checking agent has to look at the PDF itself.
- Agent names are self-declared. This guards against mistakes, not a client that lies.
- It proves the page says the words, not that the meaning is right. A quote for the wrong ticket, season or hall can pass; the checking agent and the pull request are there for that. `from`, `to`, `covers`, the choice of booking value and good_to_know are not provable from a quote.
- The first official site is the agents' choice, apart from the denylist. Look at new ones in the pull request.
- Your confirmation for `human_decision` is asked in your own app when it supports MCP elicitation. Otherwise the server has only the agent's word, and records that as `asked: false`.

## Files, all in data/

| File | What |
| --- | --- |
| `place-facts.json` | Published facts. The app reads this |
| `place-overlay.json` | Added, edited and retired places, their text and photo credits. Appears with the first change |
| `place-photos-new/` | New photos as downloaded, waiting to become `photos/places/<id>.webp` |
| `place-review.json` | Unverified, stale and hacked. Never shown in the app |
| `.guide-mcp/` | Lock, undo history, unfinished saves. Ignored by git |

There is no publish tool. Commit the files and open a pull request as usual.

## Showing it in the app

```ts
// place-facts.json
{ version: 1, places: { [placeId]: {
  official: string | null,                  // "example.jp"
  facts: { [field]: Array<{                 // open close last_entry always_open closed_days closed_dates price booking good_to_know
    value,                                  // "09:00" | true | number[] | string[] | { amount, currency, covers } | string
    from?, to?,                             // YYYY-MM-DD, for seasonal values
    url?, quote?, checked,                  // quote is evidence, never show it
    researched_by?, checked_by?,
    by_user?: { note, asked } }> } } } }    // the user's own decision, not verified
```

```ts
import factsJson from "../../data/place-facts.json";

type Fact = { value: unknown; from?: string; to?: string; url?: string; checked: string; by_user?: object };
const PLACES = factsJson.places as unknown as Record<string, { facts: Record<string, Fact[]> }>;

/** What is known for a date: a dated value wins over the usual one. Prices can be several. */
export function placeFacts(id: string, date: string): Record<string, Fact[]> {
  const out: Record<string, Fact[]> = {};
  for (const [field, list] of Object.entries(PLACES[id]?.facts ?? {})) {
    const valid = list.filter((f) => (!f.from || f.from <= date) && (!f.to || f.to >= date));
    const dated = valid.filter((f) => f.from || f.to);
    if (valid.length) out[field] = field === "price" ? valid : (dated.length ? dated : valid).slice(0, 1);
  }
  return out;
}
```

`close` earlier than `open` means after midnight. Show hours only when both are known. Importing the file ships quotes and agent names to the browser, so strip them in a prebuild step once it grows.

The overlay is applied by `mergeOverlay(places, overlay)` in `mcp/rules.mjs`: `scripts/refresh-catalog.mjs` should run the curated list through it, if the file exists. `overlay.places[id].guide` holds `summary`, `access`, `bullets` and `links`, to spread over the entry in `src/lib/guide.ts`. `overlay.places[id].photo` has the shape of an entry in `place-photos.json`; `photo.file` still needs converting to WebP.
