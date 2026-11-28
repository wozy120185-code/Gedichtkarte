// Texterkennung (OCR) auf dem Gerät mit Tesseract.js. Keine Bilddaten verlassen das Gerät.
// Worker, WASM-Kerne und deutsches Sprachpaket liegen unter public/tesseract/ und werden
// vom Service Worker mitgecacht, damit die Erkennung offline läuft.
import { createWorker } from 'tesseract.js';
import { isTooDark } from './logic.js';

const MAX_SIDE = 2000; // Foto vor der Erkennung verkleinern (Speicher auf dem iPad)
const LOW_CONFIDENCE = 40;
const TESS_BASE = `${import.meta.env.BASE_URL}tesseract/`;

export class OcrError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // 'dark' | 'empty' | 'aborted' | 'failed'
  }
}

let workerPromise = null;
// Jeder Erkennungslauf bekommt eine Nummer. abortOcr() erhöht sie; ein laufender Lauf merkt das
// nach jedem Zwischenschritt und bricht ab – auch während der Worker noch lädt.
let currentRun = 0;

const abortedError = () => new OcrError('aborted', 'Die Erkennung wurde abgebrochen.');

function getWorker(onProgress) {
  if (!workerPromise) {
    const pending = createWorker('deu', 1, {
      workerPath: `${TESS_BASE}worker.min.js`,
      corePath: TESS_BASE,
      langPath: `${TESS_BASE}lang`,
      gzip: false,
      logger: (m) => onProgress && onProgress(m)
    });
    workerPromise = pending;
    pending.catch(() => {
      if (workerPromise === pending) workerPromise = null;
    });
  }
  return workerPromise;
}

// Bricht eine laufende Erkennung ab. Der Worker wird beendet (auch wenn er noch lädt)
// und beim nächsten Mal neu gestartet.
export function abortOcr() {
  currentRun += 1;
  const pending = workerPromise;
  workerPromise = null;
  if (pending) {
    pending.then((worker) => worker.terminate()).catch(() => {});
  }
}

// Foto laden und auf höchstens MAX_SIDE verkleinern. Liefert Canvas und mittlere Helligkeit.
async function prepareImage(file) {
  let bitmap;
  try {
    // Hochformat-Fotos: Drehung aus den Bilddaten übernehmen (EXIF), sonst liest Tesseract quer
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new OcrError('failed', 'Das Foto konnte nicht geöffnet werden.');
    }
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < data.length; i += 16) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    count += 1;
  }
  return { canvas, meanLuma: count ? sum / count : 255 };
}

// Erkennt den Text eines Fotos. onProgress bekommt { status, progress } (progress 0..1).
// Rückgabe: { text, lowConfidence }. Wirft OcrError bei Fehlern.
export async function recognizePhoto(file, onProgress) {
  const run = ++currentRun;
  const checkAborted = () => {
    if (run !== currentRun) throw abortedError();
  };

  const { canvas, meanLuma } = await prepareImage(file);
  checkAborted();
  if (isTooDark(meanLuma)) {
    throw new OcrError('dark', 'Das Bild ist zu dunkel. Bitte bei gutem Licht noch einmal fotografieren.');
  }

  let worker;
  try {
    worker = await getWorker(onProgress);
  } catch {
    checkAborted();
    throw new OcrError('failed', 'Die Texterkennung konnte nicht gestartet werden.');
  }
  checkAborted();

  let result;
  try {
    result = await worker.recognize(canvas);
  } catch {
    checkAborted();
    throw new OcrError('failed', 'Die Erkennung ist fehlgeschlagen. Bitte noch einmal versuchen.');
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  checkAborted();

  const text = (result?.data?.text || '').trim();
  if (!text) {
    throw new OcrError('empty', 'Es wurde kein Text erkannt. Bitte das Gedicht gerade und gut beleuchtet fotografieren.');
  }
  const confidence = Number(result?.data?.confidence) || 0;
  return { text, lowConfidence: confidence < LOW_CONFIDENCE };
}
