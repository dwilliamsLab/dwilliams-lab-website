// scripts/prepare-specimens.mjs
//
// Turns the approved field-notebook artwork in design/specimens/masters/
// into the web images in public/images/specimens/.
//
// What it does to each master:
//   1. Measures the paper colour around the ink and divides it out, so the
//      paper becomes the site's ivory (#faf9f5) and no rectangle shows.
//   2. Leaves every ink stroke, stipple and wash at its original pixels.
//      Nothing is enlarged or sharpened.
//   3. Cuts out each drawing with its own margin and writes a full-size
//      file plus a half-size file for standard-density screens.
//
// Run it after replacing a master:  node scripts/prepare-specimens.mjs
// Crop boxes are fractions of the master, so check them by eye whenever a
// master changes (the script prints the pixel boxes it used).

import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const MASTERS = path.resolve('design/specimens/masters');
const OUT = path.resolve('public/images/specimens');
const IVORY = [0xfa, 0xf9, 0xf5];

// Boxes are [left, top, right, bottom] as fractions of the master.
// `erase` boxes cover things that are not artwork (a viewer button).
const SHEETS = [
  {
    master: 'plasma-cell-field-notebook.screen-capture.png',
    erase: [[0.93, 0.87, 1, 1]],
    crops: [{ name: 'plasma-cell-plate', box: [0, 0, 1, 1] }],
  },
  {
    master: 'research-studies.screen-capture.png',
    erase: [[0.93, 0.89, 1, 1]],
    // Each study is cut to the same 304 x 272 tile so the row lines up.
    tile: [304, 272],
    crops: [
      { name: 'immune-cell-neighborhood', box: [0.0, 0.0, 0.325, 0.5] },
      { name: 'stratified-oral-epithelium', box: [0.325, 0.0, 0.7, 0.5] },
      { name: 'immunoglobulin', box: [0.7, 0.0, 1.0, 0.5] },
      { name: 'oral-bacteria', box: [0.0, 0.5, 0.325, 1.0] },
      { name: 'fibroblast', box: [0.325, 0.5, 0.7, 1.0] },
    ],
  },
];

// How much darker than the paper a pixel must be before it counts as ink.
// Below the first number it becomes bare ivory, above the second it keeps
// its full colour, and it fades in between so strokes keep soft edges.
// Beside the drawing the limits are low, to keep faint strokes and washes.
// Out on open paper they are higher, so paper grain does not leave a
// faint speckled rectangle around the artwork.
const NEAR_INK = [0.045, 0.11];
const OPEN_PAPER = [0.1, 0.2];
const STRONG_INK = 0.25;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

async function blurPlane(plane, width, height, sigma) {
  const out = await sharp(Buffer.from(plane.buffer), { raw: { width, height, channels: 1 } })
    .blur(sigma)
    .raw()
    .toBuffer();
  return out;
}

async function normalise(file, erase) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const n = w * h;

  // Paper colour: the median of each channel (paper covers most of a sheet).
  const median = [0, 1, 2].map((c) => {
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) if (data[i * 4 + 3] === 255) hist[data[i * 4 + c]]++;
    let seen = 0;
    const half = hist.reduce((a, b) => a + b, 0) / 2;
    for (let v = 0; v < 256; v++) if ((seen += hist[v]) >= half) return v;
    return 255;
  });

  const erased = new Uint8Array(n);
  for (const [l, t, r, b] of erase)
    for (let y = Math.floor(t * h); y < Math.ceil(b * h); y++)
      for (let x = Math.floor(l * w); x < Math.ceil(r * w); x++) erased[y * w + x] = 1;

  // Pixels that are clearly paper (opaque, not erased, close to the median).
  const paper = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (erased[i] || data[i * 4 + 3] !== 255) continue;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, 1 - data[i * 4 + c] / median[c]);
    paper[i] = d < 0.08 ? 255 : 0;
  }
  // Local paper colour = blurred paper pixels / blurred paper coverage,
  // which follows the slow drift in tone across the sheet.
  const sigma = Math.max(12, Math.round(w / 40));
  const cover = await blurPlane(paper, w, h, sigma);
  const local = [];
  for (let c = 0; c < 3; c++) {
    const plane = new Uint8Array(n);
    for (let i = 0; i < n; i++) plane[i] = paper[i] ? data[i * 4 + c] : 0;
    local.push(await blurPlane(plane, w, h, sigma));
  }

  // Darkness of every pixel against its local paper colour.
  const ratio = new Float32Array(n * 3).fill(1);
  const dark = new Float32Array(n);
  const strong = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (erased[i] || data[i * 4 + 3] !== 255) continue;
    for (let c = 0; c < 3; c++) {
      const bg = cover[i] > 8 ? (local[c][i] * 255) / cover[i] : median[c];
      ratio[i * 3 + c] = Math.min(1, data[i * 4 + c] / bg);
      dark[i] = Math.max(dark[i], 1 - ratio[i * 3 + c]);
    }
    strong[i] = dark[i] > STRONG_INK ? 255 : 0;
  }
  // How close each pixel is to definite ink (0 = open paper, 1 = beside ink).
  const beside = await blurPlane(strong, w, h, Math.max(4, w / 200));

  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const near = smooth(0.02, 0.15, beside[i] / 255);
    const lo = OPEN_PAPER[0] + (NEAR_INK[0] - OPEN_PAPER[0]) * near;
    const hi = OPEN_PAPER[1] + (NEAR_INK[1] - OPEN_PAPER[1]) * near;
    const keep = smooth(lo, hi, dark[i]);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(IVORY[c] * (1 - keep * (1 - ratio[i * 3 + c])));
  }
  return { out, w, h, median };
}

async function write(buffer, width, height, name) {
  const image = () => sharp(buffer, { raw: { width, height, channels: 3 } });
  const half = Math.round(width / 2);
  await image().webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, `${name}-${width}.webp`));
  await image()
    .resize({ width: half, kernel: 'lanczos3' })
    .webp({ lossless: true, effort: 6 })
    .toFile(path.join(OUT, `${name}-${half}.webp`));
  console.log(`  ${name}: ${width} x ${height} and ${half} wide`);
}

await mkdir(OUT, { recursive: true });
for (const sheet of SHEETS) {
  const { out, w, h, median } = await normalise(path.join(MASTERS, sheet.master), sheet.erase);
  console.log(`${sheet.master} (${w} x ${h}), paper rgb(${median.join(', ')})`);
  const isInk = (x, y) => out[(y * w + x) * 3 + 2] < IVORY[2] - 70;
  for (const { name, box } of sheet.crops) {
    let [l, t, r, b] = [box[0] * w, box[1] * h, box[2] * w, box[3] * h].map(Math.round);
    if (sheet.tile) {
      // Find the drawing inside its cell and centre a fixed tile on it.
      // A row or column counts only if it holds several ink pixels, so a
      // stray fleck of paper grain cannot stretch the box.
      const cols = new Uint16Array(w), rows = new Uint16Array(h);
      for (let y = t; y < b; y++)
        for (let x = l; x < r; x++)
          if (isInk(x, y)) {
            cols[x]++;
            rows[y]++;
          }
      const first = (a, from, to) => { for (let i = from; i < to; i++) if (a[i] >= 3) return i; return from; };
      const last = (a, from, to) => { for (let i = to - 1; i >= from; i--) if (a[i] >= 3) return i; return to - 1; };
      const x0 = first(cols, l, r), x1 = last(cols, l, r), y0 = first(rows, t, b), y1 = last(rows, t, b);
      const [tw, th] = sheet.tile;
      console.log(`  ${name}: ink ${x0},${y0} to ${x1},${y1} (${x1 - x0 + 1} x ${y1 - y0 + 1})`);
      if (x1 - x0 + 1 > tw || y1 - y0 + 1 > th) throw new Error(`${name} does not fit the ${tw} x ${th} tile`);
      const cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2);
      // Copy onto an ivory tile; anything outside this drawing's cell stays ivory.
      const tile = Buffer.alloc(tw * th * 3);
      for (let j = 0; j < th; j++)
        for (let i = 0; i < tw; i++) {
          const x = cx - Math.floor(tw / 2) + i, y = cy - Math.floor(th / 2) + j;
          const inside = x >= l && x < r && y >= t && y < b;
          for (let c = 0; c < 3; c++) tile[(j * tw + i) * 3 + c] = inside ? out[(y * w + x) * 3 + c] : IVORY[c];
        }
      await write(tile, tw, th, name);
    } else {
      const cw = r - l, ch = b - t;
      const crop = Buffer.alloc(cw * ch * 3);
      for (let y = 0; y < ch; y++) out.copy(crop, y * cw * 3, ((t + y) * w + l) * 3, ((t + y) * w + l + cw) * 3);
      await write(crop, cw, ch, name);
    }
  }
}
