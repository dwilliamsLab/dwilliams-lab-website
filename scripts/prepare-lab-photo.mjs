// scripts/prepare-lab-photo.mjs
//
// Makes the single "Meet the lab" photo on the homepage.
//
// It reads src/data/gallery.yaml, takes the photo marked `featured: true`
// (or the first photo if none is marked), and writes two small web copies
// to public/images/home/. The copies are cut to a 3:2 frame around the
// middle of the photo, and camera details such as GPS location are left
// out of them. The original in public/images/gallery/ is not changed.
//
// To change the homepage photo:
//   1. Move `featured: true` to another photo in src/data/gallery.yaml.
//   2. Run:  node scripts/prepare-lab-photo.mjs
//   3. Commit the two files it writes.

import sharp from 'sharp';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';

const YAML_PATH = path.resolve('src/data/gallery.yaml');
const OUT = path.resolve('public/images/home');
const WIDTHS = [1600, 800];

const categories = parse(await readFile(YAML_PATH, 'utf8'));
const photos = categories.flatMap((c) => c.items ?? []);
const photo = photos.find((p) => p.featured) ?? photos[0];
if (!photo) {
  console.error('No photos found in src/data/gallery.yaml.');
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
for (const width of WIDTHS) {
  const height = Math.round((width * 2) / 3);
  const file = path.join(OUT, `lab-photo-${width}.webp`);
  await sharp(path.resolve('public', photo.image))
    .rotate()
    .resize({ width, height, fit: 'cover', position: 'centre' })
    .webp({ quality: 80 })
    .toFile(file);
  console.log(`${photo.image} -> ${path.relative('.', file)} (${width} x ${height})`);
}
