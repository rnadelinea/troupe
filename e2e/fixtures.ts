import { expect, test as base, type Page } from "@playwright/test";

export const test = base.extend<{ guard: void }>({
  guard: [
    async ({ context, page }, use) => {
      // Weather, rates and maps change from day to day, and the app has to cope without them
      await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
      // So the trips below are always still to come
      await page.clock.setFixedTime(new Date("2027-01-10T10:00:00"));
      const errors: string[] = [];
      page.on("pageerror", (error) => {
        // WebKit can throw inside Playwright's own click check, which isn't the app's doing
        if (!error.stack?.includes("expectHitTarget")) errors.push(error.message);
      });
      await use();
      expect(errors, "uncaught errors in the page").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

export const tab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Trip" }).getByRole("button", { name, exact: true });

/** A new trip to Seoul, April 5 to 8, open on its empty first day */
export async function newTrip(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "New trip" }).click();
  const sheet = page.getByRole("dialog", { name: "New trip" });
  await sheet.getByRole("textbox", { name: "Cities" }).fill("Seoul");
  await sheet.getByLabel("Starts").fill("2027-04-05");
  await sheet.getByRole("textbox", { name: "Your name" }).fill("Sam");
  await sheet.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("button", { name: /Switch or create a trip/ })).toBeVisible();
}

export const stops = (page: Page) => page.getByRole("list", { name: "Monday, Apr 5" }).getByRole("listitem");

/** Adds the first idea to the open day, and gives its name */
export async function addIdea(page: Page): Promise<string> {
  const add = page.getByRole("button", { name: /^Add .+ on Apr 5$/ }).first();
  const name = (await add.getAttribute("aria-label"))!.replace(/^Add (.+) on Apr 5$/, "$1");
  await add.click();
  await expect(stops(page)).toContainText([name]);
  return name;
}
