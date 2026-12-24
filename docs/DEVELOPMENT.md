# How the project works

[Documentation](README.md) · [Developer API](API.md) · [Contributing](../CONTRIBUTING.md) · [Review procedure](../reviews/README.md)

On this page: [Local setup](#run-a-checkout) · [Example script](#inspect-one-recording) · [Simulation](#from-a-preset-to-a-tracing) · [Editor](#inside-the-editor) · [Case changes](#changing-a-teaching-case) · [Tests](#choose-the-right-test) · [Builds](#build-and-distribution)

## Run a checkout

Use Node.js 18 or newer. The library, CLI and editor have no runtime dependencies. For the coverage commands use Node 22.8 or later. Run commands from the repository root.

```sh
node cli.mjs --preset normal --seed 7 --out normal.svg
npm start
```

Open [localhost:5173](http://localhost:5173/) and refresh after editing a source file. If the port is busy, use `node scripts/serve.mjs 5174`. Stop the server with `Ctrl+C`. The development server serves files from the checkout; keep it on a trusted network. To share the app, distribute [the standalone build](#build-and-distribution).

## Inspect one recording

Save this as `inspect.mjs` in the repository root and run `node inspect.mjs`. The same public functions are available from `ecg-generator` when using the npm package.

```js
import { writeFileSync } from 'node:fs';
import { createECG, leadLandmarks, renderSVG } from './src/index.js';

const { ecg, preset } = createECG({ preset: 'wenckebach', seed: 7 });
console.log(preset.id, preset.version, ecg.fs, ecg.leads.II.length);

const atrial = ecg.sim.atrial.filter(event => event.t >= 0 && event.t < ecg.duration);
console.table(atrial.slice(0, 5).map(event => ({
  seconds: event.t.toFixed(3),
  prMs: event.conducted ? event.pr : 'blocked'
})));

const peaks = leadLandmarks(ecg, 'II').filter(point => point.kind === 'R');
console.log('First R peak in II:', peaks[0]?.mv, 'mV');

writeFileSync('two-leads.svg', renderSVG(ecg, {
  layout: 'strip', stripLeads: ['II', 'V1'], speed: 50, rowDuration: 5
}));
```

The first line should read `wenckebach 1 1000 10000`. Each lead is a `Float32Array` in mV. At 1000 Hz, `ecg.leads.II[500]` is the sample at 0.5 s. The first five atrial events match the [opening exercise](README.md#a-first-case-why-is-there-a-pause). Filtering by time matters: the simulator includes events outside the paper so waves already in progress can cross its edges.

Here `renderSVG` reuses the same sample arrays at a different scale. If you only need the samples, call `generateECG` with a spec. For TypeScript, see [the declarations](../src/index.d.ts) and [the checked usage examples](../test/types.mts).

## From a preset to a tracing

1. **Resolve the input.** [createECG](../src/index.js) looks up the [preset](../src/presets.js), merges the spec and applies explicit seed and duration overrides. [Display settings](../src/validation/display.js) are resolved separately. A given seed can reproduce a recording only with the same simulation inputs and generator version.
2. **Schedule events.** [The generator](../src/engine/generator.js) validates the spec and supplies age defaults. [The rhythm simulator](../src/engine/rhythm.js) works through the timeline, scheduling atrial impulses, conduction, escape beats, ectopy, pacing spikes and ventricular activations. A P wave can exist without a corresponding QRS.
3. **Make the waves.** [Morphology](../src/engine/morphology.js) builds the parts of each P and QRST complex. Their timing and direction depend on the activation, recent cycle lengths and the heart settings. [Beat dynamics](../src/engine/phys-profile.js) can change the result from one complex to the next.
4. **Project the signal.** [Synthesis](../src/engine/synth.js) adds the overlapping components into a moving three-dimensional vector. [Lead projections](../src/engine/leads.js) give each lead its view of the same activity. Lead-specific components, continuous rhythms and spikes add detail. Request `includeVector: true` when you need the intermediate vector.
5. **Simulate the recording.** [Background noise](../src/engine/artifacts.js), placement, contact and movement effects, cable reversal, then [calibration and filtering](../src/engine/phys-recording.js) can change what reaches the paper. A clipped peak still has an underlying activation time.
6. **Describe and draw.** [Measurements](../src/measurements/intervals.js) summarise model events and components. [Findings](../src/measurements/criteria.js) describe the generated case. The [SVG renderer](../src/render/svg.js) assigns time windows and paper coordinates. The [PDF](../src/render/pdf.js) and [HTML](../src/export/html.js) writers use shared [report content](../src/export/report.js).

This is a simplified electrical model. It can illustrate a combination of findings without establishing that the combination is physiologically plausible. See the [sources and papers](../README.md#sources-and-papers) for the background and [model behaviour](API.md#model-behaviour-and-validation) for important limits.

### Which value should I use?

| Question | Use |
|---|---|
| Did this atrial impulse conduct? | `ecg.sim.atrial`, including `conducted` and `pr` |
| Which activation produced the complex? | `ecg.beats`, including its kind, timing and segment |
| Where did the model place QRS onset and the J point? | `ecg.landmarks` |
| How high is the R peak in recorded V5? | `leadLandmarks(ecg, 'V5')` or `ecg.leads.V5` |
| Which numbers appear in the report? | `ecg.measurements` |
| How can I make my own report? | `describeTracing(ecg)` for findings or `buildReport(ecg, context)` for the sections |

The usual ventricular rate comes from the mean RR. PR uses the median of eligible conducted intervals when there are enough of them. QRS and QT use a middle beat of the most common activation kind. Mixed rhythms can make a single summary misleading; inspect the events or [segment table](TEACHING.md#timeline). Preserve `null` for unavailable measurements. For example, ventricular fibrillation has no discrete rate, while asystole has a rate of zero.

## Inside the editor

[web/app.js](../web/app.js) connects the controls in [web/index.html](../web/index.html) to the generator. The [recording cache](../src/runtime/recording.js) retains one result for the current spec. A paper edit can reuse that result. A new seed, rate or noise setting needs another simulation.

The [simulation runner](../src/runtime/simulation.js) sends work to [a Web Worker](../web/worker.js) and transfers the lead buffers back. A new signal can cancel pending work. If workers are blocked, the same generator runs on the main thread. The library functions remain synchronous.

| To work on… | Start here |
|---|---|
| Preset search, favourites, settings, saved cases or undo | [UI logic](../src/ui/) and the corresponding files in [web](../web/) |
| A field that is rejected, or a valid combination that needs a warning | [Spec validation](../src/validation/spec.js), [parameter bounds](../src/validation/parameters.js), [consistency warnings](../src/validation/consistency.js) |
| Quiz scoring, comparisons, explanations or scenarios | [Teaching logic](../src/education/) and its `web/` dialogs |
| Calipers, playback or CSV recording | [Annotations](../src/render/annotations.js), [monitor timing](../src/render/monitor.js), [CSV writer](../src/export/csv.js) |
| A problem limited to a downloaded report | Compare [CLI options](../cli.mjs) and the editor's `reportCtx()` with the [report builder](../src/export/report.js) |

## Changing a teaching case

Start with a small, repeatable observation: “At seed 7 the fourth P wave has no conducted QRS.” Check it against the events and the drawing. For a shape or voltage problem, compare the affected lead with ordinary noise disabled.

1. Find the case in [presets.js](../src/presets.js) and its teaching text in [litfl.js](../src/litfl.js). Keep the ID stable. If you change the case definition, teaching content or display defaults, increment that case's revision. Add new IDs to the [catalogue](PRESETS.md).
2. Describe the expected sign in [the acceptance criteria](../test/quality/criteria.mjs). Include a case where the sign should be absent. If a particular seed exposed the problem, preserve that example in a regression test.
3. Check the drawing and the event data together. The [contributor guide](../CONTRIBUTING.md#updating-teaching-cases-and-drawings) explains how to compare visual references and when to replace one.
4. Check [review status](../reviews/README.md). A changed source or case can make an earlier review out of date. Automated checks cannot establish clinical suitability.

### Choose the right test

| Change | Useful first check |
|---|---|
| Any change | `npm test` runs the verification suite and regression tests |
| One case or a seed-dependent failure | `npm run test:acceptance` and `npm run test:seeds -- 7 18 21` |
| Paper, calibration or drawing | `npm run test:visual` |
| Editor controls, downloads, mobile layout or worker | `npm run build` followed by `npm run test:browser` with Chrome available |
| Library surface or TypeScript declarations | `npm run test:types` fetches a pinned compiler through npm |
| Review status | `npm run review -- status --summary` |

For the full coverage checks and the focused training, physiology, UI, architecture and quality suites, see [the contributor workflow](../CONTRIBUTING.md#workflow). [CI](../.github/workflows/ci.yml) also checks the built file and npm package.

## Build and distribution

- **Offline app:** `npm run build` writes `dist/ecg-generator.html`. [The build script](../scripts/build.mjs) combines the modules in dependency order. Add new modules to that list, keep top-level names unique and put worker dependencies before the worker entry. Edit the sources and rebuild the file before committing runtime changes.
- **Static site:** `npm run build:site` rebuilds the app, replaces `site/` and copies the example SVGs. [The Pages workflow](../.github/workflows/pages.yml) deploys this output from `main`. Keep personal files out of the generated directory.
- **npm:** `npm pack --dry-run` shows the files selected by [package.json](../package.json). The package includes the library and types, CLI, offline app, root README and licence. The guides, tests and review scripts live in the repository. [The publishing workflow](../.github/workflows/publish.yml) checks the published release tag against the package version before publishing.
