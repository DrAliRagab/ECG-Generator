# Expert review history

[Documentation](../docs/README.md) · [Preset IDs](../docs/PRESETS.md) · [Review sheets for the whole library](../docs/EXPORTS.md#make-a-teaching-library)

A review records a qualified clinician's assessment of one generated ECG. The preset ID, version, seed and source references identify the exact example they saw. Run these commands from the repository root.

| Task | Command |
|---|---|
| List every preset and its latest status | `npm run review` |
| Count statuses and list examples due for re-review | `npm run review -- status --summary` |
| Read all decisions for one preset | `npm run review -- history wenckebach` |
| Prepare a PDF and a matching JSON form | `npm run review -- prepare wenckebach 7` |
| Add a completed decision to the history | `npm run review -- record path/to/completed.json` |

## Prepare an example

Use the [Wenckebach exercise](../docs/README.md#a-first-case-why-is-there-a-pause) as an example:

```sh
npm run review -- prepare wenckebach 7
```

The command prints two paths in `out/reviews/`. Send the **PDF** to the reviewer and keep the matching **JSON** form. The seed defaults to `7` if omitted. The command refuses to overwrite existing files.

Ask the reviewer to check the tracing, measurements, explanation and suitability for teaching. Keep signed originals outside this repository. A browser review sheet without source references is useful for feedback; use the paired files for a version-specific decision.

## Complete the JSON form

Compare the engine and case references on the returned sheet with the first 12 characters of `engine` and `caseRevision` in the JSON. If they differ, find the matching form before continuing.

Leave `presetId`, `presetVersion`, `seed`, `engine` and `caseRevision` unchanged. Transcribe the review into the six remaining fields:

| Field | What to enter |
|---|---|
| `reviewer` | Agreed reviewer identifier and role. Omit private details unless the reviewer consents to publication. |
| `date` | Review date in `YYYY-MM-DD` format, no later than today in UTC. |
| `decision` | `approved`, `changes-requested` or `rejected`, exactly as decided by the reviewer. |
| `accuracy` | An integer from 1 (major errors) to 5 (accurate). |
| `feedback` | The reviewer's comments, including any changes they requested. |
| `limitations` | Known modelling limitations. If the reviewer identified none, say so explicitly. |

All fields are required. Use synthetic data only. The tool cannot read a completed PDF, authenticate the reviewer or infer approval from automated tests.

## Record and verify the decision

Replace `path/to/completed.json` with the completed JSON path printed by `prepare`. **This is the step that changes the status.**

```sh
npm run review -- record path/to/completed.json
npm run review -- history wenckebach
npm run review -- status --summary
```

`record` writes the next numbered file under `reviews/`, such as `reviews/000001.json`. Check it against the returned review and commit it after independent verification. Record corrections as new decisions. Never edit, delete or renumber older entries.

## Read the status

- **`unreviewed`** — no decision has been recorded for this preset.
- **`approved`**, **`changes-requested`** or **`rejected`** — the latest decision still matches the current case and engine. Check the listed seed before reusing the example.
- **`needs-re-review`** — the preset or shared source has changed since the last decision. Prepare a fresh example for review. Earlier decisions remain available through `history`.

The source check covers the case definition, teaching text, display defaults, engine, measurements, validation, rendering and exports. Even a comment change in shared code can trigger re-review. Line ending differences are ignored.

Approval applies to the example at the recorded seed. It does not cover other random variants or establish safety for clinical use.
