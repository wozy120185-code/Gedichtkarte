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

export function sumBestStars(bestStars) {
  return Object.values(bestStars || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
}
