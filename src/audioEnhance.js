// Aufnahmen hörbar laut machen. Das iPad-Mikrofon nimmt ohne automatische Lautstärkeregelung
// sehr leise auf (die Regelung haben wir abgeschaltet, weil sie den Anfang verschluckt).
// Darum wird jede Aufnahme nach dem Stoppen nachbearbeitet:
//   1. Kompressor: hebt leise Stellen an, dämpft laute Spitzen
//   2. Normalisierung: lauteste Stelle auf etwa 90 % Vollaussteuerung
//   3. Speichern als WAV (Mono, 22,05 kHz) – das kann jeder Browser abspielen
// Klappt etwas davon nicht, bleibt die Original-Aufnahme erhalten.

export const TARGET_PEAK = 0.9;
export const MAX_GAIN = 50; // Obergrenze (+34 dB), damit reines Rauschen nicht unendlich verstärkt wird
const TARGET_RATE = 22050;

// Verstärkungsfaktor, damit die lauteste Stelle TARGET_PEAK erreicht
export function computeGain(peak, target = TARGET_PEAK, maxGain = MAX_GAIN) {
  if (!(peak > 0.0005)) return 1; // praktisch Stille: nicht verstärken
  return Math.min(maxGain, target / peak);
}

export function peakOf(samples) {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
  }
  return peak;
}

// Float-Samples (−1..1) als 16-Bit-PCM-WAV (Mono)
export function encodeWav(samples, sampleRate) {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeText = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true); // Länge des fmt-Blocks
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Bytes pro Sekunde
  view.setUint16(32, 2, true); // Block-Ausrichtung
  view.setUint16(34, 16, true); // Bits pro Sample
  writeText(36, 'data');
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

function decode(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}

function render(offline) {
  return new Promise((resolve, reject) => {
    offline.oncomplete = (e) => resolve(e.renderedBuffer);
    const p = offline.startRendering();
    if (p && typeof p.then === 'function') p.then(resolve, reject);
  });
}

// Liefert eine lautere WAV-Aufnahme oder bei Problemen die Original-Aufnahme
export async function enhanceRecording(blob) {
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  const OAC = typeof window !== 'undefined' && (window.OfflineAudioContext || window.webkitOfflineAudioContext);
  if (!AC || !OAC || !blob) return blob;
  let ctx = null;
  try {
    ctx = new AC();
    const decoded = await decode(ctx, await blob.arrayBuffer());
    const length = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
    const offline = new OAC(1, length, TARGET_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded; // mehrere Kanäle werden beim Rendern zu Mono gemischt
    const compressor = offline.createDynamicsCompressor();
    compressor.threshold.value = -36;
    compressor.knee.value = 24;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.25;
    source.connect(compressor);
    compressor.connect(offline.destination);
    source.start(0);
    const rendered = await render(offline);
    const samples = rendered.getChannelData(0);
    const gain = computeGain(peakOf(samples));
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.max(-1, Math.min(1, samples[i] * gain));
    return new Blob([encodeWav(samples, TARGET_RATE)], { type: 'audio/wav' });
  } catch (err) {
    console.warn('Aufnahme konnte nicht verstärkt werden, Original bleibt erhalten:', err);
    return blob;
  } finally {
    try {
      ctx?.close?.()?.catch?.(() => {});
    } catch {
      // Ignorieren
    }
  }
}
