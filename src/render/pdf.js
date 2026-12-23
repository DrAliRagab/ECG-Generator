// PDF export, with no dependencies (works in the browser and in Node).
//
// One A4 landscape page made to send to a doctor for clinical review: the ECG on top as vector graphics
// (converted from the SVG this generator draws, so it matches the screen), and below it the
// measurements and what the ECG is meant to show, with its source.
// Standard Helvetica fonts (WinAnsi), so no font is embedded; the source link is clickable.

import { renderSVG } from './svg.js';
import { resolveDisplay } from '../validation/display.js';
import { buildReport, reportHeadline } from '../export/report.js';
import { describeTracing } from '../measurements/criteria.js';
import { filterCaption } from '../engine/phys-recording.js';

const PDF_MM = 72 / 25.4;
const PDF_A4 = { w: 595.28, h: 841.89 };

// ----------------------------------------------------------------------------------- text encoding
const PDF_WINANSI = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a,
  '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
const PDF_FALLBACK = {
  '−': '-', '‐': '-', '‑': '-', '′': "'", '″': '"', '≥': '>=', '≤': '<=', '→': '->', '←': '<-', '↑': '^', '↓': 'v',
  '≈': '~', '∼': '~', 'μ': 'µ', '✓': 'v', '✗': 'x', ' ': ' ', ' ': ' ', ' ': ' ',
};
/** Unicode string -> string of WinAnsi byte values (each char < 256). */
function pdfAnsi(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out += ch;
    else if (PDF_WINANSI[ch]) out += String.fromCharCode(PDF_WINANSI[ch]);
    else if (PDF_FALLBACK[ch]) out += PDF_FALLBACK[ch];
    else {
      const base = ch.normalize('NFD')[0];
      out += base && base.codePointAt(0) < 0x100 ? base : '?';
    }
  }
  return out;
}
const pdfStr = (s) => '(' + pdfAnsi(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/\r/g, '\\r').replace(/\n/g, '\\n') + ')';
/** UTF-16BE hex string, for document info and bookmarks (any Unicode). */
function pdfUtf16(s) {
  let h = '<FEFF';
  for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0');
  return h + '>';
}

// ----------------------------------------------------------------------------------- font metrics
// Advance widths (1/1000 em) of the standard Helvetica / Helvetica-Bold fonts for ASCII 32..126.
const PDF_HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const PDF_HELVB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const PDF_HI = { 0x96: 556, 0x97: 1000, 0xb7: 278, 0xb0: 400, 0xd7: 584, 0xf7: 584, 0x85: 1000, 0x95: 350, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0xb1: 584, 0xa0: 278 };
/** Width in points of a (WinAnsi-encoded) string. font: 'F1' Helvetica, 'F2' bold, 'F3' Courier, 'F4' oblique. */
function pdfWidth(ansi, font, size) {
  if (font === 'F3') return ansi.length * 0.6 * size;
  const t = font === 'F2' ? PDF_HELVB : PDF_HELV;
  let w = 0;
  for (let i = 0; i < ansi.length; i++) {
    const c = ansi.charCodeAt(i);
    w += c >= 32 && c <= 126 ? t[c - 32] : PDF_HI[c] ?? 556;
  }
  return (w / 1000) * size;
}
const pdfTextWidth = (s, font, size) => pdfWidth(pdfAnsi(s), font, size);

/** Greedy word wrap to a width in points. Long words are broken. */
function pdfWrap(text, font, size, maxW) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let cur = '';
    for (let w of para.split(/ +/)) {
      while (pdfTextWidth(w, font, size) > maxW && w.length > 1) {
        // break a very long word (URLs, JSON)
        let k = w.length - 1;
        while (k > 1 && pdfTextWidth(w.slice(0, k), font, size) > maxW) k--;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(w.slice(0, k));
        w = w.slice(k);
      }
      const t = cur ? cur + ' ' + w : w;
      if (cur && pdfTextWidth(t, font, size) > maxW) { lines.push(cur); cur = w; } else cur = t;
    }
    lines.push(cur);
  }
  return lines;
}

/** Wrap `text` after a bold `label` on the first line; later lines are indented 8 pt. Returns the text lines. */
function pdfWrapHang(label, text, size, maxW) {
  const first = maxW - pdfTextWidth(label + ' ', 'F2', size);
  const words = String(text).split(/ +/);
  const lines = [];
  let cur = '', w = first;
  for (const wd of words) {
    const t = cur ? cur + ' ' + wd : wd;
    if (cur && pdfTextWidth(t, 'F1', size) > w) { lines.push(cur); cur = wd; w = maxW - 8; } else cur = t;
  }
  lines.push(cur);
  return lines;
}

// ----------------------------------------------------------------------------------- colours / numbers
const pdfN = (v) => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};
function pdfRGB(hex, fallback = [0, 0, 0]) {
  if (!hex || hex === 'none') return null;
  let h = String(hex).trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}/i.test(h)) return fallback;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
const pdfMix = (a, b, t) => a.map((v, i) => v * t + b[i] * (1 - t));
const pdfFill = (c) => `${pdfN(c[0])} ${pdfN(c[1])} ${pdfN(c[2])} rg`;
const pdfStroke = (c) => `${pdfN(c[0])} ${pdfN(c[1])} ${pdfN(c[2])} RG`;

// ----------------------------------------------------------------------------------- SVG -> PDF ops
const pdfUnesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function pdfAttrs(s) {
  const a = {};
  for (const m of s.matchAll(/([\w:-]+)="([^"]*)"/g)) a[m[1]] = m[2];
  return a;
}

/**
 * Convert an SVG produced by renderSVG into PDF drawing operators, in SVG user units (mm, y down).
 * Returns { ops, W, H }. The caller sets up the transform.
 */
function pdfFromSvg(svg) {
  const vb = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  const W = Number(vb[1]), H = Number(vb[2]);
  const patterns = {};
  for (const m of svg.matchAll(/<pattern id="([^"]+)"[^>]*\bwidth="([\d.]+)"[^>]*>\s*<path[^>]*stroke="([^"]+)" stroke-width="([\d.]+)"/g)) {
    patterns[m[1]] = { step: Number(m[2]), color: pdfRGB(m[3]), width: Number(m[4]) };
  }
  const body = svg.replace(/<defs>[\s\S]*?<\/defs>/, '');
  const ops = ['1 J 1 j'];
  const leadRows = new Map();
  let bg = [1, 1, 1];
  let first = true;
  for (const m of body.matchAll(/<(rect|polyline|line|text)\b([^>]*?)\/?>(?:([^<]*)<\/text>)?/g)) {
    const [, tag, rawAttrs, content] = m;
    const a = pdfAttrs(rawAttrs);
    if (tag === 'rect') {
      const x = Number(a.x || 0), y = Number(a.y || 0), w = Number(a.width), h = Number(a.height);
      const pm = (a.fill || '').match(/^url\(#([^)]+)\)$/);
      if (pm && patterns[pm[1]]) {
        const p = patterns[pm[1]];
        const lines = [];
        for (let gx = x; gx <= x + w + 1e-6; gx += p.step) lines.push(`${pdfN(gx)} ${pdfN(y)} m ${pdfN(gx)} ${pdfN(y + h)} l`);
        for (let gy = y; gy <= y + h + 1e-6; gy += p.step) lines.push(`${pdfN(x)} ${pdfN(gy)} m ${pdfN(x + w)} ${pdfN(gy)} l`);
        ops.push(`${pdfStroke(p.color)} ${pdfN(p.width)} w 0 J`, lines.join('\n'), 'S 1 J');
        continue;
      }
      const fill = pdfRGB(a.fill);
      if (first && fill) { bg = fill; first = false; }
      if (fill) ops.push(`${pdfFill(fill)} ${pdfN(x)} ${pdfN(y)} ${pdfN(w)} ${pdfN(h)} re f`);
      const st = pdfRGB(a.stroke);
      if (st) ops.push(`${pdfStroke(st)} ${pdfN(Number(a['stroke-width'] || 0.2))} w ${pdfN(x)} ${pdfN(y)} ${pdfN(w)} ${pdfN(h)} re S`);
    } else if (tag === 'polyline') {
      const pts = (a.points || '').trim().split(/\s+/).map((p) => p.split(',').map(Number));
      if (pts.length < 2) continue;
      const st = pdfRGB(a.stroke) || [0, 0, 0];
      const join = a['stroke-linejoin'] === 'miter' ? 0 : 1;
      const path = [`${pdfN(pts[0][0])} ${pdfN(pts[0][1])} m`];
      for (let i = 1; i < pts.length; i++) path.push(`${pdfN(pts[i][0])} ${pdfN(pts[i][1])} l`);
      ops.push(`${pdfStroke(st)} ${pdfN(Number(a['stroke-width'] || 0.3))} w ${join} j`, path.join('\n'), 'S');
    } else if (tag === 'line') {
      const st = pdfRGB(a.stroke) || [0, 0, 0];
      ops.push(`${pdfStroke(st)} ${pdfN(Number(a['stroke-width'] || 0.3))} w ${pdfN(+a.x1)} ${pdfN(+a.y1)} m ${pdfN(+a.x2)} ${pdfN(+a.y2)} l S`);
    } else if (tag === 'text') {
      const txt = pdfUnesc(content || '');
      if (!txt.trim()) continue;
      const size = Number(a['font-size'] || 3);
      const font = Number(a['font-weight'] || 400) >= 600 ? 'F2' : 'F1';
      let col = pdfRGB(a.fill) || [0, 0, 0];
      if (a.opacity) col = pdfMix(col, bg, Number(a.opacity));
      let x = Number(a.x), y = Number(a.y);
      if (a['paint-order'] === 'stroke' && font === 'F2') {
        if (!leadRows.has(y)) leadRows.set(y, []);
        leadRows.get(y).push({ x, txt });
      }
      if (a['text-anchor'] === 'end') x -= pdfTextWidth(txt, font, size);
      else if (a['text-anchor'] === 'middle') x -= pdfTextWidth(txt, font, size) / 2;
      const tm = `1 0 0 -1 ${pdfN(x)} ${pdfN(y)} Tm`;
      if (a.stroke && a['paint-order'] === 'stroke') {
        // halo behind the label (same as the SVG's paint-order="stroke")
        ops.push(`BT /${font} ${pdfN(size)} Tf ${tm} 1 Tr ${pdfStroke(pdfRGB(a.stroke))} ${pdfN(Number(a['stroke-width'] || 0.8))} w 1 j ${pdfStr(txt)} Tj ET`);
      }
      ops.push(`BT /${font} ${pdfN(size)} Tf ${tm} 0 Tr ${pdfFill(col)} ${pdfStr(txt)} Tj ET`);
    }
  }
  return { ops: ops.join('\n'), W, H, bg, leadRows };
}

// ----------------------------------------------------------------------------------- review sheet
const PDF_COL = {
  ink: [0.11, 0.11, 0.12], muted: [0.42, 0.42, 0.44], accent: [0.70, 0.15, 0.12], link: [0.10, 0.31, 0.63],
  rule: [0.82, 0.80, 0.78], band: [0.975, 0.965, 0.955], warn: [0.66, 0.16, 0.10], box: [0.55, 0.55, 0.57],
};
const PDF_FLAG_BAD = /high|low|prolong|borderline|short|deviation|extreme|wide|no p/i;

/** Small drawing helper for one page; y is measured from the top of the page, in points. */
class PdfPage {
  constructor(w, h) { this.w = w; this.h = h; this.ops = []; this.links = []; }
  Y(y) { return this.h - y; }
  text(x, y, s, font = 'F1', size = 8, col = PDF_COL.ink) {
    this.ops.push(`BT /${font} ${pdfN(size)} Tf ${pdfFill(col)} ${pdfN(x)} ${pdfN(this.Y(y))} Td ${pdfStr(s)} Tj ET`);
  }
  textRight(xr, y, s, font, size, col) { this.text(xr - pdfTextWidth(s, font, size), y, s, font, size, col); }
  rect(x, y, w, h, fill, stroke, lw = 0.6) {
    const r = `${pdfN(x)} ${pdfN(this.Y(y + h))} ${pdfN(w)} ${pdfN(h)} re`;
    if (fill) this.ops.push(`${pdfFill(fill)} ${r} f`);
    if (stroke) this.ops.push(`${pdfStroke(stroke)} ${pdfN(lw)} w ${r} S`);
  }
  line(x1, y1, x2, y2, col = PDF_COL.rule, lw = 0.6) { this.ops.push(`${pdfStroke(col)} ${pdfN(lw)} w ${pdfN(x1)} ${pdfN(this.Y(y1))} m ${pdfN(x2)} ${pdfN(this.Y(y2))} l S`); }
  link(x, y, w, h, url) { this.links.push({ rect: [x, this.Y(y + h), x + w, this.Y(y)], url }); }
  /** A tick box (one choice of a radio group) drawn on the page and made clickable in a PDF reader. */
  choice(group, value, x, y, s = 9) {
    this.rect(x, y, s, s, [1, 1, 1], PDF_COL.box, 0.7);
    (this.fields ||= []).push({ type: 'radio', group, value, size: s, rect: [x, this.Y(y + s), x + s, this.Y(y)] });
  }
  /** A box the reader can type into (still a plain box on a printout). */
  textField(name, x, y, w, h, { multiline = false, size = 9, box = true } = {}) {
    if (box) this.rect(x, y, w, h, [1, 1, 1], PDF_COL.box, 0.6);
    (this.fields ||= []).push({ type: 'text', name, multiline, size, rect: [x + 1, this.Y(y + h) + 1, x + w - 1, this.Y(y) - 1] });
  }
  /** Wrapped paragraph; returns the y below it. Stops (with an ellipsis) at maxY. */
  para(x, y, w, s, { font = 'F1', size = 8, lead = 1.32, col = PDF_COL.ink, maxY = Infinity } = {}) {
    const lines = pdfWrap(s, font, size, w);
    for (let i = 0; i < lines.length; i++) {
      if (y + size * lead > maxY) break;
      let ln = lines[i];
      if (i < lines.length - 1 && y + 2 * size * lead > maxY) ln = ln.replace(/\s*\S*$/, '') + ' …';
      this.text(x, y + size, ln, font, size, col);
      y += size * lead;
    }
    return y;
  }
  heading(x, y, w, s) {
    this.text(x, y + 8.5, s.toUpperCase(), 'F2', 8, PDF_COL.accent);
    this.line(x, y + 12, x + w, y + 12, PDF_COL.rule, 0.6);
    return y + 18;
  }
}

/**
 * A4 landscape review page, or full-size tracing sheets followed by the report with trueScale.
 * opts: the renderSVG display options (layout, speed, gain, theme, paperStyle, title, …) plus
 *       { notes, category, description, presetId, spec, generatedAt }
 * Returns a Uint8Array.
 */
export function renderPDF(ecg, opts = {}) {
  const { pages, title, report, ecgId, generatedAt } = pdfReviewPages(ecg, opts);
  if (opts.reviewSheet) pages.push(pdfReviewSheet({ title, ecgId, reference:opts.reviewReference }));
  return pdfAssemble(pages, [], {
    Title: `${title} (synthetic ECG for review)`,
    Author: report.appName,
    Subject: `Synthetic ECG: ${title}. ${reportHeadline(ecg)}. ECG ID ${ecgId}`,
    Keywords: ['ECG', 'synthetic', 'clinical review', report.category].filter(Boolean).join(', '),
    Creator: `${report.appName} (synthetic ECG generator)`,
    CreationDate: generatedAt,
  });
}

/**
 * Many ECGs in one PDF, one review page each, with a bookmark per ECG ("Category: name").
 * items: [{ ecg, opts }] (opts as for renderPDF). meta: { title, deflate? } — deflate compresses the
 * page streams (pass zlib.deflateSync in Node). Returns a Uint8Array.
 */
export function renderPDFCollection(items, meta = {}) {
  resolveDisplay(meta);
  const generatedAt = meta.generatedAt || new Date();
  const pages = [], outline = [];
  items.forEach(({ ecg, opts }, i) => {
    const r = pdfReviewPages(ecg, { trueScale: meta.trueScale, ...opts, generatedAt });
    outline.push({ title: `${i + 1}. ${r.report.category ? r.report.category + ': ' : ''}${r.title}`, page: pages.length, y: r.pages[0].h });
    pages.push(...r.pages);
    // meta.reviewSheet: a fillable review sheet after each ECG, for a clinician to tick and comment on
    if (meta.reviewSheet) pages.push(pdfReviewSheet({ title:r.title, ecgId:r.ecgId, reference:opts?.reviewReference, number:i+1 }));
  });
  const title = meta.title || `Synthetic ECGs (${items.length})`;
  return pdfAssemble(pages, outline, {
    Title: title,
    Author: 'ECG Generator',
    Subject: `${items.length} synthetic ECGs for education and clinical review. Not patient data.`,
    Keywords: 'ECG, synthetic, clinical review',
    Creator: 'ECG Generator (synthetic ECG generator)',
    CreationDate: generatedAt,
  }, meta.deflate);
}

// What a clinician is asked to judge on each ECG: [element, what to look at]
const PDF_REVIEW_ITEMS = [
  ['Rate', 'Atrial and ventricular rate fit the rhythm and diagnosis'],
  ['Rhythm', 'Regularity, origin, P-QRS relationship'],
  ['Axis', 'QRS axis (and P / T axes) plausible'],
  ['P wave', 'Shape, duration, amplitude, polarity by lead'],
  ['PR interval', 'Duration and constancy'],
  ['QRS complex', 'Duration, morphology, Q waves, R-wave progression'],
  ['ST segment', 'Elevation / depression, shape, territory'],
  ['T wave', 'Polarity, amplitude, symmetry'],
  ['QT / QTc', 'Duration appropriate for the rate and diagnosis'],
  ['U wave', 'Present or absent as expected'],
  ['Lead consistency', 'Leads agree with each other (limb and chest leads)'],
  ['Noise and baseline', 'Artefact and baseline wander look realistic'],
];
const PDF_REVIEW_COLS = [['Accurate', 'ok']];
const PDF_REVIEW_OVERALL = [
  ['Is the intended diagnosis recognisable?', [['Yes', 'yes'], ['Partly', 'partly'], ['No', 'no']]],
  ['Does the tracing match its title?', [['Yes', 'yes'], ['Partly', 'partly'], ['No', 'no']]],
  ['Are the key ECG features shown?', [['Yes', 'yes'], ['Partly', 'partly'], ['No', 'no']]],
  ['Realism compared with a real ECG (1 = clearly artificial, 5 = like a real recording)', [['1', 'r1'], ['2', 'r2'], ['3', 'r3'], ['4', 'r4'], ['5', 'r5']]],
  ['Suitable for teaching?', [['Yes', 'yes'], ['After changes', 'changes'], ['No', 'no']]],
  ['Level', [['Student', 'student'], ['Resident', 'resident'], ['Specialist', 'specialist']]],
  ['Clinical accuracy (1 = major errors, 5 = accurate)', [['1', 'r1'], ['2', 'r2'], ['3', 'r3'], ['4', 'r4'], ['5', 'r5']], 'accuracy'],
  ['Decision for this example', [['Approve', 'approved'], ['Request changes', 'changes-requested'], ['Reject', 'rejected']], 'decision'],
];

/**
 * A review sheet for a clinician to tick and comment on, for the ECG on the page before it (A4
 * landscape). The tick boxes and text boxes are PDF form fields, so the sheet can be filled in a PDF
 * reader and sent back, or printed and filled in by hand.
 */
function pdfReviewSheet({ title, ecgId, reference, number }) {
  const W = PDF_A4.h, H = PDF_A4.w;
  const P = new PdfPage(W, H);
  P.fieldPrefix = `ecg${number || 1}_`; // form field names must be unique in the whole PDF
  const mx = 8 * PDF_MM, right = W - mx;
  const BOX = 9;

  // ---- header: what is being reviewed, and who reviews it
  P.text(mx, mx + 8, 'CLINICAL REVIEW SHEET', 'F2', 8, PDF_COL.accent);
  P.text(mx, mx + 24, pdfWrap(title, 'F2', 14, 470)[0], 'F2', 14, PDF_COL.ink);
  P.text(mx, mx + 37, pdfWrap(`${ecgId} · ${reference || 'Feedback only: source revision untracked'}`, 'F1', 8, 470)[0], 'F1', 8, PDF_COL.muted);
  const fx = right - 300;
  P.text(fx, mx + 10, 'Reviewer (name, title):', 'F1', 7.5, PDF_COL.muted);
  P.textField('reviewer', fx + 86, mx, 214, 14, { size: 9 });
  P.text(fx, mx + 30, 'Date:', 'F1', 7.5, PDF_COL.muted);
  P.textField('date', fx + 86, mx + 20, 90, 14, { size: 9 });
  P.line(mx, mx + 46, right, mx + 46, PDF_COL.rule, 0.8);

  // ---- left: element by element
  const tx = mx, ty = mx + 56;
  const cEl = tx, cHint = tx + 84, cBox = tx + 236, colW = 44, cNote = cBox + colW * PDF_REVIEW_COLS.length + 6, tRight = tx + 520;
  P.text(tx, ty + 8, 'ECG ELEMENTS', 'F2', 8, PDF_COL.accent);
  P.text(tx + 70, ty + 8, 'Tick when the element is shown correctly for this diagnosis; otherwise say what is wrong in the note.', 'F1', 7, PDF_COL.muted);
  let y = ty + 16;
  P.rect(tx, y, tRight - tx, 16, PDF_COL.band);
  P.text(cEl + 4, y + 10.5, 'Element', 'F2', 7.2, PDF_COL.ink);
  P.text(cHint, y + 10.5, 'What to look at', 'F2', 7.2, PDF_COL.ink);
  PDF_REVIEW_COLS.forEach(([label], i) => {
    const cx = cBox + i * colW + colW / 2;
    P.text(cx - pdfTextWidth(label, 'F2', 6.8) / 2, y + 10.5, label, 'F2', 6.8, PDF_COL.ink);
  });
  P.text(cNote + 2, y + 10.5, 'Note', 'F2', 7.2, PDF_COL.ink);
  y += 16;
  const rowH = 22;
  PDF_REVIEW_ITEMS.forEach(([el, hint], r) => {
    if (r % 2) P.rect(tx, y, tRight - tx, rowH, [0.988, 0.984, 0.978]);
    const key = el.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_$/, '');
    P.text(cEl + 4, y + 13, el, 'F2', 8, PDF_COL.ink);
    const hl = pdfWrap(hint, 'F1', 6.8, cBox - cHint - 6);
    hl.slice(0, 2).forEach((ln, i) => P.text(cHint, y + (hl.length > 1 ? 9 : 13) + i * 8, ln, 'F1', 6.8, PDF_COL.muted));
    PDF_REVIEW_COLS.forEach(([, val], i) => P.choice(key, val, cBox + i * colW + (colW - BOX) / 2, y + (rowH - BOX) / 2, BOX));
    P.textField(`${key}_note`, cNote, y + 2.5, tRight - cNote, rowH - 5, { multiline: true, size: 7.5 });
    P.line(tx, y + rowH, tRight, y + rowH, PDF_COL.rule, 0.4);
    y += rowH;
  });
  const leftBottom = y;

  // ---- right: overall judgement
  const ox = tRight + 20, ow = right - ox;
  let oy = ty;
  P.text(ox, oy + 8, 'OVERALL', 'F2', 8, PDF_COL.accent);
  oy += 16;
  PDF_REVIEW_OVERALL.forEach(([q, opts, group], qi) => {
    pdfWrap(q, 'F2', 7.6, ow).forEach((ln) => { P.text(ox, oy + 8, ln, 'F2', 7.6, PDF_COL.ink); oy += 11; });
    let x = ox;
    for (const [label, val] of opts) {
      P.choice(group || `overall_${qi + 1}`, val, x, oy + 4, BOX);
      P.text(x + BOX + 4, oy + 11.2, label, 'F1', 7.4, PDF_COL.ink);
      x += BOX + 4 + pdfTextWidth(label, 'F1', 7.4) + 18;
    }
    oy += 31;
  });

  // ---- comments: the rest of the page
  const cy = Math.max(leftBottom, oy) + 12;
  P.text(mx, cy + 8, 'REVIEWER FEEDBACK', 'F2', 8, PDF_COL.accent);
  P.text(mx + 102, cy + 8, 'Describe any missing findings and changes needed for teaching.', 'F1', 7, PDF_COL.muted);
  P.text(ox, cy + 8, 'KNOWN MODELLING LIMITATIONS', 'F2', 8, PDF_COL.accent);
  const by = cy + 14, bh = H - mx - 14 - by;
  for (const [name,x,width] of [['comments',mx,tRight-mx],['limitations',ox,ow]]) {
    P.rect(x, by, width, bh, [1, 1, 1], PDF_COL.box, 0.6);
    for (let ly = by + 18; ly < by + bh - 4; ly += 18) P.line(x + 6, ly, x + width - 6, ly, [0.9, 0.89, 0.87], 0.4);
    P.textField(name, x, by, width, bh, { multiline: true, size: 10, box: false });
  }

  P.text(mx, H - mx - 2, 'Not patient data. Fill this sheet in a PDF reader (Adobe Acrobat, Edge, Chrome, Preview) and save, or print it and write by hand.', 'F1', 6.6, PDF_COL.muted);
  return P;
}

// Each sheet clips the same vector drawing, with 10 mm of overlap for alignment.
// Reuse one PDF form XObject per tracing so the file grows linearly with signal length.
function pdfTracingSheets(drawing, title, rec, ecgId) {
  const pages = [];
  const width = 280, height = 180, overlap = 10;
  const cols = Math.max(1, Math.ceil((drawing.W - overlap) / (width - overlap)));
  // Put vertical joins between rows whenever possible. Labels sit 4.2 mm
  // below the row top in renderSVG. Keep half the overlap on either side.
  const starts = [0];
  const boundaries = [...drawing.leadRows.keys()].map((y) => y - 4.2 - overlap / 2);
  let next = 0;
  while (starts.at(-1) + height < drawing.H) {
    const end = starts.at(-1) + height - overlap;
    while (next < boundaries.length && boundaries[next] <= end) next++;
    const boundary = boundaries[next - 1];
    starts.push(boundary > starts.at(-1) + height / 2 ? boundary : end);
  }
  const rows = starts.length;
  const mm = PDF_MM.toFixed(8);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const p = new PdfPage(PDF_A4.h, PDF_A4.w);
      const x = col * (width - overlap), y = starts[row];
      const h = row + 1 < rows ? starts[row + 1] - y + overlap : height;
      const left = (p.w - width * PDF_MM) / 2, bottom = (p.h - height * PDF_MM) / 2;
      p.text(left, 27, title, 'F2', 11);
      p.textRight(p.w - left, 27, `${rec} · Row ${row + 1}/${rows}, column ${col + 1}/${cols}`, 'F1', 9);
      p.drawing = drawing;
      p.ops.push(`q ${pdfN(left)} ${pdfN(p.h - bottom - h * PDF_MM)} ${pdfN(width * PDF_MM)} ${pdfN(h * PDF_MM)} re W n`,
        `${mm} 0 0 -${mm} ${pdfN(left - x * PDF_MM)} ${pdfN(p.h - bottom + y * PDF_MM)} cm /Tracing Do Q`);
      if (col) {
        for (const [labelY, cells] of drawing.leadRows) {
          if (labelY < y + 3 || labelY >= y + h - overlap / 2) continue;
          const current = cells.filter((c) => c.x < x).at(-1);
          if (current) p.textRight(left - 2, bottom + (labelY - y) * PDF_MM, current.txt, 'F2', 7);
        }
      }
      p.text(left, p.h - 24, 'True scale: print at 100% (Actual size). Check a large square measures 5 mm.' +
        (cols * rows > 1 ? ' Adjacent sheets overlap by 10 mm.' : ''), 'F2', 8);
      p.textRight(p.w - left, p.h - 24, `Synthetic ECG · ${ecgId}`, 'F1', 8);
      pages.push(p);
    }
  }
  return pages;
}

function pdfReviewPages(ecg, opts = {}) {
  opts = resolveDisplay(opts);
  const generatedAt = opts.generatedAt || new Date();
  const title = opts.title || 'Synthetic ECG';
  const report = buildReport(ecg, {
    title, category: opts.category, description: opts.description, notes: opts.notes, presetId: opts.presetId,
    display: opts, spec: opts.spec || ecg.spec, generatedAt, presetVersion:opts.presetVersion,
  });
  const W = PDF_A4.h, H = PDF_A4.w; // landscape
  const P = new PdfPage(W, H);
  const mx = 8 * PDF_MM;
  const version = opts.presetId && opts.presetVersion ? ` v${opts.presetVersion}` : '';
  const ecgId = `${opts.presetId || 'custom'}${version} · seed ${ecg.seed}`;

  const rec = `${opts.speed} mm/s · ${opts.gain} mm/mV · ${opts.filterLabel || filterCaption(ecg.spec?.recording)}`;

  // ---- band columns (measured first: the About column grows with its content, the ECG takes the rest)
  const gap = 16, pad = 12;
  const inner = W - 2 * mx - 2 * pad - gap;
  const cw = [inner * 0.27, inner * 0.73];
  const cx = [mx + pad, mx + pad + cw[0] + gap];
  const summary = (opts.notes && opts.notes.summary) || opts.description || '';
  const src = opts.notes && opts.notes.source;
  const findings = describeTracing(ecg);
  const features = (opts.notes && opts.notes.features) || [];
  const AB = { size: 7.9, lead: 1.3, fsize: 7.5, flead: 1.28 };
  const KF_IND = 8, KF_GAP = 12; // bullet indent; gap between the two feature columns
  const kfW = (cw[1] - KF_GAP) / 2; // features sit two per row, like a table, to save height
  const kfRows = []; // [[lines of left item], [lines of right item]]
  for (let i = 0; i < features.length; i += 2) kfRows.push(features.slice(i, i + 2).map((f) => pdfWrap(f, 'F1', AB.fsize, kfW - KF_IND)));
  // "In this tracing" takes the left half and the source the right half (full width when there is no source)
  const trW = src ? kfW : cw[1];
  const srcLayout = src && (() => {
    const title = pdfWrap(src.title, 'F1', 7.8, kfW);
    const url = pdfWrap(src.url, 'F1', 6.8, kfW);
    return { title, url, h: 11 + title.length * 10 + url.length * 8.7 + (src.license ? 8.7 : 0) };
  })();
  const aboutH = (() => {
    let h = 18; // heading
    if (summary) h += pdfWrap(summary, 'F1', AB.size, cw[1]).length * AB.size * AB.lead + 5;
    if (features.length) {
      h += 11;
      for (const r of kfRows) h += Math.max(...r.map((l) => l.length)) * AB.fsize * AB.flead + 1.5;
      h += 4;
    }
    let tr = 11; // "In this tracing" label
    for (const sg of findings) {
      if (sg.label) tr += AB.fsize * AB.flead + 1;
      for (const g of sg.groups) tr += pdfWrapHang(g.name + ':', g.items.join('; ') + '.', AB.fsize, trW).length * AB.fsize * AB.flead + 1.5;
    }
    return h + Math.max(tr, srcLayout ? srcLayout.h : 0); // tracing and source sit side by side
  })();
  const bandH = Math.min(H * 0.46, Math.max(118, aboutH + 16));

  // ---- the ECG, with its title written on the paper like an ECG machine's header
  const svg = renderSVG(ecg, {
    ...opts, notes: false, footer: false, header: opts.trueScale ? false : 'compact', margin: 1,
    subtitle: undefined, // just the title on the paper; the "synthetic" note is in the footer
    info: rec,
  });
  const conv = pdfFromSvg(svg);
  const pages = [];
  let by;
  if (opts.trueScale) {
    pages.push(...pdfTracingSheets(conv, title, rec, ecgId));
    P.text(mx, mx + 12, title, 'F2', 12);
    P.textRight(W - mx, mx + 12, `Synthetic ECG · ${ecgId} · ${rec}`, 'F1', 9);
    by = mx + 24;
  } else {
    const ecgBottom = H - mx - bandH - 6;
    const k = Math.min((W - 2 * mx) / conv.W, (ecgBottom - mx) / conv.H, PDF_MM);
    const ex = (W - conv.W * k) / 2;
    P.ops.push(`q ${pdfN(k)} 0 0 ${pdfN(-k)} ${pdfN(ex)} ${pdfN(H - mx)} cm`, conv.ops, 'Q');
    by = mx + conv.H * k + 6;
    P.text(mx, H - 13, k < PDF_MM
      ? `Fit to page: ${(100 * k / PDF_MM).toFixed(1)}% of true size. Use the grid for measurements.`
      : 'True scale at 100% print size. Check a large square measures 5 mm.', 'F1', 8);
  }
  pages.push(P);

  // ---- data band: three columns
  const bh = bandH; // sized to its content, not stretched to the page bottom
  P.rect(mx, by, W - 2 * mx, bh, PDF_COL.band);
  const top = by + 8, maxY = by + bh - 7;

  // 1. Measurements
  {
    let y = P.heading(cx[0], top, cw[0], 'Measurements');
    const m = ecg.measurements || {};
    const rows = report.sections.find((x) => x.heading === 'Measurements').blocks[0].rows; // [label, value, range, flag]
    const flag = (label) => { const r = rows.find((x) => x[0].startsWith(label)); return r && PDF_FLAG_BAD.test(r[3]) ? r[3] : ''; };
    const f = (v, u = '') => (v === null || v === undefined ? '—' : `${v}${u}`);
    const items = [
      ['Ventricular rate', f(m.ventricularRate, ' bpm'), flag('Ventricular rate')],
      ['Atrial rate', f(m.atrialRate, ' bpm'), flag('Atrial rate')],
      ['PR interval', f(m.pr, ' ms'), flag('PR interval')],
      ['QRS duration', f(m.qrs, ' ms'), flag('QRS duration')],
      ['QT / QTc', `${f(m.qt)} / ${f(m.qtc, ' ms')}`, flag('QTc')],
      ['Axis P / QRS / T', `${f(m.pAxis, '°')} / ${f(m.qrsAxis, '°')} / ${f(m.tAxis, '°')}`, flag('QRS axis') || flag('T axis')],
    ];
    const vx = cx[0] + cw[0] * 0.47;
    for (const [label, val, fl] of items) {
      P.text(cx[0], y + 8, label, 'F1', 8, PDF_COL.muted);
      P.text(vx, y + 8, val, 'F2', 8.5, PDF_COL.ink);
      if (fl) {
        const fits = vx + pdfTextWidth(val, 'F2', 8.5) + 6 + pdfTextWidth(fl, 'F2', 7) <= cx[0] + cw[0];
        if (!fits) y += 9;
        P.textRight(cx[0] + cw[0], y + 8, fl, 'F2', 7, PDF_COL.warn);
      }
      y += 11.5;
    }
    const counts = Object.entries((ecg.measurements || {}).beatCounts || {});
    if (counts.length > 1) {
      const names = { conducted: 'conducted', ventricular: 'ventricular ectopic', escape: 'escape', paced: 'paced', fusion: 'fusion' };
      P.para(cx[0], y + 3, cw[0], 'Beats: ' + counts.map(([kk, v]) => `${v} ${names[kk] || kk}`).join(', '), { size: 7.5, col: PDF_COL.muted, maxY });
    }
  }

  // 2. About this ECG: summary, what the tracing contains (from the generator's model), source
  {
    let y = P.heading(cx[1], top, cw[1], 'About this ECG');
    const reserve = 0;
    if (summary) y = P.para(cx[1], y, cw[1], summary, { size: AB.size, lead: AB.lead, maxY: maxY - reserve }) + 5;
    if (features.length) {
      P.text(cx[1], y + 7, 'Key ECG features:', 'F2', 7.5, PDF_COL.muted);
      y += 11;
      for (const r of kfRows) {
        const rowH = Math.max(...r.map((l) => l.length)) * AB.fsize * AB.flead;
        if (y + rowH > maxY - reserve) break;
        r.forEach((lines, col) => {
          const x = cx[1] + col * (kfW + KF_GAP);
          P.text(x + 1.5, y + AB.fsize, '\u2022', 'F1', AB.fsize, PDF_COL.ink);
          lines.forEach((ln, i) => P.text(x + KF_IND, y + AB.fsize + i * AB.fsize * AB.flead, ln, 'F1', AB.fsize, PDF_COL.ink));
        });
        y += rowH + 1.5;
      }
      y += 4;
    }
    if (src) { // right half, level with "In this tracing"
      const sx = cx[1] + (findings.length ? kfW + KF_GAP : 0);
      let sy = y;
      P.text(sx, sy + 7, 'Further reading:', 'F2', 7.5, PDF_COL.muted);
      sy += 11;
      for (const ln of srcLayout.title) {
        if (sy + 10 > maxY) break;
        const lw = pdfTextWidth(ln, 'F1', 7.8);
        P.text(sx, sy + 7.8, ln, 'F1', 7.8, PDF_COL.link);
        P.line(sx, sy + 9.4, sx + lw, sy + 9.4, PDF_COL.link, 0.4);
        P.link(sx, sy - 1, lw, 11, src.url);
        sy += 10;
      }
      for (const ln of [...srcLayout.url, ...(src.license ? [`Licence: ${src.license}`] : [])]) {
        if (sy + 8.7 > maxY) break;
        P.text(sx, sy + 7, ln, 'F1', 6.8, PDF_COL.muted);
        if (!ln.startsWith('Licence')) P.link(sx, sy, pdfTextWidth(ln, 'F1', 6.8), 9, src.url);
        sy += 8.7;
      }
    }
    if (findings.length) {
      P.text(cx[1], y + 7, 'In this tracing:', 'F2', 7.5, PDF_COL.muted);
      y += 11;
      for (const sg of findings) {
        if (sg.label) { P.text(cx[1], y + AB.fsize, sg.label, 'F2', AB.fsize, PDF_COL.accent); y += AB.fsize * AB.flead + 1; }
        for (const g of sg.groups) {
          const lines = pdfWrapHang(g.name + ':', g.items.join('; ') + '.', AB.fsize, trW);
          lines.forEach((ln, i) => {
            if (y + AB.fsize * AB.flead > maxY - reserve) return;
            if (i === 0) {
              P.text(cx[1], y + AB.fsize, g.name + ':', 'F2', AB.fsize, PDF_COL.ink);
              P.text(cx[1] + pdfTextWidth(g.name + ': ', 'F2', AB.fsize), y + AB.fsize, ln, 'F1', AB.fsize, PDF_COL.ink);
            } else P.text(cx[1] + 8, y + AB.fsize, ln, 'F1', AB.fsize, PDF_COL.ink);
            y += AB.fsize * AB.flead;
          });
          y += 1.5;
        }
      }
    }
  }


  return { pages, title, report, ecgId, generatedAt };
}

function pdfDate(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `(D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z)`;
}

/** Write the PDF objects. pages: [{ w, h, ops: [string], links: [{ rect, url }] }]. */
function pdfAssemble(pages, outline, info, deflate) {
  const objs = []; // index = object number - 1
  const add = (s) => { objs.push(s); return objs.length; };
  const reserve = () => { objs.push(null); return objs.length; };
  const catalog = reserve(), pagesId = reserve(), outlinesId = outline.length ? reserve() : 0;
  const fonts = {
    F1: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    F2: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
    F3: add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>'),
    F4: add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>'),
  };
  const fontRes = `/Font << ${Object.entries(fonts).map(([n, id]) => `/${n} ${id} 0 R`).join(' ')} >>`;
  const pageIds = [];
  // Form fields (review sheet): one appearance pair for every tick box, shared by all of them
  const formFields = [];
  let tickOn = 0, tickOff = 0;
  const tickAP = (s) => {
    if (!tickOn) {
      const on = `0.1 0.1 0.12 RG ${pdfN(s * 0.15)} w 1 J 1 j ${pdfN(s * 0.2)} ${pdfN(s * 0.5)} m ${pdfN(s * 0.42)} ${pdfN(s * 0.22)} l ${pdfN(s * 0.82)} ${pdfN(s * 0.8)} l S`;
      tickOn = add(`<< /Type /XObject /Subtype /Form /BBox [0 0 ${pdfN(s)} ${pdfN(s)}] /Length ${on.length} >>\nstream\n${on}\nendstream`);
      tickOff = add(`<< /Type /XObject /Subtype /Form /BBox [0 0 ${pdfN(s)} ${pdfN(s)}] /Length 0 >>\nstream\n\nendstream`);
    }
  };
  pages.forEach((p, pi) => {
    p.fieldAnnots = [];
    if (!p.fields) return;
    const pre = p.fieldPrefix || `page${pi + 1}_`;
    const groups = new Map();
    for (const fd of p.fields) {
      const rect = `/Rect [${fd.rect.map(pdfN).join(' ')}]`;
      if (fd.type === 'radio') {
        tickAP(fd.size);
        if (!groups.has(fd.group)) { const id = reserve(); groups.set(fd.group, { id, kids: [] }); formFields.push(id); }
        const g = groups.get(fd.group);
        const kid = add(`<< /Type /Annot /Subtype /Widget ${rect} /F 4 /Parent ${g.id} 0 R /AS /Off /AP << /N << /${fd.value} ${tickOn} 0 R /Off ${tickOff} 0 R >> >> >>`);
        g.kids.push(kid);
        p.fieldAnnots.push(kid);
      } else {
        const id = add(`<< /Type /Annot /Subtype /Widget ${rect} /F 4 /FT /Tx /T ${pdfStr(pre + fd.name)} /Ff ${fd.multiline ? 4096 : 0} /DA (/Helv ${pdfN(fd.size)} Tf 0 g) /V () >>`);
        formFields.push(id);
        p.fieldAnnots.push(id);
      }
    }
    // a group of several boxes is a radio group (one choice; clicking the ticked box again does not clear it,
    // Ff 49152); a group of one box is a plain check box that ticks and unticks (Ff 0)
    for (const [name, g] of groups) objs[g.id - 1] = `<< /FT /Btn /Ff ${g.kids.length > 1 ? 49152 : 0} /T ${pdfStr(pre + name)} /V /Off /Kids [${g.kids.map((k) => `${k} 0 R`).join(' ')}] >>`;
  });
  const stream = (content, attrs = '') => {
    if (deflate) {
      // optional Flate compression (deflate: bytes -> zlib bytes, e.g. Node's zlib.deflateSync)
      const raw = new Uint8Array(content.length);
      for (let i = 0; i < content.length; i++) raw[i] = content.charCodeAt(i) & 0xff;
      const z = deflate(raw);
      let bin = '';
      for (let i = 0; i < z.length; i += 0x8000) bin += String.fromCharCode.apply(null, z.subarray(i, i + 0x8000));
      return add(`<< ${attrs}/Length ${bin.length} /Filter /FlateDecode >>\nstream\n${bin}\nendstream`);
    }
    return add(`<< ${attrs}/Length ${content.length} >>\nstream\n${content}\nendstream`);
  };
  const drawings = new Map();
  for (const p of pages) {
    const cId = stream(p.ops.join('\n'));
    let resources = fontRes;
    if (p.drawing) {
      const d = p.drawing;
      if (!drawings.has(d)) drawings.set(d, stream(d.ops,
        `/Type /XObject /Subtype /Form /BBox [0 0 ${pdfN(d.W)} ${pdfN(d.H)}] /Resources << ${fontRes} >> `));
      resources += ` /XObject << /Tracing ${drawings.get(d)} 0 R >>`;
    }
    const annots = [...p.fieldAnnots, ...p.links.map((l) => add(`<< /Type /Annot /Subtype /Link /Rect [${l.rect.map(pdfN).join(' ')}] /Border [0 0 0] /A << /S /URI /URI ${pdfStr(l.url)} >> >>`))];
    pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pdfN(p.w)} ${pdfN(p.h)}] /Resources << ${resources} >> /Contents ${cId} 0 R${annots.length ? ` /Annots [${annots.map((a) => `${a} 0 R`).join(' ')}]` : ''} >>`));
  }
  objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  if (outlinesId) {
    const first = objs.length + 1;
    outline.forEach((o, i) => {
      const id = first + i;
      objs.push(`<< /Title ${pdfUtf16(o.title)} /Parent ${outlinesId} 0 R${i > 0 ? ` /Prev ${id - 1} 0 R` : ''}${i < outline.length - 1 ? ` /Next ${id + 1} 0 R` : ''} /Dest [${pageIds[o.page]} 0 R /XYZ null ${pdfN(o.y)} null] >>`);
    });
    objs[outlinesId - 1] = `<< /Type /Outlines /First ${first} 0 R /Last ${first + outline.length - 1} 0 R /Count ${outline.length} >>`;
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R${outlinesId ? ` /Outlines ${outlinesId} 0 R /PageMode /UseOutlines` : ''} /ViewerPreferences << /DisplayDocTitle true >>${formFields.length ? ` /AcroForm << /Fields [${formFields.map((id) => `${id} 0 R`).join(' ')}] /NeedAppearances true /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv ${fonts.F1} 0 R >> >> >>` : ''} >>`;
  const infoId = add(`<< ${Object.entries(info).map(([k, v]) => `/${k} ${v instanceof Date ? pdfDate(v) : pdfUtf16(String(v))}`).join(' ')} /Producer ${pdfUtf16('ECG Generator PDF writer')} >>`);

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
