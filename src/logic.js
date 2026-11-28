// Reine Logik ohne React und ohne DOM, damit sie mit `node --test` geprüft werden kann.

export const PIN_LENGTH = 4;
export const MAX_STARS = 3;

export function isValidPin(pin) {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function randomSaltHex(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return toHex(bytes);
}

// SHA-256 über "Salt:PIN". Der Klartext wird nie gespeichert.
export async function hashPin(pin, saltHex) {
  const data = new TextEncoder().encode(`${saltHex}:${pin}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return toHex(new Uint8Array(digest));
}

export async function createPinRecord(pin) {
  if (!isValidPin(pin)) throw new Error('PIN muss aus 4 Ziffern bestehen.');
  const salt = randomSaltHex();
  return { version: 1, salt, hash: await hashPin(pin, salt) };
}

export async function verifyPin(pin, record) {
  if (!record || !record.salt || !record.hash || !isValidPin(pin)) return false;
  return (await hashPin(pin, record.salt)) === record.hash;
}

// Sterne zählen pro Modus nur mit dem besten Ergebnis.
// Gibt den neuen Bestwert und den tatsächlichen Zuwachs zurück.
export function applyBestStars(bestStars, modeId, stars) {
  const map = bestStars || {};
  const earned = Math.min(MAX_STARS, Math.max(0, Math.round(Number(stars) || 0)));
  const previous = map[modeId] || 0;
  const best = Math.max(previous, earned);
  return { bestStars: { ...map, [modeId]: best }, best, gained: best - previous };
}

// Mittlere Helligkeit (0–255) unter diesem Wert gilt als zu dunkel für die Texterkennung
export const DARK_THRESHOLD = 70;

export function isTooDark(meanLuma) {
  return Number(meanLuma) < DARK_THRESHOLD;
}

// Bereinigt erkannten Text: Leerzeichen am Zeilenende weg, Zeilen ohne Buchstaben und Ziffern
// verwerfen, Leerzeilen zwischen Strophen auf eine reduzieren.
export function cleanOcrText(raw) {
  const lines = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    // Rauschen (Zeilen ohne Buchstaben und Ziffern) ganz entfernen, sonst wirkt es wie eine Strophentrennung
    .filter((line) => line === '' || /[\p{L}\p{N}]/u.test(line));
  const out = [];
  for (const line of lines) {
    if (line === '' && (out.length === 0 || out[out.length - 1] === '')) continue;
    out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

// Nachsprechen: gesprochener Text gegen Zielzeile. Anteil der Zielwörter, die vorkommen.
export const SPEECH_PASS_SCORE = 0.7;

export function normalizeSpeech(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function speechMatchScore(spoken, target) {
  const targetWords = normalizeSpeech(target).split(' ').filter(Boolean);
  if (targetWords.length === 0) return 1;
  const pool = new Map();
  normalizeSpeech(spoken)
    .split(' ')
    .filter(Boolean)
    .forEach((w) => pool.set(w, (pool.get(w) || 0) + 1));
  let hits = 0;
  for (const w of targetWords) {
    const left = pool.get(w) || 0;
    if (left > 0) {
      hits += 1;
      pool.set(w, left - 1);
    }
  }
  return hits / targetWords.length;
}

export function isSpeechPass(spoken, target) {
  return speechMatchScore(spoken, target) >= SPEECH_PASS_SCORE;
}

export function sumBestStars(bestStars) {
  return Object.values(bestStars || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
}
