import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSpeech,
  speechWords,
  speechMatchScore,
  isSpeechPass,
  wordsMatch,
  requiredWords,
  SPEECH_PASS_SCORE
} from '../src/logic.js';

const LINE = 'Der Wind weht buntes Laub herab,';

test('Schwelle liegt bei 0,7', () => {
  assert.equal(SPEECH_PASS_SCORE, 0.7);
});

test('Groß- und Kleinschreibung und Satzzeichen spielen keine Rolle', () => {
  assert.equal(normalizeSpeech('Der Wind, weht!'), 'der wind weht');
  assert.equal(isSpeechPass('DER WIND WEHT BUNTES LAUB HERAB', LINE), true);
  assert.equal(isSpeechPass('der wind weht buntes laub herab', LINE), true);
});

test('richtiger Satz ergibt volle Punktzahl', () => {
  assert.equal(speechMatchScore('Der Wind weht buntes Laub herab', LINE), 1);
});

test('ein fehlendes Wort (5 von 6) reicht', () => {
  assert.equal(isSpeechPass('Der Wind weht buntes herab', LINE), true);
});

test('zu wenig Wörter (2 von 6) reicht nicht', () => {
  assert.equal(isSpeechPass('Der Wind', LINE), false);
});

test('falscher Satz besteht nicht', () => {
  assert.equal(isSpeechPass('Ich esse einen Apfel', LINE), false);
});

test('falsche Reihenfolge besteht nicht', () => {
  assert.equal(isSpeechPass('herab Laub buntes weht Wind der', LINE), false);
  assert.ok(speechMatchScore('herab Laub buntes weht Wind der', LINE) < 0.5);
});

test('zwei vertauschte Wörter kosten nur einen Treffer', () => {
  // „weht Wind“ statt „Wind weht“: 5 von 6 in Reihenfolge, das reicht
  assert.equal(isSpeechPass('Der weht Wind buntes Laub herab', LINE), true);
});

test('kleine Erkennungsfehler in langen Wörtern zählen als Treffer', () => {
  assert.equal(wordsMatch('trippel', 'trippelt'), true);
  assert.equal(isSpeechPass('der kleine Igel trippel trab', 'der kleine Igel trippelt trab.'), true);
});

test('Reimwörter mit anderem Anfangsbuchstaben gelten nicht als gleich', () => {
  assert.equal(wordsMatch('sonne', 'tonne'), false);
  assert.equal(wordsMatch('bäume', 'träume'), false);
  assert.equal(isSpeechPass('und schläft bis hell die Tonne bricht', 'und schläft, bis hell die Sonne bricht.'), true);
  // Bestehen nur, weil 6 von 7 Wörtern stimmen – das Reimwort selbst zählt nicht mehr als Treffer
  assert.ok(speechMatchScore('und schläft bis hell die Tonne bricht', 'und schläft, bis hell die Sonne bricht.') < 1);
});

test('kurze Wörter müssen genau stimmen', () => {
  assert.equal(wordsMatch('wind', 'kind'), false);
  assert.equal(wordsMatch('weht', 'geht'), false);
});

test('Zahlen, ß und Apostroph werden gleich behandelt', () => {
  assert.deepEqual(speechWords('2 Igel'), ['zwei', 'igel']);
  assert.equal(isSpeechPass('zwei kleine Igel', '2 kleine Igel'), true);
  assert.equal(isSpeechPass('die Strasse ist nass', 'Die Straße ist nass'), true);
  assert.equal(isSpeechPass('gehts dir gut', "Geht's dir gut?"), true);
});

test('kurze Zeilen: bei 3 Wörtern darf eines fehlen, bei 2 keines', () => {
  assert.equal(requiredWords(2), 2);
  assert.equal(requiredWords(3), 2);
  assert.equal(requiredWords(6), 5);
  assert.equal(isSpeechPass('kleine Igel', 'Der kleine Igel'), true);
  assert.equal(isSpeechPass('Igel', 'Kleiner Igel'), false);
});

test('die Zeile zweimal zu sagen ist erlaubt, ein langer Redeschwall nicht', () => {
  const twice = 'Der Wind weht buntes Laub herab der Wind weht buntes Laub herab';
  assert.equal(isSpeechPass(twice, LINE), true);
  const babble = 'der Wind weht buntes Laub herab und dann bin ich nach Hause gegangen und habe Kuchen gegessen mit Oma';
  assert.equal(isSpeechPass(babble, LINE), false);
});

test('ein Wort zählt nur einmal', () => {
  assert.equal(speechMatchScore('der der der', 'Der Wind'), 0.5);
});

test('leeres Ziel gilt als erfüllt, leere Eingabe als nicht erfüllt', () => {
  assert.equal(speechMatchScore('irgendwas', ''), 1);
  assert.equal(isSpeechPass('', 'Der Wind weht'), false);
});
