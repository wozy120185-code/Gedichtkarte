// Gedichttext in Strophen und Zeilen gliedern – ohne React und DOM, damit es mit `node --test` prüfbar ist.

export const SYMBOL_CATEGORIES = [
  {
    name: 'Natur & Wetter',
    symbols: ['🌳', '🍂', '🍁', '☀️', '🌧️', '❄️', '🌈', '🌸', '🌻', '🌙', '⭐', '💨', '🌊', '🍄', '🍎']
  },
  {
    name: 'Tiere',
    symbols: ['🦔', '🐿️', '🐦', '🦉', '🦊', '🐻', '🐰', '🦋', '🐝', '🐞', '🐸', '🐶', '🐱', '🐴', '🦆']
  },
  {
    name: 'Alltag & Dinge',
    symbols: ['🏠', '🪜', '🎨', '🖌️', '🎒', '📚', '🕯️', '🎈', '🎁', '👑', '🚂', '🚲', '🧣', '🧤', '🥾']
  },
  {
    name: 'Menschen & Gefühle',
    symbols: ['🧒', '👧', '😊', '😴', '🥳', '❤️', '👏', '👀', '👂', '🎶', '✨', '💡', '🤝', '🏃', '🧚']
  }
];
export const DEFAULT_SYMBOLS = SYMBOL_CATEGORIES[0].symbols;

export const makeId = (prefix) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const normalizeText = (t) =>
  (t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Zwei Zeilen lauten gleich (Groß-/Kleinschreibung und Satzzeichen egal), z. B. bei einem Refrain
export const sameLineText = (a, b) => Boolean(a && b) && normalizeText(a.text) === normalizeText(b.text);

function bigrams(s) {
  const t = ` ${s} `;
  const map = new Map();
  for (let i = 0; i < t.length - 1; i++) {
    const b = t.slice(i, i + 2);
    map.set(b, (map.get(b) || 0) + 1);
  }
  return map;
}

export function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  let total = 0;
  A.forEach((count, key) => {
    total += count;
    inter += Math.min(count, B.get(key) || 0);
  });
  B.forEach((count) => {
    total += count;
  });
  return (2 * inter) / total;
}

/*
 * Gliedert den Text (Leerzeile = neue Strophe) und ordnet bestehende Zeilen wieder zu,
 * damit Symbol und Aufnahme einer Zeile beim Bearbeiten erhalten bleiben.
 * existingLines: die Zeilen vor der Änderung (in Reihenfolge).
 * rememberedLines: früher gesehene Zeilen mit Aufnahme, die gerade nicht im Text stehen
 * (z. B. weil eine Zeile beim Tippen kurz ganz geleert wurde). Sie werden nur über den Text
 * wiedererkannt, nie über die Position.
 */
export function parsePoemText(rawText, existingLines = [], defaultSymbols = [], rememberedLines = []) {
  const stanzaTexts = String(rawText || '')
    .trim()
    .split(/\n\s*\n/)
    .map((block) => block.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length > 0);

  const flat = stanzaTexts.flat();
  const currentIds = new Set(existingLines.map((l) => l.id));
  const candidates = [
    ...existingLines,
    ...rememberedLines.filter((l) => l && l.audioKey && !currentIds.has(l.id))
  ];
  const used = new Set();
  const matchIdx = flat.map(() => -1);
  const keysOf = (l) => [normalizeText(l.text), normalizeText(l.anchorText || l.text)];

  // 1. Exakter Text-Treffer (aktueller Text oder Text zum Zeitpunkt der Aufnahme)
  flat.forEach((text, i) => {
    const n = normalizeText(text);
    const found = candidates.findIndex((l, j) => !used.has(j) && keysOf(l).includes(n));
    if (found !== -1) {
      matchIdx[i] = found;
      used.add(found);
    }
  });

  // 2. Ähnlicher Text (Tippfehler korrigiert)
  flat.forEach((text, i) => {
    if (matchIdx[i] !== -1) return;
    const n = normalizeText(text);
    let best = -1;
    let bestScore = 0.55;
    candidates.forEach((l, j) => {
      if (used.has(j)) return;
      const [a, b] = keysOf(l);
      const score = Math.max(similarity(n, a), similarity(n, b));
      if (score > bestScore) {
        best = j;
        bestScore = score;
      }
    });
    if (best !== -1) {
      matchIdx[i] = best;
      used.add(best);
    }
  });

  // 3. Gleiche Zeilenanzahl = reine Bearbeitung -> Position beibehalten (nur aktuelle Zeilen)
  if (flat.length === existingLines.length) {
    flat.forEach((_, i) => {
      if (matchIdx[i] === -1 && !used.has(i)) {
        matchIdx[i] = i;
        used.add(i);
      }
    });
  }

  let g = 0;
  return stanzaTexts.map((lines, sIdx) => ({
    id: `stanza-${sIdx}`,
    position: sIdx,
    lines: lines.map((text) => {
      const i = g++;
      const prev = matchIdx[i] !== -1 ? candidates[matchIdx[i]] : null;
      return {
        id: prev?.id || makeId('line'),
        text,
        // Für Zeilen mit Aufnahme merken wir uns den eingesprochenen Text
        anchorText: prev?.audioKey ? prev.anchorText || prev.text : text,
        symbol: prev?.symbol || defaultSymbols[i] || DEFAULT_SYMBOLS[i % DEFAULT_SYMBOLS.length],
        audioKey: prev?.audioKey || null
      };
    })
  }));
}
