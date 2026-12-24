# Developer API

[Documentation](README.md) · [Preset catalogue](PRESETS.md) · [Command line](EXPORTS.md#command-line) · [How the project works](DEVELOPMENT.md)

ECG Generator is an ES module with no dependencies. It runs in Node ≥ 18 and in modern browsers.

```sh
npm install ecg-generator
```

```js
import { createECG } from 'ecg-generator';

const { svg, ecg } = createECG({ preset: 'stemi-inferior', seed: 42 });
```

The examples use the package name. From a checkout you can also import from `./src/index.js` in a script at the repository root. TypeScript declarations ship with the package ([src/index.d.ts](../src/index.d.ts)). For a runnable example that inspects individual beats, see [Inspect one recording](DEVELOPMENT.md#inspect-one-recording).

- [Functions](#functions)
- [The ECG object](#the-ecg-object)
- [The spec](#the-spec)
- [Model behaviour and validation](#model-behaviour-and-validation)
- [Render options](#render-options)
- [PDF and HTML reports](#pdf-and-html-reports)
- [Presets](#presets)
- [Command line](#command-line)
- [Using it in a web page](#using-it-in-a-web-page)

## Functions

| Function | Returns | Purpose |
|---|---|---|
| `createECG(options)` | `{ svg, ecg, spec, preset }` | One call: start from a preset, merge a spec over it, generate and render |
| `generateECG(spec, options?)` | `ECG` | Run the model: signals, events and measurements. `{ includeVector: true }` also retains `vector.xyz` and `vector.projection`. |
| `leadLandmarks(ecg, lead)` | `LeadLandmark[]` | Observe Q, QS, R, S and ST60 in a recorded lead, including inverted leads such as `-aVR`. |
| `resolveDisplay(options?, presetDisplay?)` | resolved render options | Apply explicit settings over preset defaults, validate values and fill missing paper settings. |
| `renderSVG(ecg, opts)` | `string` | Draw an ECG on paper as SVG (millimetre units) |
| `renderPDF(ecg, opts)` | `Uint8Array` | A4 landscape report; `trueScale: true` prints the ECG on separate sheets and `reviewSheet: true` adds a fillable clinical review sheet |
| `renderPDFCollection(items, meta)` | `Uint8Array` | Many ECGs in one PDF with bookmarks |
| `renderReportHTML(ecg, opts)` | `string` | A standalone HTML report page |
| `buildReport(ecg, ctx)` | `{ sections, … }` | The report content as data, to render your own way |
| `describeTracing(ecg)` | `array` | Plain-language list of what the tracing contains, from the model's own events |
| `checkSpec(spec)` | normalised spec | Validates a spec; throws with the valid choices for any unknown name or value |
| `deepMerge(base, overrides)` | merged object | Merge nested settings. An array in the overrides replaces the corresponding list in full. |
| `PRESETS`, `getPreset(id)`, `presetCategories()` | | The 169 named starting points |
| `DEFAULT_HEART`, `DEFAULT_RHYTHM`, `TERRITORIES`, `FOCI`, `LEADS` | | Defaults and enumerations |

### createECG

```js
import { createECG } from 'ecg-generator';

// A preset with overrides merged on top: inferior STEMI with Wenckebach block
const { svg, ecg } = createECG({
  preset: 'stemi-inferior',
  spec: { rhythm: { av: { block: 'wenckebach' } } },
  layout: '3x4', rhythmLeads: ['II', 'V1'], theme: 'red', seed: 42,
});

// Fully custom, as a 30-second two-lead strip
const strip = createECG({
  spec: { rhythm: { atrial: { mechanism: 'fibrillation' }, av: { afRate: 130 } } },
  layout: 'strip', stripLeads: ['II', 'V1'], duration: 30, rowDuration: 10,
});
```

Options: `preset`, `spec` (merged over the preset's spec), `seed`, `duration`, `notes` (`false` to omit the summary block) and any [render option](#render-options). The same seed and spec reproduce a tracing with the same generator version. Changing a preset's spec beyond the seed gives it a **Custom ECG** title and removes the original teaching notes. Explicit `title` and `notes` still take precedence. The returned `preset` identifies the starting point.

### generateECG and renderSVG

```js
import { generateECG, renderSVG } from 'ecg-generator';

const ecg = generateECG({ duration: 20, seed: 1, heart: { conduction: { lbbb: true } } });
const svg = renderSVG(ecg, { layout: 'strip', stripLeads: ['II'], rowDuration: 10 });
```

## The ECG object

| Field | Content |
|---|---|
| `leads` | `{ I, II, III, aVR, aVL, aVF, V1 … V6 }`, each a `Float32Array` in mV |
| `fs` | Sample rate (Hz), default 1000 |
| `duration`, `seed`, `spec` | What was generated |
| `measurements` | `ventricularRate`, `atrialRate`, `pr`, `qrs`, `qt`, `qtc` (ms), `pAxis`, `qrsAxis`, `tAxis` (degrees), `beatCounts` |
| `sim` | Every atrial and ventricular event, pacing spikes and segments: use it to build answer keys |
| `beats` | The beats as drawn |
| `landmarks` | Model timing points in chronological order, limited to the recorded interval |

### Waveform landmarks

```js
import { createECG, leadLandmarks } from 'ecg-generator';

const { ecg } = createECG({ preset: 'normal', presetVersion: 1, seed: 7 });
const starts = ecg.landmarks.filter(p => p.kind === 'QRS-onset');
const peaks = leadLandmarks(ecg, 'II').filter(p => p.kind === 'R');
```

Model landmarks identify P onset and end, QRS onset, J, T centre and end, U and delta centres, and atrial or ventricular pacing spikes. `t` is the model time in seconds; `sample` is the nearest available zero-based sample. `seg` identifies the originating segment. `source` and `eventIndex` point into `ecg.beats`, `ecg.sim.atrial` or `ecg.sim.spikes`. A partial beat at the edge can have only one visible boundary. A component centre can fall under another wave. A pacing spike can occur without capture.

Lead observations report `beatIndex`, `seg`, `lead`, `sample`, sample time `t`, voltage `mv` and change from baseline `delta` in mV. The model defines the QRS window. The largest positive deflection and negative deflections before and after it must exceed 0.04 mV relative to the sample 20 ms before QRS (or sample zero). A negative complex without an R is labelled QS. ST60 samples J + 60 ms when the baseline and sample fit. Noise, filters and overlapping waves can change the observations. These are teaching aids for synthetic recordings.

The measurements summarise model events and wave components. QTc uses the reference beat's correction formula and the cycle length its QT has adapted to. This can differ from the preceding RR. `pr` is `null` when P waves do not drive the ventricles (complete block, VT, absent P waves). `atrialRate` is `null` when there is no organised atrial activity. Ventricular fibrillation reports `ventricularRate: null` (asystole reports 0).

`qrs`, `qt` and `qtc` can also be `null` when unmeasurable. `qtcFormula` identifies the correction used for the reference beat, including when segments use different formulas.

## The spec

This is a field reference. The comments, alternatives (`|`) and ranges below are shorthand. For JSON you can paste directly into the editor, start with [this two-segment example](EDITOR.md#edit-the-json). Time is in seconds for recording and segment durations, milliseconds for PR, QRS and QT. The API accepts recording durations of 0.5–600 seconds and integer sample rates of 100–4000 Hz.

```jsonc
{
  "duration": 10, "seed": 7, "fs": 1000,
  "heart": {
    "p":   { "axis": 60, "amplitude": 1, "duration": 100 },
    "qrs": { "axis": 60, "rotation": 0, "amplitude": 1, "duration": 90 },   // rotation: + = early transition
    "t":   { "amplitude": 1, "axisShift": 0, "width": 1, "inverted": false },
    "qt":  { "qtc": 410, "formula": "bazett" },          // bazett | fridericia | framingham | hodges
    //  A QTc or QRS duration you set is the one drawn. Left out, conditions add their typical change
    //  (e.g. raised ICP, hypocalcaemia lengthen the QTc) and blocks get a typical width (LBBB 150,
    //  RBBB 135, IVCD 125 ms). A set width below a block's definition is raised to it (BBB 120, IVCD 111).
    "st":  { "vector": { "axis": 60, "anterior": 0, "mv": 0.1 } },  // any custom ST injury vector
    "conduction":  { "rbbb": false | "incomplete" | true, "lbbb": false, "lafb": false, "lpfb": false,
                     "wpw": false | "left-lateral" | "posteroseptal" | "right-free-wall" | "anteroseptal", "ivcd": false },
    "hypertrophy": { "lvh": 0..2, "lvhStrain": false, "rvh": 0..2, "rvhStrain": false, "lae": false, "rae": false },
    //  rvhStrain without rvh = acute RV strain (T inversion V1-V3 and inferior leads, e.g. massive PE)
    "infarcts": [ { "territory": "inferior", "stage": "acute", "size": 1 } ],
    //  territories: septal anteroseptal anterior anterolateral extensive-anterior lateral high-lateral
    //               inferior inferolateral inferoposterior posterior right-ventricular
    //  stages: hyperacute | acute | subacute | evolving | reperfused | old | ischemia | nstemi | aneurysm
    //  reperfused: reperfusion T waves of any wall, "pattern": "inverted" (default) | "biphasic"
    //  (Wellens in the LAD territory is conditions.wellens). ischemia/nstemi: ST depression facing the
    //  wall with ST elevation only in aVR, no reciprocal elevation elsewhere.
    "conditions": { "hyperkalemia": 0-4, "hypokalemia": 0-3, "hypercalcemia": 0-2, "hypocalcemia": 0-2,
                    "digoxin": true, "tca": 0-2, "sodiumChannel": 0-2, "pericarditis": true, "leftMain": 0-2.5,
                    "diffuseIschemia": 0-2.5, "wellens": "A"|"B", "deWinter": true, "brugada": 1|2,
                    "earlyRepolarization": true, "hypothermia": 0-2.5, "raisedICP": 0-1.5, "apicalHCM": 0-1.5,
                    "arvc": true, "epsilon": true, "peS1Q3T3": true, "crochetage": true, "bundgaard": true,
                    "hypothyroid": true, "paediatric": true, "alternans": true, "dextrocardia": true,
                    "lowVoltage": true | 0.15-1 },   // true = 0.4 x normal voltage; a number is the fraction kept
    "extraComponents": [ { "type": "g", "t": 120, "sl": 10, "sr": 20, "v": [0, 0.1, 0] } ]   // raw vector waves
  },
  "rhythm": {
    "atrial":  { "mechanism": "sinus|ectopic|wandering|mat|flutter|fibrillation|none", "rate": 72,
                 "rsa": 0.03, "variability": 0.015, "pAxis": null, "pause": { "probability": 0.1, "duration": 2 },
                 "exitBlock": 0, "flutterRate": 300, "flutterType": "typical|reverse", "fibAmplitude": 0.07 },
    "av":      { "pr": 160, "block": "none|first|wenckebach|mobitz2|fixed|variable|high-grade|complete",
                 "ratio": 2, "cycle": 4, "increment": 90, "erp": 330, "afRate": 110, "afIrregularity": 0.32 },
    //  AF with conduction.wpw is pre-excited AF: afRate up to ~300, QRS width varies with pre-excitation
    "escape":  { "junctional": 40, "ventricular": 30, "junctionalEnabled": true, "ventricularEnabled": true,
                 "ventricularFocus": "LV-apex", "retrogradeP": false },
    "ectopy":  [ { "type": "PVC|PAC|PJC", "pattern": "random|bigeminy|trigeminy|quadrigeminy|couplet|run",
                   "probability": 0.15, "coupling": 0.58, "focus": "RVOT" | ["RVOT","LV-apex"],
                   "interpolated": false, "aberrancy": "auto", "runLength": 5, "runRate": 160, "ensure": true } ],
    "ventricular": { "mechanism": "none|vt|polymorphic-vt|torsades|bidirectional|aivr|junctional|vf|ventricular-flutter|asystole",
                     "rate": 170, "focus": "LV-apex", "retrogradeP": "none|before|buried|after", "vfAmplitude": 0.5 },
    "pacing":  { "mode": "none|AAI|VVI|DDD|AOO|VOO", "rate": 60, "avDelay": 170, "captureFailure": 0, "ensureCaptureFailure": false, "senseFailure": 0, "bipolar": false }
  },
  "segments": [ { "duration": 5, "rhythm": {...}, "heart": {...} }, { "duration": 5, "rhythm": { "ventricular": { "mechanism": "vf" } } } ],
  "noise": { "baseline": 0.03, "muscle": 0.004, "powerline": 0, "powerlineFreq": 50, "motion": 0 },   // or false
  "physiology": { "age": "child", "breathing": 1.5, "qtAdaptation": 0.15 },  // optional example
  "recording": { "contact": "pop", "electrode": "V2", "start": 2, "lowPass": 35 },  // optional example
  "leadReversal": "none|LA-RA|LA-LL|RA-LL|V1-V2|precordial-reversed|V1V2-high"
}
```

Ectopy timing: `coupling` ≤ 2 is a fraction of the basic cycle (sinus or paced cycle length) and never falls inside the preceding T wave; a value > 2 is milliseconds and is taken literally (use it for R-on-T). The simulator tries to show random ectopy and sinus pauses by the middle of each segment. For PVCs with multiple listed foci it targets at least two distinct visible origins. Very short strips, refractoriness and competing rhythms can prevent this. The findings list observed PVC origins. Set `"ensure": false` on the rule (or on `pause`) for purely random behaviour.

The capture-failure preset sets `rhythm.pacing.ensureCaptureFailure` to `true`. With a positive `captureFailure`, the simulator forces one missed capture if a pacing stimulus falls in the middle of the segment and none has failed yet. This requires a stimulus in the window. The default for custom pacing is `false`, preserving the requested probability alone.

Ventricular foci (for PVCs, VT and escape): `RVOT`, `RV-apex`, `RV-free-wall`, `LVOT`, `LV-apex`, `LV-lateral`, `LV-posterior-fascicle`, `LV-anterior-fascicle`, `septal`, `biventricular`, or a custom `{ "axis": deg, "anterior": deg, "width": ms }`.

Noise parameters must be finite numbers. Artefact amplitudes (`baseline`, `muscle`, `powerline`, `tremor`) accept 0–100 mV, `motion` accepts 0–1000 events per 10 s and frequencies (`baselineFreq`, `tremorFreq`, `powerlineFreq`) must be positive and at most 4000 Hz. These are input limits, not recommended settings.

The [physiology and recording guide](PHYSIOLOGY.md) describes the optional fields, processing order, parameter limits and examples. Settings apply across the recording. Explicit heart and rhythm parameters take precedence over profile defaults. `noise: false` disables ordinary noise independently of `recording`.

## Model behaviour and validation

The following checks cover the underlying generator (`npm test` includes a parameter sweep plus 400 random combinations on a fixed seed). Orientation and habitus can further shift axes and amplitudes. Model measurements precede noise, calibration, clipping and filtering, which can alter measured voltages and apparent times on the paper.

- **Nothing is silently ignored.** Every option name and enumerated value is validated (`checkSpec`). A misspelling such as `"territory": "apical"` or `"mechanism": "sinuss"` throws an error that lists the valid choices instead of quietly drawing something else. British spellings and common synonyms are accepted and normalised (`hyperkalaemia`, `af`, `chb`, `mobitz1`, `tdp`, `pvc`, ...). Numbers must be finite and inside a plausible range.
- **The QRS axis you ask for is the axis the limb leads show** (within about 5 degrees) for normal conduction, over the full 360 degrees and with any horizontal rotation or LV hypertrophy: the engine solves for the main vector that gives the requested net axis. `qrs.axis` is the axis of normal ventricular activation; conditions that shift the axis in a patient shift it here in the same direction, and the reported axis is always the net QRS area of what is drawn. LAFB and LPFB set the axis themselves (about -60 and +115 degrees), LBBB moves it 20-30 degrees to the left, RVH moves it to the right, a Q-wave infarct moves it away from the infarct, and RBBB adds a wide terminal S in lead I that moves the net axis a little to the right while staying in the normal range (isolated RBBB at the default axis reports about +85 degrees; a marked shift needs an added fascicular block). The T-wave axis stays in the normal quadrant when the QRS axis is deviated, so axis deviation alone never looks like ischaemia; use `t.axisShift` to move it.
- **Voltages stay physiological.** Normal hearts stay below LVH voltage criteria at every axis (Sokolow-Lyon about 2.9-3.3 mV); `lvh: 1` meets them. Stacked settings (hypertrophy x amplitude x rotation) are compressed smoothly towards a ceiling of about 5 mV in the chest leads and 3 mV in the limb leads rather than growing without limit. Severity scales are clamped to the ranges above; `true` means 1.
- **Reported numbers describe the tracing.** P, QRS and T axes are read from the leads as recorded, so they change with limb-lead reversal and dextrocardia. QTc equals the requested value in a regular rhythm. Ventricular fibrillation reports no ventricular rate (`null`, not 0, which is asystole); ventricular flutter reports its own rate and no atrial rate.
- **QT follows the rate slowly by default.** The QT of each beat adapts to a running average of the preceding cycles (QT hysteresis). Use `physiology.qtAdaptation` to change the response.
- **Subsidiary pacemakers stay subsidiary.** If the escape rates are left at their defaults and a slow atrial rate is requested (for example sinus bradycardia at 30/min), the default escape rates step down below it, so the result is the bradycardia that was asked for. Escape rates given explicitly are always used as given.
- **Combined pathology keeps its parts.** A left-ventricular infarct removes the forces of its own territory only; the late right-ventricular force of RBBB (the R' in V1) and of RVH remain. Dextrocardia reverses the limb leads and also loses voltage across the left chest leads.
- **Limb identities** hold for the physiological projections. Added common-mode interference, offsets and clipping can break them.

The model uses a single moving dipole with lead-local corrections. Each preset aims to illustrate selected features of a condition. Tracings are synthetic and for teaching and illustration only. See [how the generator works](DEVELOPMENT.md#from-a-preset-to-a-tracing) and [how individual examples are reviewed](../reviews/README.md).

## Render options

`resolveDisplay({ gain: 5 }, getPreset('epsilon-wave').display)` preserves that preset's speed and strip leads. Missing `stripLeads` inherit `rhythmLeads`. Use `-` to invert a lead. The editor retains one recording and repaints changes such as gain, paper and speed. Library calls to `generateECG` remain synchronous and independent.

| Option | Values | Default |
|---|---|---|
| `layout` | `3x4`, `cabrera`, `6x2`, `12x1`, `strip` | `3x4` |
| `rhythmLeads` | leads for the rhythm strip(s) under a 12-lead | `['II']` |
| `stripLeads`, `rowDuration` | leads and seconds per row for `strip` | `['II']`, 10 |
| `speed` | mm/s: 12.5, 25 or 50 | 25 |
| `gain` | mm/mV: 5, 10 or 20 | 10 |
| `theme` | `red`, `pink`, `green`, `blue`, `bw`, `monitor` | `red` |
| `paperStyle` | `light`, `grey`, `night` | `light` |
| `title`, `subtitle`, `info` | header text | preset name |
| `header`, `footer`, `measurements` | show or hide parts of the page | `true` |
| `notes` | `{ summary, source, features }` or `false` | the preset's summary and link |
| `lineWidth`, `rowHeight` | trace width, row height in mm | |

SVG coordinates are millimetres. At 100% print scale the drawing uses the requested speed and gain (defaults: 25 mm/s and 10 mm/mV). [Check the printed grid](EXPORTS.md#print-at-true-scale) before measuring.

Unknown layouts, named themes and paper styles throw. Use finite, positive dimensions and speeds up to 1000, with at least 0.1 s per strip row. A strip needs at least one lead. Set `rhythmLeads: []` to omit the optional rhythm rows in a 12-lead layout.

Unknown display keys throw. Each lead list allows up to 24 entries and strips allow up to 10,000 rows. `margin` can be zero. A custom `theme` overrides the red palette for the chosen paper style with `#RGB` or `#RRGGBB` values for `bg`, `minor`, `major`, `trace`, `text`, `cal` and `link`. Source links in `notes` must use HTTP or HTTPS.

`renderSVG(ecg, { onCell })` calls `onCell` with the geometry of each rendered lead window, including repeated rhythm rows. `lead` includes any inversion prefix. `x`, `right`, `top`, `bottom` and `base` are SVG coordinates in mm; `t0` and `t1` are recording times in seconds. Map a time `t` and displayed voltage `v` in mV to `(x + (t - t0) * speed, base - v * gain)`. The callback receives a copy and leaves ordinary SVG output unchanged.

## PDF and HTML reports

The PDF writer is built in (no dependencies). PDFs use the standard Helvetica font and are not compressed unless you pass a deflate function.

The default **Fit to page** report displays its print scale. For physical measurements choose **Display → PDF scale → True scale**, use `--true-scale` with the CLI, or set `trueScale: true` in `renderPDF` options or `renderPDFCollection` metadata. This prints the tracing first, then the measurements and any review sheet. Oversized tracings span A4 landscape pages, numbered by row and column with 10 mm overlap for alignment. Print at **100% / Actual size** and check that each large square measures 5 mm. Browser printing may shrink the paper.

```js
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createECG, renderPDF, renderPDFCollection, PRESETS } from 'ecg-generator';

// One ECG with its measurements, summary and a fillable review sheet
const { ecg, spec, preset } = createECG({ preset: 'wellens-a', seed: 3 });
fs.writeFileSync('wellens.pdf', renderPDF(ecg, {
  title: preset.name, category: preset.category, notes: { summary: preset.summary, source: preset.source },
  presetId: preset.id, presetVersion: preset.version, spec, reviewSheet: true,
}));

// A whole teaching set in one file, one bookmark per ECG
const items = ['normal', 'af', 'chb-narrow'].map((id) => {
  const r = createECG({ preset: id, seed: 7 });
  return { ecg: r.ecg, opts: { title: r.preset.name, category: r.preset.category, spec: r.spec } };
});
fs.writeFileSync('set.pdf', renderPDFCollection(items, { title: 'Rhythm set', deflate: (b) => zlib.deflateSync(b) }));
```

`renderReportHTML(ecg, opts)` returns a self-contained HTML page with the ECG, measurements, summary, sources and the spec. **Reproduce this ECG** includes the normalised JSON with the actual seed, sampling rate and duration. Copy it into the advanced editor or pass it to `generateECG`. Display settings are separate. Pass `pdfBytes` to embed a "Download PDF" button.

The review sheet lists each ECG element (rate, rhythm, axis, P wave, PR, QRS, ST, T, QT/QTc, U wave, lead consistency, noise and baseline) with an Accurate tick and a note field, six overall questions and a comments box. It can be filled in any PDF reader or printed.

## Presets

```js
import { PRESETS, getPreset, presetCategories } from 'ecg-generator';

PRESETS.length;                      // 169
getPreset('af').spec;                // the spec behind a preset
Object.keys(presetCategories());     // ['Sinus', 'Atrial', …]
```

Each preset has a stable `id`, integer `version`, `name`, `category`, `spec`, `display` (render defaults), and usually `summary` (written for this project) and `source` (a link to the matching LITFL ECG Library page for real examples). `node cli.mjs --list` prints them all. See [CLINICAL-EXAMPLES.md](CLINICAL-EXAMPLES.md) for worked teaching examples.

Pass `presetVersion` to `createECG` to require the installed revision. A mismatch throws. Keep the complete spec, seed and generator version for exact replay. The editor treats unversioned saves as revision 1 and restores unavailable revisions from their saved spec as custom cases. The catalogue contains only the current revision.

## Command line

```sh
npx ecg-generator --list
npx ecg-generator --preset stemi-inferior --out inferior.svg
npx ecg-generator --preset af --layout strip --duration 30 --row 10 --leads II,V1 --out af.svg
npx ecg-generator --spec my-ecg.json --layout 6x2 --theme green --out custom.svg
npx ecg-generator --preset wpw --out wpw.pdf          # .pdf or .html picks the format
npx ecg-generator --all --outdir gallery              # every preset + an index.html
```

See [command-line options and examples](EXPORTS.md#command-line) or run `npx ecg-generator --help`.

From a clone, `node scripts/export-all-pdf.mjs library.pdf [--review] [--seed 7]` writes all presets into one PDF, optionally with review sheets.

## Using it in a web page

The package is plain ES modules, so it works with any bundler, or directly from a CDN once published:

```html
<div id="ecg"></div>
<script type="module">
  import { createECG } from 'https://cdn.jsdelivr.net/npm/ecg-generator/src/index.js';
  document.getElementById('ecg').innerHTML = createECG({ preset: 'af', layout: 'strip' }).svg;
</script>
```

The complete interactive app is also shipped as one offline HTML file: `ecg-generator/standalone.html` (`dist/ecg-generator.html`).
