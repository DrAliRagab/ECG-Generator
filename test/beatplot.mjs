// Dev tool: large single-beat plot per lead. usage: node test/beatplot.mjs '<heartJSON>' out.svg [leads] [micro 0|1]
import { resolveHeart, buildQRST, buildP } from '../src/engine/morphology.js';
import { renderPlaced, project } from '../src/engine/synth.js';
import { buildProjection, LEADS } from '../src/engine/leads.js';
import { writeFileSync } from 'fs';
import { PRESETS, generateECG } from '../src/index.js';
const arg = process.argv[2] || '{}';
const fromPreset = arg.startsWith('@');
const heart = fromPreset ? null : resolveHeart(JSON.parse(arg));
const leadsWanted = (process.argv[4] || 'I,II,V1,V2,V3,V4,V5,V6').split(',');
const micro = process.argv[5] === '1' ? [{ frac: 0.3, s: 3, v: [0.05, -0.03, 0.04] }, { frac: 0.62, s: 3, v: [-0.04, 0.05, 0.06] }, { frac: 0.85, s: 3, v: [0.03, 0.04, -0.05] }] : [];
let placed;
if (fromPreset) {
  const r = generateECG(PRESETS.find((x) => x.id === arg.slice(1)).spec, { seed: 7 });
  const bt = r.beats.filter((x) => x.components && x.qrsDuration && x.t >= 0)[Number(process.argv[6] || 0)];
  placed = [{ origin: 0.3, components: bt.components }];
} else {
  const b = buildQRST(heart, { kind: 'conducted', rr: 0.8, micro });
  placed = [{ origin: 0.3, components: b.components }, { origin: 0.14, components: buildP(heart, {}).components }];
}
const { vcg, local } = renderPlaced(placed, { fs: 1000, t0: 0, duration: 0.8 });
const L = project(vcg, local, buildProjection());
const END = process.env.LONG ? 750 : 450; const W = 300, H = 300, sx = 300 / (END - 250), sy = 80; let out = '';
leadsWanted.forEach((ld, k) => {
  const ox = (k % 4) * W, oy = Math.floor(k / 4) * H + H / 2;
  let d = ''; for (let i = 250; i < END; i++) d += (d ? "L" : "M") + (ox + (i - 250) * sx).toFixed(1) + ',' + (oy - L[ld][i] * sy).toFixed(1);
  out += `<line x1="${ox}" y1="${oy}" x2="${ox + W}" y2="${oy}" stroke="#ddd"/><text x="${ox + 5}" y="${oy - H / 2 + 15}" font-size="14">${ld}</text><path d="${d}" fill="none" stroke="#000" stroke-width="1.5"/>`;
});
writeFileSync(process.argv[3], `<svg xmlns="http://www.w3.org/2000/svg" width="${4 * W}" height="${Math.ceil(leadsWanted.length / 4) * H}" style="background:#fff">${out}</svg>`);
