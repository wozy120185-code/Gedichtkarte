import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePoemText, sameLineText, normalizeText } from '../src/poemText.js';

const lines = (stanzas) => stanzas.flatMap((s) => s.lines);

test('Strophen per Leerzeile, Zeilen per Umbruch', () => {
  const s = parsePoemText('Eins zwei\ndrei vier\n\nfünf sechs');
  assert.equal(s.length, 2);
  assert.deepEqual(s.map((x) => x.lines.length), [2, 1]);
});

test('reine Bearbeitung behält Aufnahme und Symbol der Zeile', () => {
  const first = parsePoemText('Der Wind weht\nder Igel trabt');
  const withAudio = lines(first).map((l, i) => (i === 0 ? { ...l, audioKey: 'k1', symbol: '🦊' } : l));
  const edited = parsePoemText('Der Wind weht leise\nder Igel trabt', withAudio);
  const l0 = lines(edited)[0];
  assert.equal(l0.audioKey, 'k1');
  assert.equal(l0.symbol, '🦊');
  assert.equal(l0.anchorText, 'Der Wind weht'); // eingesprochener Text bleibt gemerkt
});

test('kurz geleerte Zeile bekommt ihre Aufnahme zurück, wenn sie wieder getippt wird', () => {
  const start = lines(parsePoemText('Der Wind weht buntes Laub herab\nder kleine Igel trippelt trab')).map((l, i) =>
    i === 1 ? { ...l, audioKey: 'k-igel' } : l
  );
  const remembered = start.filter((l) => l.audioKey);
  // Zeile 2 ganz geleert: sie verschwindet aus dem Text
  const emptied = lines(parsePoemText('Der Wind weht buntes Laub herab', start, [], remembered));
  assert.equal(emptied.length, 1);
  // ... und wird wieder getippt (zunächst mit Tippfehler)
  const retyped = lines(parsePoemText('Der Wind weht buntes Laub herab\nder kleine Igel trippelt tra', emptied, [], remembered));
  assert.equal(retyped[1].audioKey, 'k-igel');
});

test('gemerkte Zeilen werden nie über die Position zugeordnet', () => {
  const remembered = [{ id: 'old', text: 'Ganz anderer Text', anchorText: 'Ganz anderer Text', symbol: '🦉', audioKey: 'k-old' }];
  const result = lines(parsePoemText('Völlig neue Zeile', [], [], remembered));
  assert.equal(result[0].audioKey, null);
});

test('neue Zeilen bekommen Standard-Symbole', () => {
  const result = lines(parsePoemText('A\nB', [], ['🍂', '🦔']));
  assert.deepEqual(result.map((l) => l.symbol), ['🍂', '🦔']);
});

test('gleich lautende Zeilen werden erkannt', () => {
  assert.equal(sameLineText({ text: 'La la la,' }, { text: 'la la LA' }), true);
  assert.equal(sameLineText({ text: 'La la la' }, { text: 'La la lu' }), false);
  assert.equal(normalizeText('  Hallo, Welt!  '), 'hallo welt');
});
