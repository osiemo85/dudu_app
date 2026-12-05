// Builds the Duducare app icons from the circular emblem in public/icons/logo2.jpeg.
// The full lockup (wordmark + tagline on white) is unreadable at icon sizes, so only
// the ladybug-on-leaf emblem is used. Run from frontend/: node scripts/generate-brand-icons.mjs
import { writeFile } from "node:fs/promises";
import sharp from "sharp";

const SOURCE = "public/icons/logo2.jpeg";
// Emblem bounds in the 1600×622 source, measured from its non-white pixels.
const CENTER = { x: 217, y: 279 };
const RADIUS = 204; // covers the red arc and the right-hand leaf tip
// The tagline pill's rounded corner intrudes on the emblem's square crop.
const PILL = { left: 372, top: 402 };

const circleMask = (size) =>
  Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`);

async function emblemMaster() {
  const side = RADIUS * 2;
  const left = CENTER.x - RADIUS;
  const top = CENTER.y - RADIUS;
  const whiteout = Buffer.from(
    `<svg width="${side}" height="${side}"><rect x="${PILL.left - left}" y="${PILL.top - top}" width="${side}" height="${side}" fill="#fff"/></svg>`,
  );
  const { data, info } = await sharp(SOURCE)
    .extract({ left, top, width: side, height: side })
    .composite([{ input: whiteout }])
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // The JPEG "white" is ~#f8f8f8 with compression noise, which shows as a grey disc
  // on a pure-white tile. Ease near-white pixels to #fff; brand colours are untouched.
  const FLOOR = 225;
  for (let i = 0; i < data.length; i += 3) {
    const min = Math.min(data[i], data[i + 1], data[i + 2]);
    if (min <= FLOOR) continue;
    const t = (min - FLOOR) / (255 - FLOOR);
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(data[i + c] + (255 - data[i + c]) * t);
  }
  const square = await sharp(data, { raw: info }).png().toBuffer();
  // White disc with transparent corners, so it sits cleanly on any background.
  return sharp(square)
    .ensureAlpha()
    .composite([{ input: circleMask(side), blend: "dest-in" }])
    .png()
    .toBuffer();
}

const emblemAt = (master, size) =>
  sharp(master).resize(size, size, { kernel: "lanczos3" }).sharpen({ sigma: 0.5 }).png().toBuffer();

/** Emblem centred on a square canvas. `radius` rounds the tile corners; 0 = full bleed. */
async function tile(master, size, emblemRatio, radius = 0) {
  const emblemSize = Math.round(size * emblemRatio);
  const offset = Math.round((size - emblemSize) / 2);
  const background = Buffer.from(
    `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" fill="#ffffff"/>` +
      (radius ? `<rect x="0.5" y="0.5" width="${size - 1}" height="${size - 1}" rx="${radius}" fill="none" stroke="#dce5d8"/>` : "") +
      `</svg>`,
  );
  return sharp(background)
    .composite([{ input: await emblemAt(master, emblemSize), left: offset, top: offset }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** ICO container holding PNG images (supported by all current browsers). */
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const entry = 6 + i * 16;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

const master = await emblemMaster();
const outputs = {
  // Header / sidebar mark (shown at 32–44 CSS px).
  "public/icons/emblem-256.png": await emblemAt(master, 256),
  // Manifest "any" icons: rounded white tile, emblem fills most of it.
  "public/icons/icon-512.png": await tile(master, 512, 0.88, 112),
  "public/icons/icon-192.png": await tile(master, 192, 0.88, 42),
  // Maskable: full bleed; emblem stays inside the 80% safe-zone circle.
  "public/icons/maskable-512.png": await tile(master, 512, 0.74),
  // iOS home screen: opaque full bleed (iOS applies its own corner mask).
  "app/apple-icon.png": await tile(master, 180, 0.84),
  // Browser tab icons.
  "app/icon.png": await emblemAt(master, 192),
  "app/favicon.ico": ico(
    await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await emblemAt(master, size) }))),
  ),
};
for (const [path, data] of Object.entries(outputs)) {
  await writeFile(path, data);
  console.log(`wrote ${path} (${data.length} bytes)`);
}
