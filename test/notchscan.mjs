// Dev tool: flag QRS complexes with more turning points than an R/S/Q shape should have.
// usage: node test/notchscan.mjs [presetId...]
import { PRESETS, generateECG } from '../src/index.js';
import { renderPlaced, project } from '../src/engine/synth.js';
import { buildProjection, LEADS } from '../src/engine/leads.js';
const ids = process.argv.slice(2);
const proj = buildProjection();
const rows = [];
for (const p of PRESETS) {
  if (ids.length && !ids.includes(p.id)) continue;
  let r; try { r = generateECG(p.spec, { seed: 7 }); } catch (e) { continue; }
  const beats = r.beats.filter((b) => b.components && b.qrsDuration && b.t >= 0).slice(0, 3);
  const flagged = new Set(); let worst = 0;
  for (const b of beats) {
    const { vcg, local } = renderPlaced([{ origin: 0.2, components: b.components }], { fs: 1000, t0: 0, duration: 0.2 + b.qrsDuration / 1000 + 0.06 });
    const L = project(vcg, local, proj);
    for (const ld of LEADS) {
      const a = L[ld]; const s = 190, e = Math.min(a.length - 1, 200 + Math.round(b.qrsDuration) + 15);
      // turning points with prominence > 0.05 mV (zig-zag filter)
      let ext = 0, dir = 0, ref = a[s];
      for (let i = s; i <= e; i++) {
        const v = a[i];
        if (dir >= 0) { if (v > ref) ref = v; else if (ref - v > 0.05) { if (dir === 1) ext++; dir = -1; ref = v; } }
        if (dir <= 0) { if (v < ref) ref = v; else if (v - ref > 0.05) { if (dir === -1) ext++; dir = 1; ref = v; } }
      }
      if (ext >= 3) { flagged.add(ld); worst = Math.max(worst, ext); }
    }
  }
  if (flagged.size) rows.push(`${p.id.padEnd(26)} ${worst} ${[...flagged].join(',')}`);
}
console.log(rows.join('\n') || 'no notched QRS'); console.log(rows.length, 'presets flagged');
