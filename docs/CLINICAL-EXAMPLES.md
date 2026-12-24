# Clinical examples

[Documentation](README.md) · [Preset catalogue](PRESETS.md) · [Teaching tools](TEACHING.md) · [Printing](EXPORTS.md#print-at-true-scale)

Try describing each tracing before reading **Look for**. Then change one setting and ask which features remain. These are synthetic examples for teaching. Many presets in the app link to the LITFL ECG Library for real tracings and further reading.

The commands use seed 7. Drawings can change between generator versions. From a checkout, replace `npx ecg-generator` with `node cli.mjs` to use the local code. The short JavaScript variations assume you have [imported `createECG`](API.md#createecg).

- [Rhythm: atrial flutter with 2:1 block](#atrial-flutter-with-21-block)
- [Conduction: complete heart block](#complete-heart-block)
- [Pre-excitation: Wolff-Parkinson-White](#wolff-parkinson-white)
- [Ischaemia: acute anterior STEMI](#acute-anterior-stemi)
- [Ischaemia: Wellens syndrome](#wellens-syndrome)
- [Electrolytes: hyperkalaemia, mild to severe](#hyperkalaemia-mild-to-severe)
- [Channelopathy: Brugada pattern](#brugada-pattern-type-1)
- [Arrest rhythm: torsades de pointes](#torsades-de-pointes)
- [Combining findings](#combining-findings)
- [Building a quiz with answer keys](#building-a-quiz-with-answer-keys)
- [Clinical review of a teaching set](#clinical-review-of-a-teaching-set)

---

## Atrial flutter with 2:1 block

![Atrial flutter with 2:1 block](img/flutter-2to1.svg)

```sh
npx ecg-generator --preset flutter-2to1 --seed 7 --out flutter.svg
```

**Look for:** a regular narrow-complex tachycardia at about 150 bpm; flutter waves at about 300/min, with every second one hidden in the QRS or T wave; a sawtooth baseline in II, III and aVF.

**Try:** change the conduction ratio to make the flutter waves obvious.

```js
createECG({ preset: 'flutter-2to1', spec: { rhythm: { av: { block: 'fixed', ratio: 4 } } } });
```

## Complete heart block

![Complete heart block, lead II strip](img/chb-strip.svg)

```sh
npx ecg-generator --preset chb-narrow --layout strip --leads II --seed 7 --out chb.svg
```

**Look for:** P waves marching through at their own rate; QRS complexes at a slower, regular escape rate; no fixed PR interval (the machine reports PR as "—"). A narrow escape points to a junctional focus.

**Try:** `--preset chb-wide` for a ventricular escape, or `stemi-inferior-chb` for heart block complicating inferior infarction.

## Wolff-Parkinson-White

![WPW, left lateral pathway](img/wpw.svg)

```sh
npx ecg-generator --preset wpw --seed 7 --out wpw.svg
```

**Look for:** a short PR interval, a slurred QRS upstroke (delta wave), a widened QRS and secondary ST-T changes. The delta-wave polarity across the leads depends on the pathway location.

**Try:** compare pathway locations: `"conduction": { "wpw": "posteroseptal" }`, `"right-free-wall"` or `"anteroseptal"`.

## Acute anterior STEMI

![Acute anterior STEMI](img/stemi-anterior.svg)

```sh
npx ecg-generator --preset stemi-anterior --seed 7 --out anterior.svg
```

**Look for:** ST elevation in the anterior chest leads with reciprocal ST depression in the inferior leads. Because all 12 leads come from one cardiac vector, the reciprocal change is not drawn separately: it appears by itself.

**Try:** walk through the stages of the same territory.

```js
for (const stage of ['hyperacute', 'acute', 'evolving', 'old'])
  createECG({ spec: { heart: { infarcts: [{ territory: 'anterior', stage }] } }, seed: 7 });
```

## Wellens syndrome

![Wellens type A](img/wellens-a.svg)

```sh
npx ecg-generator --preset wellens-a --seed 7 --out wellens.svg
```

**Look for:** biphasic T waves (up, then down) in V2-V3 with little or no ST elevation and preserved R waves. Type B (`wellens-b`) shows deep symmetrical T inversion instead.

**Try:** `"conditions": { "wellens": "B" }`.

## Hyperkalaemia, mild to severe

| Mild | Severe |
|---|---|
| ![Mild hyperkalaemia](img/hyperk-mild.svg) | ![Severe hyperkalaemia](img/hyperk-severe.svg) |

```sh
npx ecg-generator --preset hyperk-mild --seed 7 --out k-mild.svg
npx ecg-generator --preset hyperk-severe --seed 7 --out k-severe.svg
```

**Look for:** tall, narrow, peaked T waves first; then a flattening P wave, a longer PR and a widening QRS; at the severe end no visible P waves and a very broad QRS merging into the T wave.

**Try:** a graded series for a teaching slide, using the severity scale 0-4:

```js
[1, 2, 3, 4].map((k) => createECG({ spec: { heart: { conditions: { hyperkalemia: k } } }, seed: 7 }).svg);
```

## Brugada pattern type 1

![Brugada type 1](img/brugada1.svg)

```sh
npx ecg-generator --preset brugada1 --seed 7 --out brugada.svg
```

**Look for:** coved ST elevation of at least 2 mm in V1-V2 descending into an inverted T wave. Type 2 (`brugada2`) has the "saddleback" shape instead.

## Torsades de pointes

![Torsades de pointes](img/torsades-strip.svg)

```sh
npx ecg-generator --preset torsades --layout strip --leads II --seed 7 --out tdp.svg
```

**Look for:** a polymorphic ventricular tachycardia whose QRS axis and amplitude twist around the baseline, starting after a long QT.

## Combining findings

Pathology is a set of parameters, so findings combine freely. This spec ([examples/composite-spec.json](../examples/composite-spec.json)) gives an acute anterior STEMI with RBBB, first-degree AV block and ventricular bigeminy:

```json
{
  "duration": 10,
  "heart": { "infarcts": [{ "territory": "anterior", "stage": "acute" }], "conduction": { "rbbb": true } },
  "rhythm": { "atrial": { "rate": 80 }, "av": { "pr": 260, "block": "first" },
              "ectopy": [{ "type": "PVC", "pattern": "bigeminy", "focus": "LV-apex" }] }
}
```

![Composite](../examples/composite.svg)

Rhythm changes over time use `segments`, for example VT degenerating to VF:

```js
createECG({
  spec: { segments: [
    { duration: 5, rhythm: { ventricular: { mechanism: 'vt', rate: 180 } } },
    { duration: 5, rhythm: { ventricular: { mechanism: 'vf' } } },
  ] },
  layout: 'strip', theme: 'monitor',
});
```

## Building a quiz with answer keys

Build the key from the same recording you give to the learner. This example picks ten cases from two categories. For a timed quiz without writing code, use [Tools → Quiz](TEACHING.md#quiz).

```js
import { createECG, PRESETS } from 'ecg-generator';

const pool = PRESETS.filter((p) => ['AV block', 'Atrial'].includes(p.category));
const quiz = pool.slice(0, 10).map((p, i) => {
  const { svg, ecg } = createECG({
    preset: p.id, seed: 1000 + i, title: `ECG ${i + 1}`,
    notes: false, measurements: false,
  });
  const m = ecg.measurements;
  return {
    svg,
    answer: { diagnosis: p.name, rate: m.ventricularRate, pr: m.pr, qrs: m.qrs, qtc: m.qtc, axis: m.qrsAxis },
  };
});
```

Give learners only the `svg` files, named by question number. Keep `answer` and the full PDF/HTML reports for the instructor. A neutral title, `notes: false` and `measurements: false` together hide the diagnosis, reference links and measured values. Use a different seed for each learner or attempt. `ecg.sim` lists every atrial and ventricular event (for example which beats were PVCs) for more detailed keys.

## Clinical review of a teaching set

Before teaching with a set of tracings, have a clinician check them:

```sh
node scripts/export-all-pdf.mjs review.pdf --review
```

Each ECG page is followed by a fillable review sheet. The reviewer can mark individual ECG elements, comment on realism and teaching suitability, and flag anything that needs changing. Use a PDF reader that supports forms or print the sheets. For a decision tied to a particular preset, seed and engine revision, follow the [expert review procedure](../reviews/README.md). Keep signed forms and private reviewer information out of public issues.
