import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");

function section(start: RegExp, end: RegExp): string {
  const startMatch = start.exec(rules);
  assert.ok(startMatch, `missing section start ${start}`);
  const rest = rules.slice(startMatch.index);
  const endMatch = end.exec(rest);
  assert.ok(endMatch, `missing section end ${end}`);
  return rest.slice(0, endMatch.index);
}

test("isInvitedTripOwner guards trip lookup with exists()", () => {
  const fn = section(/function isInvitedTripOwner\(\)/, /function uidNotModified\(\)/);
  assert.match(fn, /exists\(\/databases\/\$\(database\)\/documents\/trips\/\$\(resource\.data\.tripId\)\)/);
  assert.match(fn, /request\.auth\.uid == get\(\/databases\/\$\(database\)\/documents\/trips\/\$\(resource\.data\.tripId\)\)\.data\.ownerUid/);
});

test("inviteCodes rules prevent stale post-handover owner updates and guard create/delete", () => {
  const invite = section(/match \/inviteCodes\/\{code\}/, /\/\/ Default deny-all/);
  const createRule = /allow create:([\s\S]*?);/.exec(invite)?.[1] ?? "";
  const updateRule = /allow update:([\s\S]*?);/.exec(invite)?.[1] ?? "";
  const deleteRule = /allow delete:([\s\S]*?);/.exec(invite)?.[1] ?? "";

  assert.match(createRule, /exists\(\/databases\/\$\(database\)\/documents\/trips\/\$\(request\.resource\.data\.tripId\)\)/);
  assert.match(updateRule, /isInvitedTripOwner\(\)/);
  assert.doesNotMatch(updateRule, /isDocOwner\(\)/);
  assert.match(deleteRule, /isInvitedTripOwner\(\)\s*\|\|\s*\(!exists\(\/databases\/\$\(database\)\/documents\/trips\/\$\(resource\.data\.tripId\)\)\s*&&\s*isDocOwner\(\)\)/);
});

test("isValidTripImage validates id format, mimeType binding, and sizeBytes bound", () => {
  const fn = section(/function isValidTripImage\(/, /function isValidTrip\(/);
  assert.match(fn, /data\.id\.matches\('\^\[A-Za-z0-9_-\]\{1,128\}\$'\)/);
  assert.match(fn, /data\.mimeType in \['image\/webp', 'image\/jpeg', 'image\/png'\]/);
  assert.match(fn, /data\.dataUrl\.matches\('\^data:' \+ data\.mimeType \+ ';base64,\[A-Za-z0-9\+\/\]\.\*'\)/);
  assert.match(fn, /data\.sizeBytes <= data\.dataUrl\.size\(\)/);
  assert.ok(
    fn.indexOf("data.mimeType in") < fn.indexOf("data.dataUrl.matches"),
    "mimeType allow-list check must precede dataUrl regex construction"
  );
});
