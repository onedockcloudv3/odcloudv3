import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = process.cwd();
const iconPath = path.resolve(root, '../../apps/web/onedock-icon.svg');
const assetsDir = path.join(root, 'assets');
await fs.mkdir(assetsDir, { recursive: true });

const svg = await fs.readFile(iconPath);
const icon = await sharp(svg, { density: 300 })
  .resize(1024, 1024, { fit: 'contain', background: '#101827' })
  .png()
  .toBuffer();
await fs.writeFile(path.join(assetsDir, 'icon.png'), icon);

const splashIcon = await sharp(icon).resize(900, 900, { fit: 'contain' }).png().toBuffer();
const splash = await sharp({
  create: { width: 2732, height: 2732, channels: 4, background: '#101827' }
}).composite([{ input: splashIcon, gravity: 'centre' }]).png().toBuffer();
await fs.writeFile(path.join(assetsDir, 'splash.png'), splash);
console.log('Generated OneDock icon.png and splash.png from the canonical web logo.');
