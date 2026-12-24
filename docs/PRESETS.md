# Preset catalogue

[Documentation](README.md) · [Editor](EDITOR.md) · [Illustrated cases](CLINICAL-EXAMPLES.md) · [Command line](EXPORTS.md#command-line)

These are the 169 cases in the editor's 11 categories. Each row groups examples you might teach together. Copy an ID into the preset search, pass it to `--preset` on the command line or use it as the `preset` option in [createECG](API.md#createecg).

For a list with the full display names, run `node cli.mjs --list` from the repository root. To see all the tracings, [make a local gallery](EXPORTS.md#make-a-teaching-library).

**Rhythm:** [Sinus](#sinus) · [Atrial](#atrial) · [Junctional and SVT](#junctional-and-svt) · [AV block](#av-block) · [Ventricular](#ventricular) · [Pacing](#pacing)

**Morphology and recording:** [Conduction](#conduction) · [Hypertrophy](#hypertrophy) · [Ischaemia](#ischaemia) · [Electrolytes and drugs](#electrolytes-and-drugs) · [Other](#other)

## Sinus

| Look for | Preset IDs |
|---|---|
| The same sequence of waves at different rates | `normal`, `sinus-brady`, `sinus-tachy` |
| Gradual cycle variation versus a missing cycle | `sinus-arrhythmia`, `sinus-pause`, `sa-exit-block` |
| Changes in sinus node behaviour | `sick-sinus`, `sinus-node-reentry` |

Use **Measure → March** on the P waves before a pause. Where would the next P land if the original cycle continued?

## Atrial

| Look for | Preset IDs |
|---|---|
| Irregular ventricular response and fine or coarse atrial activity | `af`, `af-rvr`, `af-coarse`, `af-slow` |
| Flutter waves exposed by changing the conduction ratio | `flutter-2to1`, `flutter-4to1`, `flutter-variable` |
| An atrial tachycardia with or without block | `atrial-tachy`, `atrial-tachy-block` |
| Changing P shapes or an unusual P axis | `mat`, `wap`, `low-atrial` |
| Premature atrial complexes, including a P hidden in T | `pacs`, `pac-bigeminy`, `blocked-pacs` |
| A wide complex following a supraventricular impulse | `pac-aberrant`, `ashman` |

Start with [2:1 flutter](CLINICAL-EXAMPLES.md#atrial-flutter-with-21-block). Move to 4:1 and count how many atrial waves you can see between complexes.

## Junctional and SVT

| Look for | Preset IDs |
|---|---|
| Junctional escape, acceleration or tachycardia | `junctional`, `accel-junctional`, `junctional-tachy` |
| Retrograde atrial activity near the QRS | `avnrt`, `avrt` |
| Premature junctional beats | `pjcs` |
| Supraventricular tachycardia with wide complexes | `svt-aberrancy` |

## AV block

| Look for | Preset IDs |
|---|---|
| A long PR, a lengthening PR or a dropped beat with stable conducted PR | `avb1`, `wenckebach`, `mobitz2` |
| More P waves than QRS complexes | `avb-2to1`, `high-grade` |
| AV dissociation with different escape foci | `chb-narrow`, `chb-wide` |
| Progressive conduction disease | `lenegre-lev` |

Compare the [Wenckebach sequence](README.md#a-first-case-why-is-there-a-pause) with [complete heart block](CLINICAL-EXAMPLES.md#complete-heart-block). In the latter, a P wave close to a QRS can be a coincidence.

## Ventricular

| Look for | Preset IDs |
|---|---|
| Isolated or repeating premature ventricular complexes | `pvcs`, `pvc-bigeminy`, `pvc-trigeminy` |
| Different origins, pairs or an extra beat between sinus beats | `pvc-multifocal`, `pvc-couplet`, `pvc-interpolated` |
| Very early coupling or a short ventricular run | `r-on-t`, `nsvt` |
| Monomorphic VT with different axes and shapes | `vt`, `vt-rvot`, `vt-fascicular` |
| Competition between sinus and ventricular impulses | `vt-slow-capture`, `fusion-beats` |
| Slow and accelerated idioventricular rhythms | `idioventricular`, `aivr` |
| Changing QRS direction or amplitude | `polymorphic-vt`, `torsades`, `bidirectional-vt` |
| Ventricular flutter, fibrillation and a transition between rhythms | `v-flutter`, `vf-coarse`, `vf-fine`, `vt-to-vf` |
| Standstill with and without atrial activity | `asystole`, `p-wave-asystole` |

Use a longer strip for isolated ectopy. For [torsades](CLINICAL-EXAMPLES.md#torsades-de-pointes), follow the changing amplitude across several beats before zooming in.

## Pacing

| Look for | Preset IDs |
|---|---|
| Which chamber follows each spike | `paced-aai`, `paced-vvi`, `paced-ddd` |
| A spike without capture versus a spike despite intrinsic activity | `pacing-fail-capture`, `pacing-fail-sense` |

Use **Show me why → Pacing** to check the spike timing. The **Pacemaker failure** timeline puts both faults after a VVI example.

## Conduction

| Look for | Preset IDs |
|---|---|
| Complete and incomplete bundle branch patterns | `rbbb`, `irbbb`, `lbbb`, `mbbb` |
| Fascicular block alone or with other conduction delays | `lafb`, `lpfb`, `bifascicular`, `trifascicular` |
| Non-specific delay or a late R peak | `ivcd`, `rwpt` |
| Left, right and extreme frontal axes | `lad`, `rad`, `axis-extreme` |
| Pre-excitation with different pathways or atrial fibrillation | `wpw`, `wpw-posteroseptal`, `wpw-af` |
| Short PR without a delta wave | `lgl` |

Compare the start of the QRS in `lgl` and [WPW](CLINICAL-EXAMPLES.md#wolff-parkinson-white). For an axis exercise, put the limb leads in Cabrera order.

## Hypertrophy

| Look for | Preset IDs |
|---|---|
| Left ventricular voltage and strain | `lvh`, `lvh-strain` |
| Right ventricular dominance or strain | `rvh`, `rv-strain` |
| P-wave changes with atrial enlargement | `lae`, `rae`, `biatrial-enlargement` |
| Large opposing ventricular forces | `biventricular-hypertrophy`, `katz-wachtel` |
| Hypertrophic, apical, dilated and restrictive patterns | `hcm`, `apical-hcm`, `dcm`, `restrictive-cm` |
| A notch in the inferior R waves | `crochetage` |

## Ischaemia

| Look for | Preset IDs |
|---|---|
| Anterior territory and extent | `stemi-anterior`, `stemi-anteroseptal`, `stemi-extensive-anterior` |
| Lateral and high lateral changes | `stemi-lateral`, `stemi-high-lateral` |
| Inferior changes and posterior involvement | `stemi-inferior`, `stemi-inferoposterior`, `stemi-posterior` |
| Inferior infarction with AV block or right ventricular involvement | `stemi-inferior-chb`, `rv-infarction` |
| Early, evolving and old infarction patterns | `hyperacute-t`, `evolving-anterior`, `old-anterior`, `old-inferior` |
| ST depression and the direction of change in aVR | `nstemi`, `left-main`, `bundgaard` |
| Anterior T-wave patterns | `wellens-a`, `wellens-b`, `de-winter` |
| Concordant ST elevation with LBBB | `stemi-lbbb` |
| Less conspicuous inferior occlusion patterns | `aslanger`, `omi` |
| Poor R progression or persistent ST elevation | `prwp`, `lv-aneurysm` |
| Takotsubo and allergic acute coronary syndrome examples | `takotsubo`, `kounis` |

Walk through [anterior infarction](CLINICAL-EXAMPLES.md#acute-anterior-stemi) or compare [the two Wellens patterns](CLINICAL-EXAMPLES.md#wellens-syndrome). Use 12×1 if the recording changes while you're comparing leads.

## Electrolytes and drugs

| Look for | Preset IDs |
|---|---|
| Increasing model severity of hyperkalaemia | `hyperk-mild`, `hyperk-moderate`, `hyperk-severe`, `hyperk-sine` |
| Low potassium or magnesium | `hypok`, `hypomagnesaemia` |
| QT changes with calcium | `hyperca`, `hypoca` |
| Long and short QT patterns, including Jervell and Lange-Nielsen syndrome | `lqts`, `short-qt`, `jlns` |
| Digoxin effect, sodium-channel blockade and mixed drug effects | `digoxin`, `tca`, `carbamazepine`, `quetiapine`, `toxicology` |
| Beta-blocker and calcium-channel blocker toxicity | `bb-toxicity`, `ccb-toxicity` |

The [hyperkalaemia examples](CLINICAL-EXAMPLES.md#hyperkalaemia-mild-to-severe) are useful for following the P wave and QRS as well as the T wave. The severity settings are illustrative and have no direct conversion to serum concentrations.

## Other

| Look for | Preset IDs |
|---|---|
| Pericardial or myocardial changes and early repolarisation | `pericarditis`, `myocarditis`, `early-repol` |
| Low voltage with or without alternation | `effusion`, `low-voltage` |
| Right precordial ST shapes and late deflections | `brugada1`, `brugada2`, `arvc`, `epsilon-wave` |
| Pulmonary embolism or chronic lung disease examples | `pe`, `copd` |
| Temperature and J-wave changes | `hypothermia`, `osborn-wave` |
| Thyroid and intracranial pressure examples | `hypothyroidism`, `hyperthyroidism`, `raised-icp` |
| A paediatric tracing | `pediatric` |
| Anatomy versus limb or chest electrode placement | `dextrocardia`, `la-ra-reversal`, `la-ll-reversal`, `v1v2-high` |
| Movement and electrical interference | `artifact`, `tremor`, `shivering` |

For an illustrated case see [Brugada type 1](CLINICAL-EXAMPLES.md#brugada-pattern-type-1). To put a fault on a case of your choice, use [Artefacts](TEACHING.md#artefacts).

## Which revision did I use?

An ID can survive changes to a teaching case. Each preset also has an integer `version`. Use [the API](API.md#presets) to check it, and keep the full recording spec and generator revision with shared material. A preset's title names the pattern the author intended to illustrate. [Review status](../reviews/README.md) applies to an individual example and seed.
