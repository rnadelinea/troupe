import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { buildInviteMessage, buildInviteUrl, INVITE_COUNTRIES } from "@/lib/invite";

const invite = {
  tripTitle: "Seoul trip", tripSubtitle: "Seoul", startDate: "2026-12-25", endDate: "2026-12-28",
  inviterName: "Ana", inviteUrl: "https://example.com/?join=TROUPE-ABC",
};

test("the invite message leaves out a place the trip's name already says", () => {
  assert.equal(
    buildInviteMessage(invite).body,
    "Come plan Seoul trip with me on Troupe!\nDec 25 – Dec 28\n\nhttps://example.com/?join=TROUPE-ABC"
  );
});

test("a longer route gets its own line, and missing dates leave no gap", () => {
  const { shareText } = buildInviteMessage({
    ...invite, tripTitle: "Japan Winter", tripSubtitle: "Kyoto → Nara", startDate: "", endDate: "",
  });
  assert.equal(shareText, "Come plan Japan Winter with me on Troupe!\nKyoto → Nara");
  assert.ok(!buildInviteMessage({ ...invite, tripSubtitle: undefined }).shareText.endsWith("\n"));
});

test("a link names the country, so chat apps show its card", () => {
  assert.equal(buildInviteUrl("troupe-abc", { country: "japan" }), "https://rnadelinea.github.io/troupe/japan/?join=TROUPE-ABC");
  assert.equal(buildInviteUrl("troupe-abc", { country: null }), "https://rnadelinea.github.io/troupe/?join=TROUPE-ABC");
  for (const country of Object.keys(INVITE_COUNTRIES)) assert.ok(existsSync(`public/share/${country}.png`), country);
});
