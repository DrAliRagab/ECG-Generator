// Build the static demo site in site/: the standalone app as index.html plus the example SVGs.
// Run after scripts/build.mjs (npm run build:site does both). Deploy site/ to GitHub Pages or
// Cloudflare Pages (build command: npm run build:site, output directory: site).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site');
fs.rmSync(site, { recursive: true, force: true });
fs.mkdirSync(path.join(site, 'examples'), { recursive: true });
fs.copyFileSync(path.join(root, 'dist/ecg-generator.html'), path.join(site, 'index.html'));
for (const f of fs.readdirSync(path.join(root, 'examples'))) {
  if (f.endsWith('.svg')) fs.copyFileSync(path.join(root, 'examples', f), path.join(site, 'examples', f));
}
fs.writeFileSync(path.join(site, '.nojekyll'), '');
// Cloudflare Pages reads _headers; GitHub Pages ignores it.
fs.writeFileSync(path.join(site, '_headers'), '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n');
console.log(`site/ ready: index.html + ${fs.readdirSync(path.join(site, 'examples')).length} examples`);
