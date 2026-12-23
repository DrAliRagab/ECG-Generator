// SVG renderer. All geometry is in millimetres (viewBox units = mm), so printing at 100 %
// gives a true 25 mm/s, 10 mm/mV tracing.

import { filterCaption } from '../engine/phys-recording.js';

export const PROJECT_URL = 'https://github.com/DrAliRagab/ECG-Generator';

export const GRID_THEMES = {
  red:     { bg: '#ffffff', minor: '#f7c9c9', major: '#e88a8a', trace: '#111111', text: '#5a1d1d', cal: '#111111' },
  pink:    { bg: '#fff5f7', minor: '#f9c6d3', major: '#ef7f9c', trace: '#111111', text: '#5a1d2d', cal: '#111111' },
  green:   { bg: '#fbfffb', minor: '#cfe9cf', major: '#79bf7d', trace: '#111111', text: '#1d4a1f', cal: '#111111' },
  blue:    { bg: '#fafcff', minor: '#cddff3', major: '#7ea6d8', trace: '#0b1020', text: '#1b2f52', cal: '#0b1020' },
  bw:      { bg: '#ffffff', minor: '#e3e3e3', major: '#a8a8a8', trace: '#000000', text: '#222222', cal: '#000000' },
  monitor: { bg: '#050a05', minor: '#0f2a12', major: '#1f5a25', trace: '#4dff7a', text: '#9dffb5', cal: '#4dff7a', link: '#8fd9a0' },
};

// Paper styles: each paper colour comes in three styles, chosen with renderSVG(..., { paperStyle }).
//   light: classic printed paper (GRID_THEMES above)
//   grey:  neutral grey paper with the paper's coloured grid and black ink (less glare)
//   night: charcoal paper, dark coloured grid, cream ink (for dark screens)
export const PAPER_STYLES = {
  light: GRID_THEMES,
  grey: {
    red:     { bg: '#c4c1bf', minor: '#b9a2a0', major: '#9c5656', trace: '#0e0e0e', text: '#3a2020', cal: '#0e0e0e', link: '#1a3f80' },
    pink:    { bg: '#c4c1bf', minor: '#bb9fa8', major: '#9c5672', trace: '#0e0e0e', text: '#3a2030', cal: '#0e0e0e', link: '#1a3f80' },
    green:   { bg: '#c4c1bf', minor: '#a3b5a0', major: '#5f8a63', trace: '#0e0e0e', text: '#1d3a1f', cal: '#0e0e0e', link: '#1a3f80' },
    blue:    { bg: '#c4c1bf', minor: '#a3adbd', major: '#5a7099', trace: '#0b1020', text: '#1b2f52', cal: '#0b1020', link: '#1a3f80' },
    bw:      { bg: '#c4c1bf', minor: '#b0aeac', major: '#7e7c7a', trace: '#000000', text: '#222222', cal: '#000000', link: '#1a3f80' },
    monitor: GRID_THEMES.monitor,
  },
  night: {
    red:     { bg: '#262122', minor: '#3f2c2e', major: '#7a3f44', trace: '#f1e9dc', text: '#e3c6c0', cal: '#f1e9dc', link: '#8fb4ff' },
    pink:    { bg: '#262123', minor: '#3f2c35', major: '#7a3f5a', trace: '#f1e9dc', text: '#e3c2cf', cal: '#f1e9dc', link: '#8fb4ff' },
    green:   { bg: '#202421', minor: '#2c3d2e', major: '#3f7346', trace: '#eaf0e2', text: '#c4e0c4', cal: '#eaf0e2', link: '#8fb4ff' },
    blue:    { bg: '#1f2227', minor: '#2b3445', major: '#3f5a80', trace: '#e8edf5', text: '#c2d0e6', cal: '#e8edf5', link: '#8fb4ff' },
    bw:      { bg: '#222222', minor: '#353535', major: '#5e5e5e', trace: '#eeeeee', text: '#d0d0d0', cal: '#eeeeee', link: '#8fb4ff' },
    monitor: GRID_THEMES.monitor,
  },
};

const LAYOUT_3x4 = [['I', 'aVR', 'V1', 'V4'], ['II', 'aVL', 'V2', 'V5'], ['III', 'aVF', 'V3', 'V6']];
const LAYOUT_CABRERA = [['aVL', 'II', 'V1', 'V4'], ['I', 'aVF', 'V2', 'V5'], ['-aVR', 'III', 'V3', 'V6']];

const fmtS = (x) => (Math.abs(x - Math.round(x)) < 1e-6 ? String(Math.round(x)) : x.toFixed(1));

/** Greedy word wrap to a maximum character count per line. */
function wrap(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) { lines.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function leadData(leads, name) {
  const key = String(name).startsWith('-') ? String(name).slice(1) : name;
  const a = leads[key];
  if (!Object.hasOwn(leads, key) || !a) throw new Error(`Unknown lead "${name}" (available: ${Object.keys(leads).join(', ')}; prefix with "-" to invert)`);
  return key === name ? a : a.map((v) => -v);
}

const SVG_LAYOUTS = ['3x4', 'cabrera', '6x2', '12x1', 'strip'];

// Shared by SVG, PDF and HTML. Validate before stepping through rows or samples.
function checkRenderOptions(opts, layout) {
  if (!SVG_LAYOUTS.includes(layout)) throw new Error(`Unknown layout "${layout}" (valid: ${SVG_LAYOUTS.join(', ')})`);
  for (const [name, choices] of [['theme', GRID_THEMES], ['paperStyle', PAPER_STYLES]]) {
    const value = opts[name];
    if (value == null || (name === 'theme' && typeof value === 'object' && !Array.isArray(value))) continue;
    if (typeof value !== 'string' || !Object.hasOwn(choices, value)) {
      throw new Error(`Unknown ${name} "${value}" (valid: ${Object.keys(choices).join(', ')})`);
    }
  }
  for (const name of ['speed', 'gain', 'rowDuration', 'duration', 'rowHeight', 'lineWidth', 'margin']) {
    const value = opts[name];
    if (value == null) continue;
    const min = name === 'margin' ? 0 : name === 'rowDuration' ? 0.1 : 0.001;
    if (!Number.isFinite(value) || value < min || value > 1000) {
      throw new Error(`${name} must be a finite number between ${min} and 1000`);
    }
  }
  for (const name of ['rhythmLeads', 'stripLeads']) {
    const list = opts[name];
    if (list != null && (!Array.isArray(list) || list.some((s) => typeof s !== 'string'))) {
      throw new Error(`${name} must be an array of lead names`);
    }
  }
  if (layout === 'strip' && (opts.stripLeads ?? opts.rhythmLeads)?.length === 0) {
    throw new Error('A strip requires at least one lead');
  }
}

/** Build row/cell structure for a layout. Each cell: {lead, t0, t1}. */
function buildRows(layout, duration, opts) {
  const rows = [];
  const rl = opts.rhythmLeads ?? ['II'];
  if (layout === '3x4' || layout === 'cabrera') {
    const grid = layout === 'cabrera' ? LAYOUT_CABRERA : LAYOUT_3x4;
    const w = duration / 4;
    for (const r of grid) rows.push(r.map((lead, c) => ({ lead, t0: c * w, t1: (c + 1) * w })));
    for (const lead of rl) rows.push([{ lead, t0: 0, t1: duration }]);
  } else if (layout === '6x2') {
    const L = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'];
    const R = ['V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
    const h = duration / 2;
    for (let i = 0; i < 6; i++) rows.push([{ lead: L[i], t0: 0, t1: h }, { lead: R[i], t0: h, t1: duration }]);
    for (const lead of rl) rows.push([{ lead, t0: 0, t1: duration }]);
  } else if (layout === '12x1') {
    for (const lead of ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6']) rows.push([{ lead, t0: 0, t1: duration }]);
  } else {
    // 'strip': long rhythm strip(s), wrapped every rowDuration seconds
    const leads = opts.stripLeads ?? rl;
    const rowDur = Math.min(opts.rowDuration ?? 10, duration);
    for (let t = 0; t < duration - 1e-6; t += rowDur) {
      for (const lead of leads) rows.push([{ lead, t0: t, t1: Math.min(duration, t + rowDur), timeLabel: leads.length === 1 || lead === leads[0] }]);
    }
  }
  return rows;
}

/** Min/max preserving decimation → polyline points string. */
function tracePoints(arr, fs, t0, t1, x0, yBase, speed, gain, resolutionMm = 0.15) {
  const i0 = Math.max(0, Math.floor(t0 * fs));
  const i1 = Math.min(arr.length - 1, Math.ceil(t1 * fs));
  const bucket = Math.max(1, Math.floor((resolutionMm / speed) * fs));
  const pts = [];
  const X = (i) => (x0 + (i / fs - t0) * speed).toFixed(2);
  const Y = (v) => (yBase - v * gain).toFixed(2);
  for (let i = i0; i <= i1; i += bucket) {
    const end = Math.min(i1, i + bucket - 1);
    if (bucket === 1) { pts.push(X(i) + ',' + Y(arr[i])); continue; }
    let mn = Infinity, mx = -Infinity, imn = i, imx = i;
    for (let k = i; k <= end; k++) {
      if (arr[k] < mn) { mn = arr[k]; imn = k; }
      if (arr[k] > mx) { mx = arr[k]; imx = k; }
    }
    if (imn < imx) { pts.push(X(imn) + ',' + Y(mn)); pts.push(X(imx) + ',' + Y(mx)); }
    else if (imx < imn) { pts.push(X(imx) + ',' + Y(mx)); pts.push(X(imn) + ',' + Y(mn)); }
    else pts.push(X(i) + ',' + Y(arr[i]));
  }
  return pts.join(' ');
}

/**
 * Render an ECG object (from generateECG) to an SVG string.
 * opts: { layout, rhythmLeads, stripLeads, rowDuration, speed, gain, theme, paperStyle, title, subtitle,
 *         header, footer, measurements, lineWidth, rowHeight, clip, filterLabel, info }
 */
export function renderSVG(ecg, opts = {}) {
  const layout = opts.layout ?? '3x4';
  checkRenderOptions(opts, layout);
  const speed = opts.speed ?? 25;
  const gain = opts.gain ?? 10;
  const themes = PAPER_STYLES[opts.paperStyle] || GRID_THEMES;
  const theme = typeof opts.theme === 'object' && opts.theme ? { ...themes.red, ...opts.theme } : themes[opts.theme ?? 'red'] || themes.red;
  const duration = Math.min(opts.duration ?? ecg.duration, ecg.duration);
  const rows = buildRows(layout, duration, opts);
  const compactHeader = opts.header === 'compact'; // one line on the paper: title (+ subtitle) left, info right
  const showHeader = opts.header !== false && !compactHeader;
  const showFooter = opts.footer !== false;
  const lw = opts.lineWidth ?? 0.32;

  const rowH = opts.rowHeight ?? (layout === '12x1' ? Math.max(20, 2.6 * gain) : layout === '6x2' ? Math.max(22, 3 * gain) : Math.max(26, 3.6 * gain));
  const calW = Math.max(10, 5 + 0.2 * speed); // pulse starts at 3 mm; leave 2 mm before the trace
  const margin = opts.margin ?? 6; // paper border around the grid (the PDF sheet asks for a thin one)
  const estGridW = calW + Math.max(...rows.map((r) => r[r.length - 1].t1 - r[0].t0)) * speed;
  const titleW = String(opts.title ?? 'Synthetic ECG').length * 2.6; // ~mm at 4.6 bold
  const narrowHeader = estGridW < 230 || titleW + 10 > estGridW * 0.48;
  // The bottom header line only carries opts.info now (the "synthetic" notice is in the footer).
  const headerH = compactHeader ? 9 : showHeader ? (narrowHeader ? 36 : 24) - (opts.info ? 0 : 4) : 4;
  // Notes block: diagnosis summary + source attribution (clickable link)
  const notes = opts.notes;
  const notesFont = 2.9;
  const charsPerLine = Math.max(40, Math.floor((estGridW + 5) / (notesFont * 0.5)));
  const noteLines = notes && notes.summary ? wrap(notes.summary, charsPerLine) : [];
  const srcLines = notes && notes.source ? wrap(`Source & further reading: ${notes.source.title} — ${notes.source.url}` + (notes.source.license ? ` (${notes.source.license})` : ''), charsPerLine) : [];
  const notesH = notes ? 5 + (noteLines.length + srcLines.length) * (notesFont * 1.45) + 2 : 0;

  const rowDurations = rows.map((r) => r[r.length - 1].t1 - r[0].t0);
  const maxRowDur = Math.max(...rowDurations);
  const gridW = Math.ceil((calW + maxRowDur * speed) / 5) * 5 + 5;
  // How far each row's trace reaches above and below its baseline (mm). Neighbouring rows may overlap,
  // as on real paper, but the first row gets room above it and the grid reaches below the lowest
  // point, so a big wave (torsades, VF, giant T waves) never runs off the paper onto the footer.
  const baseOff = rowH * 0.58;
  const rowExt = rows.map((row) => {
    let up = gain, down = 0; // the calibration pulse is 1 mV tall
    for (const cell of row) {
      const a = leadData(ecg.leads, cell.lead);
      const i1 = Math.min(a.length - 1, Math.ceil(cell.t1 * ecg.fs));
      for (let i = Math.max(0, Math.floor(cell.t0 * ecg.fs)); i <= i1; i++) {
        const v = a[i] * gain;
        if (v > up) up = v;
        if (-v > down) down = -v;
      }
    }
    return { up, down };
  });
  const topPad = Math.max(0, Math.ceil(rowExt[0].up + 1.5 - (2 + baseOff)));
  const lowest = Math.max(...rowExt.map((e, r) => 2 + topPad + r * rowH + baseOff + e.down + 1.5));
  const gridH = Math.ceil(Math.max(rows.length * rowH + 4 + topPad, lowest) / 5) * 5;
  // Footer: settings on the left; the synthetic-ECG notice and the project link on the right, or below
  // the settings when the paper is too narrow (and on separate lines when it is narrower still).
  const footerLines = !showFooter ? 0 : gridW >= 230 ? 1 : gridW >= 145 ? 2 : 3;
  const footerH = (showFooter ? 5 + footerLines * 4 : opts.margin != null ? 0 : 2) + notesH;
  const W = gridW + margin * 2;
  const H = headerH + gridH + footerH + margin;
  const gx = margin, gy = headerH;

  // Pattern ids are derived from what the pattern looks like, so several SVGs inlined into one HTML
  // page (different themes or sizes) never pick up each other's grid.
  let h = 0;
  for (const ch of `${theme.minor}${theme.major}${gx},${gy}`) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  const idMinor = `ecgMinor${h.toString(36)}`, idMajor = `ecgMajor${h.toString(36)}`;

  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" font-family="Helvetica, Arial, sans-serif">`);
  out.push(`<title>${esc(opts.title ?? 'Synthetic ECG')}</title>`);
  out.push('<defs>');
  out.push(`<pattern id="${idMinor}" x="${gx}" y="${gy}" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke="${theme.minor}" stroke-width="0.07"/></pattern>`);
  out.push(`<pattern id="${idMajor}" x="${gx}" y="${gy}" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="${theme.major}" stroke-width="0.18"/></pattern>`);
  out.push('</defs>');
  out.push(`<rect width="${W}" height="${H}" fill="${theme.bg}"/>`);
  out.push(`<rect x="${gx}" y="${gy}" width="${gridW}" height="${gridH}" fill="url(#${idMinor})"/>`);
  out.push(`<rect x="${gx}" y="${gy}" width="${gridW}" height="${gridH}" fill="url(#${idMajor})"/>`);
  out.push(`<rect x="${gx}" y="${gy}" width="${gridW}" height="${gridH}" fill="none" stroke="${theme.major}" stroke-width="0.25"/>`);

  // Header
  if (showHeader) {
    const m = ecg.measurements || {};
    const title = opts.title ?? 'Synthetic ECG';
    out.push(`<text x="${gx}" y="8" font-size="4.6" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);
    if (opts.subtitle) out.push(`<text x="${gx}" y="13" font-size="3" fill="${theme.text}">${esc(opts.subtitle)}</text>`);
    if (opts.measurements !== false) {
      const f = (v, u = '') => (v === null || v === undefined ? '—' : v + u);
      const col1 = [
        `Vent. rate  ${f(m.ventricularRate, ' bpm')}`,
        `Atrial rate ${f(m.atrialRate, ' bpm')}`,
        `PR interval ${f(m.pr, ' ms')}`,
      ];
      const col2 = [
        `QRS duration ${f(m.qrs, ' ms')}`,
        `QT / QTc     ${f(m.qt)} / ${f(m.qtc, ' ms')}`,
        `P-R-T axes   ${f(m.pAxis)}  ${f(m.qrsAxis)}  ${f(m.tAxis)}`,
      ];
      const x1 = narrowHeader ? gx : gx + gridW * 0.48;
      const x2 = narrowHeader ? gx + 52 : gx + gridW * 0.70;
      const y0 = narrowHeader ? 17 : 7;
      col1.forEach((s, i) => out.push(`<text x="${x1}" y="${y0 + i * 4.2}" font-size="3" fill="${theme.text}" xml:space="preserve">${esc(s)}</text>`));
      col2.forEach((s, i) => out.push(`<text x="${x2}" y="${y0 + i * 4.2}" font-size="3" fill="${theme.text}" xml:space="preserve">${esc(s)}</text>`));
    }
    if (opts.info) out.push(`<text x="${gx + gridW}" y="${headerH - 3}" font-size="2.6" text-anchor="end" fill="${theme.text}" opacity="0.85">${esc(opts.info)}</text>`);
  }

  if (compactHeader) {
    const title = opts.title ?? 'Synthetic ECG';
    out.push(`<text x="${gx}" y="6.2" font-size="4.2" font-weight="700" fill="${theme.text}">${esc(title)}</text>`);
    if (opts.subtitle) out.push(`<text x="${gx + title.length * 2.35 + 3}" y="6.2" font-size="2.8" fill="${theme.text}" opacity="0.8">${esc(opts.subtitle)}</text>`);
    if (opts.info) out.push(`<text x="${gx + gridW}" y="6.2" font-size="2.8" text-anchor="end" fill="${theme.text}" opacity="0.8">${esc(opts.info)}</text>`);
  }

  // Rows. Lead labels are drawn after the traces, with a paper-coloured halo, so a deep S wave or a
  // tall R wave from the row above never makes a label unreadable.
  const paths = [];
  const labels = [];
  const halo = `paint-order="stroke" stroke="${theme.bg}" stroke-width="0.9" stroke-linejoin="round"`;
  rows.forEach((row, r) => {
    const top = gy + 2 + topPad + r * rowH;
    const base = Math.round((top + baseOff) * 2) / 2;
    // calibration pulse: 1 mV x 200 ms
    const cx = gx + 2;
    const cw = 0.2 * speed;
    out.push(`<polyline points="${cx},${base} ${cx + 1},${base} ${cx + 1},${base - gain} ${cx + 1 + cw},${base - gain} ${cx + 1 + cw},${base} ${cx + calW - 2},${base}" fill="none" stroke="${theme.cal}" stroke-width="${lw}" stroke-linejoin="miter"/>`);
    let x = gx + calW;
    row.forEach((cell, c) => {
      opts.onCell?.({ ...cell, x, base, speed, gain, top: r ? top : gy,
        bottom: r === rows.length - 1 ? gy + gridH : top + rowH, right: x + (cell.t1 - cell.t0) * speed });
      const data = leadData(ecg.leads, cell.lead);
      const pts = tracePoints(data, ecg.fs, cell.t0, cell.t1, x, base, speed, gain);
      paths.push(`<polyline points="${pts}" fill="none" stroke="${theme.trace}" stroke-width="${lw}" stroke-linejoin="round" stroke-linecap="round"/>`);
      const label = cell.lead;
      labels.push(`<text x="${x + 1.2}" y="${top + 4.2}" font-size="3.6" font-weight="600" fill="${theme.text}" ${halo}>${esc(label)}</text>`);
      if (cell.timeLabel && layout === 'strip') {
        labels.push(`<text x="${x + (cell.t1 - cell.t0) * speed - 1}" y="${top + 4.2}" font-size="2.6" text-anchor="end" fill="${theme.text}" ${halo}>${fmtS(cell.t0)}–${fmtS(cell.t1)} s</text>`);
      }
      if (c > 0) {
        out.push(`<line x1="${x}" y1="${base - 4}" x2="${x}" y2="${base + 4}" stroke="${theme.trace}" stroke-width="${lw}"/>`);
      }
      x += (cell.t1 - cell.t0) * speed;
    });
  });
  out.push(...paths);
  out.push(...labels);

  if (showFooter) {
    const fy = gy + gridH + 5.5;
    const filt = opts.filterLabel ?? filterCaption(ecg.spec?.recording);
    out.push(`<text x="${gx}" y="${fy}" font-size="3" fill="${theme.text}" xml:space="preserve">${speed} mm/s    ${gain} mm/mV    ${esc(filt)}    ${layout === 'strip' ? 'Rhythm strip' : '12-lead'}    seed ${esc(ecg.seed)}</text>`);
    const notice = 'For education / illustration · not patient data';
    const link = `<a href="${PROJECT_URL}" xlink:href="${PROJECT_URL}" target="_blank"><tspan fill="${theme.link || '#1a4fa0'}">${PROJECT_URL.replace(/^https:\/\//, '')}</tspan></a>`;
    const t = (x, y, body, end) => `<text x="${x}" y="${y}" font-size="3"${end ? ' text-anchor="end"' : ''} fill="${theme.text}">${body}</text>`;
    if (footerLines === 1) out.push(t(gx + gridW, fy, `${notice} · ${link}`, true));
    else if (footerLines === 2) out.push(t(gx, fy + 4, `${notice} · ${link}`));
    else out.push(t(gx, fy + 4, notice), t(gx, fy + 8, link));
  }
  if (notes) {
    let y = gy + gridH + (showFooter ? 5 + footerLines * 4 : 2) + 4;
    out.push(`<g font-size="${notesFont}" fill="${theme.text}">`);
    if (noteLines.length) {
      noteLines.forEach((ln, i) => out.push(`<text x="${gx}" y="${(y + i * notesFont * 1.45).toFixed(2)}"${i === 0 ? '' : ''}>${i === 0 ? '<tspan font-weight="700">About: </tspan>' : ''}${esc(i === 0 ? ln.replace(/^About:\s*/, '') : ln)}</text>`));
      y += noteLines.length * notesFont * 1.45 + 1;
    }
    if (srcLines.length && notes.source) {
      out.push(`<a href="${esc(notes.source.url)}" xlink:href="${esc(notes.source.url)}" target="_blank">`);
      srcLines.forEach((ln, i) => out.push(`<text x="${gx}" y="${(y + i * notesFont * 1.45).toFixed(2)}" fill="${theme.link || '#1a4fa0'}" text-decoration="underline">${esc(ln)}</text>`));
      out.push('</a>');
    }
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}
