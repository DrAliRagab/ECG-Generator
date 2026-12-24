// Dev tool: print per-lead amplitudes of a single beat for morphology tuning.
// usage: node test/beatstats.mjs '{"conduction":{"rbbb":true}}' [kind]
import { resolveHeart, buildQRST, buildP } from '../src/engine/morphology.js';
import { renderPlaced, project } from '../src/engine/synth.js';
import { buildProjection, LEADS } from '../src/engine/leads.js';
const heart = resolveHeart(JSON.parse(process.argv[2] || '{}'));
const kind = process.argv[3] || 'conducted';
const b = buildQRST(heart, { kind, rr: 0.8, focus: process.argv[4] });
const p = buildP(heart, {});
const fs = 1000;
const { vcg, local } = renderPlaced([{ origin: 0.3, components: b.components }, { origin: 0.14, components: p.components }], { fs, t0: 0, duration: 1.0 });
const leads = project(vcg, local, buildProjection());
const at = (L, ms) => leads[L][Math.round(300 + ms)];
console.log(`QRSd=${b.qrsDuration.toFixed(0)} QT=${b.qt.toFixed(0)}`);
console.log('lead   P      Qmin   Rmax   Smin(after R)  J+40   Tpk');
for (const L of LEADS) {
  const a = leads[L];
  let pmax = 0; for (let i = 140; i < 260; i++) if (Math.abs(a[i]) > Math.abs(pmax)) pmax = a[i];
  let rmax = -9, ri = 0; for (let i = 300; i < 300 + b.qrsDuration + 30; i++) if (a[i] > rmax) { rmax = a[i]; ri = i; }
  let qmin = 0; for (let i = 295; i < ri; i++) qmin = Math.min(qmin, a[i]);
  let smin = 0; for (let i = ri; i < 300 + b.qrsDuration + 20; i++) smin = Math.min(smin, a[i]);
  let t = 0; for (let i = 300 + b.qrsDuration + 60; i < 300 + b.qt; i++) if (Math.abs(a[i]) > Math.abs(t)) t = a[i];
  console.log(L.padEnd(5), [pmax, qmin, rmax, smin, at(L, b.qrsDuration + 40), t].map(v => v.toFixed(2).padStart(6)).join(' '));
}
