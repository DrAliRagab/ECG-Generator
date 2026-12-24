// Continuous (non-beat) sources: atrial fibrillation f-waves, flutter F-waves, ventricular
// fibrillation, ventricular flutter, and recording artifacts.

import { agauss, dirFromAngles, scale, unit, add } from './math.js';
import { LEADS } from './leads.js';

/** Typical flutter wave shape over one cycle (phase 0..1): slow negative ramp, sharp return. */
function flutterShape(ph) {
  let s = 0;
  for (const k of [-1, 0, 1]) {
    const p = ph + k;
    s += -1.0 * agauss(p, 0.6, 0.27, 0.085) + 0.3 * agauss(p, 0.84, 0.05, 0.12);
  }
  return s + 0.18; // re-centre so the mean is ~0
}

/** Discrete (non-sawtooth) F wave over one cycle: a single rounded hump. */
function discreteF(ph) {
  let s = 0;
  for (const k of [-1, 0, 1]) s += agauss(ph + k, 0.58, 0.1, 0.08);
  return s;
}

/**
 * Add continuous VCG sources in-place.
 * ctx: { vcg, fs, t0, sim, rng }
 */
export function addContinuous({ vcg, fs, t0, sim, rng }) {
  const [vx, vy, vz] = vcg;
  const n = vx.length;
  const segs = sim.segments;

  // flutter event times per segment for phase alignment
  const flutterTimes = sim.atrial.filter((a) => a.kind === 'flutter').map((a) => a.t);
  let fIdx = 0;

  // AF f-waves: a train of individual, disorganised wavelets. Real f-waves vary wave-to-wave in cycle
  // length (CV ~25-30%), amplitude, width, shape and polarity, and wax and wane over seconds (stretches of
  // near-flat baseline alternate with coarser runs). A few fixed sinusoids instead look like flutter.
  const afWaves = [];
  const afBase = unit([-0.35, 0.45, -0.85]); // seen best in V1 and the inferior leads
  const afEnv = [0, 1, 2].map(() => ({ f: 0.25 + 0.5 * rng(), ph: rng() * 6.28 }));
  const afAt = (t) => afWaves.length === 0 || t > afWaves[afWaves.length - 1].t - 0.5;
  function extendAF(tEnd, a) {
    let t = afWaves.length ? afWaves[afWaves.length - 1].t : t0 - 0.4;
    let la = afWaves.length ? afWaves[afWaves.length - 1].la : 0;
    const meanCL = 1 / (a.fibFrequency || 6.5);
    while (t < tEnd) {
      const cl = Math.min(0.3, Math.max(0.09, meanCL * Math.exp(0.3 * rng.normal())));
      t += cl;
      la = 0.7 * la + 0.5 * rng.normal(); // per-wave amplitude, correlated over a few waves
      let env = 0;
      for (const e of afEnv) env += Math.sin(2 * Math.PI * e.f * t + e.ph);
      env = Math.max(0.12, 0.62 + 0.28 * env); // slow waxing / waning
      const dir = unit(add(afBase, [rng.normal() * 0.55, rng.normal() * 0.55, rng.normal() * 0.45]));
      afWaves.push({
        t, la, dir,
        amp: Math.exp(0.45 * la) * env * (rng() < 0.15 ? -1 : 1),
        sl: cl * (0.16 + 0.12 * rng()), sr: cl * (0.18 + 0.16 * rng()),
        neg: 0.25 + 0.6 * rng(), off: cl * (0.38 + 0.2 * rng()), wn: cl * (0.15 + 0.12 * rng()),
      });
    }
  }
  let afIdx = 0;
  // VF oscillators
  const vfOsc = [4.2, 5.3, 6.4, 3.4].map((f) => ({
    f: f * (0.9 + 0.2 * rng()),
    phase: rng() * 6.28,
    amp: 0.6 + 0.4 * rng(),
    dir: dirFromAngles(rng() * 360, rng() * 120 - 60),
    drift: dirFromAngles(rng() * 360, rng() * 120 - 60),
  }));

  let seg = segs[0];
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs;
    if (!(t >= seg.start && t < seg.end)) seg = segs.find((s) => t >= s.start && t < s.end) || seg;
    const a = seg.rhythm.atrial;
    const vm = seg.rhythm.ventricular.mechanism;

    if (a.mechanism === 'fibrillation' && vm !== 'vf') {
      if (afAt(t + 0.5)) extendAF(t + 2, a);
      while (afIdx < afWaves.length && afWaves[afIdx].t < t - 0.35) afIdx++;
      const k = a.fibAmplitude * 1.6;
      let x = 0, y = 0, z = 0;
      for (let j = afIdx; j < afWaves.length && afWaves[j].t < t + 0.35; j++) {
        const w = afWaves[j];
        const sh = agauss(t, w.t, w.sl, w.sr) - w.neg * agauss(t, w.t + w.off, w.wn, w.wn * 1.3);
        const v = sh * w.amp * k;
        x += w.dir[0] * v; y += w.dir[1] * v; z += w.dir[2] * v;
      }
      vx[i] += x; vy[i] += y; vz[i] += z;
    }

    if (a.mechanism === 'flutter' && vm !== 'vf') {
      while (fIdx + 1 < flutterTimes.length && flutterTimes[fIdx + 1] <= t) fIdx++;
      const cyc = 60 / a.flutterRate;
      const te = flutterTimes[fIdx] ?? 0;
      const ph = (((t - te) / cyc) % 1 + 1) % 1;
      const sign = a.flutterType === 'reverse' ? -1 : 1;
      const s = flutterShape(ph) * a.flutterAmplitude * sign;
      vx[i] += 0.05 * s; vy[i] += 1.0 * s; vz[i] += 0.35 * s;
      // V1: discrete upright F waves with near-isoelectric gaps (LITFL), from the anterior / rightward
      // septal phase of the circuit, peaking with the inferior sawtooth nadir.
      const d1 = discreteF(ph) * a.flutterAmplitude * sign * 0.75;
      vx[i] += -0.6 * d1; vy[i] += 0.1 * d1; vz[i] += -0.79 * d1;
    }

    if (vm === 'vf') {
      const A = seg.rhythm.ventricular.vfAmplitude;
      let x = 0, y = 0, z = 0;
      for (const o of vfOsc) {
        o.phase += (2 * Math.PI * o.f) / fs + 0.03 * rng.normal();
        o.amp = Math.max(0.1, o.amp + 0.006 * rng.normal() - 0.002 * (o.amp - 0.7));
        const mix = 0.5 + 0.5 * Math.sin(t * 0.7 + o.f);
        const d = [o.dir[0] * mix + o.drift[0] * (1 - mix), o.dir[1] * mix + o.drift[1] * (1 - mix), o.dir[2] * mix + o.drift[2] * (1 - mix)];
        const s = Math.sin(o.phase) * o.amp;
        x += d[0] * s; y += d[1] * s; z += d[2] * s;
      }
      vx[i] += x * A; vy[i] += y * A; vz[i] += z * A;
    }

    if (vm === 'ventricular-flutter') {
      const rate = seg.rhythm.ventricular.rate || 280;
      // Large (~3 mV peak-to-peak in II), regular sine-like oscillation with slight beat-to-beat amplitude
      // drift and a small 2nd harmonic so the up- and down-strokes are not perfectly symmetrical.
      const ph = 2 * Math.PI * (rate / 60) * t;
      const s = (Math.sin(ph) + 0.18 * Math.sin(2 * ph + 0.6)) * 1.55 * (1 + 0.08 * Math.sin(0.9 * t));
      const d = dirFromAngles(-105, 20);
      vx[i] += d[0] * s; vy[i] += d[1] * s; vz[i] += d[2] * s;
    }
  }
}

/** Pacing spikes, added after projection (very narrow, so they bypass the Gaussian path). */
export function addSpikes(leads, spikes, { fs, t0, projection, pacing }) {
  const n = leads.I.length;
  for (const sp of spikes) {
    const i = Math.round((sp.t - t0) * fs);
    if (i < 0 || i >= n - 2) continue;
    const p = pacing(sp.seg);
    const amp = p.spikeAmplitude * (p.bipolar ? 0.25 : 1);
    const v = sp.chamber === 'A' ? scale(dirFromAngles(70, 20), amp) : scale(dirFromAngles(-75, -25), amp);
    // keep a minimum visible size in the independent leads (real spikes are seen almost everywhere);
    // III, aVR, aVL and aVF are derived from I and II so the limb leads stay Einthoven-consistent
    const vis = {};
    for (const L of ['I', 'II', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']) {
      const pr = projection[L];
      const val = pr[0] * v[0] + pr[1] * v[1] + pr[2] * v[2];
      vis[L] = Math.sign(val || 1) * Math.max(Math.abs(val), 0.25 * amp);
    }
    vis.III = vis.II - vis.I;
    vis.aVR = -(vis.I + vis.II) / 2;
    vis.aVL = vis.I - vis.II / 2;
    vis.aVF = vis.II - vis.I / 2;
    for (const L of LEADS) {
      leads[L][i] += vis[L];
      leads[L][i + 1] += vis[L] * 0.6;
      leads[L][i + 2] -= vis[L] * 0.15;
    }
  }
}

/**
 * Recording artifacts.
 * noise: { baseline (mV), baselineFreq (Hz), muscle (mV rms), powerline (mV), powerlineFreq, motion (events/10 s) }
 */
export function addArtifacts(leads, noise, { fs, t0, rng }) {
  if (!noise) return;
  const n = leads.I.length;
  const limb = new Set(['I', 'II', 'III', 'aVR', 'aVL', 'aVF']);
  // Electrode-level baseline wander so the limb leads stay Einthoven-consistent.
  const elec = {};
  const electrodes = ['RA', 'LA', 'LL', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
  for (const e of electrodes) {
    const arr = new Float32Array(n);
    const bw = noise.baseline || 0;
    const ms = noise.muscle || 0;
    const f1 = (noise.baselineFreq || 0.25) * (0.7 + 0.6 * rng());
    const f2 = 0.07 + 0.05 * rng();
    const p1 = rng() * 6.28, p2 = rng() * 6.28;
    const a1 = bw * (0.4 + 0.6 * rng()), a2 = bw * 0.5 * rng();
    let lp = 0, lp2 = 0;
    const alpha = Math.exp(-2 * Math.PI * 45 / fs);
    const emgScale = ms * (e === 'RA' || e === 'LA' || e === 'LL' ? 1.4 : 0.8);
    for (let i = 0; i < n; i++) {
      const t = t0 + i / fs;
      let v = a1 * Math.sin(2 * Math.PI * f1 * t + p1) + a2 * Math.sin(2 * Math.PI * f2 * t + p2);
      if (ms) {
        lp = alpha * lp + (1 - alpha) * rng.normal();
        lp2 = 0.6 * lp2 + 0.4 * lp;
        v += (lp - lp2) * emgScale * 6;
      }
      arr[i] = v;
    }
    if (noise.motion) {
      const count = Math.round(noise.motion * (n / fs) / 10);
      for (let k = 0; k < count; k++) {
        if (rng() < 0.5) continue;
        const c = Math.floor(rng() * n);
        const A = (rng() - 0.5) * 1.2;
        for (let i = Math.max(0, c - 400); i < Math.min(n, c + 600); i++) {
          const d = (i - c) / fs;
          arr[i] += A * Math.exp(-(d * d) / 0.01) * (d > 0 ? Math.exp(-d * 3) : 1);
        }
      }
    }
    // Rest tremor (e.g. Parkinsonian, 4-6 Hz) on the limb electrodes, waxing and waning
    if (noise.tremor && (e === 'RA' || e === 'LA' || e === 'LL')) {
      const f = (noise.tremorFreq || 5) * (0.95 + 0.1 * rng());
      const ph = rng() * 6.28, side = e === 'LL' ? 0.5 : 0.8 + 0.4 * rng();
      for (let i = 0; i < n; i++) {
        const t = t0 + i / fs;
        const env = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.23 * t + ph);
        arr[i] += noise.tremor * side * env * Math.sin(2 * Math.PI * f * t + ph);
      }
    }
    elec[e] = arr;
  }
  const wct = (i) => (elec.RA[i] + elec.LA[i] + elec.LL[i]) / 3;
  const pl = noise.powerline || 0;
  const plf = noise.powerlineFreq || 50;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / fs;
    const ra = elec.RA[i], la = elec.LA[i], ll = elec.LL[i];
    const hum = pl ? pl * Math.sin(2 * Math.PI * plf * t) : 0;
    leads.I[i] += la - ra;
    leads.II[i] += ll - ra;
    leads.III[i] += ll - la;
    leads.aVR[i] += ra - (la + ll) / 2;
    leads.aVL[i] += la - (ra + ll) / 2;
    leads.aVF[i] += ll - (ra + la) / 2;
    const w = wct(i);
    for (let k = 1; k <= 6; k++) leads['V' + k][i] += elec['V' + k][i] - w;
    if (hum) for (const L of LEADS) leads[L][i] += hum * (limb.has(L) ? 1 : 0.6);
  }
}
