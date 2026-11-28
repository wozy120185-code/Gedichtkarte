import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeGain, peakOf, encodeWav, TARGET_PEAK, MAX_GAIN } from '../src/audioEnhance.js';

test('leise Aufnahme wird auf die Zielspitze angehoben', () => {
  assert.ok(Math.abs(computeGain(0.09) * 0.09 - TARGET_PEAK) < 1e-9);
  assert.ok(Math.abs(computeGain(0.45) - 2) < 1e-9);
});

test('Verstärkung ist nach oben begrenzt', () => {
  assert.equal(computeGain(0.001), MAX_GAIN);
});

test('Stille wird nicht verstärkt, laute Aufnahmen werden leiser auf die Zielspitze', () => {
  assert.equal(computeGain(0), 1);
  assert.equal(computeGain(0.0001), 1);
  assert.ok(computeGain(1) < 1);
});

test('Spitzenwert wird über positive und negative Werte bestimmt', () => {
  assert.ok(Math.abs(peakOf(new Float32Array([0.1, -0.4, 0.3])) - 0.4) < 1e-6);
});

test('WAV-Kopf und Länge stimmen (16 Bit, Mono)', () => {
  const buf = encodeWav(new Float32Array([0, 0.5, -0.5, 1, -1]), 22050);
  const view = new DataView(buf);
  const text = (o, n) => String.fromCharCode(...new Uint8Array(buf, o, n));
  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 4), 'WAVE');
  assert.equal(view.getUint16(22, true), 1); // Mono
  assert.equal(view.getUint32(24, true), 22050);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 10); // 5 Samples × 2 Bytes
  assert.equal(buf.byteLength, 54);
  assert.equal(view.getInt16(44 + 3 * 2, true), 0x7fff); // +1 → größter Wert
  assert.equal(view.getInt16(44 + 4 * 2, true), -0x8000); // −1 → kleinster Wert
});
