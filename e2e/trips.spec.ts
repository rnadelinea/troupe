import { expect, newTrip, tab, test } from "./fixtures";

test("the sample trip opens, and is still there after a reload", async ({ page }) => {
  await page.goto("./");
  await expect(page.getByRole("heading", { name: "Where to next?" })).toBeVisible();
  await page.getByRole("button", { name: "Look around a sample trip" }).click();
  const title = page.getByRole("button", { name: /Japan in 4 days/ });
  await expect(title).toBeVisible();

  await page.reload();
  await expect(title).toBeVisible();
});

test("a new trip has its days and is kept", async ({ page }) => {
  await newTrip(page);
  const days = page.getByRole("group", { name: "Trip days" }).getByRole("button");
  await expect(days).toHaveCount(4);
  await expect(page.getByText("Nothing planned yet")).toBeVisible();

  await page.reload();
  await expect(days).toHaveCount(4);
});

test("deleting the only trip goes back to the welcome screen", async ({ page }) => {
  await newTrip(page);
  await page.getByRole("button", { name: /Switch or create a trip/ }).click();
  await page.getByRole("button", { name: "Delete Seoul trip" }).click();
  await page.getByRole("button", { name: /^Delete/ }).last().click();
  await expect(page.getByRole("heading", { name: "Where to next?" })).toBeVisible();
});

test("every tab opens", async ({ page }) => {
  await newTrip(page);
  for (const [name, region] of [["Saved", "Saved"], ["Trip", "Trip"], ["Plan", "Itinerary"]]) {
    await tab(page, name).click();
    await expect(page.getByRole("region", { name: region, exact: true })).toBeVisible();
  }
  await tab(page, "Explore").click();
  await expect(page).toHaveURL(/#explore$/);
  await tab(page, "Reels").click();
  await expect(page).toHaveURL(/#reels$/);
});
