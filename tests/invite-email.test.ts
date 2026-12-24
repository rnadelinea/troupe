import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { buildEmailInviteMessage, sendInviteEmailViaEmailJs } from "@/lib/invite";
import type { SceneTheme } from "@/lib/theme";

const template = readFileSync(new URL("../emails/invite.html", import.meta.url), "utf8");

const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The parts of EmailJS's template language the email uses */
function render(values: Record<string, string>): string {
  return template
    .replace(/\{\{\^(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, key, inner) => (values[key] ? "" : inner))
    .replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, key, inner) => (values[key] ? inner : ""))
    .replace(/\{\{(\w+)\}\}/g, (_, key) => {
      assert.ok(key in values, `the app never sends ${key}`);
      return escape(values[key]);
    });
}

async function sentParams(extra: { tripDates: string; tripPlaces?: string; country?: SceneTheme | null; role: "editor" | "viewer" }) {
  process.env.NEXT_PUBLIC_EMAILJS_SERVICE_ID = "service";
  process.env.NEXT_PUBLIC_EMAILJS_TEMPLATE_ID = "template";
  process.env.NEXT_PUBLIC_EMAILJS_PUBLIC_KEY = "key";
  const realFetch = globalThis.fetch;
  let body = "";
  globalThis.fetch = async (_url, init) => {
    body = String(init?.body);
    return new Response("OK");
  };
  try {
    const result = await sendInviteEmailViaEmailJs({
      toEmail: "friend@example.com",
      inviterName: "Ana",
      inviterEmail: "ana@example.com",
      tripTitle: "Winter <27>",
      inviteUrl: "https://example.com/?join=TROUPE-ABC&role=editor",
      inviteCode: "TROUPE-ABC",
      subject: "Ana invited you to Winter",
      message: "Plain text",
      ...extra,
    });
    assert.deepEqual(result, { ok: true });
  } finally {
    globalThis.fetch = realFetch;
  }
  return JSON.parse(body).template_params as Record<string, string>;
}

test("the invite email shows the trip and escapes what people typed", async () => {
  const html = render(await sentParams({ tripDates: "Jan 31 – Feb 10", tripPlaces: "Kyoto → Nara", role: "editor" }));
  assert.ok(!html.includes("{{"));
  assert.ok(html.includes("Winter &#60;27&#62;"));
  assert.ok(html.includes("Jan 31 – Feb 10") && html.includes("Kyoto → Nara"));
  assert.ok(html.includes('href="https://example.com/?join=TROUPE-ABC&#38;role=editor"'));
  assert.ok(html.includes("You can view and change the plan."));
});

test("a trip without dates or places leaves no gaps, and a viewer isn't told they can edit", async () => {
  const params = await sentParams({ tripDates: "", role: "viewer" });
  const html = render(params);
  assert.ok(!/<p[^>]*><\/p>/.test(html));
  assert.equal(params.role_text, "You can view the plan.");
});

test("the banner takes the country's header colours and emblem, or stays navy", async () => {
  const css = readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8").split(":root.dark")[0];
  const countries: SceneTheme[] = ["japan", "vietnam", "korea", "taiwan", "thailand", "singapore", "hongkong", "philippines"];
  for (const country of countries) {
    const params = await sentParams({ tripDates: "", country, role: "viewer" });
    const own = css.match(new RegExp(`:root\\[data-scene="${country}"\\] \\{[^}]*--cover: (#\\w+)`))?.[1];
    assert.equal(params.banner_color, own ?? "#ffffff", country);
    assert.ok(existsSync(new URL(`../public/email/${country}.png`, import.meta.url)), country);
    const html = render(params);
    assert.ok(html.includes(`/email/${country}.png`));
    assert.equal(html.split("Trip invite").length, 2);
  }
  const plain = render(await sentParams({ tripDates: "", country: null, role: "viewer" }));
  assert.ok(!plain.includes("/email/"));
  assert.equal(plain.split("Trip invite").length, 2);
});

test("the subject says who and where", () => {
  const { subject } = buildEmailInviteMessage({
    tripTitle: "Japan", startDate: "", endDate: "", inviterName: "Ana", role: "viewer", inviteUrl: "https://example.com",
  });
  assert.equal(subject, "Ana invited you to Japan");
});
