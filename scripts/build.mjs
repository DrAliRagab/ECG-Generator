// Bundle the UI + library into ONE self-contained HTML file (dist/ecg-generator.html)
// that works straight from disk (file://), offline, with no server.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const order = [
  'src/engine/math.js', 'src/engine/leads.js', 'src/engine/morphology.js', 'src/engine/phys-profile.js', 'src/engine/phys-recording.js', 'src/engine/rhythm.js',
  'src/validation/parameters.js', 'src/validation/spec.js', 'src/engine/synth.js',
  'src/engine/artifacts.js', 'src/measurements/axis.js', 'src/measurements/intervals.js',
  'src/measurements/landmarks.js', 'src/measurements/amplitudes.js', 'src/engine/generator.js',
  'src/runtime/simulation.js', 'web/worker.js',
  'src/validation/display.js', 'src/render/svg.js', 'src/export/json.js', 'src/measurements/criteria.js', 'src/export/report.js',
  'src/render/pdf.js', 'src/export/html.js', 'src/litfl.js', 'src/presets.js', 'src/index.js',
  'src/render/annotations.js', 'web/tools.js',
  'src/education/quiz.js', 'src/education/scoring.js', 'web/quiz.js',
  'src/render/monitor.js', 'src/export/csv.js', 'web/monitor.js',
  'src/education/scenarios.js', 'web/timeline.js',
  'src/education/explanations.js', 'web/explain.js',
  'src/education/compare.js', 'web/compare.js',
  'src/measurements/phys-vector.js', 'web/vector.js',
  'src/validation/consistency.js', 'web/physiology.js',
  'src/ui/settings.js', 'web/settings.js',
  'src/ui/library.js', 'web/library.js',
  'src/ui/history.js', 'web/history.js',
  'web/workspace.js', 'src/runtime/recording.js',
  'web/app.js',
];

function strip(code) {
  return code
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];[ \t]*$/gm, '')
    .replace(/^export\s*\{[^}]*\}\s*from\s*['"][^'"]+['"];[ \t]*$/gm, '')
    .replace(/^export\s*\{[^}]*\};[ \t]*$/gm, '')
    .replace(/^export\s+(const|let|function|class)\s/gm, '$1 ');
}

const js = order.map((f) => {
  const source = strip(fs.readFileSync(path.join(root, f), 'utf8'));
  return `// ---- ${f}\n` + source + (f === 'web/worker.js' ? '\nif (typeof document === "undefined") return;' : '');
}).join('\n');
// All modules share one scope in the bundle: a top-level name declared in two modules is a SyntaxError
// that would leave the standalone page blank. Parse the bundle here so the build fails instead.
try { new Function(js); } catch (err) { console.error('Bundle does not parse: ' + err.message); process.exit(1); }
let html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
html = html.replace('<script type="module" src="./app.js"></script>', () => `<script>\n(() => {\n${js}\n})();\n</script>`);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/ecg-generator.html'), html);
console.log(`dist/ecg-generator.html (${(html.length / 1024).toFixed(0)} KB)`);
