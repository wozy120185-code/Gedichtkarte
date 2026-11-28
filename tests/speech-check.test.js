import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSpeech, speechMatchScore, isSpeechPass, SPEECH_PASS_SCORE } from '../src/logic.js';

test('Schwelle liegt bei 0,7', () => {
  assert.equal(SPEECH_PASS_SCORE, 0.7);
});

test('Groß- und Kleinschreibung und Satzzeichen spielen keine Rolle', () => {
  assert.equal(normalizeSpeech('Der Wind, weht!'), 'der wind weht');
  assert.equal(isSpeechPass('DER WIND WEHT BUNTES LAUB HERAB', 'Der Wind weht buntes Laub herab,'), true);
  assert.equal(isSpeechPass('der wind weht buntes laub herab', 'Der Wind weht buntes Laub herab,'), true);
});

test('richtiger Satz ergibt volle Punktzahl', () => {
  assert.equal(speechMatchScore('Der Wind weht buntes Laub herab', 'Der Wind weht buntes Laub herab,'), 1);
});

test('fast richtig (5 von 6 Wörtern) reicht', () => {
  // Ein Wort fehlt: 5/6 = 0,83
  assert.equal(isSpeechPass('Der Wind weht buntes herab', 'Der Wind weht buntes Laub herab'), true);
});

test('zu wenig Wörter reicht nicht (2 von 6)', () => {
  assert.equal(isSpeechPass('Der Wind', 'Der Wind weht buntes Laub herab'), false);
});

test('falscher Satz besteht nicht', () => {
  assert.equal(isSpeechPass('Ich esse einen Apfel', 'Der Wind weht buntes Laub herab'), false);
});

test('ein Wort darf nur so oft zählen, wie es im Ziel vorkommt', () => {
  // "der" steht nur einmal im Ziel, zweimal gesprochen -> trotzdem nur 1 Treffer
  assert.equal(speechMatchScore('der der der', 'Der Wind'), 0.5);
});

test('leeres Ziel gilt als erfüllt, leere Eingabe als nicht erfüllt', () => {
  assert.equal(speechMatchScore('irgendwas', ''), 1);
  assert.equal(isSpeechPass('', 'Der Wind weht'), false);
});
