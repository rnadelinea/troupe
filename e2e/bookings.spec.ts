import { jsPDF } from "jspdf";
import { expect, newTrip, tab, test } from "./fixtures";

const pdf = (name: string, buffer: Buffer) => ({ name, mimeType: "application/pdf", buffer });

test("a PDF booking is kept as a picture of each page", async ({ page }) => {
  const doc = new jsPDF();
  doc.text("Check in January 31", 20, 20);
  doc.addPage();
  doc.text("Check out February 3", 20, 20);

  await newTrip(page);
  await tab(page, "Trip").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await chooser).setFiles(pdf("Hotel.pdf", Buffer.from(doc.output("arraybuffer"))));
  await expect(page.getByTitle("View Hotel (1)")).toBeVisible();
  await expect(page.getByTitle("View Hotel (2)")).toBeVisible();

  const broken = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await broken).setFiles(pdf("Broken.pdf", Buffer.from("not a pdf")));
  await expect(page.getByRole("alert").filter({ hasText: "Can’t open that PDF" })).toBeVisible();
});

test("a hotel confirmation offers its stay, filled in", async ({ page }) => {
  const doc = new jsPDF();
  const lines = [["Property :", "Sea View Hotel"], ["Address :", "1 Harbor Road, Seoul"], ["Arrival :", "April 5, 2027"], ["Departure :", "April 7, 2027"]];
  lines.forEach(([label, value], i) => {
    doc.text(label, 20, 20 + i * 15);
    doc.text(value, 70, 20 + i * 15);
  });

  await newTrip(page);
  await tab(page, "Trip").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await chooser).setFiles(pdf("Booking 123.pdf", Buffer.from(doc.output("arraybuffer"))));

  const sheet = page.getByRole("dialog", { name: "Add a place" });
  await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue("Sea View Hotel");
  await sheet.getByRole("button", { name: "Add to Apr 5" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTitle("View Sea View Hotel")).toBeVisible();
  await tab(page, "Plan").click();
  await expect(page.getByText("Check in at Sea View Hotel")).toBeVisible();
});
