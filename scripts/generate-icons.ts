/**
 * Generates PWA icons from an inline SVG (run: npm run icons).
 * Output: public/icons/*.png and src/app/favicon.ico replacement (PNG-in-ICO not needed – we use PNG).
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const out = path.join(process.cwd(), "public", "icons");
mkdirSync(out, { recursive: true });

const glyph = (scale: number) => `
  <g transform="translate(256 256) scale(${scale}) translate(-12 -12)" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 19.5V5a2 2 0 0 1 2-2h12v15H6a2 2 0 0 0-2 2Z"/>
    <path d="M8 7h6M8 11h4"/>
  </g>`;

const svg = ({ radius, scale }: { radius: number; scale: number }) => `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#6366f1"/>
      <stop offset="1" stop-color="#4338ca"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${radius}" fill="url(#g)"/>
  ${glyph(scale)}
</svg>`;

async function render(name: string, size: number, opts: { radius: number; scale: number }) {
  await sharp(Buffer.from(svg(opts))).resize(size, size).png().toFile(path.join(out, name));
  console.log("✔", name);
}

async function main() {
  await render("icon-192.png", 192, { radius: 112, scale: 13 });
  await render("icon-512.png", 512, { radius: 112, scale: 13 });
  // Maskable: full-bleed background, glyph inside the 80% safe zone.
  await render("icon-maskable-512.png", 512, { radius: 0, scale: 10 });
  await render("apple-touch-icon.png", 180, { radius: 0, scale: 12 });
  await render("favicon-32.png", 32, { radius: 112, scale: 14 });
}

main();
