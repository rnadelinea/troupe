import { addIdea, expect, newTrip, stops, tab, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await newTrip(page);
});

test("adding a place can be undone", async ({ page }) => {
  await addIdea(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(stops(page)).toHaveCount(0);
});

test("an edited stop is kept", async ({ page }) => {
  await addIdea(page);
  await stops(page).getByRole("button").first().click();
  const sheet = page.getByRole("dialog", { name: "Edit stop" });
  await sheet.getByRole("textbox", { name: "Name" }).fill("Meet at the gate");
  await sheet.getByRole("textbox", { name: "Starts" }).fill("14:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();

  await page.reload();
  await expect(stops(page)).toContainText([/Meet at the gate.*14:00/]);
});

test("a removed stop leaves the day", async ({ page }) => {
  await addIdea(page);
  await stops(page).getByRole("button").first().click();
  await page.getByRole("button", { name: "Remove stop" }).click();
  await expect(stops(page)).toHaveCount(0);
});

test("a checklist item is kept", async ({ page }) => {
  await tab(page, "Trip").click();
  const item = page.getByRole("textbox", { name: "Add an item" });
  await item.fill("Buy an eSIM");
  await item.press("Enter");
  await expect(page.getByText("Buy an eSIM")).toBeVisible();

  await page.reload();
  await expect(page.getByText("Buy an eSIM")).toBeVisible();
});
