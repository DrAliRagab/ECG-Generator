# Contributing

Thank you for helping. ECG Generator is a teaching tool, so the bar is that every tracing a preset produces looks right to a clinician.

## Ground rules

- **Fix the engine.** If a pattern looks wrong, change the model in `src/engine/` so every preset and every custom spec benefits. Do not hand-tune one preset to hide a modelling gap.
- **Preserve preset IDs.** When a preset's spec, display defaults or teaching content changes, increment its entry in `presetRevisions` in `src/presets.js`. Unlisted IDs start at version 1. Never reuse a retired ID.
- **Look at the result.** After a change, render the presets it touches (`npm run gallery`, or the web UI) and inspect them by eye, not only with the tests.
- **Validate inputs.** Check new fields in `src/validation/` and update `src/index.d.ts`. Use actionable errors and list the choices for enumerated options.
- **Your own words only.** Summaries, feature lists, comments and docs must be written by you. Do not copy, condense or closely paraphrase LITFL, textbooks, guidelines or other websites: link to them. Images and data need an MIT-compatible licence.
- **No dependencies** unless there is a strong reason. The library, CLI and standalone HTML run on plain Node ≥ 18 and modern browsers.

## Workflow

```sh
npm test          # 1,200+ checks: lead identities, physiology, morphology, regression
npm run build     # rebuild dist/ecg-generator.html (commit it with your change)
npm run test:browser  # exercise the rebuilt file in Chrome (override executable with CHROME_BIN)
npm run test:coverage # Node 22.8+; src/ thresholds: 100% lines and functions, 95% branches
npm run test:training # Node 22.8+; 100% lines, branches and functions for teaching logic
npm run test:physiology # same thresholds for src/**/phys-*.js
npm run test:ui        # same thresholds for UI logic and consistency checks
npm run test:architecture # same thresholds for runtime, display, parameters, landmarks and JSON
npm run test:visual     # compare SVGs with the seven technical references
npm run test:acceptance # named criteria at seed 7, known failures and negative controls
npm run test:seeds      # 15 seeds per preset; append -- 7 18 21 to select seeds
npm run test:quality    # Node 22.8+; 100% lines, functions and branches for criteria and review logic
npm run review -- status --summary # validate stored decisions and flag cases due for review
npm run test:types    # strict public API checks; npm fetches the pinned TypeScript compiler
npm start         # web UI at http://localhost:5173
```

Add new modules to the offline build order in `scripts/build.mjs`. The simulation worker uses the modules through `web/worker.js` in that order. `test/architecture.mjs` checks bundle membership, import paths and dependencies. `test/worker.mjs` uses a temporary loopback server for the development modules and receives the test result from the standalone file. It runs as part of `npm run test:browser`.

Useful debugging tools:

- `npm run test:browser` checks the offline build, including the 320, 390, 844, 901 and 1440 CSS pixel layouts. After changing `web/` or `src/`, rebuild first. The Node coverage reports cover `src/`; browser interaction checks run separately.
- `node test/beatplot.mjs @<preset> out.svg` plots one beat per lead at large scale.
- `node test/notchscan.mjs` flags QRS complexes with more turning points than their pattern explains.
- `node cli.mjs --preset <id> --pdf --out x.pdf` writes the ECG with its measurements and summary.

## Updating teaching cases and drawings

Each preset needs a named requirement in `test/quality/criteria.mjs`. Check a visible sign or measured interval where possible. Include a negative control that removes the finding. When a seed fails, reproduce it with `npm run test:seeds -- 43` and add the failing example to `test/acceptance.mjs`. Keep the requirement independent of the preset name.

`npm run test:visual` compares the SVG drawing instructions, including calibration, paper and waveform samples. On failure, open `test/references/<id>.svg` and `out/visual/<id>.svg` side by side. Explain any intended change, attach the before and after drawings for review, and only then use `node test/visual.mjs --capture <id>` to replace that reference. The ordinary test command never rewrites a reference.

## Clinical review

`node scripts/export-all-pdf.mjs out/review.pdf --review` writes every preset followed by a fillable review sheet. Each carries the preset version, seed, engine and case references. Use the [expert review workflow](reviews/README.md) to record a verified decision. Keep identifiable reviewer material private unless the reviewer consents to publication.

## Pull requests

Keep each pull request to one topic, explain the clinical reason for a waveform change, and include a before/after image when the tracing changes. `npm test` must pass.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
