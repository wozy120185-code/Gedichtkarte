// Kopiert Worker, WASM-Kerne und Lizenzen von Tesseract.js aus node_modules nach public/tesseract.
// Läuft automatisch vor `npm run dev` und `npm run build` (predev/prebuild), damit die Dateien
// immer genau zur installierten Version passen. Das deutsche Sprachpaket (lang/deu.traineddata,
// tessdata_fast) stammt nicht aus npm und liegt deshalb fest im Projekt.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'public', 'tesseract');
const tessDir = path.join(root, 'node_modules', 'tesseract.js');
const nestedCore = path.join(tessDir, 'node_modules', 'tesseract.js-core');
const coreDir = fs.existsSync(nestedCore) ? nestedCore : path.join(root, 'node_modules', 'tesseract.js-core');

function fail(message) {
  console.error(`Tesseract-Dateien: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(tessDir) || !fs.existsSync(coreDir)) {
  fail('tesseract.js ist nicht installiert. Bitte zuerst `npm install` ausführen.');
}

const files = [
  [path.join(tessDir, 'dist', 'worker.min.js'), 'worker.min.js'],
  [path.join(coreDir, 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [path.join(coreDir, 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [path.join(coreDir, 'tesseract-core-relaxedsimd-lstm.wasm.js'), 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  [path.join(tessDir, 'LICENSE.md'), 'LICENSE-tesseract.md'],
  [path.join(coreDir, 'LICENSE'), 'LICENSE-tesseract-core.txt']
];

fs.mkdirSync(target, { recursive: true });
for (const [from, name] of files) {
  if (!fs.existsSync(from)) fail(`Datei fehlt in node_modules: ${path.relative(root, from)}`);
  fs.copyFileSync(from, path.join(target, name));
}

if (!fs.existsSync(path.join(target, 'lang', 'deu.traineddata'))) {
  fail('Sprachpaket public/tesseract/lang/deu.traineddata fehlt (tessdata_fast, Deutsch).');
}

const tessVersion = JSON.parse(fs.readFileSync(path.join(tessDir, 'package.json'), 'utf8')).version;
const coreVersion = JSON.parse(fs.readFileSync(path.join(coreDir, 'package.json'), 'utf8')).version;
console.log(`Tesseract-Dateien kopiert (tesseract.js ${tessVersion}, Kern ${coreVersion}).`);
