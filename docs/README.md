# ECG Generator documentation

[Project home](../README.md) · [Open the live demo](https://draliragab.github.io/ECG-Generator/) · [Offline app](../dist/ecg-generator.html) · [2.0.0 release notes and migration](releases/v2.0.0.md)

ECG Generator lets you set up a rhythm, see how it appears in twelve leads and inspect the events that produced each beat. You can use the same case in a classroom, on a printed sheet or in a script.

> **For teaching and illustration only.** All tracings are synthetic. Do not use them for diagnosis, clinical decisions or medical device testing. [Check the current review status](#clinical-review-commands) before selecting a teaching set.

## Start here

For the version described in these guides, download [the standalone HTML file](../dist/ecg-generator.html) from this checkout and open it in a browser. On GitHub, use **Download raw file**. The editor works offline. The live demo and the npm package may be on an earlier release.

| I want to… | Read |
|---|---|
| Make my first tracing, change the paper or save a case | [Using the editor](EDITOR.md) |
| Find a particular rhythm or a useful pair of examples | [Preset catalogue](PRESETS.md) |
| Measure a beat, run a quiz or play a changing rhythm | [Teaching tools](TEACHING.md) |
| Work through illustrated cases with a class | [Clinical examples](CLINICAL-EXAMPLES.md) |
| Explore age, conduction, electrode faults and filters | [Physiology and recording](PHYSIOLOGY.md) |
| Prepare slides, print at scale or generate a whole library | [Exports and command line](EXPORTS.md) |
| Get the samples, event times or a report in JavaScript | [Developer API](API.md) |
| Understand the model, change the code or run the tests | [How the project works](DEVELOPMENT.md) |
| See which ECGs have been checked or record a clinician's decision | [Clinical review commands](#clinical-review-commands) |

## A first case: why is there a pause?

Open **Library**, search for `wenckebach` and select **Second-degree AV block, Mobitz I (Wenckebach)**. The preset opens as a rhythm strip. Use lead **II**, a duration of **10 s** and seed **7**. If a control is hidden, type its name in **Search all settings**.

1. Find the first group of three QRS complexes. Follow the smaller P waves through the gap after the third complex. Does the atrial rhythm pause too?
2. Open **Tools → Measure**, choose **PR** and drag from the start of the first P wave to the start of its QRS. Repeat for the next two beats. At 25 mm/s each small square is 40 ms.
3. Close Measure and open **Tools → Show me why**. Select lead **II** and leave **P / PR** visible. Step through the markers with **Next**.

<details>
<summary>Check your measurements against the model</summary>

| P onset, roughly | What follows |
|---|---|
| 0.134 s | QRS after 180 ms |
| 0.877 s | QRS after 290 ms |
| 1.618 s | QRS after 345 ms |
| 2.354 s | **P×** — this impulse does not conduct |
| 3.082 s | QRS after 180 ms; the sequence starts again |

The P waves keep coming. The delay through the AV node increases until one impulse fails to reach the ventricles. Look closely at the preceding T wave if the fourth P is hard to see.

The measurement panel gives **290 ms** for PR. That's the median of the conducted intervals in this recording. A single value hides the progression you just measured. Small differences between the calipers and the model are expected, especially where two waves overlap.

</details>

Now open **Tools → Compare** and choose the Wenckebach and Mobitz II pair. Cover the names and ask which strip shows a fairly constant PR before a dropped beat. It's a useful way to check whether the group is looking at the intervals or just spotting the pause.

## Keep a case you can reproduce

A **preset** is a starting set of instructions. The **spec** is the JSON that describes the recording, including your changes. The **seed** controls variations such as beat timing and noise. The **display** determines how those samples are laid out on the page.

Use **Saved** to reopen a case in this browser. To share it, keep the JSON, the generator version or Git commit, and a note of the paper settings. Include the exported image if the exact appearance matters. See [replaying a recording](EXPORTS.md#replay-a-recording) for a worked example.

## Clinical review commands

Run `npm run review` from the repository root to see each preset's latest status. For a count by status, use `npm run review -- status --summary`.

For the example above, `npm run review -- prepare wenckebach 7` creates a review PDF and a matching JSON form. Only **`record`** adds a decision to the history. See [how to complete the form, record a decision and check the history](../reviews/README.md).
