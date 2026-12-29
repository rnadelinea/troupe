import { expect, newTrip, test } from "./fixtures";

test.use({ serviceWorkers: "allow" });

test("the app and its trip open without a connection", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Playwright can't run a service worker offline in WebKit");
  await newTrip(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("button", { name: /Switch or create a trip/ })).toBeVisible();
});
