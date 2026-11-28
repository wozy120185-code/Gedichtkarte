import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanOcrText, isTooDark, DARK_THRESHOLD } from '../src/logic.js';

test('dunkle Bilder werden erkannt, helle nicht', () => {
  assert.equal(isTooDark(DARK_THRESHOLD - 1), true);
  assert.equal(isTooDark(DARK_THRESHOLD), false);
  assert.equal(isTooDark(200), false);
});

test('Zeilenenden und Mehrfach-Leerzeichen werden bereinigt', () => {
  assert.equal(cleanOcrText('Der   Wind  weht \r\nder Igel  \r\n'), 'Der Wind weht\nder Igel');
});

test('Zeilen ohne Buchstaben und Ziffern fallen weg', () => {
  assert.equal(cleanOcrText('Der Wind weht\n~~ ..\n- | -\nder Igel'), 'Der Wind weht\nder Igel');
});

test('Strophen bleiben durch genau eine Leerzeile getrennt', () => {
  const raw = '\n\nErste Zeile\nzweite Zeile\n\n\n\nDritte Zeile\n\n';
  assert.equal(cleanOcrText(raw), 'Erste Zeile\nzweite Zeile\n\nDritte Zeile');
});

test('leere Eingabe ergibt leeren Text', () => {
  assert.equal(cleanOcrText(''), '');
  assert.equal(cleanOcrText(undefined), '');
  assert.equal(cleanOcrText('  \n \n '), '');
});
