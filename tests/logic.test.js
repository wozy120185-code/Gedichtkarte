import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidPin,
  createPinRecord,
  verifyPin,
  hashPin,
  applyBestStars,
  sumBestStars
} from '../src/logic.js';

test('PIN muss genau 4 Ziffern haben', () => {
  assert.equal(isValidPin('1234'), true);
  assert.equal(isValidPin('0000'), true);
  assert.equal(isValidPin('123'), false);
  assert.equal(isValidPin('12345'), false);
  assert.equal(isValidPin('12a4'), false);
  assert.equal(isValidPin(1234), false);
  assert.equal(isValidPin(''), false);
});

test('PIN festlegen, dann richtige und falsche Eingabe prüfen', async () => {
  const record = await createPinRecord('4711');
  assert.equal(await verifyPin('4711', record), true);
  assert.equal(await verifyPin('4712', record), false);
  assert.equal(await verifyPin('0000', record), false);
  assert.equal(await verifyPin('471', record), false);
});

test('ohne gespeicherte PIN ist nichts freigeschaltet', async () => {
  assert.equal(await verifyPin('4711', null), false);
  assert.equal(await verifyPin('4711', undefined), false);
});

test('PIN liegt nicht im Klartext im gespeicherten Datensatz', async () => {
  const record = await createPinRecord('4711');
  const serialized = JSON.stringify(record);
  assert.equal(serialized.includes('4711'), false);
  assert.match(record.hash, /^[0-9a-f]{64}$/);
  assert.match(record.salt, /^[0-9a-f]{32}$/);
});

test('gleiche PIN ergibt durch Salt unterschiedliche Hashes', async () => {
  const a = await createPinRecord('1234');
  const b = await createPinRecord('1234');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.equal(await verifyPin('1234', a), true);
  assert.equal(await verifyPin('1234', b), true);
});

test('Hash ist für gleichen Salt und gleiche PIN deterministisch', async () => {
  const h1 = await hashPin('1234', 'abcd');
  const h2 = await hashPin('1234', 'abcd');
  const h3 = await hashPin('1235', 'abcd');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
});

test('Sterne zählen pro Modus nur den Bestwert', () => {
  let state = applyBestStars({}, 'cloze', 2);
  assert.equal(state.best, 2);
  assert.equal(state.gained, 2);

  state = applyBestStars(state.bestStars, 'cloze', 1);
  assert.equal(state.best, 2);
  assert.equal(state.gained, 0);

  state = applyBestStars(state.bestStars, 'cloze', 3);
  assert.equal(state.best, 3);
  assert.equal(state.gained, 1);

  assert.equal(sumBestStars(state.bestStars), 3);
});

test('mehrere Modi addieren ihre Bestwerte', () => {
  let state = applyBestStars(undefined, 'cloze', 3);
  state = applyBestStars(state.bestStars, 'sort_lines', 2);
  state = applyBestStars(state.bestStars, 'fade_out', 1);
  assert.equal(sumBestStars(state.bestStars), 6);
});

test('Sterne werden auf 0 bis 3 begrenzt', () => {
  assert.equal(applyBestStars({}, 'cloze', 9).best, 3);
  assert.equal(applyBestStars({}, 'cloze', -4).best, 0);
  assert.equal(applyBestStars({}, 'cloze', undefined).best, 0);
});

test('sumBestStars ohne Daten ist 0', () => {
  assert.equal(sumBestStars(undefined), 0);
  assert.equal(sumBestStars(null), 0);
  assert.equal(sumBestStars({}), 0);
});
