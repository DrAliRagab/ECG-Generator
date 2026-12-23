# Contributing

Thank you for helping. ECG Generator is a teaching tool, so the bar is that every tracing a preset produces looks right to a clinician.

## Ground rules

- **Fix the engine, not the preset.** If a pattern looks wrong, change the model (`src/morphology.js`, `src/rhythm.js`, …) so every preset and every custom spec benefits. Do not hand-tune one preset to hide a modelling gap.
- **Look at the result.** After a change, render the presets it touches (`npm run gallery`, or the web UI) and inspect them by eye, not only with the tests.
- **No silent fallbacks.** Unknown option names or values must throw with the list of valid choices (`src/validate.js`).
- **Your own words only.** Summaries, feature lists, comments and docs must be written by you. Do not copy, condense or closely paraphrase LITFL, textbooks, guidelines or other websites: link to them. Images and data need an MIT-compatible licence.
- **No dependencies** unless there is a strong reason. The library, CLI and standalone HTML run on plain Node ≥ 18 and modern browsers.

## Workflow

```sh
npm test          # 1,200+ checks: lead identities, physiology, morphology, regression
npm run build     # rebuild dist/ecg-generator.html (commit it with your change)
npm run test:browser  # exercise the rebuilt file in Chrome (override executable with CHROME_BIN)
npm run test:coverage # Node 22.8+; runs all Node suites with src/*.js coverage thresholds
npm run test:training # Node 22.8+; enforces 100% lines, branches and functions for src/training-*.js
npm run test:physiology # Node 22.8+; same 100% thresholds for src/phys-*.js
npm run test:ui        # Node 22.8+; same 100% thresholds for src/ui-*.js
npm run test:types    # strict public API checks; npm fetches the pinned TypeScript compiler
npm start         # web UI at http://localhost:5173
```

Useful debugging tools:

- `npm run test:browser` checks the offline build, including the 320, 390, 844, 901 and 1440 CSS pixel layouts. After changing `web/` or `src/`, rebuild first. The Node coverage reports cover `src/`; browser interaction checks run separately.
- `node test/beatplot.mjs @<preset> out.svg` plots one beat per lead at large scale.
- `node test/notchscan.mjs` flags QRS complexes with more turning points than their pattern explains.
- `node cli.mjs --preset <id> --pdf --out x.pdf` writes the ECG with its measurements and summary.

## Clinical review

Clinicians can review tracings without touching code: `node scripts/export-all-pdf.mjs review.pdf --review` writes every preset followed by a fillable review sheet. Open an issue with the filled sheet or your notes.

## Pull requests

Keep each pull request to one topic, explain the clinical reason for a waveform change, and include a before/after image when the tracing changes. `npm test` must pass.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
