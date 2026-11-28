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

// ---------------------------------------------------------------------------
// Nachsprechen: gesprochener Text gegen Zielzeile
// Vergleich auf Wortebene in der richtigen Reihenfolge (längste gemeinsame Wortfolge).
// Groß-/Kleinschreibung und Satzzeichen zählen nicht. Kleine Erkennungsfehler in einem
// Wort (z. B. „trippel“ statt „trippelt“) gelten als Treffer.
// ---------------------------------------------------------------------------
export const SPEECH_PASS_SCORE = 0.7;

const NUMBER_WORDS = {
  0: 'null', 1: 'eins', 2: 'zwei', 3: 'drei', 4: 'vier', 5: 'fünf', 6: 'sechs',
  7: 'sieben', 8: 'acht', 9: 'neun', 10: 'zehn', 11: 'elf', 12: 'zwölf'
};

export function normalizeSpeech(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/['’`´]/g, '') // „geht's“ und „gehts“ gleich behandeln
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function speechWords(text) {
  return normalizeSpeech(text)
    .split(' ')
    .filter(Boolean)
    .map((w) => NUMBER_WORDS[w] || w); // „2“ und „zwei“ gleich behandeln
}

function editDistance(a, b) {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Zwei Wörter gelten als gleich, wenn sie identisch sind oder sich bei längeren Wörtern
// (ab 5 Buchstaben) höchstens in einem Buchstaben unterscheiden, ab 8 Buchstaben in zwei.
// Kurze Wörter müssen genau stimmen, sonst wäre „Wind“ gleich „Kind“.
// Der Anfangsbuchstabe muss stimmen: Reimwörter unterscheiden sich meist genau dort
// („Sonne“/„Tonne“, „Bäume“/„Träume“) und sollen nicht als gleich gelten.
export function wordsMatch(a, b) {
  if (a === b) return true;
  const len = Math.max(a.length, b.length);
  if (Math.min(a.length, b.length) < 5) return false;
  if (a[0] !== b[0]) return false;
  return editDistance(a, b) <= (len >= 8 ? 2 : 1);
}

// Längste gemeinsame Wortfolge: Wörter müssen in der richtigen Reihenfolge vorkommen
function matchedInOrder(spokenWords, targetWords) {
  const m = spokenWords.length;
  const n = targetWords.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      dp[i][j] = wordsMatch(spokenWords[i - 1], targetWords[j - 1])
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[m][n];
}

// Anteil der Zielwörter, die in der richtigen Reihenfolge gesagt wurden (0..1)
export function speechMatchScore(spoken, target) {
  const targetWords = speechWords(target);
  if (targetWords.length === 0) return 1;
  return matchedInOrder(speechWords(spoken), targetWords) / targetWords.length;
}

// Wie viele Zielwörter mindestens richtig sein müssen.
// Kurze Zeilen: bei 3 Wörtern darf eines fehlen, bei 1–2 Wörtern keines.
export function requiredWords(targetCount) {
  if (targetCount <= 2) return targetCount;
  if (targetCount === 3) return 2;
  return Math.ceil(targetCount * SPEECH_PASS_SCORE);
}

export function isSpeechPass(spoken, target) {
  const targetWords = speechWords(target);
  if (targetWords.length === 0) return true;
  const spokenWords = speechWords(spoken);
  if (spokenWords.length === 0) return false;
  // Viel zu viel geredet zählt nicht (etwa ein ganzer Absatz statt einer Zeile).
  // Die Zeile zweimal zu sagen ist erlaubt.
  if (spokenWords.length > targetWords.length * 2 + 2) return false;
  return matchedInOrder(spokenWords, targetWords) >= requiredWords(targetWords.length);
}

// Fortschritt eines Gedichts in Prozent, bezogen nur auf die Modi, die das Kind sehen kann
// (sonst käme ein Kind, das noch nicht liest, nie über 50 %).
export function progressPercent(completedModes, visibleModeIds) {
  const visible = visibleModeIds || [];
  if (visible.length === 0) return 0;
  const done = new Set(completedModes || []);
  const count = visible.filter((id) => done.has(id)).length;
  return Math.round((count / visible.length) * 100);
}

export function sumBestStars(bestStars) {
  return Object.values(bestStars || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
}
