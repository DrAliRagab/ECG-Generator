# Teaching tools

[Documentation](README.md) · [Editor](EDITOR.md) · [Clinical examples](CLINICAL-EXAMPLES.md) · [Exports](EXPORTS.md)

Choose a case in the editor, then open **Tools**. For a first session, give the group a minute with the paper before revealing the event labels.

| Question for the group | Tool |
|---|---|
| How long is this interval? Which P wave failed to conduct? | [Measure](#measure) · [Show me why](#show-me-why) |
| What changes between these two examples? | [Compare](#compare) |
| What happens next? | [Timeline](#timeline) · [Monitor](#monitor) |
| Why does the same beat look different in two leads? | [Vectorcardiography](#vectorcardiography) |
| Is the change in the heart or in the recording? | [Physiology](#physiology) · [Artefacts](#artefacts) |
| Can I recognise it without the label? | [Quiz](#quiz) |

## Measure

Press `M`, choose a tool and drag between two points, or tap each point once. Stay inside one lead and one row. If an interval straddles a row break, return to Display and increase **Strip row**. Zoom in for small waves. Tick **Pan** to move the paper, then untick it to place the calipers.

| Tool | Place the endpoints | What to check |
|---|---|---|
| RR | Two successive R peaks | The rate is `60,000 ÷ RR in ms`. An RR of 800 ms gives 75 bpm for that interval. |
| PR | Start of P to start of the conducted QRS | Repeat across a group of beats. A P wave without a conducted QRS has no PR to measure. |
| QRS | First ventricular deflection to the J point | Try another lead if the last deflection blends into the ST segment. |
| QT | Start of QRS to end of T | Measure the preceding RR first. Check which beat and correction formula you used. |
| Voltage | Baseline to the peak of interest | The readout gives the absolute vertical separation in mm and mV. |

**March** repeats the spacing of the calipers across the cell. On `chb-narrow`, set the spacing from one P wave to the next. Follow the ticks through the QRS complexes, then repeat with the R peaks. The two series march at different rates.

For **QT**, the last RR measurement fills the RR field. You can enter 250–2500 ms manually. Try Bazett, Fridericia, Hodges and Framingham without moving the endpoints. **Compare with model** shows the recording's reference measurement where available. A rate from one RR can differ considerably from the summary rate in an irregular rhythm.

Choose **Arrow** to point out a wave. Edit its label below the paper, or use **Redraw** or **Remove**. **Clear** removes all marks and the stored RR. Save **Annotated SVG** before closing the tool. The ordinary SVG button in the editor exports the original drawing.

## Show me why

Start with the [Wenckebach exercise](README.md#a-first-case-why-is-there-a-pause). Pick a lead, hide any layers that crowd the strip and click a marker. **Previous** and **Next** step through the visible events.

- **P / PR** shows atrial onsets and conducted intervals. **P×** marks a blocked impulse. In complete block look for independent P waves instead.
- **QRS** and **J / ST** help separate activation timing from what you can see in one lead. The J point comes from the model. The ST estimate compares the sample 60 ms later with a baseline 20 ms before QRS onset.
- On `pacing-fail-capture`, inspect **Pacing** to see which spikes led to activation. On `fusion-beats`, look under **Beats** for complexes with contributions from two impulses.

Markers can sit on top of another wave. Change leads before deciding an event is missing. The [landmark reference](API.md#waveform-landmarks) explains which markers use measured voltages.

## Compare

Choose a **Teaching pair** or set A and B separately. **Current recording** includes your edits. Try `rbbb` against `lbbb` in V1 and then in I. Move **Start** and **Zoom** to isolate a few beats. Drag across either strip to place linked calipers.

- **Lock seed** uses seed A for both sides. **Share patient background** carries across the starting P and QRS axes, QRS size and rotation, noise and sampling rate. Explicit preset settings take priority.
- **Overlay** puts A in blue and B in orange on the same time axis. **Highlight** marks differences of at least 0.10 mV. Two otherwise similar peaks a few milliseconds apart can light up a whole region. Check timing before attributing the colour to waveform shape.
- The table gives B minus A. Axis differences take the shorter route around the circle. A missing measurement or a change in QT correction formula can leave a difference blank.

Other built-in pairs cover first-degree block, wide-complex tachycardias, ST elevation, second-degree block, Brugada patterns, potassium and limb-lead reversal.

## Timeline

To rehearse a change of rhythm, choose **Progressive AV block** and click **Load example**. The four rows start with sinus rhythm and progress through first-degree block and Wenckebach to complete block.

1. Set each row to 6 seconds. Use **Earlier**, **Later**, **Duplicate** or **Delete** to change the sequence. **Add segment** starts a new row in sinus rhythm.
2. Click **Generate preview** after each edit. Read II and V3 alongside the table of rate, PR, QRS, QT and QTc for each segment.
3. Choose **Play** to run the sequence in Monitor. **Back to timeline** returns to the draft.
4. To keep the case, choose **Load into generator**, then save it or copy its JSON. This replaces the editor's current case. The draft itself lasts until page reload.

Lengths start at 0.5 s and increase in half-second steps, up to 120 s in total. Segments take the rhythm and heart settings from each preset. Noise and electrode placement apply to the recording as a whole, so cases that depend on a swap or contain a timeline of their own are omitted.

The other scenarios cover sinus rhythm through PVCs to VT and VF, AF returning to sinus rhythm, progressive hyperkalaemia, anterior infarction evolution, pacemaker failure and tachycardia–bradycardia. The examples compress time for discussion.

## Monitor

Choose one or more leads. **Sweep** changes the distance covered by a second of signal (12.5, 25 or 50 mm/s). **Playback** changes how fast the lesson runs (½× to 4×). A break in the trace marks the start of another pass through the recording.

**Pause** stops the clock. **Freeze** holds the picture while the case continues. Use **Review** to look back, then **Return live** to catch up. For a group exercise, freeze just after a rhythm change and ask someone to find the last conducted beat.

The rate uses recent ventricular events in the current segment. It can take two beats to display a rate after a transition. Enable **QRS sound** or **Alarms** as needed. The simulated alarms use the age profile's rate range, otherwise 50–120 bpm, plus a three-second gap without QRS or a VF/flutter rhythm.

Use **Instructor → Change rhythm** to start another preset or return to **Original case**. The defibrillation and cardioversion examples switch to sinus rhythm at six seconds by design. They provide no treatment guidance or simulation of shock delivery.

To keep the signals, select leads before pressing **Record CSV**. Choose **Stop & save** before closing. The recording covers up to 60 simulated seconds and may cross a loop boundary. See [CSV columns](EXPORTS.md#record-samples-as-csv).

## Vectorcardiography

Open `normal`, select lead I and play at 0.25×. Pause during QRS. Move **Time** a little at a time, then change to aVF without moving the cursor. Which lead is more closely aligned with the vector now?

Drag the spatial loop or use **Rotate** and **Tilt**. The frontal, horizontal and sagittal views follow the same two-second window. Hide QRS to enlarge the P or T loop. The colours mark approximate phases of the combined signal, so overlapping waves can be hard to separate.

The hexaxial arrow shows the instantaneous direction in I/aVF. The reported QRS axis reflects the whole complex. The readout also separates **projected** voltage from **recorded** voltage. Compare them on a paced beat: a spike can appear in the recording without a corresponding swing in the dipole. See [vector coordinates](PHYSIOLOGY.md#vectorcardiography).

## Physiology

Start with `normal`. Set **Accessory pathway every N impulses** to `2` and choose **Preview**. Look for alternating PR and QRS shapes in II, V1 and V5. Check the activation column in the beat table for the delta flag. The preview shows up to ten seconds of paper; the table lists up to 30 ventricular events.

For a typical age example choose an **Age profile** and tick **Start from profile defaults**. This replaces the underlying case on application. Leave it unticked to keep your current case; an explicit rate or PR can override the age defaults.

Try changing breathing depth, body habitus or rotation one at a time. For rate-dependent block, start with a varying sinus rate. For fusion share or DDD tracking limits, start with a case that already has those events. The [physiology guide](PHYSIOLOGY.md#beat-dynamics) covers the controls and their dependencies.

**Clear settings** clears the tool's fields and refreshes the preview. **Apply to generator** takes the preview back to the editor as a custom case.

## Artefacts

Take a clean `normal` case. Choose **Contact fault → pop**, **Electrode → V2** and a start time of `2` seconds. Click **Preview**. Switch between **Recorded** and **Clean reference**, first in V2, then in II. Can you find a lead that continues undisturbed?

The reference removes ordinary noise as well as recording effects. **Peak difference** is the largest absolute difference in the selected lead or leads over the preview window. **Apply to generator** always uses the recorded signal, even when the reference is on screen.

Start and end times affect contact faults and movement. Placement, calibration, clipping and filters affect the whole recording. Try a high-pass cutoff of 2 Hz and look at the ST segment after a tall R wave. The [recording guide](PHYSIOLOGY.md#calibration-and-filter-distortion) explains the order of these effects.

## Quiz

Quiz draws from its own question bank. For a short practice session, select **Conduction**, **Foundation**, **Multiple choice** and **Immediate** feedback. For a timed paper choose **End of exam**, set the number of questions (1–30) and enter a time in minutes (0 for untimed, up to 180).

Topics include Rhythm, Diagnosis, Rate, Intervals, Axis, MI territory, Conduction, Electrolytes, Look-alikes, Artefacts and Full interpretation. **Mixed** draws across topics. Foundation uses the first four cases in each topic; Advanced opens the full bank. A long quiz on a narrow topic can repeat a case with a new seed.

| Answer | Foundation | Advanced |
|---|---:|---:|
| Mean ventricular rate | ±10 bpm | ±5 bpm |
| PR, QRS or QT | ±20 ms | ±10 ms |

For free text, use short names or familiar abbreviations. The marker accepts a defined list of alternatives. Enter numbers without units. **Full interpretation** asks for rate, PR, QRS, QT, axis group, underlying rhythm and principal finding. The results show both the number of fields correct and the number of completely correct cases.

Submit the current answer before choosing **End & mark**. Unsubmitted questions score as blank, including when time expires. Expand a result to check the answer and explanation. **Retry missed cases** repeats those same questions untimed.

**Save printable exam** downloads `exam.html`. After marking, save `answer-key.html` separately. Print the exam from the browser and measure using grid squares. For a hand-picked set, see [building a quiz with code](CLINICAL-EXAMPLES.md#building-a-quiz-with-answer-keys).

Due cards come first, followed by unseen cases. Missed cards become due in ten minutes. Correct answers start at one day and double the interval up to 30 days. Dates stay in this browser when storage is available. On a shared computer, **Reset review history** clears the schedule for all topics.
