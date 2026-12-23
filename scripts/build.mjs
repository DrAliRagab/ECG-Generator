// Bundle the UI + library into ONE self-contained HTML file (dist/ecg-generator.html)
// that works straight from disk (file://), offline, with no server.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const order = [
  'src/math.js', 'src/leads.js', 'src/morphology.js', 'src/phys-profile.js', 'src/phys-recording.js', 'src/rhythm.js', 'src/validate.js', 'src/synth.js',
  'src/continuous.js', 'src/generator.js', 'src/render-svg.js', 'src/report.js', 'src/findings.js', 'src/render-pdf.js', 'src/report-html.js', 'src/litfl.js', 'src/presets.js', 'src/index.js',
  'src/training-measure.js', 'web/tools.js',
  'src/training-quiz.js', 'web/quiz.js',
  'src/training-monitor.js', 'web/monitor.js',
  'src/training-timeline.js', 'web/timeline.js',
  'src/training-explain.js', 'web/explain.js',
  'src/training-compare.js', 'web/compare.js',
  'src/phys-vector.js', 'web/vector.js',
  'src/ui-warnings.js', 'web/physiology.js',
  'src/ui-settings.js', 'web/settings.js',
  'src/ui-library.js', 'web/library.js',
  'src/ui-history.js', 'web/history.js',
  'web/workspace.js',
  'web/app.js',
];

function strip(code) {
  return code
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];[ \t]*$/gm, '')
    .replace(/^export\s*\{[^}]*\}\s*from\s*['"][^'"]+['"];[ \t]*$/gm, '')
    .replace(/^export\s*\{[^}]*\};[ \t]*$/gm, '')
    .replace(/^export\s+(const|let|function|class)\s/gm, '$1 ');
}

const js = order.map((f) => `// ---- ${f}\n` + strip(fs.readFileSync(path.join(root, f), 'utf8'))).join('\n');
// All modules share one scope in the bundle: a top-level name declared in two modules is a SyntaxError
// that would leave the standalone page blank. Parse the bundle here so the build fails instead.
try { new Function(js); } catch (err) { console.error('Bundle does not parse: ' + err.message); process.exit(1); }
let html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
html = html.replace('<script type="module" src="./app.js"></script>', () => `<script>\n(() => {\n${js}\n})();\n</script>`);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/ecg-generator.html'), html);
console.log(`dist/ecg-generator.html (${(html.length / 1024).toFixed(0)} KB)`);
