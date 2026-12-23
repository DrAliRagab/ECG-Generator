import { getPreset } from './presets.js';
import { generateECG } from './generator.js';

// Paired recordings keep rhythm, scale and seed fixed across each question.
const artefactCases = {
  pop: ['Electrode pop|Pop', {contact:'pop',electrode:'V2',start:2}, 'V2 jumps abruptly and then returns exponentially to baseline.'],
  loose: ['Intermittent contact|Loose electrode', {contact:'intermittent',electrode:'V5'}, 'V5 repeatedly loses its ECG signal and recovers while the other channels continue.'],
  compression: ['CPR artefact|CPR|Compressions', {movement:'CPR'}, 'A large repetitive deflection at about 110 per minute crosses several leads independently of the QRS.'],
  tremor: ['Rest tremor|Tremor|Parkinsonian tremor', {movement:'Parkinsonian tremor'}, 'Oscillations near 5 Hz wax and wane and are stronger in II than in the chest channels.'],
  open: ['Electrode disconnection|Disconnected electrode|Disconnection', {contact:'disconnected',electrode:'V2',start:1}, 'V2 loses its cardiac signal and stays noisy while the other leads continue.'],
  travel: ['Transport motion|Transport|Movement', {movement:'transport'}, 'Slow baseline shifts, vibration and irregular jolts appear together across channels.'],
  saturation: ['Clipping|Saturation', {clip:.35}, 'Large peaks stop abruptly at the same voltage limit. Smaller deflections are preserved.'],
  gain: ['Calibration error|Gain error|Incorrect calibration', {gainError:.5}, 'The entire waveform is half as tall on the same grid, with preserved timing.'],
  high: ['High-pass distortion|High pass|High pass filter', {highPass:3}, 'The baseline swings after sharp deflections, altering the apparent ST segment.'],
  low: ['Low-pass smoothing|Low pass|Low pass filter', {lowPass:8}, 'QRS peaks are rounded and delayed, with a loss of fine detail.'],
};

// Each entry gives a preset and acceptable short answers, separated by |.
const quizBank = {
  Rhythm: {
    normal: 'Sinus rhythm|NSR|Normal sinus rhythm', af: 'Atrial fibrillation|AF|AFib',
    'flutter-2to1': 'Atrial flutter|Flutter', vt: 'Ventricular tachycardia|VT',
    junctional: 'Junctional rhythm|Junctional', mat: 'Multifocal atrial tachycardia|MAT',
  },
  Diagnosis: {
    wpw: 'Wolff-Parkinson-White|WPW', pericarditis: 'Pericarditis|Acute pericarditis',
    lvh: 'Left ventricular hypertrophy|LVH', lqts: 'Long QT syndrome|LQTS|Long QT',
    brugada1: 'Brugada type 1|Type 1 Brugada', 'old-inferior': 'Old inferior MI|Prior inferior infarction',
  },
  Rate: ['normal', 'sinus-tachy', 'sinus-brady', 'avb1', 'af', 'flutter-variable'],
  Intervals: ['normal', 'avb1', 'rbbb', 'lbbb', 'lqts', 'short-qt'],
  Axis: ['normal', 'lad', 'rad', 'axis-extreme', 'lafb', 'lpfb'],
  'MI territory': {
    'stemi-inferior': 'Inferior', 'stemi-anterior': 'Anterior', 'stemi-lateral': 'Lateral',
    'stemi-anteroseptal': 'Anteroseptal', 'stemi-posterior': 'Posterior', 'stemi-inferoposterior': 'Inferoposterior',
  },
  Conduction: {
    avb1: 'First-degree AV block|AVB1|1st degree AV block', rbbb: 'Right bundle branch block|RBBB',
    lbbb: 'Left bundle branch block|LBBB', wenckebach: 'Mobitz I|Wenckebach|Mobitz 1',
    mobitz2: 'Mobitz II|Mobitz 2', 'chb-narrow': 'Complete heart block|CHB|Complete AV block',
  },
  Electrolytes: {
    'hyperk-moderate': 'Hyperkalaemia|Hyperkalemia', hypok: 'Hypokalaemia|Hypokalemia',
    hyperca: 'Hypercalcaemia|Hypercalcemia', hypoca: 'Hypocalcaemia|Hypocalcemia',
  },
  'Look-alikes': {
    'early-repol': 'Early repolarisation|Early repolarization', pericarditis: 'Pericarditis',
    'stemi-anterior': 'Anterior STEMI', 'stemi-lateral': 'Lateral STEMI', brugada1: 'Brugada type 1', brugada2: 'Brugada type 2',
  },
  'Full interpretation': ['normal', 'avb1', 'rbbb', 'lbbb', 'wpw', 'lqts'],
  Artefacts: Object.fromEntries(Object.entries(artefactCases).map(([id,[answer]])=>[id,answer])),
};
export const quizTopics = Object.keys(quizBank);
const quizShuffle = (items, random) => {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function quizDeck(topic, advanced, count, history, now, random = Math.random) {
  const cards = [];
  for (const name of topic === 'Mixed' ? quizTopics : [topic]) {
    const bank = quizBank[name];
    const ids = Array.isArray(bank) ? bank : Object.keys(bank);
    for (const id of ids.slice(0, advanced ? ids.length : 4)) cards.push({ topic: name, id, key: `${name}:${id}` });
  }
  // Overdue reviews first, unseen cards next, then future reviews.
  const priority = c => (history[c.key]?.due ?? now) - now;
  const deck = [];
  while (deck.length < count) deck.push(...quizShuffle(cards, random).sort((a, b) => priority(a) - priority(b)));
  return deck.slice(0, count).map(card => ({ ...card, seed: Math.floor(random() * 1e9) }));
}

function quizAxis(value) {
  if (value < -90) return 'Extreme';
  if (value < -30) return 'Left';
  return value > 90 ? 'Right' : 'Normal';
}

export function quizQuestion(card, advanced, random = Math.random) {
  const { topic, id, seed } = card;
  const artefact = topic === 'Artefacts' && artefactCases[id];
  const preset = getPreset(artefact ? 'normal' : id);
  const spec = artefact ? {noise:false,seed,duration:6} : { ...preset.spec, seed };
  const ecg = generateECG(artefact ? {...spec,recording:artefact[1]} : spec);
  const m = ecg.measurements, fields = [];
  function choice(prompt, accepted, options) {
    const answers = accepted.split('|');
    const others = options.filter(s => s !== answers[0]);
    const distractors = quizShuffle(others, random).slice(0, advanced ? 4 : 2);
    fields.push({ prompt, answers, options: quizShuffle([answers[0], ...distractors], random) });
  }
  function numeric(prompt, value, tolerance) {
    const step = 2 * tolerance + 5;
    choice(`${prompt} (±${tolerance})`, String(value), [-2,-1,1,2,3,4].map(i => value + i * step).filter(n => n > 0).map(String));
    fields.at(-1).tolerance = tolerance;
  }
  const full = topic === 'Full interpretation';
  if (full || topic === 'Rate') numeric('Mean ventricular rate, bpm', m.ventricularRate, advanced ? 5 : 10);
  if (full || topic === 'Intervals') {
    const keys = ['pr', 'qrs', 'qt'];
    for (const key of full ? keys : [keys[seed % 3]]) numeric(`${key.toUpperCase()}, ms`, m[key], advanced ? 10 : 20);
  }
  if (full || topic === 'Axis') choice('QRS axis group', quizAxis(m.qrsAxis), ['Normal','Left','Right','Extreme']);
  if (full) {
    choice('Underlying rhythm', 'Sinus rhythm|Sinus|NSR', ['Atrial flutter', 'Junctional rhythm', 'Atrial fibrillation', 'Ventricular tachycardia']);
    const labels = { normal: 'Normal ECG|Normal|NSR', ...quizBank.Conduction, ...quizBank.Diagnosis };
    choice('Principal finding', labels[id], quizBank[topic].map(k => labels[k].split('|')[0]));
  } else if (!Array.isArray(quizBank[topic])) {
    const bank = quizBank[topic];
    choice(`Identify: ${topic}`, bank[id], Object.values(bank).map(s => s.split('|')[0]));
  }
  if (artefact) return { card, fields, ecg, reference:generateECG(spec), explanation:artefact[2] };
  return { card, fields, ecg, explanation: preset.summary || preset.name };
}

export function quizMark(fields, values) {
  const clean = s => s.trim().toLowerCase().replace(/[\s.-]+/g, '');
  return fields.map(({ answers, tolerance }, i) => {
    const text = values[i].trim();
    if (tolerance) return /^\d+(\.\d+)?$/.test(text) && Math.abs(+text - Number(answers[0])) <= tolerance;
    return answers.some(answer => clean(text) === clean(answer));
  });
}

export function quizReview(previous, correct, now) {
  const streak = correct ? (previous?.streak ?? 0) + 1 : 0;
  return { streak, due: now + (correct ? Math.min(30, 2 ** (streak - 1)) * 86400000 : 600000) };
}

export function quizSeconds(deadline, now) {
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}
