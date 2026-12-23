// Search spans all levels. A mode only changes which controls are visible.
export const editorModes = ['Basic','Intermediate','Advanced'];
export function matchesSetting(text, query) {
  const normalized = text.toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term=>normalized.includes(term));
}

export function editorLevel(group, key) {
  if (['layout','leads','duration','speed','theme','noise','rhythm.atrial.mechanism','rhythm.atrial.rate',
    'rhythm.atrial.flutterRate','rhythm.av.afRate','rhythm.av.block','rhythm.av.pr','rhythm.ventricular.mechanism','rhythm.ventricular.rate'].includes(key)) return 0;
  if (['json','rhythm.atrial.pAxis','rhythm.atrial.fibAmplitude','rhythm.ventricular.retrogradeP',
    'rhythm.pacing.captureFailure','rhythm.pacing.senseFailure','rhythm.pacing.bipolar','heart.qrs.rotation',
    'heart.t.amplitude','heart.conditions.digoxin','heart.conditions.dextrocardia'].includes(key)) return 2;
  return group === 'JSON spec (advanced)' ? 2 : 1;
}

export const editorHelp = {
  'Display':'Speed sets the horizontal scale (mm/s). Gain sets the vertical scale (mm/mV). Keep the seed fixed to compare edits on the same simulated case.',
  'Atria & sinus node':'Atrial rate controls sinus and ectopic firing. For atrial fibrillation use AF ventricular rate under AV conduction. For flutter use Flutter rate.',
  'AV conduction':'PR is the time from the start of P to the start of QRS. Block can delay conduction or prevent an impulse reaching the ventricles. Escape settings control the backup pacemaker.',
  'Ventricular rhythm':'Override starts an independent ventricular or junctional rhythm. Its rate and focus control the timing and origin of those beats.',
  'Ectopic beats':'PVCs originate in the ventricles. PACs and PJCs arise earlier in the conduction system. Coupling up to 2 is a fraction of the cycle; larger values are milliseconds.',
  'Pacemaker':'AAI paces the atria, VVI the ventricles and DDD both chambers. Capture failure prevents activation. Undersensing lets the device miss intrinsic beats. Probabilities run from 0 to 1.',
  'QRS & conduction':'Axis sets the direction of activation. Bundle branch block can widen the QRS beyond the selected width. WPW adds early activation via an accessory pathway.',
  'Chamber enlargement':'Adjust ventricular forces and atrial shape. Strain adds repolarisation changes. Paediatric profiles use RV force to model development.',
  'Ischaemia / infarction':'Add one or more territories. Stage changes the QRS, ST segment and T wave. Size controls the strength of the effect.',
  'Repolarisation, electrolytes, drugs':'QTc is corrected for heart rate. The formula converts between QTc and QT. Potassium, calcium and drugs can alter the waveform and intervals.',
  'Anatomy & recording':'Dextrocardia mirrors the heart. Lead reversal exchanges electrodes. Open Artefacts for loose contacts, motion and filters.',
  'JSON spec (advanced)':'Edit the full specification, including segments. Apply JSON to validate and regenerate. Copy preserves the specification for reuse.',
};
