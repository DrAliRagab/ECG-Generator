// ECG report: everything worth knowing about one generated ECG (measurements with reference ranges,
// the diagnosis summary, recording settings, how to read the paper and sources).
// The PDF export and the "open in new tab" page both render this same structure, so they always agree.
//
// buildReport(ecg, ctx) -> { title, category, generatedAt, sections: [ { heading, blocks: [...] } ] }
// Block kinds:
//   { kind: 'text', text, bold? }                 paragraph
//   { kind: 'table', head: [..], rows: [[..]] }  table (cells are strings)
//   { kind: 'link', label, url, note? }          clickable link
//   { kind: 'code', text }                       monospaced block (JSON, commands)
//   { kind: 'list', title, items }               bulleted list (key ECG features)
//   { kind: 'findings', title, segments }        what the tracing contains (findings.js describeTracing)

import { describeTracing } from '../measurements/criteria.js';
import { recordingJSON } from './json.js';
import { resolveDisplay } from '../validation/display.js';
import { ageProfiles } from '../engine/phys-profile.js';
import { filterCaption } from '../engine/phys-recording.js';

const REPORT_VERSION = '1.0';

const fmt = (v, unit = '') => (v === null || v === undefined || Number.isNaN(v) ? '—' : `${v}${unit}`);

function rangeFlag(v, lo, hi) {
  if (v === null || v === undefined) return '';
  if (lo !== null && v < lo) return 'Low';
  if (hi !== null && v > hi) return 'High';
  return 'Normal';
}

/** Frontal-plane QRS axis in words (adult convention). */
export function describeAxis(a) {
  if (a === null || a === undefined) return '—';
  if (a >= -30 && a <= 90) return 'Normal axis';
  if (a < -30 && a >= -90) return 'Left axis deviation';
  if (a > 90 && a <= 180) return 'Right axis deviation';
  return 'Extreme (northwest) axis';
}

const QT_FORMULA = { bazett: 'Bazett', fridericia: 'Fridericia', framingham: 'Framingham', hodges: 'Hodges' };

const BEAT_NAMES = {
  conducted: 'Conducted (supraventricular)', pvc: 'Premature ventricular', pac: 'Premature atrial', pjc: 'Premature junctional',
  escape: 'Escape', junctional: 'Junctional', ventricular: 'Ventricular (ectopic)', paced: 'Paced', fusion: 'Fusion', aberrant: 'Aberrant',
};

const LAYOUT_NAMES = {
  '3x4': '12-lead, 3×4 + rhythm strip', '3x4+r': '12-lead, 3×4 + rhythm strip', cabrera: '12-lead, Cabrera sequence',
  '6x2': '12-lead, 6×2', '12x1': '12-lead, 12×1', strip: 'Rhythm strip',
};

/**
 * ctx: { title, category, description, notes: { summary, source }, presetId, display (renderSVG opts),
 *        spec (the spec the user edited), generatedAt (Date), appName, appUrl }
 */
export function buildReport(ecg, ctx = {}) {
  const m = ecg.measurements || {};
  const d = resolveDisplay(ctx.display);
  const { speed, gain } = d;
  const spec = ecg.spec ?? ctx.spec ?? {};
  const heart = spec.heart ?? {};
  const formula = QT_FORMULA[m.qtcFormula ?? heart.qt?.formula] ?? 'Bazett';
  const sections = [];

  // 1. Measurements
  sections.push({
    heading: 'Measurements',
    blocks: [
      {
        kind: 'table',
        head: ['Measurement', 'Value', 'Typical adult range', 'Flag'],
        rows: [
          ['Ventricular rate', m.ventricularRate === 0 ? '—' : fmt(m.ventricularRate, ' bpm'), '60–100 bpm', m.ventricularRate === 0 ? 'No QRS complexes' : rangeFlag(m.ventricularRate, 60, 100)],
          ['Atrial rate', fmt(m.atrialRate, ' bpm'), '60–100 bpm', m.mixedAtrial ? 'Changes along the strip' : m.atrialRate == null ? 'No P waves' : m.retrogradeP ? 'Retrograde P waves (1:1)' : rangeFlag(m.atrialRate, 60, 100)],
          ['PR interval', fmt(m.pr, ' ms'), '120–200 ms', m.mixedAtrial ? 'Changes along the strip' : rangeFlag(m.pr, 120, 200)],
          ['QRS duration', fmt(m.qrs, ' ms'), '< 120 ms (usually < 100)', rangeFlag(m.qrs, null, 119)],
          ['QT interval', fmt(m.qt, ' ms'), 'rate dependent', ''],
          [`QTc (${formula})`, fmt(m.qtc, ' ms'), '< 450 ms (men), < 460 ms (women)', m.qtc == null ? (m.qrs == null ? '' : 'Not measurable') : m.qtc >= 470 ? 'Prolonged' : m.qtc > 450 ? 'Borderline' : m.qtc < 340 ? 'Short' : 'Normal'],
          ['P axis', fmt(m.pAxis, '°'), '0° to +75°', m.pAxis == null ? '' : rangeFlag(m.pAxis, 0, 75)],
          ['QRS axis', fmt(m.qrsAxis, '°'), '−30° to +90°', describeAxis(m.qrsAxis)],
          ['T axis', fmt(m.tAxis, '°'), 'within ~45° of the QRS axis', m.tAxis == null || m.qrsAxis == null ? '' : (Math.abs(((m.tAxis - m.qrsAxis + 540) % 360) - 180) > 60 ? 'Wide QRS–T angle' : 'Normal')],
        ],
      },
      { kind: 'text', text: 'Values are measured by the generator from the simulated beats (not by an interpretation algorithm). Flags compare them with typical adult ranges only; they are a reading aid, not a diagnosis.' },
    ],
  });

  const age = ageProfiles[spec.physiology?.age];
  if (age) {
    const [table,note] = sections[0].blocks;
    table.head[2] = age.label;
    const limits = [
      [m.ventricularRate, ...age.hr, 'bpm'], [m.atrialRate, ...age.hr, 'bpm'],
      [m.pr,null,age.maxPR,'ms'], [m.qrs,null,age.maxQRS,'ms'], null, null, [m.pAxis,0,90,'°'], [m.qrsAxis,...age.axes,'°'], null,
    ];
    table.rows.forEach((row,i) => {
      if (!limits[i]) { row[2] = 'No profile range'; row[3] = ''; return; }
      const [value,lo,hi,unit] = limits[i];
      row[2] = `${lo == null ? '≤ ' : lo + '–'}${hi} ${unit}`;
      if (value != null && (i !== 0 || value !== 0)) row[3] = rangeFlag(value,lo,hi);
    });
    note.text = `Teaching ranges for ${age.label}. PR upper limit at the example rate (${age.rate} bpm); PR varies with rate. Source: Royal Children’s Hospital Melbourne, Basic paediatric ECG interpretation (2023). Model values only.`;
  } else if (heart.conditions && heart.conditions.paediatric) {
    // adult ranges would flag a normal infant's rate, PR and axis as abnormal
    for (const row of sections.find((x) => x.heading === 'Measurements').blocks[0].rows) if (['Ventricular rate', 'Atrial rate', 'PR interval', 'QRS axis'].includes(row[0])) row[3] = 'Adult range does not apply';
  }

  // 2. Beats
  const counts = m.beatCounts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total) {
    sections.push({
      heading: 'Beats in this tracing',
      blocks: [{
        kind: 'table',
        head: ['Beat type', 'Count'],
        rows: [...Object.entries(counts).map(([k, v]) => [BEAT_NAMES[k] || k[0].toUpperCase() + k.slice(1), String(v)]), ['Total', String(total)]],
      }],
    });
  }

  // 3. About the diagnosis
  const about = [];
  if (ctx.notes && ctx.notes.summary) about.push({ kind: 'text', text: ctx.notes.summary });
  if (ctx.description && ctx.description !== (ctx.notes && ctx.notes.summary)) about.push({ kind: 'text', text: ctx.description });
  if (ctx.notes && ctx.notes.features && ctx.notes.features.length) {
    about.push({ kind: 'list', title: 'Key ECG features', items: ctx.notes.features });
  }
  if (!about.length) about.push({ kind: 'text', text: 'Custom ECG: no diagnosis summary is attached. Its features are listed under "In this tracing" below.' });
  const tracing = describeTracing(ecg);
  if (tracing.length) about.push({ kind: 'findings', title: 'In this tracing', segments: tracing });
  sections.unshift({ heading: 'About this ECG', blocks: about }); // shown first, before Measurements

  // 4. Sources (right after the summary they support)
  const src = [];
  if (ctx.notes && ctx.notes.source) {
    const s = ctx.notes.source;
    src.push({ kind: 'link', label: s.title, url: s.url, note: s.license ? `Licence: ${s.license}` : '' });
    src.push({ kind: 'text', text: 'Real example ECGs and a full discussion are at the link above (an external page under its own licence; none of its text or images is included here). The summary was written for this project and the tracing is synthetic.' });
  }
  src.push({ kind: 'text', bold: true, text: 'How the tracing was made' });
  src.push({ kind: 'text', text: 'A 3-D cardiac dipole (vectorcardiogram) is built beat by beat from Gaussian wave components, driven by a model of the SA node, AV node and ventricular pacemakers. It is projected to the 12 leads with the Dower transform, then realistic noise is added.' });
  src.push({ kind: 'link', label: 'McSharry et al. A dynamical model for generating synthetic ECG signals (ECGSYN). IEEE TBME 2003', url: 'https://arxiv.org/pdf/physics/0406017' });
  src.push({ kind: 'link', label: 'Vondrak & Penhakert. Statistical evaluation of transformation methods accuracy on derived pathological vectorcardiographic leads (inverse Dower table). IEEE JTEHM 2022', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9106114' });
  src.push({ kind: 'link', label: 'AHA/ACCF/HRS recommendations for standardization and interpretation of the ECG, Part I (2007)', url: 'https://hrsonline.org/guidance/clinical-resources/ahaaccfhrs-scientific-statement-recommendations-standardization-and-interpretation' });
  sections.push({ heading: 'Sources and further reading', blocks: src });

  // 5. Recording settings and how to read the paper
  const leads = d.layout === 'strip' ? d.stripLeads : d.rhythmLeads;
  sections.push({
    heading: 'Recording settings',
    blocks: [{
      kind: 'table',
      head: ['Setting', 'Value'],
      rows: [
        ['Layout', LAYOUT_NAMES[d.layout] || d.layout || '12-lead'],
        [d.layout === 'strip' ? 'Strip leads' : 'Rhythm lead(s)', leads.join(', ')],
        ['Signal length', `${fmt(ecg.duration, ' s')}`],
        ['Paper speed', `${speed} mm/s`],
        ['Gain', `${gain} mm/mV`],
        ['Filter (displayed)', d.filterLabel || filterCaption(spec.recording)],
        ['Sampling rate', `${ecg.fs} Hz`],
        ['Paper', `${d.theme && typeof d.theme === 'string' ? d.theme : 'red'} grid, ${d.paperStyle || 'light'} style`],
        ['Random seed', String(ecg.seed)],
        ...(ctx.presetId && ctx.presetVersion ? [['Preset',`${ctx.presetId} v${ctx.presetVersion}`]] : []),
      ],
    }],
  });
  const msPerMm = 1000 / speed, mvPerMm = 1 / gain;
  sections.push({
    heading: 'Reading the paper',
    blocks: [
      {
        kind: 'table',
        head: ['Unit', 'Time', 'Voltage'],
        rows: [
          ['Small square (1 mm)', `${+msPerMm.toFixed(1)} ms`, `${+mvPerMm.toFixed(2)} mV`],
          ['Large square (5 mm)', `${+(msPerMm * 5).toFixed(0)} ms`, `${+(mvPerMm * 5).toFixed(2)} mV`],
          ['Calibration pulse', '200 ms wide', `1 mV = ${gain} mm tall`],
        ],
      },
      { kind: 'text', text: `Quick rate: ${12 * speed} ÷ large squares between R waves, or count QRS complexes in 10 s × 6. For physical measurements print a true-scale PDF at 100% ("Actual size"). Check that the calibration pulse measures ${gain} mm high.` },
    ],
  });
  // Use the normalised input and resolved recording settings, including an
  // automatically chosen seed. Keep the simulation's derived defaults implicit.
  sections.push({
    heading: 'Reproduce this ECG',
    blocks: [
      { kind: 'text', text: 'Copy this JSON into the generator’s advanced editor to reproduce the signal. Display settings are listed separately.' },
      { kind: 'code', text: recordingJSON(ecg, spec) },
    ],
  });

  return {
    title: ctx.title || 'Synthetic ECG',
    category: ctx.category || '',
    generatedAt: ctx.generatedAt || new Date(),
    appName: ctx.appName || 'ECG Generator',
    version: REPORT_VERSION,
    disclaimer: 'Synthetic ECG generated for education and illustration. It is not patient data, it has not been reviewed for clinical accuracy case by case, and it must not be used for diagnosis or treatment decisions.',
    sections,
  };
}

/** Plain-text one-line summary used in headers. */
export function reportHeadline(ecg) {
  const m = ecg.measurements || {};
  return `Rate ${fmt(m.ventricularRate, ' bpm')} · PR ${fmt(m.pr, ' ms')} · QRS ${fmt(m.qrs, ' ms')} · QT/QTc ${fmt(m.qt)}/${fmt(m.qtc, ' ms')} · axis ${fmt(m.qrsAxis, '°')}`;
}
