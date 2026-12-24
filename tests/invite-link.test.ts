import assert from "node:assert/strict";
import { test } from "node:test";
import { buildInviteMessage } from "@/lib/invite";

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
