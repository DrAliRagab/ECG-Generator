// Export every preset ECG into one PDF: one A4 landscape review page per ECG, grouped by category,
// with a bookmark for each.
//   node scripts/export-all-pdf.mjs [out.pdf] [--seed 7] [--review]
// --review adds a fillable clinical review sheet after each ECG, for a clinician to tick and comment on.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createECG, PRESETS, renderPDFCollection } from '../src/index.js';

const args = process.argv.slice(2);
const seedAt = args.indexOf('--seed');
const review = args.includes('--review');
const seed = seedAt >= 0 ? Number(args[seedAt + 1]) : 7;
const out = args.find((a, i) => !a.startsWith('--') && (seedAt < 0 || i !== seedAt + 1)) || 'all-ecgs.pdf';

// Group by category, keeping the order the categories first appear in
const order = [...new Set(PRESETS.map((p) => p.category))];
const presets = [...PRESETS].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));

const items = presets.map((p) => {
  const { ecg, spec, preset } = createECG({ preset: p.id, seed });
  const d = { ...(preset.display || {}) };
  return {
    ecg,
    opts: {
      ...d,
      layout: d.layout || '3x4',
      title: preset.name,
      notes: (preset.summary || preset.features) ? { summary: preset.summary, source: preset.source, features: preset.features } : undefined,
      category: preset.category, description: preset.description, presetId: preset.id, spec,
    },
  };
});

const bytes = renderPDFCollection(items, { title: `ECG library: ${items.length} ECGs`, deflate: (b) => zlib.deflateSync(b, { level: 9 }), reviewSheet: review });
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, bytes);
console.log(`Wrote ${out}: ${items.length} ECGs${review ? ' with review sheets' : ''}, ${(bytes.length / 1048576).toFixed(1)} MB`);
