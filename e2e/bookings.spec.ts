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

const hotel = (arrival: string, departure: string) => {
  const doc = new jsPDF();
  const lines = [["Booking ID :", "1234567890"], ["Property :", "Sea View Hotel"], ["Address :", "1 Harbor Road, Seoul"], ["Arrival :", arrival], ["Departure :", departure]];
  lines.forEach(([label, value], i) => {
    doc.text(label, 20, 20 + i * 15);
    doc.text(value, 70, 20 + i * 15);
  });
  return pdf("Booking 123.pdf", Buffer.from(doc.output("arraybuffer")));
};

test("a hotel confirmation keeps its details and offers its stay, filled in", async ({ page }) => {
  await newTrip(page);
  await tab(page, "Trip").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await chooser).setFiles(hotel("April 5, 2027", "April 7, 2027"));

  const sheet = page.getByRole("dialog", { name: "Add a place" });
  await expect(sheet.getByRole("textbox", { name: "Name" })).toHaveValue("Sea View Hotel");
  await sheet.getByRole("button", { name: "Add to Apr 5" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("article", { name: "Sea View Hotel" })).toContainText("1234567890");
  await tab(page, "Plan").click();
  const stop = page.getByRole("button", { name: /Check in at Sea View Hotel/ });
  await expect(stop).toContainText("1 Harbor Road, Seoul");
  await page.getByRole("button", { name: "Ticket", exact: true }).click();
  await expect(page.getByRole("dialog").getByText("1234567890")).toBeVisible();
});

test("a hotel outside the trip keeps its details", async ({ page }) => {
  await newTrip(page);
  await tab(page, "Trip").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload" }).click();
  await (await chooser).setFiles(hotel("June 5, 2027", "June 7, 2027"));
  await expect(page.getByText(/Jun 5 isn’t a night of this trip/)).toBeVisible();
  await page.getByRole("button", { name: "View Sea View Hotel" }).click();
  const sheet = page.getByRole("dialog", { name: "Booking" });
  await expect(sheet).toContainText("1 Harbor Road, Seoul");
  await expect(sheet.getByRole("button", { name: "Add to plan" })).toBeVisible();
});
