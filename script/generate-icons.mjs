import sharp from "sharp";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const srcPath = resolve(__dirname, "../client/public/icon-source.jpg");
const outDir = resolve(__dirname, "../client/public");

// Dark purple matching the outer edge of the circle logo
const BG = { r: 22, g: 5, b: 52, alpha: 1 };

// Circular crop on dark purple background (for favicon, apple-touch-icon, icon-192)
async function makeCircularIcon(size) {
  const circle = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="white"/>
    </svg>`
  );

  const masked = await sharp(srcPath)
    .resize(size, size, { fit: "cover" })
    .composite([{ input: circle, blend: "dest-in" }])
    .png()
    .toBuffer();

  return sharp({
    create: { width: size, height: size, channels: 4, background: BG },
  })
    .composite([{ input: masked }])
    .png();
}

// Square icon — full image on dark background (for maskable 512px)
async function makeSquareIcon(size) {
  const resized = await sharp(srcPath)
    .resize(size, size, { fit: "cover" })
    .toBuffer();

  return sharp({
    create: { width: size, height: size, channels: 4, background: BG },
  })
    .composite([{ input: resized }])
    .png();
}

// Circular icons
for (const [name, size] of [
  ["favicon.png", 48],
  ["apple-touch-icon.png", 180],
  ["icon-192.png", 192],
]) {
  await (await makeCircularIcon(size)).toFile(resolve(outDir, name));
  console.log(`✓ Generated ${name} (${size}x${size})`);
}

// Square 512px for splash / maskable
await (await makeSquareIcon(512)).toFile(resolve(outDir, "icon-512.png"));
console.log(`✓ Generated icon-512.png (512x512)`);
