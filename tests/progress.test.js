import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progressPercent } from '../src/logic.js';

const NON_READER = ['listen_repeat', 'picture_puzzle', 'recite_help'];
const READER = ['fade_out', 'cloze', 'sort_lines'];

test('alle sichtbaren Modi geschafft ergibt 100 %', () => {
  assert.equal(progressPercent(NON_READER, NON_READER), 100);
  assert.equal(progressPercent(READER, READER), 100);
});

test('Modi der anderen Lesestufe zählen nicht mit', () => {
  // Leser-Modi geschafft, Kind ist aber als Nicht-Leser eingestellt
  assert.equal(progressPercent(READER, NON_READER), 0);
  assert.equal(progressPercent([...NON_READER, 'cloze'], NON_READER), 100);
});

test('Teilfortschritt wird gerundet', () => {
  assert.equal(progressPercent(['listen_repeat'], NON_READER), 33);
  assert.equal(progressPercent(['listen_repeat', 'recite_help'], NON_READER), 67);
});

test('ohne Daten ist der Fortschritt 0', () => {
  assert.equal(progressPercent(undefined, NON_READER), 0);
  assert.equal(progressPercent([], NON_READER), 0);
  assert.equal(progressPercent(['cloze'], []), 0);
});
