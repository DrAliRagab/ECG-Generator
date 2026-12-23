// Public API
//
//   import { createECG } from './src/index.js';
//   const { svg, ecg } = createECG({ preset: 'stemi-inferior', layout: '3x4' });
//
// or fully custom:
//   createECG({ spec: { heart: {...}, rhythm: {...}, duration: 10, seed: 42 }, layout: 'strip' })

import { generateECG } from './engine/generator.js';
import { renderSVG } from './render/svg.js';
import { PRESETS, getPreset, presetCategories, caseMetadata } from './presets.js';
import { deepMerge } from './engine/math.js';
import { renderPDF, renderPDFCollection } from './render/pdf.js';
import { renderReportHTML } from './export/html.js';
import { buildReport } from './export/report.js';
import { describeTracing } from './measurements/criteria.js';
import { resolveDisplay } from './validation/display.js';

export { renderPDF, renderPDFCollection, renderReportHTML, buildReport, describeTracing, resolveDisplay };
export { generateECG, renderSVG, PRESETS, getPreset, presetCategories, deepMerge };
export { DEFAULT_HEART, TERRITORIES, FOCI } from './engine/morphology.js';
export { DEFAULT_RHYTHM } from './engine/rhythm.js';
export { LEADS } from './engine/leads.js';
export { checkSpec } from './validation/spec.js';
export { leadLandmarks } from './measurements/amplitudes.js';

/**
 * options: {
 *   preset?: string,           // starting point
 *   spec?: object,             // merged over the preset spec
 *   layout?: '3x4'|'cabrera'|'6x2'|'12x1'|'strip',
 *   ...any renderSVG option (speed, gain, theme, rhythmLeads, stripLeads, rowDuration, title)
 * }
 */
export function createECG(options = {}) {
  const preset = options.preset ? getPreset(options.preset) : null;
  if (options.preset && !preset) throw new Error(`Unknown preset "${options.preset}"`);
  if (options.presetVersion !== undefined && options.presetVersion !== preset?.version) {
    throw Error('Unavailable presetVersion; replay the saved spec instead');
  }
  const spec = deepMerge(preset ? preset.spec : {}, options.spec || {});
  if (options.seed !== undefined) spec.seed = options.seed;
  if (options.duration !== undefined) spec.duration = options.duration;
  const display = resolveDisplay(options, preset?.display);
  const { layout } = display;
  if (layout === 'strip' && spec.duration === undefined) spec.duration = display.stripDuration ?? 10;
  const ecg = generateECG(spec);
  const meta = caseMetadata(preset, spec);
  const svg = renderSVG(ecg, {
    ...display,
    layout,
    title: options.title ?? meta.title,
    notes: options.notes ?? meta.notes,
  });
  return { svg, ecg, spec, preset };
}
