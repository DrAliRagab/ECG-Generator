# Exports and command line

[Documentation](README.md) · [Editor](EDITOR.md) · [Teaching tools](TEACHING.md) · [Report API](API.md#pdf-and-html-reports)

On this page: [Formats](#choose-a-format) · [Printing](#print-at-true-scale) · [Replay](#replay-a-recording) · [CLI](#command-line) · [Batch export](#make-a-teaching-library) · [CSV](#record-samples-as-csv)

## Choose a format

| What you need | Where to get it | What to keep in mind |
|---|---|---|
| A tracing for a slide or textbook | **SVG** | Vector lines stay sharp when enlarged. Keep the original aspect ratio. |
| An image for software that won't accept SVG | **PNG** | The browser makes a raster copy at eight pixels per millimetre of paper. Enlarging it can blur fine detail. |
| A tracing with measurements and teaching notes | **PDF** | Fit to page is convenient for reading. Check the scale before measuring. |
| A case someone else can reproduce | **Open in new tab** or a CLI `.html` report | Includes a drawing, report and recording JSON. The editor's new tab also has a PDF download. |
| Arrows and labels on the tracing | **Measure → Annotated SVG** | Save before closing Measure. |
| Questions without the key | **Quiz → Save printable exam** | Download the answer key separately after marking. |
| Numerical samples | **Monitor → Record CSV** | Choose leads before recording. For a complete array, use [the API](API.md#the-ecg-object). |

On phones, open **Export** for the main downloads. Check titles, filenames, notes and measurements before sending a case to learners. Reports are useful instructor copies and can give away the answer.

## Print at true scale

1. In **Display**, select the speed and gain you want. Set **PDF scale → True scale (multiple pages)** and download the PDF.
2. Open the file in a PDF viewer. Use A4 landscape and **Actual size** or **100%**. Turn off any second scaling step such as **Fit to printable area**.
3. Print one page first. A large square should measure **5 mm on both sides**. At 25 mm/s that square represents 200 ms; at 10 mm/mV its height represents 0.5 mV.
4. For a wide or long tracing, use the row and column numbers to lay out the sheets. Align the repeated 10 mm at the edges before taping. Count that part of the waveform only once.

The measurements follow the tracing pages. **Add review sheet** appends a fillable form. If the printer insists on shrinking the page, work from the grid or use [Measure](TEACHING.md#measure) in the editor.

## Replay a recording

In the report, find **Reproduce this ECG** and copy the JSON. It includes the seed actually used, duration in seconds and sampling rate in Hz. Paste it into **JSON spec (advanced)** in the editor and select **Apply JSON**, or save it as `case.json` for the CLI.

For example, save this as `case.json`:

```json
{
  "seed": 7,
  "duration": 10,
  "fs": 1000,
  "rhythm": {
    "atrial": { "rate": 82, "rsa": 0.005, "variability": 0.004 },
    "av": { "pr": 180, "block": "wenckebach", "cycle": 4, "increment": 110 }
  }
}
```

```sh
node cli.mjs --spec case.json --layout strip --leads II --out case.svg
```

This gives the [first exercise](README.md#a-first-case-why-is-there-a-pause) as a lead II strip. The title and preset notes can differ when you start from JSON alone. To reproduce the page too, record the layout, leads, row length, speed, gain, colours, style and title. Keep the generator version or commit with the case. A seed alone won't identify a particular tracing.

## Command line

The commands below run from the root of a checkout with Node.js 18 or later. No dependency installation is needed. For the published package, substitute `npx ecg-generator` for `node cli.mjs`. Check `--help` on the version you have.

```sh
node cli.mjs --list
node cli.mjs --preset stemi-inferior --seed 7 --out inferior.svg
node cli.mjs --preset af --seed 7 --layout strip --leads II,V1 --duration 30 --row 10 --out af.svg
node cli.mjs --preset wpw --seed 7 --true-scale --out wpw.pdf
node cli.mjs --spec examples/composite-spec.json --seed 7 --layout 6x2 --out composite.html
```

The last command uses [the composite case](CLINICAL-EXAMPLES.md#combining-findings) from this repository. Single-file commands write to the path given, replacing an existing file. Create the parent folder first. Without `--out`, the result goes to standard output. Use `--out` for binary PDFs.

### Options for one case

| Option | Meaning |
|---|---|
| `--preset ID` | Start from a [named case](PRESETS.md) and its preferred paper settings. |
| `--spec FILE` | Read a JSON object. When combined with a preset, nested fields override the preset; arrays such as `ectopy` replace the entire list. |
| `--seed N`, `--duration S` | Override seed and total duration in the spec. An ordinary recording defaults to ten seconds. |
| `--noise none` | Disable ordinary noise. `--noise default` leaves the spec's noise setting alone. Recording faults and filters are separate. |
| `--layout NAME` | `3x4`, `cabrera`, `6x2`, `12x1` or `strip`. See [time windows](EDITOR.md#choose-how-much-time-to-show). |
| `--leads II,V1`, `--row S` | Select strip or rhythm leads and seconds per strip row. Separate leads with commas, without spaces. Prefix a lead with `-` to invert it. |
| `--speed N`, `--gain N` | Paper speed in mm/s and gain in mm/mV. The usual pairing is `25` and `10`. |
| `--theme NAME`, `--style NAME` | `red`, `pink`, `green`, `blue`, `bw` or `monitor`; paper style `light`, `grey` or `night`. |
| `--title "Case 3"`, `--no-notes` | Set a heading or omit the SVG teaching notes. Measurements can still reveal a finding. Use [the quiz example](CLINICAL-EXAMPLES.md#building-a-quiz-with-answer-keys) for a blind exercise. |
| `--out FILE`, `--pdf`, `--html`, `--true-scale` | `.pdf` and `.html` select the corresponding formats. Otherwise output defaults to SVG. Explicit format flags can override the filename; true scale selects PDF. |

Changing a recording option such as duration can give a preset a **Custom ECG** heading. To make a second view of the same samples, change only paper options and keep the seed fixed.

## Make a teaching library

```sh
node cli.mjs --all --seed 7 --outdir out/gallery
node scripts/export-all-pdf.mjs out/library.pdf --seed 7
node scripts/export-all-pdf.mjs out/review.pdf --seed 7 --review
```

Open `out/gallery/index.html` to browse the SVGs by category. Keep the SVG files alongside the index when copying the gallery. `npm run gallery` makes the same seed-7 gallery. Gallery mode uses each preset's own spec and accepts paper overrides; single-case `--spec`, `--duration` and `--noise` edits don't carry over.

The second command produces one bookmarked PDF. The third adds a review sheet for each case. For formal review of one example, use the [paired PDF and JSON procedure](../reviews/README.md) so the decision can be tied to the correct version. To select a subset for one PDF, see [renderPDFCollection](API.md#pdf-and-html-reports).

## Record samples as CSV

In **Tools → Monitor**, select the leads, start playback and press **Record CSV**. Choose **Stop & save** to download `monitor.csv`. The first column, `elapsed_s`, is time since recording began. Each remaining column is a selected lead in millivolts. At 1000 Hz, adjacent rows are 0.001 seconds apart.

The monitor loops. For instance, recording 25 seconds from a ten-second case repeats some of the same samples. To get 25 seconds of newly simulated activity, first set **Duration** to 25 seconds in the editor. To start exactly at sample zero, take the arrays directly from `ecg.leads` as shown in [the developer walkthrough](DEVELOPMENT.md#inspect-one-recording).
