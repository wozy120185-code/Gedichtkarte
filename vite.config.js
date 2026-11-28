import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const projectDir = path.dirname(fileURLToPath(import.meta.url));

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

// Basis-Pfad für GitHub Pages (https://wozy120185-code.github.io/Gedichtkarte/)
const BASE = '/Gedichtkarte/';

// Schreibt in dist/sw.js die Cache-Version (Hash aller Build-Dateien) und die Liste der Dateien.
// Die Pfade sind relativ zum Scope des Service Workers; er löst sie zur Laufzeit auf.
function offlineServiceWorker() {
  return {
    name: 'gedichtkarte-offline-sw',
    apply: 'build',
    closeBundle() {
      const dist = path.join(projectDir, 'dist');
      const swPath = path.join(dist, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const files = listFiles(dist).filter((f) => f !== 'sw.js');
      const hash = crypto.createHash('sha256');
      for (const f of files) {
        hash.update(f);
        hash.update(fs.readFileSync(path.join(dist, f)));
      }
      // Auch die Logik des Service Workers (vor dem Einsetzen der Platzhalter) gehört zur Version
      hash.update(fs.readFileSync(swPath));
      const version = `gedichtkarte-${hash.digest('hex').slice(0, 12)}`;
      const precache = ['', ...files];
      const source = fs
        .readFileSync(swPath, 'utf8')
        .replace("const CACHE_VERSION = 'gedichtkarte-dev';", `const CACHE_VERSION = '${version}';`)
        .replace('const PRECACHE_URLS = [];', `const PRECACHE_URLS = ${JSON.stringify(precache)};`);
      fs.writeFileSync(swPath, source, 'utf8');
      console.log(`Service Worker: ${version}, ${precache.length} Dateien im Cache`);
    },
  };
}

// Versionsnummer aus package.json, wird unten rechts in der App angezeigt
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8')).version;

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [react(), tailwindcss(), offlineServiceWorker()],
});
