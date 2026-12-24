# Using the editor

[Documentation](README.md) · [Preset catalogue](PRESETS.md) · [Teaching tools](TEACHING.md) · [Exports](EXPORTS.md)

On this page: [Choosing a case](#find-a-starting-point) · [Layouts](#choose-how-much-time-to-show) · [Scale](#read-the-paper) · [Settings](#build-a-case) · [JSON](#edit-the-json) · [Saving](#undo-reset-and-save) · [Shortcuts](#on-a-phone-or-keyboard)

## Find a starting point

Use **Preset** when you know the name. Press `/` to search by a word, abbreviation or preset ID. For a visual search, open **Library** and filter by category. Star a case to keep it in **Favourites**. **Recent** remembers the last 20 distinct presets you opened.

The thumbnails all show four seconds of lead II at seed 7. That makes them easy to compare, but it can hide the very thing you're looking for. Open a bundle branch block example to inspect V1 and V6, or a longer strip to look for an occasional premature beat.

Loading a preset keeps the current seed and sets up the suggested layout, leads, speed and gain. **New seed** gives you another example of the same setup. **Generate** uses the current settings, so pressing it repeatedly with a fixed seed gives the same tracing. **Surprise me** picks a random preset and seed and may add a finding. Inspect the result before using it in a lesson.

## Choose how much time to show

Open **Settings**, choose **Intermediate** and expand **Display**. For a long rhythm strip, choose **Rhythm strip(s)**, enter `II,V1` under **Rhythm leads**, set **Duration** to `30` and **Strip row** to `10`. You'll get three successive ten-second windows, each with II and V1. The leads within a window show the same beats.

| Layout | What you see with a ten-second recording |
|---|---|
| 3×4 + rhythm | Four successive 2.5 s columns, three leads at a time. The rhythm row below runs the full ten seconds. |
| Cabrera | The same time windows, with the limb leads in anatomical order and aVR inverted. |
| 6×2 | Limb leads in the first five seconds, chest leads in the last five. You can add full-length rhythm rows. |
| 12×1 | All twelve leads for the full ten seconds. Use this to follow a single beat across every lead. |
| Rhythm strip(s) | Only the leads you enter, wrapped at the chosen row length. |

**A PVC appears in II but seems to be missing from V5.** Check the layout first. In 3×4 the short cells for II and V5 cover different parts of the recording. Switch to 12×1 or put `II,V5` on a strip before comparing them.

## Read the paper

Speed sets the horizontal time scale. Gain sets the vertical voltage scale. Read the footer before counting squares, especially after switching presets.

| Speed | One small square | One large square |
|---|---:|---:|
| 12.5 mm/s | 80 ms | 400 ms |
| 25 mm/s | 40 ms | 200 ms |
| 50 mm/s | 20 ms | 100 ms |

At **10 mm/mV**, a 1 mV calibration pulse is ten small squares high. Use **5 mm/mV** for tall complexes or **20 mm/mV** for small deflections. Changing gain redraws the same samples. To simulate a wrongly calibrated recorder, use [Artefacts](TEACHING.md#artefacts).

- **Paper** selects red, pink, green, blue, black and white (`bw`) or monitor colours. **Light**, **Grey** and **Night** change the paper style independently of the app's dark mode.
- **Fit** brings the full width back into view. Zoom, **Full screen** and **Actual size** affect the view. Screen scaling varies; use a [true-scale print](EXPORTS.md#print-at-true-scale) for a physical ruler.
- **Noise** adds background variation. **Mains hum** adds 50 or 60 Hz interference. Start clean when pointing out a subtle wave, then add noise and try finding it again.

## Build a case

**Basic**, **Intermediate** and **Advanced** change which controls are visible. Switching levels keeps your settings. **Search all settings** searches across all three levels. Clear the search to return to your usual view.

Try this with `normal`: set **AV block** to first degree and **PR** to `260` ms. Find the wider gap between P and QRS in II. Now set **RBBB** to complete and inspect V1 and the end of the QRS in I. Reset RBBB alone and check which part of the tracing changes back.

### Where to make each change

| Settings group | What to change and what to watch |
|---|---|
| Atria & sinus node | Choose the source of atrial activity. Adjust rate, respiratory variation, pauses or ectopic P axis. Flutter has its own rate; the f/F-wave control changes the size of fibrillation or flutter waves. |
| AV conduction | Set PR, block type and ratio or cycle. In atrial fibrillation use **AF vent. rate**. In complete block try junctional and ventricular escape and compare the QRS widths. |
| Ventricular rhythm | Override the usual ventricular response with a rhythm such as VT, torsades or VF. Try a different VT focus, change the position of retrograde P waves or adjust VF amplitude. Return to **None (follows atria)** to see conducted beats again. |
| Ectopic beats | Add premature ventricular (PVC), atrial (PAC) or junctional (PJC) beats. Change the repeating pattern and coupling interval. Try interpolated PVCs or aberrantly conducted PACs. |
| Pacemaker | Choose atrial, ventricular or dual-chamber pacing. Set rate and AV delay. Compare missed capture with undersensing, then try the smaller bipolar spikes. |
| QRS & conduction | Set frontal axis, chest-lead transition, width and voltage. Add bundle branch or fascicular block, intraventricular conduction delay or an accessory pathway. |
| Chamber enlargement | Adjust ventricular hypertrophy and strain separately. Compare the change in voltage with the change in ST and T. Atrial enlargement affects the P wave. |
| Ischaemia / infarction | **Add territory** creates a row for site, stage and size. Add another row for a second territory. Global ST patterns include pericarditis, Wellens and de Winter examples. |
| Repolarisation, electrolytes, drugs | Set QTc and its formula, T amplitude, potassium or calcium pattern. This group also contains Brugada patterns, drug effects, J waves, electrical alternans and low voltage. |
| Anatomy & recording | Compare dextrocardia with a limb-lead swap. Inspect the chest leads as well as lead I. More placement and contact errors are in **Tools → Artefacts**. |

For changes that depend on age, respiration or the preceding beat, see [Physiology](PHYSIOLOGY.md). For allowed values, including the units of ectopic coupling, see [the spec reference](API.md#the-spec).

### Check the result

Open **ECG details**. **Measurements** summarises the recording, **Findings** explains the model's interpretation and **Events** lists the first 200 atrial, ventricular and pacing events in time order. A dash means a measurement is unavailable. For instance, complete heart block has no consistent conducted PR interval.

An edited preset can become **Custom ECG** and lose its original notes. That prevents a case you have changed from carrying an outdated explanation. Set **Title** for the exported sheet. Check the settings warnings too: selecting both bundle branch blocks, for example, makes a poor demonstration of isolated RBBB. Warnings allow you to keep experimenting. An invalid spec must be corrected before you can export.

## Edit the JSON

Open **Advanced → JSON spec (advanced)**. Copy the current contents somewhere safe before replacing them. Paste this complete example and choose **Apply JSON**:

```json
{
  "seed": 7,
  "duration": 12,
  "noise": false,
  "rhythm": {
    "atrial": { "rate": 75 },
    "av": { "block": "first", "pr": 260 }
  },
  "segments": [
    { "duration": 6 },
    { "duration": 6, "heart": { "conduction": { "rbbb": true } } }
  ]
}
```

Choose **Rhythm strip(s)**, enter `II,V1` and set **Strip row** to `12`. Look either side of six seconds. The model keeps PR at 260 ms while the QRS widens from 90 to 135 ms. The settings panel edits the base case; a segment can override it. Keep the overall duration equal to the time you want to see.

**Apply JSON** replaces the recording spec. Paper options such as `layout` and `gain` belong in Display. JSON requires double quotes and disallows comments and trailing commas. If the paper clears, read the error, correct the field and apply again. For a case with several ectopy rules or custom wave components, keep the JSON as your master copy.

## Undo, reset and save

- **Undo** and **Redo** keep up to 50 steps, including seed and paper edits. Making a new edit after undo discards the redo steps.
- Open the list of changed settings to reset one field or **Reset all changes** to return to the starting configuration. Lists such as infarct territories reset as a group.
- In **Saved**, give the case a unique name of 1–64 characters. Select it later to **Restore** or **Delete** it. A save keeps the starting point, edited spec, seed and paper settings. Save annotations separately in [Measure](TEACHING.md#measure).

Saved cases, favourites and review dates live in this browser. A different computer, browser profile or site address can have a different list. If storage is blocked, changes may disappear on reload. Keep the [replay JSON](EXPORTS.md#replay-a-recording) for cases you need again. Use synthetic information only, including in titles and labels.

## On a phone or keyboard

On a small screen use the bottom bar for **Settings**, **Library**, **Tools** and **Export**. Tap **Done** after editing. Swipe to move across the paper and pinch to zoom. Paper style is under **Tools**.

| Keys | Action |
|---|---|
| `/`, `L`, `[` | Find a preset, open Library, toggle Settings |
| `M`, `F` | Measure, toggle full screen |
| `+`, `-`, `0` | Zoom in, zoom out, fit |
| `Ctrl`/`Cmd` + `Z` | Undo; add `Shift` to redo |
| `Esc`, `?` | Close the active view, show help and shortcuts |

If you use single letters for assistive technology, open **?** and tick **Disable single-key shortcuts**.
