# Physiology and recording controls

These are illustrative models for synthetic ECG teaching. They have not been clinically validated. All controls are optional. The standalone app and Node API both use the JSON entered in the advanced editor.

## Vectorcardiography

Use **Vectorcardiography** to scrub time, select a standard lead, rotate the 3D loop and follow the frontal, horizontal, sagittal and hexaxial views. `generateECG(spec, { includeVector: true })` retains `ecg.vector.xyz` (three synchronized Float32 arrays: left, inferior, posterior) and `ecg.vector.projection` (the existing lead matrix including electrode swaps). The model dipole precedes local wave additions, pacing spikes and recording effects. Its dot product with the selected lead can therefore differ from the recorded trace.

The cursor shows the instantaneous I/aVF direction. Very small vectors have no displayed direction. P, QRS and T colours identify approximate time windows in the **total** vector, with QRS taking precedence. Fused or obscured waves cannot be separated by this display.

## Age and orientation

Example: `{ "seed": 7, "physiology": { "age": "child", "habitus": "slender", "orientation": 8, "breathing": 1.5, "breaths": 22 } }`.

The four age options select representative examples. In **Physiology**, check **Start from profile defaults** for a new example. Otherwise the current case's explicit rate, PR, heart settings and segment overrides take precedence. The JSON keeps profile defaults implicit so changing age can change them again.

| Profile | Example | Rate (bpm) | PR upper bound at example rate (ms) | QRS upper bound (ms) | QRS axis (°) |
|---|---|---|---|---|---|
| `neonatal` | 2 weeks | 120–170 | 110 | 70 | 30–180 |
| `infant` | 6 months | 110–170 | 130 | 75 | 10–110 |
| `child` | 6 years | 75–140 | 160 | 75 | 20–120 |
| `adolescent` | 14 years | 60–115 | 170 | 85 | 20–120 |

Reference: [Royal Children’s Hospital Melbourne, Basic paediatric ECG interpretation, Additional Notes (2023)](https://www.rch.org.au/clinicalguide/guideline_index/Basic_Paediatric_ECG_interpretation/). These are discrete reference examples. PR also depends on rate; the table uses the example rate even when overridden. The simulator leaves QT, QTc and T-axis flags unset for these profiles. The 2-week example is inappropriate for the first days after birth. The relative right ventricular force, T orientation and breathing rates are illustrative model choices.

`habitus` applies dipole gain and frontal angle offsets (slender: 1.1×, +12°; broad: 0.8×, −12°). `orientation` adds −90° to +90°. `breathing` (0–3) scales sinus respiratory variation and QRS amplitude/axis modulation, adding up to 3° of horizontal tilt per unit. `breaths` is an integer from 4 to 80/min. Lead-local terms remain in electrode coordinates.
