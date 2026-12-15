// Public API
//
//   import { createECG } from './src/index.js';
//   const { svg, ecg } = createECG({ preset: 'stemi-inferior', layout: '3x4' });
//
// or fully custom:
//   createECG({ spec: { heart: {...}, rhythm: {...}, duration: 10, seed: 42 }, layout: 'strip' })

import { generateECG } from './generator.js';
import { renderSVG } from './render-svg.js';
import { PRESETS, getPreset, presetCategories } from './presets.js';
import { deepMerge } from './math.js';
import { renderPDF, renderPDFCollection } from './render-pdf.js';
import { renderReportHTML } from './report-html.js';
import { buildReport } from './report.js';
import { describeTracing } from './findings.js';

export { renderPDF, renderPDFCollection, renderReportHTML, buildReport, describeTracing };
export { generateECG, renderSVG, PRESETS, getPreset, presetCategories, deepMerge };
export { DEFAULT_HEART, TERRITORIES, FOCI } from './morphology.js';
export { DEFAULT_RHYTHM } from './rhythm.js';
export { LEADS } from './leads.js';
export { checkSpec } from './validate.js';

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
  const spec = deepMerge(preset ? preset.spec : {}, options.spec || {});
  if (options.seed !== undefined) spec.seed = options.seed;
  if (options.duration !== undefined) spec.duration = options.duration;
  const display = { ...(preset?.display || {}), ...options };
  const layout = display.layout || '3x4';
  if (layout === 'strip' && spec.duration === undefined) spec.duration = display.stripDuration ?? 10;
  const ecg = generateECG(spec);
  const svg = renderSVG(ecg, {
    ...display,
    layout,
    title: options.title ?? preset?.name ?? 'Synthetic ECG',
    notes: options.notes === false ? undefined
      : options.notes ?? ((preset?.summary || preset?.features) ? { summary: preset.summary, source: preset.source, features: preset.features } : undefined),
  });
  return { svg, ecg, spec, preset };
}
