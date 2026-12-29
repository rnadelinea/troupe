import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { readBarcodes } from "zxing-wasm/reader";
import { imageResizeSteps } from "@/lib/image-store";
import {
  buildPassCodeModel,
  buildPassCodeSvg,
  buildVerifiedPassCode,
  packModules,
  sameBytes,
  unpackModules,
} from "@/lib/pass-code";
import { codeInk } from "@/lib/wallet";
import type { PassCodeFormat } from "@/types/trip";

async function rasterizeWithSharp(svg: string, width: number, height: number) {
  const { data, info } = await sharp(Buffer.from(svg))
    .resize(width, height, { fit: "fill" })
    .flatten({ background: "#ffffff" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
  };
}

test("packModules / unpackModules round-trips cleanly and rejects bad matrix dimensions", () => {
  const raw = new Uint8Array([0, 255, 0, 0, 255, 0, 255, 255, 0]);
  const packed = packModules(raw, 3, 3);
  const unpacked = unpackModules(packed, 3, 3);
  assert.deepEqual([...unpacked], [1, 0, 1, 1, 0, 1, 0, 0, 1]);

  // Rejects non-integer / injected dimensions and mismatched buffer lengths
  assert.equal(
    buildPassCodeModel({
      format: "QRCode",
      modules: packed,
      width: '21"><img onerror=alert(1)>' as unknown as number,
      height: 3,
    }),
    null
  );
  assert.equal(
    buildPassCodeModel({ format: "QRCode", modules: "AA==", width: 21, height: 21 }),
    null
  );
});

test("buildVerifiedPassCode round-trips QRCode, Aztec, PDF417 and DataMatrix with ASCII metadata and raw bytes", async () => {
  const asciiCases: Array<{ format: PassCodeFormat; text: string }> = [
    { format: "QRCode", text: "TROUPE-USJ-2027-02-03-EXPRESS-PASS-99812" },
    { format: "Aztec", text: "M1DOE/JANE           EABC123 MNLNGOJL 0078 031Y014A0021 100" },
    { format: "PDF417", text: "M1DOE/JANE           EXYZ789 MNLNGO5J 5038 031Y012C0001 100" },
    { format: "DataMatrix", text: "JR-WEST-ICOCA-TICKET-44019" },
  ];

  for (const { format, text } of asciiCases) {
    const bytes = new TextEncoder().encode(text);
    // Pure ASCII should produce hasECI=false and Text contentType (no Binary/ECI marker)
    const draft = await buildVerifiedPassCode(format, bytes, rasterizeWithSharp, {
      hasECI: false,
      contentType: "Text",
    });
    assert.ok(draft, `Expected ${format} ASCII to verify cleanly without ECI`);
    assert.equal(draft.format, format);
  }

  // Raw non-UTF-8 binary bytes preserve exact bytes
  const rawBytes = new Uint8Array([0x00, 0x01, 0x7f, 0x80, 0xfe, 0xff, 0x42, 0x9a, 0x13]);
  const binDraft = await buildVerifiedPassCode("QRCode", rawBytes, rasterizeWithSharp);
  assert.ok(binDraft, "Expected raw binary QR to verify cleanly");
});

test("stylized QR survives small size, blur and tilt", async () => {
  const bytes = new TextEncoder().encode("https://example.com/troupe/ticket/jp-winter-2027");
  const draft = await buildVerifiedPassCode("QRCode", bytes, rasterizeWithSharp);
  assert.ok(draft);
  const svg = buildPassCodeSvg(draft);
  assert.ok(svg);

  const { data, info } = await sharp(Buffer.from(svg))
    .resize(140, 140)
    .blur(0.7)
    .rotate(11, { background: "#ffffff" })
    .flatten({ background: "#ffffff" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const found = await readBarcodes(
    {
      data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
      width: info.width,
      height: info.height,
    } as ImageData,
    { formats: ["QRCode"], tryHarder: true }
  );
  assert.equal(found.length, 1);
  assert.ok(found[0].bytes && sameBytes(found[0].bytes, bytes));
});

test("pass resize steps start sharper than photo steps and PDF417 stays readable after WebP encode", async () => {
  const passSteps = imageResizeSteps(1170, 2532, { kind: "pass" });
  const photoSteps = imageResizeSteps(1170, 2532, { kind: "photo" });
  assert.ok(passSteps[0].height > photoSteps[0].height);
  assert.ok(passSteps[0].quality > photoSteps[0].quality);

  const bytes = new TextEncoder().encode("M1DOE/JANE           EABC123 MNLNGOJL 0078 031Y014A0021 100");
  const draft = await buildVerifiedPassCode("PDF417", bytes, rasterizeWithSharp);
  assert.ok(draft);
  const svg = buildPassCodeSvg(draft);
  assert.ok(svg);
  const ticketPng = await sharp(Buffer.from(svg))
    .resize(Math.min(passSteps[0].width, 820))
    .rotate(4, { background: "#ffffff" })
    .blur(0.5)
    .webp({ quality: Math.round(passSteps[0].quality * 100) })
    .toBuffer();

  const { data, info } = await sharp(ticketPng)
    .flatten({ background: "#ffffff" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const found = await readBarcodes(
    {
      data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
      width: info.width,
      height: info.height,
    } as ImageData,
    { formats: ["PDF417"], tryHarder: true }
  );
  assert.equal(found.length, 1);
  assert.ok(found[0].bytes && sameBytes(found[0].bytes, bytes));
});

test("the friendly QR scans at every size a phone draws it, in normal light and red light", async () => {
  const texts = [
    "TROUPE-USJ-2027",
    "https://example.com/troupe/ticket/jp-winter-2027?seat=14A&gate=5",
    "M1DOE/JANE           EABC123 MNLNGOJL 0078 031Y014A0021 100".repeat(2),
  ];
  let misses = 0;
  let scans = 0;
  await Promise.all(
    texts.map(async (text) => {
      const bytes = new TextEncoder().encode(text);
      const draft = await buildVerifiedPassCode("QRCode", bytes, rasterizeWithSharp);
      assert.ok(draft);
      // Each in the ink of a different card: brown, yellow and green are the hardest under red light
      const ink = codeInk(["#a05830", "#f7bb45", "#90c174"][texts.indexOf(text)]);
      const svg = Buffer.from(buildPassCodeSvg(draft)!.replaceAll("#1b2230", ink));
      for (const px of [220, 264, 340, 680, 1020]) {
        for (const red of [false, true]) {
          let image = sharp(svg).resize(px, px).flatten({ background: "#ffffff" });
          // A laser or red-lit scanner sees only the red channel
          if (red) image = sharp(await image.extractChannel("red").png().toBuffer()).toColourspace("srgb");
          const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          assert.equal(info.channels, 4);
          const found = await readBarcodes(
            { data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width: px, height: px } as ImageData,
            { formats: ["QRCode"], tryHarder: true }
          );
          scans++;
          if (!found[0]?.bytes || !sameBytes(found[0].bytes, bytes)) misses++;
        }
      }
    })
  );
  assert.equal(misses, 0, `${misses} of ${scans} scans failed`);
});
