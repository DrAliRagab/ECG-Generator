// Inspect the same resolved segments the simulator used. These messages explain
// model behaviour; they never change the input or gate a valid export.
export function settingWarnings({spec,sim,duration}) {
  const messages = [];
  const physiology = spec.physiology || {};
  for (const segment of sim.segments) {
    if (segment.start>=duration || segment.end<=0) continue;
    const {conduction:c,conditions} = segment.heart;
    const {av,pacing,atrial} = segment.rhythm;
    const prefix = sim.segments.length>1 ? `Segment ${segment.index+1}: ` : '';
    const warn = text=>messages.push(prefix+text);
    if (c.rbbb && c.lbbb) warn('RBBB and LBBB are both active. Choose one to illustrate an isolated bundle branch block.');
    if (c.lafb && c.lpfb) warn('LAFB and LPFB shift the axis in opposing directions. Choose one fascicular block.');
    if (conditions.hyperkalemia && conditions.hypokalemia) warn('Both high and low potassium are set. Choose one potassium level.');
    if (conditions.hypercalcemia && conditions.hypocalcemia) warn('Both high and low calcium are set. Choose one calcium level.');
    if (av.block==='first' && av.pr<=200 && !conditions.paediatric) {
      warn('First-degree block does not lengthen PR automatically. Set PR above 200 ms for a typical adult example.');
    }
    if (av.block==='complete' && ['AAI','AOO'].includes(pacing.mode)) {
      warn('Complete AV block prevents atrial pacing from driving the ventricles. Use DDD or VVI for ventricular pacing.');
    }
    if (pacing.senseFailure && !['VVI','DDD'].includes(pacing.mode)) {
      warn('Undersensing only affects VVI and DDD pacing. Change pacing mode or clear undersensing.');
    }
    if (pacing.captureFailure && pacing.mode==='none') warn('Capture failure has no effect while pacing is off.');
    if (physiology.trackingLimit && pacing.mode!=='DDD') warn('The tracking ceiling only applies to DDD pacing.');
    if (physiology.pacingSite && !['VVI','VOO','DDD'].includes(pacing.mode)) {
      warn('The pacing site only affects ventricular pacing. Select VVI, VOO or DDD.');
    }
    if (physiology.blockRate && (c.rbbb || c.lbbb)) warn('A fixed bundle branch block overrides rate-dependent block. Clear RBBB and LBBB to use the rate threshold.');
    if (physiology.preExciteEvery && (!c.wpw || ['fibrillation','flutter'].includes(atrial.mechanism))) {
      warn('Intermittent pre-excitation requires an active WPW pathway and does not alternate during AF or flutter.');
    }
  }
  return messages;
}
