import { correctQT } from '../engine/morphology.js';

export function paperCell(cells, { x, y }) {
  return cells.find(c => x >= c.x && x <= c.right && y >= c.top && y < c.bottom);
}

export function calipers(cell, a, b, rr, formula) {
  const width = Math.abs(b.x - a.x);
  const height = Math.abs(b.y - a.y);
  const ms = 1000 * width / cell.speed;
  return { width, height, ms, mv: height / cell.gain, bpm: ms ? 60000 / ms : null,
    qtc: ms && rr >= 250 && rr <= 2500 ? correctQT(ms, rr / 1000, formula) : null };
}

export function marchingTicks(cell, a, b) {
  const step = Math.abs(b - a);
  if (step < 0.5) return [];
  const ticks = [];
  for (let x = a - Math.floor((a - cell.x) / step) * step; x <= cell.right; x += step) ticks.push(x);
  return ticks;
}
