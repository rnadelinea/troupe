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

test("pulls Transit straight onto a time", async ({ page }) => {
  await addIdea(page);
  await addIdea(page);
  await page.getByRole("button", { name: /^View/ }).click();
  await page.getByRole("menuitemradio", { name: /Schedule/ }).click();
  const first = page.locator(".lanes [data-stop]").first();
  await first.evaluate((el) => el.scrollIntoView({ block: "center" }));
  // A quarter of an hour into the first stop, before any suggested ride could leave
  const at = await page.evaluate(async () => {
    const button = document.querySelector(".calendar-top .ride-add")!;
    const stop = document.querySelector(".lanes [data-stop]")!.getBoundingClientRect();
    const from = button.getBoundingClientRect();
    const fire = (type: string, x: number, y: number) =>
      button.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0, clientX: x, clientY: y,
      }));
    fire("pointerdown", from.x + 10, from.y + 10);
    fire("pointermove", from.x + 10, from.y + 40);
    fire("pointermove", stop.x + 40, stop.y + 20);
    await new Promise((done) => setTimeout(done, 100));
    const time = document.querySelector<HTMLElement>(".drag-ghost")?.dataset.at;
    fire("pointerup", stop.x + 40, stop.y + 20);
    return time;
  });
  expect(at).toMatch(/^\d\d:\d\d$/);
  const sheet = page.getByRole("dialog", { name: "Add transit" });
  // The suggested way fills in once its timetable has loaded, and leaves the time alone
  await expect(sheet.locator(".ride-ticket input").first()).not.toHaveValue("");
  await expect(sheet.locator('input[aria-label="Departure time"]')).toHaveValue(at!);
});
