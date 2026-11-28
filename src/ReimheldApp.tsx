import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Lock,
  Unlock,
  Volume2,
  Mic,
  Square,
  Play,
  Plus,
  Trash2,
  Edit3,
  Star,
  Award,
  ArrowLeft,
  Check,
  Sparkles,
  Headphones,
  Puzzle,
  HelpCircle,
  EyeOff,
  Type,
  ListOrdered,
  ShieldCheck,
  Calendar,
  RefreshCw,
  ChevronRight,
  Heart,
  X,
  Radio,
  AlertTriangle,
  Lightbulb
} from 'lucide-react';
import {
  createPinRecord,
  verifyPin,
  isValidPin,
  applyBestStars,
  sumBestStars,
  cleanOcrText,
  isSpeechPass,
  progressPercent,
  PIN_LENGTH
} from './logic.js';
import { recognizePhoto, abortOcr, OcrError } from './ocr.js';
import { SYMBOL_CATEGORIES, makeId, normalizeText, sameLineText, parsePoemText } from './poemText.js';
import { createSpeechCheck, speechRecognitionAvailable } from './speech.js';
import { enhanceRecording, encodeWav } from './audioEnhance.js';

// ============================================================================
// KONSTANTEN
// ============================================================================
const SAMPLE_POEM = {
  title: 'Der kleine Igel im Herbst',
  rawText: `Der Wind weht buntes Laub herab,\nder kleine Igel trippelt trab.\n\nEr sucht sich Blätter weich und dicht,\nund schläft, bis hell die Sonne bricht.`,
  symbols: ['🍂', '🦔', '🍁', '😴']
};

const LEARNING_MODES = [
  { id: 'listen_repeat', title: 'Hören & Nachsprechen', subtitle: 'Zuhören und laut mitsprechen', category: 'non_reader', icon: Headphones, color: 'bg-sun/25 border-sun text-ink', accent: 'bg-sun text-ink', order: 1 },
  { id: 'picture_puzzle', title: 'Bilder-Puzzle', subtitle: 'Bilder in die richtige Reihe tippen', category: 'non_reader', icon: Puzzle, color: 'bg-mint/25 border-mint text-ink', accent: 'bg-mint text-ink', order: 2 },
  { id: 'recite_help', title: 'Aufsagen mit Hilfe', subtitle: 'Bilder helfen dir beim Erinnern', category: 'non_reader', icon: HelpCircle, color: 'bg-sky/25 border-sky text-ink', accent: 'bg-sky text-white', order: 3 },
  { id: 'fade_out', title: 'Wörter-Zauber', subtitle: 'Immer mehr Wörter verschwinden', category: 'reader', icon: EyeOff, color: 'bg-grape/20 border-grape text-ink', accent: 'bg-grape text-white', order: 4 },
  { id: 'cloze', title: 'Lückentext', subtitle: 'Finde das fehlende Reimwort', category: 'reader', icon: Type, color: 'bg-coral/25 border-coral text-ink', accent: 'bg-coral text-white', order: 5 },
  { id: 'sort_lines', title: 'Zeilen sortieren', subtitle: 'Bringe die Verse in Ordnung', category: 'reader', icon: ListOrdered, color: 'bg-sky/20 border-sky text-ink', accent: 'bg-ink text-white', order: 6 }
];

// Modi, die das Kind je nach Lesestufe sieht
function modesForLevel(readingLevel) {
  const category = readingLevel === 'reader' ? 'reader' : 'non_reader';
  return LEARNING_MODES.filter((m) => m.category === category);
}

// Wird beim Build aus package.json eingesetzt (vite.config.js, define)
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';

const STICKER_COLLECTION = ['🦊', '🦉', '🦔', '🌈', '🚀', '🦄', '🐉', '🌻', '🏆', '🎨', '🐳', '🦁'];
const FALLBACK_WORDS = ['Sonne', 'Blatt', 'Wald', 'Stern', 'Haus', 'Wind', 'Traum', 'Baum'];

const STORAGE_POEMS = 'reimheld_poems_v2';
const STORAGE_GUIDED = 'reimheld_guided_order';
const STORAGE_STICKERS = 'reimheld_stickers_v1';
const STORAGE_PIN = 'reimheld_parent_pin_v1';
const STORAGE_READING = 'reimheld_reading_level_v1';
// Sprachprüfung beim Nachsprechen (Spracherkennung über Apple/Google). Standard: aus.
const STORAGE_SPEECH = 'reimheld_speech_check_v1';

// Anweisungen der Nicht-Leser-Modi. Sie werden vorgelesen, damit Kinder ohne Lesen sie verstehen.
const MODE_INSTRUCTIONS = {
  listen_repeat: 'Hör gut zu! Danach bist du dran und sprichst es laut nach.',
  picture_puzzle: 'Lege die Bilder in die richtige Reihenfolge. Tippe auf das Bild, das als Nächstes kommt.',
  recite_help: 'Sag das Gedicht laut auf. Die Bilder helfen dir. Wenn du stockst, tippe auf ein Bild.'
};

// ============================================================================
// ALLGEMEINE HILFSFUNKTIONEN
// ============================================================================
function toLocalISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysFromNow(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalISODate(d);
}

function daysUntil(isoDate) {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return null;
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today) / 86400000);
}

function formatDate(isoDate) {
  const [y, m, d] = (isoDate || '').split('-');
  return y && m && d ? `${d}.${m}.${y}` : isoDate;
}

function formatSeconds(sec) {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = Math.floor(sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// Mischt so, dass die Reihenfolge nicht zufällig schon stimmt
function shuffleDifferent(arr) {
  if (arr.length < 2) return [...arr];
  let result = shuffle(arr);
  for (let i = 0; i < 10 && result.every((x, idx) => x === arr[idx]); i++) {
    result = shuffle(arr);
  }
  return result;
}

const WORD_RE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u;
function splitWord(word) {
  const m = word.match(WORD_RE);
  return m ? { lead: m[1], core: m[2], trail: m[3] } : { lead: '', core: word, trail: '' };
}

// Zerlegt eine Zeile in Text davor, letztes echtes Wort und Satzzeichen danach
function splitLastWord(text) {
  const tokens = text.split(/\s+/).filter(Boolean);
  let idx = -1;
  for (let i = tokens.length - 1; i >= 0; i--) {
    if (/[\p{L}\p{N}]/u.test(tokens[i])) {
      idx = i;
      break;
    }
  }
  if (idx === -1) return { prefix: text, lead: '', target: '', suffix: '' };
  const { lead, core, trail } = splitWord(tokens[idx]);
  const rest = tokens.slice(idx + 1).join(' ');
  return {
    prefix: tokens.slice(0, idx).join(' '),
    lead,
    target: core,
    suffix: trail + (rest ? ` ${rest}` : '')
  };
}

// Spätester Zeitpunkt, zu dem beim Nachsprechen der Aufnahme-Knopf erscheint (falls kein Endsignal kommt)
function speakingFallbackMs(line) {
  const length = line?.text?.length || 0;
  return Math.min(20000, Math.max(8000, 2500 + length * 150));
}

function calcStars(mistakes, total) {
  if (mistakes === 0) return 3;
  if (mistakes <= Math.max(1, Math.ceil(total / 3))) return 2;
  return 1;
}

function collectAudioKeys(poem) {
  if (!poem) return [];
  return [
    poem.fullAudioKey,
    ...(poem.stanzas || []).flatMap((s) => s.lines.map((l) => l.audioKey))
  ].filter(Boolean);
}

function hasParentVoice(poem) {
  return collectAudioKeys(poem).length > 0;
}

function loadJSON(key, fallback) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// INDEXEDDB FÜR AUFNAHMEN (ARRAYBUFFER + MIME-TYPE, LOKAL + IN-MEMORY-FALLBACK)
// ============================================================================
const DB_NAME = 'ReimheldAudioDB';
const STORE_NAME = 'audioBlobs';
let dbPromise = null;
const memoryAudioStore = new Map();

function openAudioDB() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB fehlt'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbPromise = null;
          reject(req.error);
        };
        req.onblocked = () => {
          dbPromise = null;
          reject(new Error('IndexedDB blockiert'));
        };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
  }
  return dbPromise;
}

async function serializeAudioPayload(blob) {
  if (!(blob instanceof Blob)) return blob;
  const type = blob.type || '';
  if (typeof blob.arrayBuffer === 'function') {
    try {
      const buffer = await blob.arrayBuffer();
      return { __reimheldAudio: true, buffer, type };
    } catch {
      return blob;
    }
  }
  return blob;
}

function deserializeAudioBlob(data) {
  if (!data) return null;
  if (typeof data === 'string') {
    return data.length > 0 ? { url: data, revoke: () => {} } : null;
  }
  if (data instanceof Blob) {
    if (data.size < 200) return null;
    const url = URL.createObjectURL(data);
    return { url, revoke: () => URL.revokeObjectURL(url) };
  }
  if (data && data.__reimheldAudio && data.buffer) {
    const blob = new Blob([data.buffer], data.type ? { type: data.type } : undefined);
    if (blob.size < 200) return null;
    const url = URL.createObjectURL(blob);
    return { url, revoke: () => URL.revokeObjectURL(url) };
  }
  return null;
}

async function saveAudioToDB(key, blob) {
  if (blob instanceof Blob) {
    memoryAudioStore.set(key, blob);
  }
  try {
    const db = await openAudioDB();
    const payload = await serializeAudioPayload(blob);
    const saved = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(payload, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    if (saved) return true;
    return blob instanceof Blob && blob.size >= 200;
  } catch {
    return blob instanceof Blob && blob.size >= 200;
  }
}

async function loadAudioFromDB(key) {
  if (!key) return null;
  try {
    const db = await openAudioDB();
    const fromDb = await new Promise((resolve) => {
      try {
        const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (fromDb) return fromDb;
  } catch {
    // Fallback auf In-Memory-Store
  }
  return memoryAudioStore.get(key) || null;
}

async function deleteAudioFromDB(keys) {
  const list = (Array.isArray(keys) ? keys : [keys]).filter(Boolean);
  if (list.length === 0) return;
  list.forEach((k) => memoryAudioStore.delete(k));
  try {
    const db = await openAudioDB();
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        list.forEach((k) => store.delete(k));
        tx.oncomplete = resolve;
        tx.onerror = resolve;
        tx.onabort = resolve;
      } catch {
        resolve();
      }
    });
  } catch {
    // Ignorieren
  }
}

async function loadAudioSource(key) {
  const data = await loadAudioFromDB(key);
  return deserializeAudioBlob(data);
}

// ============================================================================
// SPRACHAUSGABE & ZENTRALER AUDIO-PLAYER
// ============================================================================
const hasTTS = () =>
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  typeof window.SpeechSynthesisUtterance !== 'undefined';

function getGermanVoices() {
  if (!hasTTS()) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((v) => (v.lang || '').toLowerCase().replace('_', '-').startsWith('de'));
}

function getVoiceStatus() {
  if (!hasTTS()) return 'none';
  if (window.speechSynthesis.getVoices().length === 0) return 'unknown';
  const de = getGermanVoices();
  if (de.length === 0) return 'no-german';
  return de.some((v) => v.localService) ? 'local' : 'online';
}

/*
 * Es spielt immer nur EINE Wiedergabe. Jeder neue Aufruf stoppt die vorherige.
 * onEnd(interrupted) wird genau einmal aufgerufen: false = normal beendet,
 * true = durch stop() oder eine neue Wiedergabe abgebrochen.
 */
const player = (() => {
  let session = 0;
  let audioEl = null;

  // iPad/Safari spielt Ton nur ab, wenn ein Fingertipp ihn auslöst. Die Übungen starten Zeilen
  // aber automatisch (z. B. nach „Hör gut zu!“). Darum gibt es EIN gemeinsames Audio-Element:
  // Es wird beim ersten Tipp irgendwo in der App einmal stumm abgespielt („freigeschaltet“).
  // Danach darf Safari darauf auch ohne Tipp abspielen.
  let silentUrl = null; // 50 ms Stille als WAV, zur Laufzeit erzeugt
  const getSilentUrl = () => {
    if (!silentUrl) silentUrl = URL.createObjectURL(new Blob([encodeWav(new Float32Array(400), 8000)], { type: 'audio/wav' }));
    return silentUrl;
  };
  let sharedAudio = null;
  let unlocked = false;
  const getAudio = () => {
    if (!sharedAudio && typeof Audio !== 'undefined') {
      sharedAudio = new Audio();
      sharedAudio.preload = 'auto';
      sharedAudio.setAttribute('playsinline', '');
    }
    return sharedAudio;
  };
  const unlock = () => {
    if (unlocked) return;
    const a = getAudio();
    if (!a) return;
    unlocked = true;
    try {
      const silent = getSilentUrl();
      a.src = silent;
      const p = a.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (a.src === silent) a.pause();
        }).catch(() => {
          unlocked = false; // nächster Tipp versucht es erneut
        });
      }
    } catch {
      unlocked = false;
    }
  };
  if (typeof window !== 'undefined') {
    ['pointerdown', 'touchend', 'click', 'keydown'].forEach((ev) =>
      window.addEventListener(ev, unlock, { capture: true, passive: true })
    );
  }
  let revokeFn = null;
  let endCallback = null;
  let timer = null;
  // eslint-disable-next-line no-unused-vars
  let utteranceRef = null; // verhindert Garbage Collection (Chrome-Bug: onend feuert sonst nicht)

  const release = () => {
    if (audioEl) {
      audioEl.onended = null;
      audioEl.onerror = null;
      audioEl.pause();
      audioEl = null;
    }
    if (revokeFn) {
      revokeFn();
      revokeFn = null;
    }
    clearTimeout(timer);
    timer = null;
  };

  const stop = () => {
    session += 1;
    release();
    utteranceRef = null;
    if (hasTTS()) window.speechSynthesis.cancel();
    const cb = endCallback;
    endCallback = null;
    if (cb) cb(true);
  };

  const finish = (id) => {
    if (id !== session) return;
    release();
    const cb = endCallback;
    endCallback = null;
    if (cb) cb(false);
  };

  const speak = (id, text, onStart, done) => {
    if (!hasTTS()) {
      onStart();
      timer = setTimeout(() => {
        if (id === session) done();
      }, Math.min(5000, 800 + text.length * 70));
      return;
    }
    const u = new window.SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    const localVoice = getGermanVoices().find((v) => v.localService);
    if (localVoice) u.voice = localVoice;
    u.rate = 0.88;
    u.pitch = 1.08;

    let finished = false;
    const fin = () => {
      if (finished || id !== session) return;
      finished = true;
      utteranceRef = null;
      done();
    };
    u.onstart = () => {
      if (id === session) onStart();
    };
    u.onend = fin;
    u.onerror = fin;
    utteranceRef = u;
    timer = setTimeout(fin, 4000 + text.length * 160);
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(u);
  };

  const playKey = async (id, key, onStart, done, fail) => {
    const src = await loadAudioSource(key);
    if (id !== session) {
      if (src) src.revoke();
      return;
    }
    if (!src) {
      fail();
      return;
    }
    // Gemeinsames, beim ersten Tipp freigeschaltetes Element (siehe oben)
    const a = getAudio() || new Audio();
    a.onended = null;
    a.onerror = null;
    a.src = src.url;
    audioEl = a;
    revokeFn = src.revoke;
    let settled = false;
    const once = (fn) => () => {
      if (settled || id !== session) return;
      settled = true;
      fn();
    };
    a.onended = once(done);
    a.onerror = () => {
      console.warn('Audio-Wiedergabe fehlgeschlagen für Schlüssel:', key, a.error);
      once(fail)();
    };
    a.load();
    a.play()
      .then(() => {
        if (id === session && !settled) onStart();
      })
      .catch((err) => {
        console.warn('Audio play() abgelehnt für Schlüssel:', key, err);
        once(fail)();
      });
  };

  const runQueue = (id, queue, onStart, gap) => {
    const step = () => {
      if (id !== session) return;
      const item = queue.shift();
      if (!item) {
        finish(id);
        return;
      }
      const next = () => {
        if (id !== session) return;
        release();
        if (queue.length > 0 && gap) timer = setTimeout(step, gap);
        else step();
      };
      const fail = () => {
        if (id !== session) return;
        release();
        if (item.fallback) queue.unshift(...item.fallback);
        else if (item.text) queue.unshift({ text: item.text });
        step();
      };
      if (item.key) {
        playKey(id, item.key, onStart, next, fail);
      } else if (item.text) {
        speak(id, item.text, onStart, next);
      } else {
        step();
      }
    };
    step();
  };

  const start = (items, { onStart, onEnd } = {}, gap = 0) => {
    stop();
    const id = session;
    endCallback = onEnd || null;
    let started = false;
    const startOnce = () => {
      if (started || id !== session) return;
      started = true;
      if (onStart) onStart();
    };
    runQueue(id, [...items], startOnce, gap);
  };

  const poemLineItems = (poem) => [
    { text: poem.title },
    ...(poem.stanzas || []).flatMap((s) => s.lines).map((l) => ({ key: l.audioKey, text: l.text }))
  ];

  return {
    stop,
    playText: (text, cbs) => start([{ text }], cbs),
    // Eine einzelne Zeile: nur ihre eigene Aufnahme, sonst die Systemstimme mit genau diesem Text.
    // Nie die Aufnahme einer anderen Zeile und nie die Gesamtaufnahme (die enthält das ganze Gedicht).
    playLine: (line, cbs) => start([{ key: line?.audioKey, text: line?.text || '' }], cbs),
    // Gesamtaufnahme bevorzugt; sonst Zeile für Zeile (Zeilen-Aufnahme oder Systemstimme)
    playPoem: (poem, cbs) => {
      const lines = poemLineItems(poem);
      start(poem.fullAudioKey ? [{ key: poem.fullAudioKey, fallback: lines }] : lines, cbs, 350);
    }
  };
})();

// ============================================================================
// HOOKS
// ============================================================================
function useSafeTimeout() {
  const timers = useRef(new Set());
  useEffect(() => {
    const set = timers.current;
    return () => set.forEach(clearTimeout);
  }, []);
  return useCallback((fn, ms) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  }, []);
}

function useVoiceStatus() {
  const [status, setStatus] = useState(getVoiceStatus);
  useEffect(() => {
    if (!hasTTS()) return undefined;
    const update = () => setStatus(getVoiceStatus());
    window.speechSynthesis.addEventListener?.('voiceschanged', update);
    const t = setTimeout(update, 800);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', update);
      clearTimeout(t);
    };
  }, []);
  return status;
}

// Anlaufzeit des Mikrofons, bevor die Aufnahme beginnt (siehe useRecorder)
const MIC_WARMUP_MS = 400;
// Pause zwischen Systemstimme und Aufnahme, bis iOS die Dämpfung wieder aufgehoben hat
const TTS_TO_AUDIO_GAP_MS = 900;

function pickMimeType() {
  if (typeof window.MediaRecorder === 'undefined' || !window.MediaRecorder.isTypeSupported) return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  return candidates.find((t) => window.MediaRecorder.isTypeSupported(t)) || '';
}

function useRecorder() {
  const [target, setTarget] = useState(null); // 'full' | Zeilen-ID | null
  const [startingTarget, setStartingTarget] = useState(null); // während der Anlaufzeit gesetzt
  const [seconds, setSeconds] = useState(0);
  const ref = useRef(null);
  const startingRef = useRef(false);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // Startet die Aufnahme. Während Freigabe und Anlaufzeit gilt sie als „startend“; ein zweiter
  // Start in dieser Zeit wird abgewiesen (die Oberfläche sperrt die Knöpfe ohnehin).
  const start = useCallback(async (newTarget) => {
    if (ref.current || startingRef.current) return 'Es läuft bereits eine Aufnahme.';
    startingRef.current = true;
    setStartingTarget(newTarget);
    try {
      return await startInner(newTarget);
    } finally {
      startingRef.current = false;
      if (aliveRef.current) setStartingTarget(null);
    }
  }, []);

  async function startInner(newTarget) {
    if (ref.current) return 'Es läuft bereits eine Aufnahme.';
    if (!navigator.mediaDevices?.getUserMedia || typeof window.MediaRecorder === 'undefined') {
      return 'Aufnehmen wird hier nicht unterstützt (Browser oder fehlende HTTPS-Verbindung). Die Systemstimme liest stattdessen vor.';
    }
    let stream;
    try {
      // Ohne Sprachverarbeitung: Echo-/Rauschunterdrückung und automatische Lautstärkeregelung
      // starten auf dem iPad leise und regeln erst nach den ersten Silben hoch. Während der
      // Aufnahme läuft keine Wiedergabe, daher ist keine Echo-Unterdrückung nötig.
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
    } catch (err) {
      // Fehlername zeigen, damit sich die Ursache auf dem Gerät eingrenzen lässt (z. B. NotAllowedError)
      return `Das Mikrofon ist nicht verfügbar (${err?.name || 'Fehler'}). Du kannst trotzdem weitermachen.`;
    }
    // Kurze Anlaufzeit: Nach dem Umschalten von Wiedergabe auf Aufnahme braucht das Mikrofon
    // einen Moment, sonst fehlt der Anfang. Der Stopp-Knopf erscheint erst danach (= „jetzt sprechen“).
    await new Promise((resolve) => setTimeout(resolve, MIC_WARMUP_MS));
    if (!aliveRef.current) {
      // Übung wurde während der Anlaufzeit verlassen: Mikrofon wieder freigeben
      stream.getTracks().forEach((t) => t.stop());
      return 'Die Aufnahme wurde abgebrochen.';
    }
    if (ref.current) {
      stream.getTracks().forEach((t) => t.stop());
      return 'Es läuft bereits eine Aufnahme.';
    }
    let recorder;
    try {
      const mimeType = pickMimeType();
      recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      return 'Die Aufnahme konnte nicht gestartet werden.';
    }
    const rec = { recorder, stream, chunks: [], startTime: Date.now(), target: newTarget, timer: null };
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) rec.chunks.push(e.data);
    };
    // Erst nach erfolgreichem Start als laufend markieren. Sonst blockiert ein gescheiterter Start
    // jede weitere Aufnahme mit „Es läuft bereits eine Aufnahme“.
    try {
      recorder.start(200);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      return `Die Aufnahme konnte nicht gestartet werden (${err?.name || 'Fehler'}).`;
    }
    ref.current = rec;
    setSeconds(0);
    setTarget(newTarget);
    rec.timer = setInterval(
      () => setSeconds(Math.floor((Date.now() - rec.startTime) / 1000)),
      200
    );
    return null;
  }

  const stop = useCallback(
    () =>
      new Promise((resolve) => {
        const rec = ref.current;
        if (!rec) {
          resolve(null);
          return;
        }
        ref.current = null;
        setTarget(null);
        clearInterval(rec.timer);
        const duration = Math.max(1, Math.round((Date.now() - rec.startTime) / 1000));
        const finalize = () => {
          rec.stream.getTracks().forEach((t) => t.stop());
          if (rec.chunks.length === 0) {
            resolve(null);
            return;
          }
          const type = rec.recorder.mimeType || rec.chunks[0].type || '';
          const blob = new Blob(rec.chunks, type ? { type } : undefined);
          if (blob.size < 200) {
            resolve(null);
            return;
          }
          // Leise Aufnahmen hörbar machen (Kompressor + Normalisierung); bei Problemen bleibt das Original
          enhanceRecording(blob)
            .catch(() => blob)
            .then((finalBlob) =>
              resolve({
                blob: finalBlob,
                duration,
                target: rec.target
              })
            );
        };
        if (rec.recorder.state === 'inactive') {
          finalize();
        } else {
          rec.recorder.onstop = finalize;
          rec.recorder.stop();
        }
      }),
    []
  );

  useEffect(
    () => () => {
      const rec = ref.current;
      if (!rec) return;
      ref.current = null;
      clearInterval(rec.timer);
      rec.recorder.onstop = null;
      try {
        if (rec.recorder.state !== 'inactive') rec.recorder.stop();
      } catch {
        // Ignorieren
      }
      rec.stream.getTracks().forEach((t) => t.stop());
    },
    []
  );

  return {
    target,
    seconds,
    isRecording: target !== null,
    isStarting: startingTarget !== null,
    startingTarget,
    start,
    stop
  };
}

// ============================================================================
// APP
// ============================================================================
export default function App() {
  const [poems, setPoems] = useState(() => loadJSON(STORAGE_POEMS, []));
  const [guidedOrderOnly, setGuidedOrderOnly] = useState(() => loadJSON(STORAGE_GUIDED, false) === true);
  const [unlockedStickers, setUnlockedStickers] = useState(() => loadJSON(STORAGE_STICKERS, ['🦊']));
  // 'non_reader' oder 'reader': bestimmt, welche Modi der Kinderbereich zeigt
  const [readingLevel, setReadingLevel] = useState(() => loadJSON(STORAGE_READING, 'non_reader'));
  // Sprachprüfung beim Nachsprechen: nur mit Zustimmung der Eltern im Elternbereich
  const [speechSetting, setSpeechSetting] = useState(() => loadJSON(STORAGE_SPEECH, false) === true);
  const speechOn = speechSetting && speechRecognitionAvailable();

  const [view, setView] = useState('child_home');
  const [selectedPoemId, setSelectedPoemId] = useState(null);
  const [selectedModeId, setSelectedModeId] = useState(null);
  const [editingPoemId, setEditingPoemId] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);
  const [celebrationData, setCelebrationData] = useState(null);

  const toastTimerRef = useRef(null);
  const showToast = useCallback((msg) => {
    clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3200);
  }, []);
  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  useEffect(() => {
    if (!saveJSON(STORAGE_POEMS, poems)) {
      showToast('Speichern fehlgeschlagen – der Gerätespeicher ist voll.');
    }
  }, [poems, showToast]);
  useEffect(() => {
    saveJSON(STORAGE_GUIDED, guidedOrderOnly);
  }, [guidedOrderOnly]);
  useEffect(() => {
    saveJSON(STORAGE_STICKERS, unlockedStickers);
  }, [unlockedStickers]);
  useEffect(() => {
    saveJSON(STORAGE_READING, readingLevel);
  }, [readingLevel]);
  useEffect(() => {
    saveJSON(STORAGE_SPEECH, speechSetting);
  }, [speechSetting]);

  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {});
  }, []);

  const selectedPoem = poems.find((p) => p.id === selectedPoemId) || null;
  const totalStars = poems.reduce((sum, p) => sum + (p.stars || 0), 0);
  const inParentArea = view === 'parent_dashboard' || view === 'parent_editor';

  const goHome = () => {
    player.stop();
    setView('child_home');
    setSelectedPoemId(null);
    setSelectedModeId(null);
  };

  const handleCompleteSession = (poemId, modeId, earnedStars) => {
    const poem = poems.find((p) => p.id === poemId);
    const firstTime = !(poem?.completedModes || []).includes(modeId);
    // Pro Modus zählt nur der beste Stand, nicht die Summe aller Wiederholungen
    const { bestStars, best, gained } = applyBestStars(poem?.bestStars, modeId, earnedStars);

    setPoems((prev) =>
      prev.map((p) => {
        if (p.id !== poemId) return p;
        const completedModes = Array.from(new Set([...(p.completedModes || []), modeId]));
        return {
          ...p,
          bestStars,
          stars: sumBestStars(bestStars),
          completedModes,
          lastPracticed: new Date().toISOString()
        };
      })
    );

    let sticker = null;
    if (firstTime) {
      const available = STICKER_COLLECTION.filter((s) => !unlockedStickers.includes(s));
      if (available.length > 0) {
        sticker = available[0];
        setUnlockedStickers((prev) => (prev.includes(sticker) ? prev : [...prev, sticker]));
      }
    }

    setCelebrationData({
      earned: earnedStars,
      best,
      gained,
      sticker,
      modeTitle: LEARNING_MODES.find((m) => m.id === modeId)?.title || 'Übung'
    });
  };

  const handleDeletePoem = async (poemId) => {
    const target = poems.find((p) => p.id === poemId);
    if (!target) return;
    await deleteAudioFromDB(collectAudioKeys(target));
    setPoems((prev) => prev.filter((p) => p.id !== poemId));
    showToast('Gedicht und Aufnahmen wurden gelöscht.');
  };

  // Nur nach Bestätigung im Elternbereich aufrufen. Löscht alle lokalen Daten inklusive PIN.
  const handleResetAll = async () => {
    player.stop();
    await deleteAudioFromDB(poems.flatMap((p) => collectAudioKeys(p)));
    [STORAGE_POEMS, STORAGE_GUIDED, STORAGE_STICKERS, STORAGE_PIN, STORAGE_READING, STORAGE_SPEECH].forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch {
        // Ignorieren
      }
    });
    setPoems([]);
    setGuidedOrderOnly(false);
    setUnlockedStickers(['🦊']);
    setReadingLevel('non_reader');
    setSpeechSetting(false);
    setSelectedPoemId(null);
    setSelectedModeId(null);
    setEditingPoemId(null);
    setCelebrationData(null);
    setView('child_home');
    showToast('Alle Daten auf diesem Gerät wurden gelöscht.');
  };

  const handleInsertSample = () => {
    const newPoem = {
      id: makeId('poem'),
      title: SAMPLE_POEM.title,
      rawText: SAMPLE_POEM.rawText,
      dueDate: daysFromNow(7),
      fullAudioKey: null,
      fullAudioDuration: 0,
      stanzas: parsePoemText(SAMPLE_POEM.rawText, [], SAMPLE_POEM.symbols),
      progress: 0,
      stars: 0,
      completedModes: [],
      createdAt: new Date().toISOString()
    };
    setPoems((prev) => [newPoem, ...prev]);
    showToast('Beispiel-Gedicht eingefügt!');
  };

  const handleSavePoem = (poemData) => {
    if (editingPoemId) {
      setPoems((prev) => prev.map((p) => (p.id === editingPoemId ? { ...p, ...poemData } : p)));
      showToast('Gedicht & Tonspur gespeichert!');
    } else {
      setPoems((prev) => [
        {
          id: makeId('poem'),
          ...poemData,
          progress: 0,
          stars: 0,
          completedModes: [],
          createdAt: new Date().toISOString()
        },
        ...prev
      ]);
      showToast('Neues Gedicht gespeichert!');
    }
    setView('parent_dashboard');
  };

  return (
    <div className="min-h-screen bg-cream text-ink font-kid selection:bg-sun/40 flex flex-col">
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-ink text-white px-6 py-3 rounded-3xl shadow-xl flex items-center gap-3 text-lg font-bold kid-pop-in"
        >
          <Sparkles className="w-6 h-6 text-sun shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Versionsanzeige unten rechts (aus package.json) */}
      <div
        className="fixed right-3 z-40 pointer-events-none select-none text-xs font-bold text-ink/45"
        style={{ bottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        aria-label={`Version ${APP_VERSION}`}
      >
        ver.{APP_VERSION}
      </div>

      {celebrationData && (
        <CelebrationModal
          data={celebrationData}
          onClose={() => {
            player.stop();
            setCelebrationData(null);
            setView('mode_select');
          }}
        />
      )}

      <header className="sticky top-0 z-30 bg-cream/90 backdrop-blur-md border-b-2 border-sun/40 px-4 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <button onClick={goHome} className="flex items-center gap-3 group text-left rounded-3xl focus:outline-none focus-visible:ring-4 focus-visible:ring-sky/50">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-3xl bg-gradient-to-br from-sun to-coral flex items-center justify-center text-3xl shadow-md kid-hop group-hover:scale-105 transition-transform" aria-hidden="true">
              🦁
            </div>
            <div>
              <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink block leading-none">
                Gedichtkarte
              </span>
              {speechSetting ? (
                // Mit Sprachprüfung verlässt die Sprache beim Nachsprechen das Gerät
                <span className="text-xs sm:text-sm font-bold text-ink/70 flex items-center gap-1 mt-1">
                  <AlertTriangle className="w-4 h-4 text-coral" /> Sprachprüfung über Apple/Google aktiv
                </span>
              ) : (
                <span className="text-xs sm:text-sm font-bold text-emerald-800 flex items-center gap-1 mt-1">
                  <ShieldCheck className="w-4 h-4" /> Daten bleiben auf dem Gerät
                </span>
              )}
            </div>
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            {!inParentArea && (
              <div className="flex items-center gap-2 bg-sun/25 border-2 border-sun px-4 py-2 rounded-full shadow-sm" title="Gesammelte Sterne">
                <Star className="w-6 h-6 text-sun fill-sun" />
                <span className="font-extrabold text-ink text-lg sm:text-xl">{totalStars}</span>
              </div>
            )}

            {inParentArea ? (
              <button
                onClick={goHome}
                className="flex items-center gap-2 bg-mint hover:brightness-95 text-ink font-extrabold px-5 py-3 rounded-full shadow-sm transition-all active:scale-95 text-base"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Zum Kinderbereich</span>
              </button>
            ) : (
              <button
                onClick={() => {
                  player.stop();
                  setView('parent_gate');
                }}
                className="flex items-center gap-2 bg-white hover:bg-slate-50 border-2 border-ink/15 text-ink font-bold px-4 py-3 rounded-full transition-all active:scale-95 text-sm sm:text-base"
              >
                <Lock className="w-4 h-4 text-ink/70" />
                <span className="hidden sm:inline">Elternbereich</span>
                <span className="sm:hidden">Eltern</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {view === 'child_home' && (
          <ChildHomeView
            poems={poems}
            unlockedStickers={unlockedStickers}
            readingLevel={readingLevel}
            onSelectPoem={(poem) => {
              setSelectedPoemId(poem.id);
              setView('mode_select');
            }}
            onOpenParentGate={() => setView('parent_gate')}
          />
        )}

        {view === 'mode_select' && selectedPoem && (
          <ModeSelectView
            poem={selectedPoem}
            guidedOrderOnly={guidedOrderOnly}
            readingLevel={readingLevel}
            onBack={() => setView('child_home')}
            onSelectMode={(modeId) => {
              setSelectedModeId(modeId);
              setView('play_mode');
            }}
          />
        )}

        {view === 'play_mode' && selectedPoem && selectedModeId && (
          <PlayModeContainer
            poem={selectedPoem}
            modeId={selectedModeId}
            onBack={() => setView('mode_select')}
            onComplete={(stars) => handleCompleteSession(selectedPoem.id, selectedModeId, stars)}
            speechOn={speechOn}
          />
        )}

        {view === 'parent_gate' && (
          <ParentGate onSuccess={() => setView('parent_dashboard')} onCancel={() => setView('child_home')} />
        )}

        {view === 'parent_dashboard' && (
          <ParentDashboard
            poems={poems}
            guidedOrderOnly={guidedOrderOnly}
            onToggleGuidedOrder={setGuidedOrderOnly}
            readingLevel={readingLevel}
            onChangeReadingLevel={setReadingLevel}
            speechSetting={speechSetting}
            onChangeSpeech={setSpeechSetting}
            speechAvailable={speechRecognitionAvailable()}
            onResetAll={handleResetAll}
            onCreateNew={() => {
              setEditingPoemId(null);
              setView('parent_editor');
            }}
            onEditPoem={(poemId) => {
              setEditingPoemId(poemId);
              setView('parent_editor');
            }}
            onDeletePoem={handleDeletePoem}
            onQuickInsertSample={handleInsertSample}
          />
        )}

        {view === 'parent_editor' && (
          <ParentPoemEditor
            key={editingPoemId || 'new'}
            existingPoem={poems.find((p) => p.id === editingPoemId) || null}
            onSave={handleSavePoem}
            onCancel={() => setView('parent_dashboard')}
          />
        )}
      </main>
    </div>
  );
}

// ============================================================================
// 1. KINDER-STARTSEITE
// ============================================================================
function DueBadge({ dueDate }) {
  const days = daysUntil(dueDate);
  if (days === null || days < 0) return null;
  const label =
    days === 0 ? 'Heute ist Vortrag! 🎤' : days === 1 ? 'Morgen ist Vortrag!' : `Noch ${days} Tage bis zum Vortrag`;
  return (
    <span className="inline-flex items-center gap-1.5 bg-sky/25 text-ink text-sm font-extrabold px-3 py-1 rounded-full">
      <Calendar className="w-3 h-3" /> {label}
    </span>
  );
}

function ChildHomeView({ poems, unlockedStickers, readingLevel, onSelectPoem, onOpenParentGate }) {
  const visibleModeIds = modesForLevel(readingLevel).map((m) => m.id);
  const [playingPoemId, setPlayingPoemId] = useState(null);

  useEffect(() => () => player.stop(), []);

  const togglePlay = (poem) => {
    if (playingPoemId === poem.id) {
      player.stop();
      return;
    }
    player.playPoem(poem, {
      onEnd: () => setPlayingPoemId((cur) => (cur === poem.id ? null : cur))
    });
    setPlayingPoemId(poem.id);
  };

  return (
    <div className="space-y-8">
      <div className="bg-gradient-to-r from-sun/30 via-coral/15 to-sky/20 rounded-[2rem] p-5 sm:p-7 flex flex-col lg:flex-row items-center justify-between gap-5">
        <div className="flex items-center gap-4 text-center sm:text-left">
          <div className="text-6xl kid-hop" aria-hidden="true">👋</div>
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-ink">Hallo!</h1>
            <p className="text-ink/75 font-bold text-lg sm:text-xl mt-1">
              {poems.length > 0 ? 'Welches Gedicht möchtest du heute üben?' : 'Hier warten bald deine Gedichte auf dich!'}
            </p>
          </div>
        </div>

        <div className="bg-white rounded-3xl px-5 py-3 shadow-sm flex flex-col items-center sm:items-end">
          <span className="text-sm font-extrabold text-ink/70 mb-2 flex items-center gap-1.5">
            <Award className="w-5 h-5 text-coral" /> Deine Sticker ({unlockedStickers.length}/{STICKER_COLLECTION.length})
          </span>
          <div className="flex flex-wrap justify-center gap-2 text-3xl">
            {unlockedStickers.map((sticker) => (
              <span key={sticker} className="w-12 h-12 bg-cream rounded-2xl flex items-center justify-center kid-pop-in">
                {sticker}
              </span>
            ))}
          </div>
        </div>
      </div>

      {poems.length === 0 ? (
        <div className="bg-white rounded-[2rem] p-8 sm:p-12 text-center space-y-6 shadow-sm">
          <div className="w-28 h-28 mx-auto bg-sky/25 rounded-full flex items-center justify-center text-6xl kid-hop" aria-hidden="true">📖</div>
          <div className="max-w-md mx-auto space-y-2">
            <h2 className="text-3xl font-extrabold text-ink">Noch kein Gedicht da!</h2>
            <p className="text-ink/75 text-lg sm:text-xl font-bold leading-relaxed">
              Deine Eltern können dein Schulgedicht eingeben und direkt für dich einsprechen.
            </p>
          </div>
          <button
            onClick={onOpenParentGate}
            className="inline-flex items-center gap-3 bg-grape hover:brightness-95 text-white font-extrabold text-xl px-8 py-5 rounded-full shadow-md transition-all active:scale-95"
          >
            <Lock className="w-5 h-5" />
            <span>Elternbereich öffnen</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {poems.map((poem) => {
            const firstSymbol = poem.stanzas?.[0]?.lines?.[0]?.symbol || '📜';
            const totalLines = poem.stanzas?.reduce((acc, s) => acc + s.lines.length, 0) || 0;
            const isPlayingThis = playingPoemId === poem.id;
            const progress = progressPercent(poem.completedModes, visibleModeIds);

            return (
              <div
                key={poem.id}
                className="group bg-white hover:-translate-y-1 border-4 border-white shadow-md hover:shadow-xl rounded-[2rem] p-6 transition-all duration-300 flex flex-col justify-between gap-5"
              >
                <button
                  type="button"
                  onClick={() => onSelectPoem(poem)}
                  className="flex items-start gap-5 text-left rounded-3xl focus:outline-none focus-visible:ring-4 focus-visible:ring-sky/50 active:scale-[0.98] transition-transform"
                >
                  <span className="w-24 h-24 shrink-0 rounded-3xl bg-sky/20 flex items-center justify-center text-6xl group-hover:scale-110 transition-transform">
                    {firstSymbol}
                  </span>
                  <span className="flex-1 min-w-0 flex flex-col items-start gap-2">
                    {hasParentVoice(poem) && (
                      <span className="inline-flex items-center gap-1.5 bg-coral/20 text-ink text-sm font-extrabold px-3 py-1 rounded-full">
                        <Heart className="w-4 h-4 fill-coral text-coral" /> Von Mama/Papa 🎙️
                      </span>
                    )}
                    <span className="text-2xl sm:text-3xl font-extrabold text-ink line-clamp-2 leading-tight">
                      {poem.title}
                    </span>
                    <span className="text-base font-bold text-ink/60">
                      {poem.stanzas.length} {poem.stanzas.length === 1 ? 'Strophe' : 'Strophen'} • {totalLines} Zeilen
                    </span>
                    <DueBadge dueDate={poem.dueDate} />
                  </span>
                  <ChevronRight className="w-7 h-7 text-ink/40 shrink-0 self-center" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => togglePlay(poem)}
                  className={`w-full py-4 px-5 rounded-full font-extrabold text-lg flex items-center justify-center gap-3 transition-all active:scale-95 ${
                    isPlayingThis ? 'bg-coral text-white' : 'bg-sun hover:brightness-95 text-ink'
                  }`}
                >
                  {isPlayingThis ? (
                    <>
                      <Square className="w-5 h-5 fill-white" />
                      <span>Stopp</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-6 h-6" />
                      <span>Gedicht anhören</span>
                    </>
                  )}
                </button>

                <div className="space-y-2 pt-3 border-t-2 border-cream">
                  <div className="flex items-center justify-between text-base font-extrabold">
                    <span className="text-ink/70">Fortschritt: {progress}%</span>
                    <span className="flex items-center gap-1.5 text-ink">
                      <Star className="w-5 h-5 fill-sun text-sun" />
                      {poem.stars || 0} Sterne
                    </span>
                  </div>
                  <div className="w-full h-5 bg-cream rounded-full overflow-hidden p-1">
                    <div
                      className="h-full bg-gradient-to-r from-mint to-sky rounded-full transition-all duration-500"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. LERNMODUS-AUSWAHL
// ============================================================================
function ModeSelectView({ poem, guidedOrderOnly, readingLevel, onBack, onSelectMode }) {
  const [isPlayingFull, setIsPlayingFull] = useState(false);
  const category = readingLevel === 'reader' ? 'reader' : 'non_reader';
  const visibleModes = modesForLevel(readingLevel);

  useEffect(() => () => player.stop(), []);

  const toggleFullAudio = () => {
    if (isPlayingFull) {
      player.stop();
      return;
    }
    player.playPoem(poem, { onEnd: () => setIsPlayingFull(false) });
    setIsPlayingFull(true);
  };

  const completedModes = poem.completedModes || [];
  const nextRecommended = visibleModes.find((m) => !completedModes.includes(m.id)) || visibleModes[0];

  const renderModeCard = (mode) => {
    const IconComponent = mode.icon;
    const isCompleted = completedModes.includes(mode.id);
    const isRecommended = nextRecommended.id === mode.id && !isCompleted;
    const isLocked = guidedOrderOnly && !isCompleted && mode.order > nextRecommended.order;

    return (
      <div
        key={mode.id}
        className={`relative rounded-[2rem] border-4 transition-all flex items-stretch shadow-sm ${
          isLocked ? 'bg-slate-100 border-slate-200 opacity-60' : `${mode.color} hover:shadow-md`
        }`}
      >
        {isRecommended && (
          <span
            className="absolute -top-4 left-6 bg-coral text-white text-2xl px-3 py-0.5 rounded-full shadow-sm kid-hop"
            role="img"
            aria-label="Hier starten"
          >
            👉
          </span>
        )}

        <button
          type="button"
          disabled={isLocked}
          onClick={() => onSelectMode(mode.id)}
          className="flex-1 flex items-center gap-5 p-5 text-left rounded-[2rem] disabled:cursor-not-allowed focus:outline-none focus-visible:ring-4 focus-visible:ring-sky/50 enabled:active:scale-[0.98] transition-transform"
        >
          <span
            className={`w-16 h-16 sm:w-20 sm:h-20 rounded-3xl ${isLocked ? 'bg-slate-300' : mode.accent} flex items-center justify-center shrink-0 shadow-sm ${isRecommended ? 'kid-hop' : ''}`}
          >
            {isLocked ? <Lock className="w-8 h-8" /> : <IconComponent className="w-10 h-10" />}
          </span>
          <span className="flex flex-col">
            <span className="flex items-center gap-2">
              <span className="text-xl sm:text-2xl font-extrabold">{mode.title}</span>
              {isCompleted && (
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-mint text-ink" aria-label="geschafft">
                  <Check className="w-4 h-4 stroke-[3]" />
                </span>
              )}
            </span>
            <span className="text-sm sm:text-base opacity-85 font-medium mt-0.5">{mode.subtitle}</span>
          </span>
        </button>

        <div className="flex items-center pr-4">
          <button
            type="button"
            onClick={() => player.playText(`${mode.title}. ${mode.subtitle}`)}
            aria-label={`${mode.title} vorlesen`}
            className="w-14 h-14 rounded-full bg-white hover:bg-cream border-2 border-ink/15 flex items-center justify-center shrink-0 active:scale-90 transition-transform"
          >
            <Volume2 className="w-7 h-7 text-ink" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-[2rem] p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-sm">
        <div className="flex items-center gap-4">
          <button
            onClick={onBack}
            className="w-14 h-14 rounded-full bg-cream hover:bg-sun/30 flex items-center justify-center shrink-0 active:scale-95"
            aria-label="Zurück"
          >
            <ArrowLeft className="w-7 h-7 text-ink" />
          </button>
          <div className="space-y-1.5">
            {hasParentVoice(poem) && (
              <span className="inline-flex items-center gap-1.5 bg-coral/20 text-ink text-sm font-extrabold px-3 py-1 rounded-full">
                <Heart className="w-4 h-4 fill-coral text-coral" /> Von Mama/Papa 🎙️
              </span>
            )}
            <h1 className="text-3xl sm:text-4xl font-extrabold text-ink leading-tight">{poem.title}</h1>
            <DueBadge dueDate={poem.dueDate} />
          </div>
        </div>

        <button
          onClick={toggleFullAudio}
          aria-label={isPlayingFull ? 'Stopp' : 'Gedicht komplett anhören'}
          className={`flex items-center justify-center gap-3 px-7 py-5 rounded-full font-extrabold text-lg shadow-md transition-all active:scale-95 ${
            isPlayingFull ? 'bg-coral text-white kid-wiggle' : 'bg-sun hover:brightness-95 text-ink'
          }`}
        >
          {isPlayingFull ? (
            <>
              <Square className="w-6 h-6 fill-white" />
              <span>Stopp</span>
            </>
          ) : (
            <>
              <Volume2 className="w-7 h-7" />
              <span>Gedicht anhören</span>
            </>
          )}
        </button>
      </div>

      <section className="space-y-4">
        <div className="flex items-center gap-3 px-1">
          <span className="text-4xl kid-hop" aria-hidden="true">{category === 'reader' ? '📖' : '👂'}</span>
          <h2 className="text-xl sm:text-2xl font-extrabold text-ink">
            {category === 'reader' ? 'Mit Wörtern & Text' : 'Mit Bildern & Hören (ohne Lesen)'}
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleModes.map(renderModeCard)}
        </div>
      </section>
    </div>
  );
}

// ============================================================================
// 3. SPIELMODI
// ============================================================================
function PlayModeContainer({ poem, modeId, onBack, onComplete, speechOn }) {
  const mode = LEARNING_MODES.find((m) => m.id === modeId);
  const allLines = useMemo(() => poem.stanzas.flatMap((s) => s.lines), [poem.stanzas]);

  // Bewusst ohne Abhängigkeit vom Gedicht-Objekt: Das wird nach jedem Abschluss neu erzeugt
  // (Sterne gespeichert). Eine neue Funktion würde sonst die laufende Übung neu starten.
  const onPlayLine = useCallback((line, cbs) => {
    player.playLine(line, cbs);
  }, []);

  // Während das Kind aufnimmt, ist „Anweisung vorlesen“ gesperrt (sonst würde sie mit aufgenommen)
  const [childRecording, setChildRecording] = useState(false);

  // Verhindert doppelte Belohnung durch Doppeltipp
  const completedRef = useRef(false);
  const complete = useCallback(
    (stars = 3) => {
      if (completedRef.current) return;
      completedRef.current = true;
      onComplete(stars);
    },
    [onComplete]
  );

  useEffect(() => () => player.stop(), []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 bg-white rounded-[2rem] p-4 shadow-sm">
        <button
          onClick={onBack}
          aria-label="Zurück"
          className="flex items-center gap-2 px-5 py-3 rounded-full bg-cream hover:bg-sun/30 font-extrabold text-ink active:scale-95"
        >
          <ArrowLeft className="w-6 h-6" />
          <span className="hidden sm:inline">Zurück</span>
        </button>
        <div className="text-center min-w-0">
          <span className="text-sm font-bold text-ink/55 block truncate">{poem.title}</span>
          <h1 className="text-xl sm:text-2xl font-extrabold text-ink">{mode?.title}</h1>
        </div>
        {MODE_INSTRUCTIONS[modeId] ? (
          <button
            type="button"
            onClick={() => player.playText(MODE_INSTRUCTIONS[modeId])}
            disabled={childRecording}
            aria-label="Anweisung vorlesen"
            className="w-14 h-14 rounded-full bg-sky/25 hover:bg-sky/40 flex items-center justify-center shrink-0 active:scale-95 disabled:opacity-40"
          >
            <Volume2 className="w-7 h-7 text-ink" />
          </button>
        ) : (
          <div className="w-12" />
        )}
      </div>

      {allLines.length === 0 ? (
        <div className="bg-white rounded-[2rem] p-8 text-center font-extrabold text-ink/70 shadow-sm">
          Dieses Gedicht hat noch keine Zeilen.
        </div>
      ) : (
        <>
          {modeId === 'listen_repeat' && (
            <ModeListenAndRepeat
              lines={allLines}
              onPlayLine={onPlayLine}
              onComplete={complete}
              speechOn={speechOn}
              onRecordingChange={setChildRecording}
            />
          )}
          {modeId === 'picture_puzzle' && <ModePicturePuzzle stanzas={poem.stanzas} onPlayLine={onPlayLine} onComplete={complete} />}
          {modeId === 'recite_help' && <ModeReciteWithHelp lines={allLines} onPlayLine={onPlayLine} onComplete={complete} />}
          {modeId === 'fade_out' && <ModeFadeOut lines={allLines} onPlayLine={onPlayLine} onComplete={complete} />}
          {modeId === 'cloze' && <ModeClozeTest lines={allLines} onPlayLine={onPlayLine} onComplete={complete} />}
          {modeId === 'sort_lines' && <ModeSortLines stanzas={poem.stanzas} onPlayLine={onPlayLine} onComplete={complete} />}
        </>
      )}
    </div>
  );
}

// --- MODUS 1: HÖREN & NACHSPRECHEN ---
function ModeListenAndRepeat({ lines, onPlayLine, onComplete, speechOn, onRecordingChange }) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [phase, setPhase] = useState('listening');
  const [isPlaying, setIsPlaying] = useState(false);
  // Auswertung: idle | recording | checking | selfcheck | ok | retry | gaveUp
  const [check, setCheck] = useState('idle');
  const [lineFails, setLineFails] = useState(0);
  const failsRef = useRef(0);
  const speechRef = useRef(null);
  const startingRef = useRef(false);
  const lineToken = useRef(0);
  const handleNextRef = useRef(null);
  const later = useSafeTimeout();
  // Aufnahme des Kindes: nur für die aktuelle Zeile im Speicher, nie dauerhaft gespeichert
  const [childUrl, setChildUrl] = useState(null);
  const [micMessage, setMicMessage] = useState(null);
  const childUrlRef = useRef(null);
  const childAudioRef = useRef(null);
  const recorder = useRecorder();
  const currentLine = lines[currentIndex];

  const dropChildRecording = useCallback(() => {
    if (childUrlRef.current) URL.revokeObjectURL(childUrlRef.current);
    childUrlRef.current = null;
    setChildUrl(null);
  }, []);

  // Sprachprüfung an: Nur die Spracherkennung hört zu, es läuft KEINE Aufnahme gleichzeitig.
  // Auf dem iPad teilen sich Aufnahme und Spracherkennung sonst das Mikrofon, und beide bekommen
  // fast nichts (leise Aufnahme, „Ich konnte dich nicht hören“).
  const [recognizing, setRecognizing] = useState(false);
  const listeningNow = recorder.isRecording || recognizing;

  // Zuhören beenden und das Nachsprechen auswerten
  const stopAndCheck = async () => {
    // Zähler merken: Tippt das Kind währenddessen etwas anderes, wird dieses Ergebnis verworfen
    const token = lineToken.current;
    const usedRecognition = recognizing;
    setCheck('checking');
    let rec = null;
    let spoken = null;
    if (usedRecognition) {
      setRecognizing(false);
      spoken = speechRef.current ? await speechRef.current.stop() : null;
    } else {
      rec = await recorder.stop();
    }
    speechRef.current = null;
    if (lineToken.current !== token) return;
    if (!usedRecognition && !rec) {
      setCheck('idle');
      setMicMessage('Die Aufnahme war zu kurz. Versuch es noch einmal.');
      return;
    }
    if (rec) {
      dropChildRecording();
      const url = URL.createObjectURL(rec.blob);
      childUrlRef.current = url;
      setChildUrl(url);
    }

    const text = spoken?.text || '';
    if (!usedRecognition) {
      // Ohne Spracherkennung bestätigt das Kind selbst (und kann sich die Aufnahme anhören)
      setCheck('selfcheck');
      return;
    }
    if (!text) {
      setCheck('selfcheck');
      setMicMessage('Ich konnte dich nicht hören. Versuch es noch einmal oder tippe „Ich habe es gesagt“.');
      return;
    }
    if (isSpeechPass(text, currentLine.text)) {
      setCheck('ok');
      setMicMessage(null);
      player.playText('Super, das hast du toll gesagt!');
      // Nur weiterschalten, wenn das Kind inzwischen nichts anderes getippt hat
      later(() => {
        if (lineToken.current === token && handleNextRef.current) handleNextRef.current();
      }, 2200);
      return;
    }
    failsRef.current += 1;
    const fails = lineFails + 1;
    setLineFails(fails);
    if (fails < 3) {
      setCheck('retry');
      player.playText('Fast! Hör noch einmal zu.', {
        // Nicht erneut vorspielen, wenn die Ansage unterbrochen wurde (z. B. durch „Nochmal“)
        onEnd: (interrupted) => {
          if (interrupted || lineToken.current !== token) return;
          later(() => {
            if (lineToken.current === token) replayLine();
          }, TTS_TO_AUDIO_GAP_MS);
        }
      });
    } else {
      setCheck('gaveUp');
      player.playText('Du hast es gleich! Du schaffst das.');
    }
  };

  const startChildRecording = async () => {
    // Doppeltipps während der Mikrofon-Freigabe ignorieren (sonst laufen zwei Aufnahmen)
    if (startingRef.current || recorder.isRecording || recognizing) return;
    startingRef.current = true;
    // Neue Aktion: alle noch ausstehenden Schritte (Wiederholung, Weiterschalten) ungültig machen
    lineToken.current += 1;
    setMicMessage(null);
    player.stop();
    childAudioRef.current?.pause();
    dropChildRecording();
    // Sprachprüfung an: nur Spracherkennung starten (noch in der Tipp-Geste, wichtig für iOS)
    let speechErr = null;
    if (speechOn) {
      const check = createSpeechCheck();
      speechErr = check.start();
      if (!speechErr) {
        speechRef.current = check;
        setRecognizing(true);
        setCheck('recording');
        startingRef.current = false;
        return;
      }
      // Spracherkennung geht nicht: normal aufnehmen, damit das Kind nicht festhängt
    }
    setCheck('recording');
    let err = null;
    try {
      err = await recorder.start(currentLine.id);
    } catch (e) {
      err = `Das Mikrofon ist nicht verfügbar (${e?.name || 'Fehler'}). Du kannst trotzdem weitermachen.`;
    } finally {
      startingRef.current = false;
    }
    if (err) {
      speechRef.current?.abort();
      speechRef.current = null;
      setCheck('idle');
      setMicMessage(err);
      return;
    }
    if (speechErr) setMicMessage(`${speechErr} Du kannst „Ich habe es gesagt“ tippen.`);
  };

  const handleMicTap = () => {
    if (listeningNow) stopAndCheck();
    else startChildRecording();
  };

  const playChildRecording = () => {
    if (!childUrlRef.current) return;
    player.stop();
    childAudioRef.current?.pause();
    const audio = new Audio(childUrlRef.current);
    childAudioRef.current = audio;
    audio.play().catch(() => setMicMessage('Die Aufnahme kann hier nicht abgespielt werden.'));
  };

  // Beim Verlassen der Übung: Aufnahme und Wiedergabe aufräumen
  useEffect(
    () => () => {
      if (childUrlRef.current) URL.revokeObjectURL(childUrlRef.current);
      childUrlRef.current = null;
      childAudioRef.current?.pause();
    },
    []
  );

  // Ablauf per Sprache: „Hör gut zu!“ → Zeile → „Jetzt bist du dran!“
  const playCurrentLine = useCallback(() => {
    const token = ++lineToken.current;
    const toSpeaking = () => {
      if (lineToken.current === token) setPhase('speaking');
    };
    setPhase('listening');
    setIsPlaying(true);
    setCheck('idle');
    // Die Mikrofon-Phase hängt nicht allein an Audio- oder Sprach-Endsignalen (auf iPad unzuverlässig).
    // Wartezeit nach Zeilenlänge, damit der Knopf nicht mitten in eine lange Zeile kommt.
    later(toSpeaking, speakingFallbackMs(currentLine));
    player.playText('Hör gut zu!', {
      onEnd: (interrupted) => {
        if (interrupted) {
          setIsPlaying(false);
          return;
        }
        // Kurze Pause: iOS dämpft anderen Ton, solange die Systemstimme spricht, und regelt danach
        // langsam hoch. Ohne Pause beginnt die Eltern-Aufnahme leise und wird erst dann laut.
        later(() => {
          if (lineToken.current !== token) return;
          onPlayLine(currentLine, {
            onEnd: (lineInterrupted) => {
              setIsPlaying(false);
              if (lineInterrupted) return;
              toSpeaking();
              player.playText('Jetzt bist du dran! Sprich es laut nach!');
            }
          });
        }, TTS_TO_AUDIO_GAP_MS);
      }
    });
  }, [currentLine, onPlayLine, later]);

  // Nach einem Fehlversuch: Zeile erneut vorspielen, danach wieder Aufnahme
  const replayLine = () => {
    const token = ++lineToken.current;
    const toSpeaking = () => {
      if (lineToken.current === token) setPhase('speaking');
    };
    dropChildRecording();
    setPhase('listening');
    setCheck('idle');
    setIsPlaying(true);
    later(toSpeaking, speakingFallbackMs(currentLine));
    onPlayLine(currentLine, {
      onEnd: (interrupted) => {
        setIsPlaying(false);
        if (interrupted) return;
        toSpeaking();
      }
    });
  };

  // Nur beim Start und bei einem Zeilenwechsel automatisch vorspielen – nicht, wenn sich
  // eine Funktion neu bildet (sonst startet die Übung z. B. hinter dem Belohnungs-Fenster neu).
  const playCurrentLineRef = useRef(playCurrentLine);
  playCurrentLineRef.current = playCurrentLine;
  useEffect(() => {
    playCurrentLineRef.current();
  }, [currentIndex]);

  // Laufende Aufnahme verwerfen und die Aufnahme dieser Zeile löschen
  const discardChild = async () => {
    lineToken.current += 1;
    speechRef.current?.abort();
    speechRef.current = null;
    setRecognizing(false);
    if (recorder.isRecording) await recorder.stop();
    childAudioRef.current?.pause();
    dropChildRecording();
    setMicMessage(null);
  };

  // „Nochmal hören“ und Tipp auf das große Bild: laufende Aufnahme verwerfen, dann neu vorspielen
  const replayFromStart = async () => {
    await discardChild();
    playCurrentLine();
  };

  // Der Rahmen (Kopfzeile) soll während einer Aufnahme nichts vorlesen, sonst wird es mit aufgenommen
  useEffect(() => {
    if (onRecordingChange) onRecordingChange(listeningNow || check === 'recording');
  }, [listeningNow, check, onRecordingChange]);

  // „Fertig“, „Weiter“ und „Ich habe es gesagt“ funktionieren auch ohne Aufnahme
  const handleNext = async () => {
    player.stop();
    await discardChild();
    setLineFails(0);
    if (currentIndex + 1 < lines.length) setCurrentIndex((i) => i + 1);
    else onComplete(speechOn ? calcStars(failsRef.current, lines.length) : 3);
  };
  handleNextRef.current = handleNext;

  const showNext = !speechOn || check === 'selfcheck' || check === 'gaveUp';

  return (
    <div className="bg-white rounded-[2rem] p-6 sm:p-10 text-center space-y-7 shadow-sm">
      <div className="flex flex-wrap justify-center gap-2" aria-label={`Zeile ${currentIndex + 1} von ${lines.length}`}>
        {lines.map((line, idx) => (
          <div
            key={line.id}
            className={`h-4 rounded-full transition-all ${
              idx === currentIndex ? 'w-12 bg-sun' : idx < currentIndex ? 'w-4 bg-mint' : 'w-4 bg-cream border border-ink/10'
            }`}
          />
        ))}
      </div>

      <div className="py-2">
        <button
          onClick={replayFromStart}
          aria-label="Nochmal anhören"
          className={`w-40 h-40 sm:w-52 sm:h-52 mx-auto rounded-full flex items-center justify-center text-8xl sm:text-9xl shadow-lg transition-all ${
            isPlaying ? 'bg-sun scale-105 kid-wiggle' : 'bg-cream border-8 border-sun hover:scale-105'
          }`}
        >
          {currentLine.symbol}
        </button>
      </div>

      <p className="text-3xl sm:text-4xl font-extrabold text-ink max-w-lg mx-auto leading-snug">„{currentLine.text}“</p>

      <div className="min-h-[84px] flex flex-col items-center justify-center gap-4" aria-live="polite">
        {phase === 'listening' ? (
          <div className="inline-flex items-center gap-3 bg-sky text-white px-8 py-4 rounded-full font-extrabold text-xl animate-pulse">
            <Headphones className="w-7 h-7" />
            <span>Hör gut zu!</span>
          </div>
        ) : (
          <>
            {check === 'ok' ? (
              <div className="inline-flex items-center gap-3 bg-mint text-ink px-8 py-4 rounded-full font-extrabold text-2xl kid-pop-in">
                <span className="text-4xl" aria-hidden="true">✅</span>
                <span>Super!</span>
              </div>
            ) : check === 'retry' ? (
              <div className="inline-flex items-center gap-3 bg-sun text-ink px-8 py-4 rounded-full font-extrabold text-xl kid-wiggle">
                <span className="text-4xl" aria-hidden="true">🙉</span>
                <span>Fast! Hör noch einmal zu.</span>
              </div>
            ) : check === 'gaveUp' ? (
              <div className="inline-flex items-center gap-3 bg-coral text-white px-8 py-4 rounded-full font-extrabold text-xl">
                <span className="text-4xl" aria-hidden="true">💪</span>
                <span>Du hast es gleich!</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-3 bg-mint text-ink px-8 py-4 rounded-full font-extrabold text-xl kid-pop-in">
                <Mic className="w-7 h-7 kid-hop" />
                <span>Jetzt du!</span>
              </div>
            )}

            {micMessage && (
              <div role="alert" className="inline-flex items-center gap-2 bg-sun/30 text-ink px-5 py-3 rounded-2xl font-bold text-base">
                <AlertTriangle className="w-6 h-6 shrink-0" />
                <span>{micMessage}</span>
              </div>
            )}

            {check === 'checking' ? (
              <p className="font-extrabold text-ink text-lg">Ich höre dir zu …</p>
            ) : check === 'ok' ? null : !childUrl ? (
              listeningNow ? (
                <button
                  type="button"
                  onClick={handleMicTap}
                  aria-label="Aufnahme beenden"
                  className="w-32 h-32 rounded-full bg-coral text-white flex items-center justify-center shadow-lg animate-pulse"
                >
                  <Square className="w-12 h-12 fill-white" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleMicTap}
                  aria-label="Aufnahme starten"
                  className="w-32 h-32 rounded-full bg-coral text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-transform"
                >
                  <Mic className="w-14 h-14" />
                </button>
              )
            ) : (
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={playChildRecording}
                  className="inline-flex items-center gap-2 bg-sky text-white font-extrabold text-lg px-6 py-4 rounded-full active:scale-95 transition-all"
                >
                  <Play className="w-6 h-6 fill-white" />
                  <span>Hör dir an, wie du klingst</span>
                </button>
                <button
                  type="button"
                  onClick={startChildRecording}
                  className="inline-flex items-center gap-2 bg-cream text-ink font-extrabold text-lg px-6 py-4 rounded-full border-2 border-ink/10 active:scale-95 transition-all"
                >
                  <RefreshCw className="w-6 h-6" />
                  <span>Nochmal</span>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
        <button
          onClick={replayFromStart}
          aria-label="Nochmal hören"
          className="w-full sm:w-auto flex items-center justify-center gap-3 bg-cream hover:bg-sun/30 text-ink font-extrabold text-xl px-7 py-5 rounded-full border-2 border-ink/10 active:scale-95 transition-all"
        >
          <RefreshCw className="w-6 h-6" />
          <span>Nochmal hören</span>
        </button>
        {showNext && (
          <button
            onClick={handleNext}
            aria-label={check === 'selfcheck' ? 'Ich habe es gesagt' : currentIndex + 1 < lines.length ? 'Weiter' : 'Fertig'}
            className="w-full sm:w-auto flex items-center justify-center gap-3 bg-mint hover:brightness-95 text-ink font-extrabold text-2xl px-10 py-5 rounded-full shadow-md active:scale-95 transition-all"
          >
            <Check className="w-7 h-7 stroke-[3]" />
            <span>
              {check === 'selfcheck' ? 'Ich habe es gesagt' : currentIndex + 1 < lines.length ? 'Weiter' : 'Fertig!'}
            </span>
            <ChevronRight className="w-7 h-7" />
          </button>
        )}
      </div>
    </div>
  );
}

// --- MODUS 2: BILDER-PUZZLE ---
function ModePicturePuzzle({ stanzas, onPlayLine, onComplete }) {
  const [stanzaIndex, setStanzaIndex] = useState(0);
  const mistakesRef = useRef(0);
  const totalLines = useMemo(() => stanzas.reduce((n, s) => n + s.lines.length, 0), [stanzas]);

  const handleSolved = () => {
    if (stanzaIndex + 1 < stanzas.length) setStanzaIndex((i) => i + 1);
    else onComplete(calcStars(mistakesRef.current, totalLines));
  };

  return (
    <PuzzleStanza
      key={stanzas[stanzaIndex].id}
      stanza={stanzas[stanzaIndex]}
      stanzaIndex={stanzaIndex}
      stanzaCount={stanzas.length}
      onPlayLine={onPlayLine}
      onMistake={() => {
        mistakesRef.current += 1;
      }}
      onSolved={handleSolved}
    />
  );
}

function PuzzleStanza({ stanza, stanzaIndex, stanzaCount, onPlayLine, onMistake, onSolved }) {
  const targetLines = stanza.lines;
  const [shuffled, setShuffled] = useState(() => shuffleDifferent(targetLines));
  const [solvedIds, setSolvedIds] = useState([]);
  const [hintId, setHintId] = useState(null);
  const later = useSafeTimeout();
  const done = solvedIds.length === targetLines.length;
  // Kacheln mittig: Spaltenzahl und Breite nach Anzahl der Zeilen der Strophe
  const cols = Math.min(targetLines.length, 4);
  const gridCols = cols <= 1 ? 'grid-cols-1' : cols === 2 ? 'grid-cols-2' : cols === 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4';
  const gridMaxWidth = `${cols * 11}rem`;

  // Anweisung je Strophe vorlesen
  useEffect(() => {
    player.playText(MODE_INSTRUCTIONS.picture_puzzle);
    return undefined;
  }, []);

  const place = (tapped) => {
    if (done || solvedIds.includes(tapped.id)) return;
    const expected = targetLines[solvedIds.length];
    // Gleiche Bilder sind für das Kind nicht zu unterscheiden: beide gelten als richtig.
    // Dann wird die erwartete Zeile gelegt und die Kacheln werden getauscht.
    let line = tapped;
    if (tapped.id !== expected.id && tapped.symbol === expected.symbol) {
      line = expected;
      setShuffled((prev) => prev.map((l) => (l.id === tapped.id ? expected : l.id === expected.id ? tapped : l)));
    }
    if (line.id === expected.id) {
      const next = [...solvedIds, line.id];
      setSolvedIds(next);
      setHintId(null);
      if (next.length === targetLines.length) {
        // Die letzte Zeile ausklingen lassen, bevor die nächste Strophe ihre Anweisung vorliest
        let finished = false;
        const finishStanza = () => {
          if (finished) return;
          finished = true;
          onSolved();
        };
        onPlayLine(line, { onEnd: () => later(finishStanza, 400) });
        later(finishStanza, 15000); // falls kein Endsignal kommt
      } else {
        onPlayLine(line);
      }
    } else {
      onMistake();
      player.playText('Noch nicht. Hör dir die Bilder nochmal an!');
      setHintId(line.id);
      later(() => setHintId((cur) => (cur === line.id ? null : cur)), 900);
    }
  };

  return (
    <div className="bg-white rounded-[2rem] p-6 sm:p-8 space-y-7 shadow-sm">
      <div className="text-center space-y-2">
        <span className="inline-block text-base font-extrabold text-ink bg-mint/30 px-4 py-1 rounded-full">
          {stanzaIndex + 1} / {stanzaCount}
        </span>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ink">
          {solvedIds.length === 0 ? 'Welches Bild kommt zuerst?' : done ? 'Geschafft!' : 'Welches Bild kommt als Nächstes?'}
        </h2>
        <p className="text-ink/65 font-bold text-lg">Tippe auf 🔊 zum Hören, dann auf das nächste Bild.</p>
      </div>

      <div className="bg-cream rounded-[1.5rem] p-4 sm:p-5">
        <div className={`grid gap-3 mx-auto ${gridCols}`} style={{ maxWidth: gridMaxWidth }}>
          {targetLines.map((line, idx) => {
            const isSolved = solvedIds.includes(line.id);
            return (
              <div
                key={line.id}
                className={`h-32 rounded-3xl border-4 flex flex-col items-center justify-center p-2 transition-all ${
                  isSolved ? 'bg-white border-mint kid-pop-in' : 'bg-white/60 border-dashed border-ink/20'
                }`}
              >
                {isSolved ? (
                  <>
                    <span className="text-5xl">{line.symbol}</span>
                    <span className="text-sm font-bold text-ink/70 text-center line-clamp-1 mt-1">{line.text}</span>
                  </>
                ) : (
                  <span className="text-3xl font-extrabold text-ink/35">{idx + 1}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="min-h-[48px] text-center" aria-live="polite">
        {hintId && (
          <span className="inline-flex items-center gap-2 bg-sun text-ink font-extrabold px-5 py-2.5 rounded-full text-lg kid-wiggle">
            🙉 Noch nicht – hör nochmal zu!
          </span>
        )}
      </div>

      <div className={`grid gap-4 mx-auto ${gridCols}`} style={{ maxWidth: gridMaxWidth }}>
        {shuffled.map((line) => {
          const isUsed = solvedIds.includes(line.id);
          const isWiggling = hintId === line.id;
          return (
            <div
              key={line.id}
              className={`rounded-[1.75rem] border-4 flex flex-col overflow-hidden transition-all ${
                isUsed
                  ? 'opacity-25 bg-cream border-transparent scale-95'
                  : isWiggling
                  ? 'bg-sun/30 border-sun kid-wiggle'
                  : 'bg-white border-sky/40 shadow-md'
              }`}
            >
              <button
                type="button"
                disabled={isUsed}
                onClick={() => place(line)}
                aria-label={`Bild ${line.symbol} als nächstes legen`}
                className="h-32 flex items-center justify-center text-7xl enabled:hover:bg-sky/10 enabled:active:scale-95 transition-all"
              >
                {line.symbol}
              </button>
              <button
                type="button"
                disabled={isUsed}
                onClick={() => onPlayLine(line)}
                aria-label="Anhören"
                className="flex items-center justify-center gap-2 text-base font-extrabold text-ink bg-sky/25 enabled:hover:bg-sky/40 py-3"
              >
                <Volume2 className="w-6 h-6" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// --- MODUS 3: AUFSAGEN MIT HILFE ---
function ModeReciteWithHelp({ lines, onPlayLine, onComplete }) {
  const [revealedIds, setRevealedIds] = useState([]);
  const [activeLineId, setActiveLineId] = useState(null);

  // Anweisung beim Öffnen vorlesen
  useEffect(() => {
    player.playText(MODE_INSTRUCTIONS.recite_help);
    return undefined;
  }, []);

  const handleHelpTap = (line) => {
    if (!revealedIds.includes(line.id)) setRevealedIds((prev) => [...prev, line.id]);
    onPlayLine(line, {
      onEnd: () => setActiveLineId((cur) => (cur === line.id ? null : cur))
    });
    setActiveLineId(line.id);
  };

  return (
    <div className="bg-white rounded-[2rem] p-6 sm:p-8 space-y-7 shadow-sm">
      <div className="text-center space-y-2">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ink">Sag das Gedicht laut auf!</h2>
        <p className="text-ink/65 font-bold text-lg">Tippe auf ein Bild, wenn du nicht weiterweißt.</p>
      </div>

      <div className="space-y-4">
        {lines.map((line, idx) => {
          const isRevealed = revealedIds.includes(line.id);
          const isPlaying = activeLineId === line.id;
          return (
            <button
              key={line.id}
              onClick={() => handleHelpTap(line)}
              aria-label={`Zeile ${idx + 1} anhören`}
              className={`w-full flex items-center gap-4 p-4 rounded-[1.75rem] border-4 text-left transition-all active:scale-[0.98] ${
                isPlaying ? 'bg-sky/30 border-sky kid-wiggle' : 'bg-cream hover:bg-sky/15 border-transparent'
              }`}
            >
              <span className="w-12 h-12 rounded-full bg-white flex items-center justify-center font-extrabold text-xl text-ink shrink-0 shadow-sm">
                {idx + 1}
              </span>
              <span className="text-5xl shrink-0">{line.symbol}</span>
              <span className="flex-1">
                {isRevealed ? (
                  <span className="block text-xl sm:text-2xl font-extrabold text-ink">{line.text}</span>
                ) : (
                  <span className="text-lg font-extrabold text-ink/70 flex items-center gap-2">
                    <Volume2 className="w-7 h-7" /> Hilfe
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <div className="pt-2 text-center">
        <button
          onClick={() => onComplete(revealedIds.length === 0 ? 3 : revealedIds.length <= Math.ceil(lines.length / 3) ? 2 : 1)}
          aria-label="Ich habe es aufgesagt"
          className="inline-flex items-center gap-3 bg-mint hover:brightness-95 text-ink font-extrabold text-2xl px-10 py-5 rounded-full shadow-md active:scale-95 transition-all"
        >
          <Check className="w-8 h-8 stroke-[3]" />
          <span>Geschafft!</span>
        </button>
      </div>
    </div>
  );
}

// --- MODUS 4: WÖRTER-ZAUBER ---
function maskWord(word, mode) {
  const { lead, core, trail } = splitWord(word);
  if (!core) return word;
  if (mode === 'blank') return `${lead}${'_'.repeat(Math.max(3, Math.min(6, core.length)))}${trail}`;
  return `${lead}${core.charAt(0)}${'_'.repeat(Math.max(2, Math.min(5, core.length - 1)))}${trail}`;
}

function ModeFadeOut({ lines, onPlayLine, onComplete }) {
  const [stage, setStage] = useState(1);

  const renderMaskedLine = (text, lineIdx) =>
    text
      .split(/\s+/)
      .map((word, wIdx) => {
        if (stage === 1) return word;
        if (stage === 2) return (wIdx + lineIdx) % 2 === 1 ? maskWord(word, 'blank') : word;
        return maskWord(word, 'initial');
      })
      .join(' ');

  return (
    <div className="bg-white rounded-[2rem] p-6 sm:p-8 space-y-6 shadow-sm">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-b-2 border-cream pb-5">
        <div className="space-y-1">
          <span className="text-base font-extrabold text-grape">Stufe {stage} von 3</span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-ink">
            {stage === 1 && 'Lies das Gedicht einmal laut'}
            {stage === 2 && 'Hokuspokus! Wörter sind weg'}
            {stage === 3 && 'Meister-Stufe!'}
          </h2>
        </div>
        <div className="flex gap-2">
          {[1, 2, 3].map((s) => (
            <button
              key={s}
              onClick={() => setStage(s)}
              aria-label={`Stufe ${s}`}
              className={`w-14 h-14 rounded-full font-extrabold text-xl ${stage === s ? 'bg-grape text-white' : 'bg-grape/15 text-ink'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4 py-1">
        {lines.map((line, idx) => (
          <div key={line.id} className="flex items-center gap-4 bg-cream p-4 rounded-[1.75rem]">
            <span className="text-5xl shrink-0">{line.symbol}</span>
            <p className="flex-1 text-xl sm:text-2xl font-extrabold text-ink tracking-wide leading-snug">{renderMaskedLine(line.text, idx)}</p>
            <button
              type="button"
              onClick={() => onPlayLine(line)}
              aria-label="Zeile anhören"
              className="w-14 h-14 rounded-full bg-white border-2 border-grape/30 flex items-center justify-center shrink-0 hover:bg-grape/15 active:scale-90"
            >
              <Volume2 className="w-7 h-7 text-ink" />
            </button>
          </div>
        ))}
      </div>

      <div className="text-center pt-2">
        <button
          onClick={() => (stage < 3 ? setStage((s) => s + 1) : onComplete(3))}
          aria-label={stage < 3 ? 'Mehr Wörter wegzaubern' : 'Fertig'}
          className="inline-flex items-center gap-3 bg-grape hover:brightness-95 text-white font-extrabold text-xl px-9 py-5 rounded-full shadow-md active:scale-95 transition-all"
        >
          <Sparkles className="w-7 h-7" />
          <span>{stage < 3 ? 'Mehr weg!' : 'Super!'}</span>
        </button>
      </div>
    </div>
  );
}

// --- MODUS 5: LÜCKENTEXT ---
function buildClozeOptions(lines, currentIdx, target) {
  const t = target.toLowerCase();
  const pool = [];
  const add = (w) => {
    if (w && w.toLowerCase() !== t && !pool.some((p) => p.toLowerCase() === w.toLowerCase())) pool.push(w);
  };
  shuffle(lines.filter((_, i) => i !== currentIdx).map((l) => splitLastWord(l.text).target)).forEach(add);
  if (pool.length < 2) {
    shuffle(
      lines.flatMap((l) => l.text.split(/\s+/)).map((w) => splitWord(w).core).filter((w) => w.length > 2)
    ).forEach(add);
  }
  if (pool.length < 2) shuffle(FALLBACK_WORDS).forEach(add);
  return shuffle([target, ...pool.slice(0, 2)]);
}

function ModeClozeTest({ lines, onPlayLine, onComplete }) {
  const clozeLines = useMemo(() => lines.filter((l) => splitLastWord(l.text).target), [lines]);
  const [lineIndex, setLineIndex] = useState(0);
  const [shake, setShake] = useState(null);
  const [solved, setSolved] = useState(false);
  const mistakesRef = useRef(0);
  const later = useSafeTimeout();

  const currentLine = clozeLines[lineIndex];
  const parts = useMemo(() => (currentLine ? splitLastWord(currentLine.text) : null), [currentLine]);
  const options = useMemo(
    () => (parts ? buildClozeOptions(clozeLines, lineIndex, parts.target) : []),
    [clozeLines, lineIndex, parts]
  );

  useEffect(() => {
    if (clozeLines.length === 0) onComplete(3);
  }, [clozeLines.length, onComplete]);

  if (!currentLine) return null;

  const handleChoice = (word) => {
    if (solved) return;
    if (word === parts.target) {
      setSolved(true);
      onPlayLine(currentLine);
      later(() => {
        if (lineIndex + 1 < clozeLines.length) {
          setLineIndex((i) => i + 1);
          setSolved(false);
        } else {
          onComplete(calcStars(mistakesRef.current, clozeLines.length));
        }
      }, 1300);
    } else {
      mistakesRef.current += 1;
      setShake(word);
      later(() => setShake((cur) => (cur === word ? null : cur)), 700);
    }
  };

  return (
    <div className="bg-white rounded-[2rem] p-6 sm:p-8 text-center space-y-6 shadow-sm">
      <span className="inline-block text-base font-extrabold text-ink bg-coral/25 px-4 py-1 rounded-full">
        {lineIndex + 1} / {clozeLines.length}
      </span>

      <div className="text-7xl kid-hop">{currentLine.symbol}</div>

      <div className="bg-cream rounded-[1.75rem] p-6 sm:p-8">
        <p className="text-2xl sm:text-3xl font-extrabold text-ink leading-relaxed">
          {parts.prefix} {parts.lead}
          <span
            className={`inline-block min-w-[120px] border-b-8 border-dashed px-2 rounded-lg ${
              solved ? 'border-mint text-ink bg-mint/25' : 'border-coral text-coral'
            }`}
          >
            {solved ? parts.target : '?'}
          </span>
          {parts.suffix}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
        {options.map((opt) => (
          <button
            key={opt}
            onClick={() => handleChoice(opt)}
            disabled={solved}
            className={`py-5 px-6 rounded-full border-4 text-2xl font-extrabold transition-all active:scale-95 ${
              solved && opt === parts.target
                ? 'bg-mint border-mint text-ink kid-pop-in'
                : shake === opt
                ? 'bg-sun/40 border-sun kid-wiggle'
                : 'bg-white hover:bg-coral/15 border-ink/10 hover:border-coral'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => {
          const prev = clozeLines[lineIndex - 1];
          onPlayLine(prev || currentLine);
        }}
        aria-label={lineIndex > 0 ? 'Tipp: Vorherige Zeile anhören' : 'Tipp: Zeile anhören'}
        className="inline-flex items-center gap-2 text-lg font-extrabold text-ink bg-sky/25 hover:bg-sky/40 px-6 py-3 rounded-full"
      >
        <Lightbulb className="w-6 h-6" />
        {lineIndex > 0 ? 'Vorherige Zeile (Reim!)' : 'Zeile anhören'}
      </button>
    </div>
  );
}

// --- MODUS 6: ZEILEN SORTIEREN ---
function ModeSortLines({ stanzas, onPlayLine, onComplete }) {
  const [stanzaIdx, setStanzaIdx] = useState(0);
  const mistakesRef = useRef(0);
  const totalLines = useMemo(() => stanzas.reduce((n, s) => n + s.lines.length, 0), [stanzas]);

  const handleSolved = () => {
    if (stanzaIdx + 1 < stanzas.length) setStanzaIdx((i) => i + 1);
    else onComplete(calcStars(mistakesRef.current, totalLines));
  };

  return (
    <SortStanza
      key={stanzas[stanzaIdx].id}
      stanza={stanzas[stanzaIdx]}
      stanzaIndex={stanzaIdx}
      stanzaCount={stanzas.length}
      onPlayLine={onPlayLine}
      onMistake={() => {
        mistakesRef.current += 1;
      }}
      onSolved={handleSolved}
    />
  );
}

function SortStanza({ stanza, stanzaIndex, stanzaCount, onPlayLine, onMistake, onSolved }) {
  const targetLines = stanza.lines;
  const [pool, setPool] = useState(() => shuffleDifferent(targetLines));
  const [picked, setPicked] = useState([]);
  const [hintId, setHintId] = useState(null);
  const later = useSafeTimeout();

  const handlePick = (tapped) => {
    if (picked.length === targetLines.length) return;
    const expected = targetLines[picked.length];
    // Gleich lautende Zeilen (z. B. ein Refrain) sind nicht zu unterscheiden: beide gelten als richtig.
    // Dann wird die erwartete Zeile gelegt und im Vorrat mit der angetippten getauscht.
    let line = tapped;
    if (tapped.id !== expected.id && sameLineText(tapped, expected)) {
      line = expected;
      setPool((prev) => prev.map((l) => (l.id === tapped.id ? expected : l.id === expected.id ? tapped : l)));
    }
    if (line.id === expected.id) {
      const next = [...picked, line];
      setPicked(next);
      onPlayLine(line);
      if (next.length === targetLines.length) later(onSolved, 1400);
    } else {
      onMistake();
      setHintId(line.id);
      later(() => setHintId((cur) => (cur === line.id ? null : cur)), 700);
    }
  };

  return (
    <div className="bg-white rounded-[2rem] p-6 sm:p-8 space-y-6 shadow-sm">
      <div className="text-center space-y-1">
        <span className="inline-block text-base font-extrabold text-ink bg-sky/25 px-4 py-1 rounded-full">
          {stanzaIndex + 1} / {stanzaCount}
        </span>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ink">Bringe die Zeilen in Ordnung!</h2>
      </div>

      <div className="space-y-2 bg-cream rounded-[1.75rem] p-4 min-h-[110px]">
        {picked.length === 0 && (
          <p className="text-center text-ink/45 font-extrabold text-lg py-5">Tippe zuerst auf die Zeile, die beginnt</p>
        )}
        {picked.map((line, i) => (
          <div key={line.id} className="flex items-center gap-3 bg-white border-2 border-sky/40 px-4 py-3 rounded-2xl kid-pop-in">
            <span className="font-extrabold text-xl text-ink">{i + 1}.</span>
            <span className="text-3xl">{line.symbol}</span>
            <span className="font-bold text-ink text-xl">{line.text}</span>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        {pool
          .filter((l) => !picked.some((p) => p.id === l.id))
          .map((line) => (
            <button
              key={line.id}
              onClick={() => handlePick(line)}
              className={`w-full flex items-center gap-4 p-4 rounded-[1.75rem] border-4 text-left transition-all active:scale-[0.98] ${
                hintId === line.id ? 'bg-sun/40 border-sun kid-wiggle' : 'bg-white hover:bg-sky/15 border-ink/10 hover:border-sky'
              }`}
            >
              <span className="text-5xl">{line.symbol}</span>
              <span className="font-extrabold text-ink text-xl">{line.text}</span>
            </button>
          ))}
      </div>
    </div>
  );
}

// ============================================================================
// 4. BELOHNUNGS-MODAL
// ============================================================================
function CelebrationModal({ data, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4 overflow-hidden" role="dialog" aria-modal="true">
      {/* Glitzer beim Erfolg */}
      {[...Array(12)].map((_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="kid-glitter text-3xl"
          style={{
            left: `${8 + ((i * 7.3) % 84)}%`,
            top: `${15 + ((i * 11.7) % 60)}%`,
            animationDelay: `${(i % 6) * 110}ms`
          }}
        >
          {['✨', '⭐', '🎉', '🌟'][i % 4]}
        </span>
      ))}
      <div className="relative bg-white rounded-[2.5rem] max-w-md w-full p-8 text-center space-y-6 shadow-2xl kid-pop-in">
        <p className="text-lg font-extrabold text-ink/60">Dieser Durchlauf</p>
        <div className="flex justify-center gap-3 text-7xl" aria-label={`${data.earned} Sterne in diesem Durchlauf`}>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={i < data.earned ? 'kid-hop inline-block' : 'opacity-20 grayscale'}
              style={{ animationDelay: `${i * 150}ms` }}
            >
              ⭐
            </span>
          ))}
        </div>

        <div className="space-y-2">
          <h2 className="text-4xl font-extrabold text-ink">
            {data.earned === 3 ? 'Super!' : data.earned === 2 ? 'Toll!' : 'Gut gemacht!'}
          </h2>
          <p className="text-ink/75 font-bold text-lg">„{data.modeTitle}“ geschafft</p>
        </div>

        <div className="bg-cream rounded-3xl px-5 py-4 space-y-1">
          <p className="text-base font-extrabold text-ink/65">Dein Bestwert für diese Übung</p>
          <p className="flex justify-center items-center gap-2 text-2xl font-extrabold text-ink">
            <Star className="w-7 h-7 fill-sun text-sun" /> {data.best} von 3
            {data.gained > 0 && <span className="bg-mint text-ink text-base px-3 py-0.5 rounded-full">neu +{data.gained}</span>}
          </p>
        </div>

        {data.sticker && (
          <div className="bg-sun/25 rounded-3xl p-4 space-y-1 kid-pop-in">
            <span className="text-base font-extrabold text-ink">Neuer Sticker!</span>
            <div className="text-7xl py-1 kid-hop">{data.sticker}</div>
          </div>
        )}

        <button
          onClick={onClose}
          autoFocus
          aria-label="Weiter spielen"
          className="w-full bg-mint hover:brightness-95 text-ink font-extrabold text-2xl py-5 rounded-full shadow-md active:scale-95 transition-all"
        >
          Weiter! 🎉
        </button>
      </div>
    </div>
  );
}

// ============================================================================
// 5. ELTERN-SPERRE
// ============================================================================
// Eltern-PIN: beim ersten Öffnen festlegen (zweimal eingeben), danach bei jedem Öffnen abfragen.
// Ohne Wartezeit bei Fehlversuchen, wie gewünscht.
// Die PIN wird mit WebCrypto gehasht. Das gibt es nur bei sicherer Verbindung (HTTPS oder localhost).
const HTTPS_MESSAGE =
  'Die PIN braucht eine sichere Verbindung (HTTPS). Bitte die App über die https-Adresse öffnen (z. B. GitHub Pages).';

function ParentGate({ onSuccess, onCancel }) {
  const cryptoOk = typeof globalThis.crypto !== 'undefined' && Boolean(globalThis.crypto.subtle);
  const [pinRecord, setPinRecord] = useState(() => loadJSON(STORAGE_PIN, null));
  const isSetup = !pinRecord || !pinRecord.hash;
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const handleSetup = async (e) => {
    e.preventDefault();
    if (!isValidPin(first)) {
      setMessage(`Bitte genau ${PIN_LENGTH} Ziffern eingeben.`);
      return;
    }
    if (first !== second) {
      setMessage('Die beiden PINs stimmen nicht überein. Bitte noch einmal eingeben.');
      setSecond('');
      return;
    }
    setBusy(true);
    let record;
    try {
      record = await createPinRecord(first);
    } catch {
      setBusy(false);
      // Ohne WebCrypto steht der Hinweis schon oben im Kasten
      setMessage(cryptoOk ? 'Die PIN konnte nicht gespeichert werden. Bitte noch einmal versuchen.' : null);
      return;
    }
    if (!saveJSON(STORAGE_PIN, record)) {
      setBusy(false);
      setMessage('Die PIN konnte nicht gespeichert werden (Gerätespeicher voll oder privates Surfen).');
      return;
    }
    setPinRecord(record);
    setBusy(false);
    onSuccess();
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!isValidPin(first)) {
      setMessage(`Bitte genau ${PIN_LENGTH} Ziffern eingeben.`);
      return;
    }
    setBusy(true);
    let ok = false;
    try {
      ok = await verifyPin(first, pinRecord);
    } catch {
      setBusy(false);
      setMessage(cryptoOk ? 'Die PIN konnte nicht geprüft werden. Bitte noch einmal versuchen.' : null);
      return;
    }
    setBusy(false);
    if (ok) {
      onSuccess();
      return;
    }
    setFirst('');
    setMessage('Die PIN stimmt leider nicht. Bitte versuche es noch einmal.');
  };

  const pinInput = (value, setValue, label) => (
    <input
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={PIN_LENGTH}
      value={value}
      onChange={(e) => {
        setValue(e.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH));
        setMessage(null);
      }}
      placeholder={label}
      aria-label={label}
      className="w-full text-center text-3xl font-bold tracking-[0.5em] placeholder:tracking-normal placeholder:text-lg border-2 border-ink/15 focus:border-sun rounded-[1.5rem] py-3 px-4 outline-none"
    />
  );

  return (
    <div className="max-w-md mx-auto bg-white border-2 border-ink/15 rounded-[2rem] p-6 sm:p-8 shadow-sm space-y-6 text-center">
      <div className="w-16 h-16 mx-auto rounded-[1.5rem] bg-cream flex items-center justify-center">
        <Lock className="w-8 h-8 text-ink" />
      </div>

      {!cryptoOk && (
        <p role="alert" className="text-sm font-bold text-ink bg-sun/30 rounded-2xl px-4 py-3">
          {HTTPS_MESSAGE}
        </p>
      )}

      {isSetup ? (
        <form onSubmit={handleSetup} className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold text-ink">Eltern-PIN festlegen</h1>
            <p className="text-ink/70 text-sm">
              Lege eine {PIN_LENGTH}-stellige PIN fest. Sie schützt den Elternbereich vor dem Kind. Merke sie dir gut: Ohne PIN lässt sich der
              Elternbereich nur öffnen, wenn alle Daten auf diesem Gerät gelöscht werden.
            </p>
          </div>
          {pinInput(first, setFirst, 'Neue PIN')}
          {pinInput(second, setSecond, 'PIN wiederholen')}
          {message && <p role="alert" className="text-sm font-semibold text-ink">{message}</p>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onCancel} className="flex-1 py-3.5 rounded-[1.5rem] bg-cream hover:bg-sun/25 font-bold text-ink">
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-3.5 rounded-[1.5rem] bg-ink hover:brightness-110 disabled:opacity-50 font-bold text-white"
            >
              PIN speichern
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-extrabold text-ink">Elternbereich</h1>
            <p className="text-ink/70 text-sm">Bitte gib die Eltern-PIN ein:</p>
          </div>
          {pinInput(first, setFirst, 'PIN')}
          {message && <p role="alert" className="text-sm font-semibold text-ink">{message}</p>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onCancel} className="flex-1 py-3.5 rounded-[1.5rem] bg-cream hover:bg-sun/25 font-bold text-ink">
              Abbrechen
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-3.5 rounded-[1.5rem] bg-ink hover:brightness-110 disabled:opacity-50 font-bold text-white"
            >
              Öffnen
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// ============================================================================
// 6. ELTERN-DASHBOARD
// ============================================================================
function VoiceStatusNotice() {
  const status = useVoiceStatus();
  const texts = {
    online:
      'Auf diesem Gerät gibt es für Deutsch nur eine Online-Systemstimme. Dabei kann der Gedichttext an den Browser-Anbieter übertragen werden. Mit einer eigenen Aufnahme bleibt alles lokal.',
    'no-german':
      'Keine deutsche Systemstimme gefunden. Bitte das Gedicht selbst einsprechen oder in den Geräteeinstellungen eine deutsche Stimme installieren.',
    none: 'Dieser Browser hat keine Sprachausgabe. Bitte das Gedicht selbst einsprechen.'
  };
  if (!texts[status]) return null;
  return (
    <div className="bg-sun/25 border border-sun rounded-[2rem] p-5 flex items-start gap-3 text-sm text-ink">
      <AlertTriangle className="w-6 h-6 text-ink shrink-0 mt-0.5" />
      <p className="leading-relaxed">{texts[status]}</p>
    </div>
  );
}

// Mikrofon einrichten: Die Eltern lösen die Erlaubnis-Abfrage einmal selbst aus und prüfen,
// ob Ton ankommt. Dauerhaft erlauben lässt es sich nur in Safari bzw. iOS (Anleitung unten).
const PERMISSION_TEXT = {
  granted: '✅ Erlaubt',
  denied: '⛔ Blockiert – bitte in Safari erlauben',
  prompt: '❔ Safari fragt jedes Mal nach'
};

function MicSetupCard() {
  const [state, setState] = useState('idle'); // idle | testing | ok | quiet | error
  const [message, setMessage] = useState(null);
  const [level, setLevel] = useState(0);
  const [permission, setPermission] = useState(null);
  const cleanupRef = useRef(null);

  useEffect(() => {
    let status = null;
    navigator.permissions
      ?.query?.({ name: 'microphone' })
      .then((s) => {
        status = s;
        setPermission(s.state);
        s.onchange = () => setPermission(s.state);
      })
      .catch(() => {});
    return () => {
      if (status) status.onchange = null;
      cleanupRef.current?.();
    };
  }, []);

  const runTest = async () => {
    cleanupRef.current?.();
    setState('testing');
    setMessage(null);
    setLevel(0);
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('error');
      setMessage('Dieser Browser kann nicht aufnehmen (oder die Seite läuft ohne HTTPS).');
      return;
    }
    // AudioContext noch in der Tipp-Geste anlegen, sonst bleibt er auf dem iPad stumm
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = AC ? new AC() : null;
    ctx?.resume?.().catch?.(() => {});

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
    } catch (err) {
      ctx?.close?.().catch?.(() => {});
      setState('error');
      setMessage(
        err?.name === 'NotAllowedError'
          ? 'Das Mikrofon ist blockiert. Bitte in Safari erlauben (Anleitung oben) und erneut testen.'
          : `Das Mikrofon ist nicht verfügbar (${err?.name || 'Fehler'}).`
      );
      return;
    }

    let raf = 0;
    let maxLevel = 0;
    const stopAll = () => {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((t) => t.stop());
      ctx?.close?.().catch?.(() => {});
      if (cleanupRef.current === stopAll) cleanupRef.current = null;
    };
    cleanupRef.current = stopAll;

    if (ctx) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
        const l = peak / 128;
        maxLevel = Math.max(maxLevel, l);
        setLevel(l);
        raf = requestAnimationFrame(tick);
      };
      tick();
    }

    await new Promise((resolve) => setTimeout(resolve, 4000));
    if (cleanupRef.current !== stopAll) return; // Test wurde abgebrochen
    stopAll();
    setLevel(0);
    if (!ctx || maxLevel > 0.05) {
      setState('ok');
      setMessage('Das Mikrofon ist erlaubt und funktioniert.');
    } else {
      setState('quiet');
      setMessage('Das Mikrofon ist erlaubt, aber es kam kaum Ton an. Bitte lauter sprechen oder näher ans iPad gehen.');
    }
  };

  return (
    <div className="bg-white rounded-[2rem] p-5 space-y-3 shadow-sm">
      <div>
        <h2 className="font-extrabold text-ink">Mikrofon einrichten</h2>
        <p className="text-sm text-ink/70 mt-0.5">
          Damit das Kind beim Nachsprechen nicht selbst nach der Erlaubnis gefragt wird, das Mikrofon hier einmal testen und in Safari dauerhaft
          erlauben.
        </p>
      </div>

      <ol className="text-sm text-ink space-y-1 list-decimal pl-5">
        <li>
          Nur für diese App: In Safari links in der Adressleiste auf <strong>„aA“</strong> tippen → <strong>Website-Einstellungen</strong> →{' '}
          <strong>Mikrofon</strong> → <strong>Erlauben</strong>.
        </li>
        <li>
          Oder für alle Websites: <strong>Einstellungen</strong> → <strong>Apps</strong> → <strong>Safari</strong> → <strong>Mikrofon</strong> →{' '}
          <strong>Erlauben</strong> (bei älteren iOS-Versionen: Einstellungen → Safari → Mikrofon).
        </li>
      </ol>
      <p className="text-xs text-ink/60">
        Als Symbol auf dem Home-Bildschirm kann iOS je nach Version trotzdem gelegentlich nachfragen.
      </p>

      {permission && PERMISSION_TEXT[permission] && (
        <p className="text-sm font-bold text-ink">Status in diesem Browser: {PERMISSION_TEXT[permission]}</p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={runTest}
          disabled={state === 'testing'}
          className="inline-flex items-center gap-2 bg-sky text-ink font-extrabold px-5 py-3 rounded-full shadow-sm active:scale-95 transition-all disabled:opacity-60"
        >
          <Mic className="w-5 h-5" />
          <span>{state === 'testing' ? 'Bitte etwas sagen …' : 'Mikrofon testen'}</span>
        </button>
        {state === 'testing' && (
          <div className="flex-1 min-w-[120px] h-3 bg-cream rounded-full overflow-hidden border border-ink/10" aria-label="Lautstärke">
            <div className="h-full bg-mint transition-all duration-75" style={{ width: `${Math.min(100, Math.round(level * 200))}%` }} />
          </div>
        )}
      </div>

      {message && (
        <p role={state === 'ok' ? 'status' : 'alert'} className={`text-sm font-bold rounded-2xl px-4 py-3 ${state === 'ok' ? 'bg-mint/25 text-ink' : 'bg-sun/30 text-ink'}`}>
          {message}
        </p>
      )}
    </div>
  );
}

function ParentDashboard({
  poems,
  guidedOrderOnly,
  onToggleGuidedOrder,
  readingLevel,
  onChangeReadingLevel,
  speechSetting,
  onChangeSpeech,
  speechAvailable,
  onResetAll,
  onCreateNew,
  onEditPoem,
  onDeletePoem,
  onQuickInsertSample
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-ink/15 rounded-[2rem] p-6">
        <div>
          <div className="flex items-center gap-2 text-ink font-bold text-sm">
            <Unlock className="w-4 h-4" /> Elternbereich entsperrt
          </div>
          <h1 className="text-2xl font-extrabold text-ink mt-0.5">Gedichte & Tonspuren verwalten</h1>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button onClick={onQuickInsertSample} className="flex items-center gap-2 bg-sun/25 hover:bg-sun/35 text-ink font-bold px-4 py-3 rounded-[1.5rem] text-sm">
            <Sparkles className="w-4 h-4" />
            <span>Demo-Gedicht einfügen</span>
          </button>
          <button onClick={onCreateNew} className="flex items-center gap-2 bg-mint hover:brightness-95 text-ink font-bold px-5 py-3 rounded-[1.5rem] text-sm">
            <Plus className="w-5 h-5" />
            <span>Neues Gedicht</span>
          </button>
        </div>
      </div>

      <VoiceStatusNotice />

      <div className="bg-white border border-ink/15 rounded-[2rem] p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-extrabold text-ink">Empfohlene Lern-Reihenfolge vorgeben</h2>
          <p className="text-sm text-ink/70 mt-0.5">
            Wenn aktiv, schaltet das Kind die Übungen Schritt für Schritt frei (
            {modesForLevel(readingLevel)
              .map((m) => m.title)
              .join(' → ')}
            ).
          </p>
        </div>
        <button
          role="switch"
          aria-checked={guidedOrderOnly}
          aria-label="Lern-Reihenfolge vorgeben"
          onClick={() => onToggleGuidedOrder(!guidedOrderOnly)}
          className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 ${guidedOrderOnly ? 'bg-mint' : 'bg-cream'}`}
        >
          <div className={`w-6 h-6 rounded-full bg-white shadow transition-transform ${guidedOrderOnly ? 'translate-x-6' : 'translate-x-0'}`} />
        </button>
      </div>

      <div className="bg-white border border-ink/15 rounded-[2rem] p-5 space-y-3">
        <div>
          <h2 className="font-extrabold text-ink">Lesestufe des Kindes</h2>
          <p className="text-sm text-ink/70 mt-0.5">
            Der Kinderbereich zeigt nur die Übungen, die zur Lesestufe passen.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label="Lesestufe">
          {[
            { id: 'non_reader', label: 'Liest noch nicht', hint: 'Bilder, Hören, Sprechen' },
            { id: 'reader', label: 'Liest schon', hint: 'Wörter, Lücken, Zeilen' }
          ].map((opt) => {
            const selected = readingLevel === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChangeReadingLevel(opt.id)}
                className={`text-left rounded-[1.5rem] border-2 px-4 py-3 transition-all ${
                  selected ? 'bg-mint/25 border-mint' : 'bg-white border-ink/15 hover:border-ink/15'
                }`}
              >
                <span className="block font-extrabold text-ink">{opt.label}</span>
                <span className="block text-xs font-semibold text-ink/70">{opt.hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      <MicSetupCard />

      <div className="bg-white rounded-[2rem] p-5 space-y-3 shadow-sm">
        <div>
          <h2 className="font-extrabold text-ink">Sprachprüfung beim Nachsprechen</h2>
          <p className="text-sm text-ink/70 mt-0.5">
            Das Kind spricht einen Satz nach. Dann prüft das Gerät, ob der Satz stimmt. Die Sprache wird dafür von Apple (iPad) bzw. Google (Chrome)
            erkannt. Dabei verlässt die Sprache das Gerät. Ohne Sprachprüfung bestätigt das Kind selbst.
          </p>
        </div>
        {speechAvailable ? (
          <button
            type="button"
            role="switch"
            aria-checked={speechSetting}
            onClick={() => onChangeSpeech(!speechSetting)}
            className="inline-flex items-center gap-3 font-extrabold text-ink"
          >
            <span className={`w-14 h-8 rounded-full p-1 transition-colors ${speechSetting ? 'bg-mint' : 'bg-ink/20'}`}>
              <span className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${speechSetting ? 'translate-x-6' : 'translate-x-0'}`} />
            </span>
            <span>{speechSetting ? 'Sprachprüfung ist an' : 'Sprachprüfung ist aus'}</span>
          </button>
        ) : (
          <p className="text-sm font-bold text-ink/70">Auf diesem Gerät ist keine Spracherkennung verfügbar. Es wird nur selbst bestätigt.</p>
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-lg font-extrabold text-ink px-1">Gespeicherte Gedichte ({poems.length})</h2>

        {poems.length === 0 ? (
          <div className="bg-white border border-ink/15 rounded-[2rem] p-8 text-center text-ink/70 space-y-2">
            <p className="font-bold text-ink">Noch keine Gedichte angelegt.</p>
            <p className="text-sm">
              Tippe oben auf <strong>„Neues Gedicht“</strong>, um Text und Tonspur einzutragen.
            </p>
          </div>
        ) : (
          poems.map((poem) => {
            const hasFullAudio = Boolean(poem.fullAudioKey);
            const hasLineAudio = poem.stanzas.some((s) => s.lines.some((l) => Boolean(l.audioKey)));
            const isConfirming = confirmDeleteId === poem.id;
            return (
              <div key={poem.id} className="bg-white border border-ink/15 rounded-[2rem] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{poem.stanzas?.[0]?.lines?.[0]?.symbol || '📜'}</span>
                    <h3 className="text-lg font-extrabold text-ink">{poem.title}</h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-ink/70">
                    <span>Fortschritt: {progressPercent(poem.completedModes, modesForLevel(readingLevel).map((m) => m.id))}%</span>
                    <span>•</span>
                    <span>{poem.stars || 0} Sterne</span>
                    {poem.dueDate && (
                      <>
                        <span>•</span>
                        <span className="flex items-center gap-1 text-ink">
                          <Calendar className="w-3.5 h-3.5" /> Vortrag: {formatDate(poem.dueDate)}
                        </span>
                      </>
                    )}
                    <span>•</span>
                    <span className={hasFullAudio || hasLineAudio ? 'text-ink' : 'text-ink/70'}>
                      {hasFullAudio
                        ? `🎙️ Gesamt-Tonspur (${formatSeconds(poem.fullAudioDuration || 0)})${hasLineAudio ? ' + Zeilen' : ''}`
                        : hasLineAudio
                        ? '🎙️ Zeilen-Aufnahmen aktiv'
                        : '🔊 Systemstimme aktiv'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  {isConfirming ? (
                    <>
                      <span className="text-sm font-bold text-ink">Wirklich löschen?</span>
                      <button
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeletePoem(poem.id);
                        }}
                        className="px-4 py-2.5 rounded-xl bg-coral hover:bg-rose-700 text-white font-bold text-sm"
                      >
                        Ja, löschen
                      </button>
                      <button onClick={() => setConfirmDeleteId(null)} className="px-4 py-2.5 rounded-xl bg-cream hover:bg-sun/25 font-bold text-ink text-sm">
                        Nein
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => onEditPoem(poem.id)}
                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-cream hover:bg-sun/25 font-bold text-ink text-sm"
                      >
                        <Edit3 className="w-4 h-4" />
                        <span>Bearbeiten</span>
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(poem.id)}
                        className="p-2.5 rounded-xl bg-coral/20 hover:bg-coral/20 text-ink"
                        aria-label={`${poem.title} löschen`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="bg-white border border-coral rounded-[2rem] p-5 space-y-3 text-sm text-ink">
        <p className="font-extrabold text-ink">PIN vergessen?</p>
        <p className="leading-relaxed">
          Die PIN lässt sich nicht wiederherstellen. Der einzige Weg ist, alle Daten auf diesem Gerät zu löschen. Dabei gehen
          Gedichte, Aufnahmen, Sterne und die PIN verloren.
        </p>
        {confirmResetAll ? (
          <div className="bg-coral/20 border border-coral rounded-[1.5rem] p-4 space-y-3">
            <p className="font-bold text-ink">Wirklich alle Daten auf diesem Gerät löschen? Das kann nicht rückgängig gemacht werden.</p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmResetAll(false);
                  onResetAll();
                }}
                className="px-4 py-2.5 rounded-xl bg-coral hover:bg-rose-700 text-white font-bold"
              >
                Ja, alles löschen
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="px-4 py-2.5 rounded-xl bg-cream hover:bg-sun/25 font-bold text-ink"
              >
                Abbrechen
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmResetAll(true)}
            className="px-4 py-2.5 rounded-xl bg-coral/20 hover:bg-coral/20 border border-coral text-ink font-bold"
          >
            Alle Daten löschen und PIN zurücksetzen…
          </button>
        )}
      </div>

      <div className="bg-mint/25 border border-mint rounded-[2rem] p-5 flex items-start gap-3 text-sm text-ink">
        <ShieldCheck className="w-6 h-6 text-ink shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-extrabold">Datenschutz</p>
          <p className="leading-relaxed opacity-90">
            Gedichte, Fortschritt und eure Aufnahmen werden nur lokal auf diesem Gerät gespeichert (IndexedDB / LocalStorage). Für die
            Systemstimme wird, wenn vorhanden, eine Offline-Stimme des Geräts verwendet. Fotos für die Texterkennung werden auf dem Gerät
            gelesen und danach gelöscht.
          </p>
          {speechSetting ? (
            <p className="leading-relaxed font-bold">
              Achtung: Die Sprachprüfung ist eingeschaltet. Beim Nachsprechen wird die Sprache des Kindes von Apple (iPad) bzw. Google (Chrome)
              erkannt und verlässt dafür das Gerät.
            </p>
          ) : (
            <p className="leading-relaxed opacity-90">Die Sprachprüfung ist aus: Beim Nachsprechen verlässt nichts das Gerät.</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 7. GEDICHT-EDITOR
// ============================================================================
function ParentPoemEditor({ existingPoem, onSave, onCancel }) {
  const [title, setTitle] = useState(existingPoem?.title || '');
  const [rawText, setRawText] = useState(existingPoem?.rawText || '');
  const [dueDate, setDueDate] = useState(existingPoem?.dueDate || '');
  const [stanzas, setStanzas] = useState(() =>
    (existingPoem?.stanzas || []).map((s) => ({
      ...s,
      lines: s.lines.map((l) => ({ ...l, anchorText: l.anchorText || l.text }))
    }))
  );
  const [fullAudioKey, setFullAudioKey] = useState(existingPoem?.fullAudioKey || null);
  const [fullAudioDuration, setFullAudioDuration] = useState(existingPoem?.fullAudioDuration || 0);
  const [symbolPickerLineId, setSymbolPickerLineId] = useState(null);
  const [micError, setMicError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [playingId, setPlayingId] = useState(null); // 'full' | Zeilen-ID

  const recorder = useRecorder();
  const isRecordingFull = recorder.target === 'full';

  // Texterkennung aus einem Foto: nur hier im Editor. Das Foto wird nach der Erkennung verworfen.
  const [scan, setScan] = useState({ phase: 'idle', progress: 0, status: '', message: null, note: null, previewUrl: null });
  const scanFileRef = useRef(null);
  const scanUrlRef = useRef(null);
  const scanInputRef = useRef(null);

  const discardPhoto = () => {
    if (scanUrlRef.current) URL.revokeObjectURL(scanUrlRef.current);
    scanUrlRef.current = null;
    scanFileRef.current = null;
  };

  useEffect(
    () => () => {
      discardPhoto();
      abortOcr();
    },
    []
  );

  const ocrStatusText = (status) => (status && status.includes('language') ? 'Deutsch wird geladen …' : status && status.includes('core') ? 'Erkennung wird vorbereitet …' : 'Text wird gelesen …');

  const handlePhotoChosen = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // dieselbe Datei kann danach erneut gewählt werden
    if (!file) return;
    discardPhoto();
    scanFileRef.current = file;
    const url = URL.createObjectURL(file);
    scanUrlRef.current = url;
    setScan({ phase: 'preview', progress: 0, status: '', message: null, note: null, previewUrl: url });
  };

  const discardScan = () => {
    discardPhoto();
    setScan({ phase: 'idle', progress: 0, status: '', message: null, note: null, previewUrl: null });
  };

  const runScan = async () => {
    const file = scanFileRef.current;
    if (!file) return;
    setScan((s) => ({ ...s, phase: 'working', progress: 0, status: 'Text wird gelesen …', message: null }));
    try {
      const { text, lowConfidence } = await recognizePhoto(file, (m) => {
        setScan((s) =>
          s.phase === 'working'
            ? { ...s, progress: typeof m.progress === 'number' ? m.progress : s.progress, status: ocrStatusText(m.status) }
            : s
        );
      });
      const cleaned = cleanOcrText(text);
      if (!cleaned) throw new OcrError('empty', 'Es wurde kein Text erkannt. Bitte das Gedicht gerade und gut beleuchtet fotografieren.');
      discardPhoto();
      if (rawTextRef.current.trim()) {
        // Im Textfeld steht schon etwas: nicht ungefragt ersetzen (Zeilen-Aufnahmen hängen am Text)
        setScan({ phase: 'confirm', progress: 1, status: '', message: null, previewUrl: null, note: null, recognized: cleaned, lowConfidence });
        return;
      }
      handleTextChange(cleaned);
      setScan(doneScanState(lowConfidence));
    } catch (err) {
      const aborted = err instanceof OcrError && err.code === 'aborted';
      setScan((s) => ({
        ...s,
        phase: scanFileRef.current ? 'preview' : 'idle',
        progress: 0,
        status: '',
        message: aborted ? 'Die Erkennung wurde abgebrochen.' : err?.message || 'Die Erkennung ist fehlgeschlagen.'
      }));
    }
  };

  const cancelScan = () => {
    abortOcr();
  };

  const doneScanState = (lowConfidence) => ({
    phase: 'done',
    progress: 1,
    status: '',
    message: null,
    previewUrl: null,
    note: lowConfidence
      ? 'Der Text ist schwer zu lesen. Bitte besonders genau prüfen.'
      : 'Bitte den erkannten Text prüfen und korrigieren, bevor du speicherst.'
  });

  // Rückfrage beantwortet: erkannten Text ersetzen oder unten anhängen (z. B. zweite Buchseite)
  const applyRecognized = (mode) => {
    const recognized = scan.recognized || '';
    const current = rawTextRef.current.trim();
    handleTextChange(mode === 'append' && current ? `${current}\n\n${recognized}` : recognized);
    setScan(doneScanState(scan.lowConfidence));
  };

  const originalKeysRef = useRef(new Set(collectAudioKeys(existingPoem)));
  const createdKeysRef = useRef(new Set());
  const committedRef = useRef(false);

  useEffect(
    () => () => {
      player.stop();
      if (!committedRef.current) {
        const discard = [...createdKeysRef.current].filter((k) => !originalKeysRef.current.has(k));
        deleteAudioFromDB(discard);
      }
    },
    []
  );

  // Zeilen mit Aufnahme merken, auch wenn sie beim Tippen kurz aus dem Text verschwinden
  // (Zeile ganz geleert). Wird die Zeile wieder getippt, bekommt sie ihre Aufnahme zurück.
  const lineMemoryRef = useRef(null);
  if (!lineMemoryRef.current) {
    lineMemoryRef.current = new Map();
    (existingPoem?.stanzas || []).flatMap((s) => s.lines).forEach((l) => {
      if (l.audioKey) lineMemoryRef.current.set(l.id, l);
    });
  }
  const reparse = (newText, prevStanzas, defaultSymbols = []) => {
    const current = prevStanzas.flatMap((s) => s.lines);
    current.forEach((l) => {
      if (l.audioKey) lineMemoryRef.current.set(l.id, l);
    });
    return parsePoemText(newText, current, defaultSymbols, [...lineMemoryRef.current.values()]);
  };

  const rawTextRef = useRef(rawText);
  rawTextRef.current = rawText;

  const handleTextChange = (newText) => {
    setRawText(newText);
    setStanzas((prev) => reparse(newText, prev));
  };

  const handleLoadSample = () => {
    setTitle(SAMPLE_POEM.title);
    setDueDate(daysFromNow(7));
    setRawText(SAMPLE_POEM.rawText);
    setStanzas((prev) => reparse(SAMPLE_POEM.rawText, prev, SAMPLE_POEM.symbols));
  };

  const togglePreview = (id, startFn) => {
    if (playingId === id) {
      player.stop();
      return;
    }
    startFn({ onEnd: () => setPlayingId((cur) => (cur === id ? null : cur)) });
    setPlayingId(id);
  };

  const handleStartRecording = async (target) => {
    if (recorder.isStarting || recorder.isRecording) return; // Doppeltipp in der Anlaufzeit
    setMicError(null);
    player.stop();
    const err = await recorder.start(target);
    if (err) setMicError(err);
  };

  const handleStopRecording = async () => {
    setBusy(true);
    try {
      const res = await recorder.stop();
      if (!res) {
        setMicError('Die Aufnahme war leer oder zu kurz. Bitte noch einmal versuchen.');
        return;
      }
      const key = makeId(res.target === 'full' ? 'full-audio' : 'line-audio');
      const ok = await saveAudioToDB(key, res.blob);
      if (!ok) {
        setMicError('Die Aufnahme konnte in diesem Browser/Speicher nicht abgelegt werden.');
        return;
      }
      createdKeysRef.current.add(key);
      if (res.target === 'full') {
        setFullAudioKey(key);
        setFullAudioDuration(res.duration);
      } else {
        setStanzas((prev) =>
          prev.map((s) => ({
            ...s,
            lines: s.lines.map((l) => (l.id === res.target ? { ...l, audioKey: key, anchorText: l.text } : l))
          }))
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const removeFullRecording = () => {
    player.stop();
    setFullAudioKey(null);
    setFullAudioDuration(0);
  };

  const removeLineRecording = (lineId) => {
    player.stop();
    lineMemoryRef.current.delete(lineId); // bewusst entfernt: nicht wiederherstellen
    setStanzas((prev) =>
      prev.map((s) => ({
        ...s,
        lines: s.lines.map((l) => (l.id === lineId ? { ...l, audioKey: null, anchorText: l.text } : l))
      }))
    );
  };

  const updateLineSymbol = (lineId, symbol) => {
    setStanzas((prev) =>
      prev.map((s) => ({ ...s, lines: s.lines.map((l) => (l.id === lineId ? { ...l, symbol } : l)) }))
    );
    setSymbolPickerLineId(null);
  };

  const canSave = Boolean(title.trim()) && stanzas.length > 0 && !recorder.isRecording && !recorder.isStarting && !busy;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setBusy(true);
    player.stop();
    const referenced = new Set(
      [fullAudioKey, ...stanzas.flatMap((s) => s.lines.map((l) => l.audioKey))].filter(Boolean)
    );
    const obsolete = [...originalKeysRef.current, ...createdKeysRef.current].filter((k) => !referenced.has(k));
    await deleteAudioFromDB(obsolete);
    committedRef.current = true;
    onSave({
      title: title.trim(),
      rawText,
      dueDate,
      fullAudioKey,
      fullAudioDuration: fullAudioKey ? fullAudioDuration : 0,
      stanzas
    });
  };

  // Während das Mikrofon startet, sind alle Aufnahme-Knöpfe gesperrt
  const recordingBlocked = (target) => busy || recorder.isStarting || (recorder.isRecording && recorder.target !== target);

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* SCHRITT 1 */}
      <div className="bg-white border-2 border-ink/15 rounded-[2rem] p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 rounded-full bg-sun text-ink font-extrabold flex items-center justify-center text-sm">1</span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-ink">
              {existingPoem ? 'Gedicht bearbeiten' : 'Text & Titel eintragen'}
            </h1>
          </div>
          {!existingPoem && (
            <button
              type="button"
              onClick={handleLoadSample}
              className="text-sm font-bold bg-sun/25 hover:bg-sun/35 text-ink px-3.5 py-2 rounded-xl flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4" /> Beispiel-Text einfügen
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1.5">
            <label htmlFor="poem-title" className="text-sm font-bold text-ink">Titel des Gedichts *</label>
            <input
              id="poem-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="z. B. Der Herbst steht auf der Leiter"
              className="w-full border-2 border-ink/15 focus:border-sun rounded-[1.5rem] px-4 py-3 font-semibold outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="poem-due" className="text-sm font-bold text-ink">Vortragstermin (optional)</label>
            <input
              id="poem-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full border-2 border-ink/15 focus:border-sun rounded-[1.5rem] px-4 py-3 font-semibold outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label htmlFor="poem-text" className="text-sm font-bold text-ink">Gedicht-Text eingeben oder einfügen *</label>
            <span className="text-xs text-ink/70 font-medium">Zeilenumbruch = Vers • Leerzeile = neue Strophe</span>
          </div>
          <textarea
            id="poem-text"
            required
            rows={6}
            value={rawText}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder={`Der Wind weht buntes Laub herab,\nder kleine Igel trippelt trab.\n\nEr sucht sich Blätter weich und dicht...`}
            className="w-full border-2 border-ink/15 focus:border-sun rounded-[1.5rem] p-4 font-medium leading-relaxed outline-none"
          />
        </div>

        <div className="rounded-[1.5rem] border-2 border-dashed border-ink/20 p-4 space-y-3">
          {/* Kamera oder Fotomediathek; keine Kamera-Berechtigung nötig */}
          <input
            ref={scanInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handlePhotoChosen}
            aria-label="Foto des Gedichts wählen"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-extrabold text-ink">Gedicht aus dem Buch abfotografieren</p>
              <p className="text-xs text-ink/70 font-medium">
                Gedruckter Text wird gut erkannt, Handschrift nicht. Das Ergebnis ist nur ein Vorschlag: Bitte den Text vor dem Speichern prüfen.
                Das Foto wird nach der Erkennung gelöscht.
              </p>
            </div>
            {(scan.phase === 'idle' || scan.phase === 'done') && (
              <button
                type="button"
                onClick={() => {
                  if (scan.phase === 'done') discardScan();
                  scanInputRef.current?.click();
                }}
                className="inline-flex items-center gap-2 bg-sky text-ink font-extrabold px-5 py-3 rounded-full shadow-sm active:scale-95 transition-all"
              >
                <span aria-hidden="true">📷</span>
                <span>{scan.phase === 'done' ? 'Anderes Foto' : 'Mit Kamera erfassen'}</span>
              </button>
            )}
          </div>

          {scan.message && (
            <div role="alert" className="bg-sun/30 text-ink rounded-2xl px-4 py-3 font-bold text-sm">
              {scan.message}
            </div>
          )}

          {scan.phase === 'preview' && scan.previewUrl && (
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <img src={scan.previewUrl} alt="Vorschau des Fotos" className="w-40 max-h-56 object-contain rounded-xl border-2 border-ink/10 bg-white" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={runScan} className="inline-flex items-center gap-2 bg-mint text-ink font-extrabold px-5 py-3 rounded-full shadow-sm active:scale-95 transition-all">
                  Text erkennen
                </button>
                <button type="button" onClick={discardScan} className="inline-flex items-center gap-2 bg-white text-ink font-bold px-5 py-3 rounded-full border-2 border-ink/15">
                  Foto verwerfen
                </button>
              </div>
            </div>
          )}

          {scan.phase === 'working' && (
            <div className="space-y-2" aria-live="polite">
              <p className="font-extrabold text-ink">
                {scan.status} {Math.round((scan.progress || 0) * 100)} %
              </p>
              <div className="h-3 bg-cream rounded-full overflow-hidden border border-ink/10">
                <div className="h-full bg-mint transition-all duration-300" style={{ width: `${Math.round((scan.progress || 0) * 100)}%` }} />
              </div>
              <button type="button" onClick={cancelScan} className="inline-flex items-center gap-2 bg-white text-ink font-bold px-5 py-2.5 rounded-full border-2 border-ink/15">
                Abbrechen
              </button>
            </div>
          )}

          {scan.phase === 'confirm' && (
            <div className="space-y-3" role="group" aria-label="Erkannten Text übernehmen">
              <p className="font-extrabold text-ink">Text erkannt. Im Textfeld steht schon ein Gedicht – was soll damit passieren?</p>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap bg-cream rounded-xl p-3 text-sm font-medium text-ink font-kid">
                {scan.recognized}
              </pre>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyRecognized('replace')}
                  className="inline-flex items-center gap-2 bg-mint text-ink font-extrabold px-5 py-3 rounded-full shadow-sm active:scale-95 transition-all"
                >
                  Text ersetzen
                </button>
                <button
                  type="button"
                  onClick={() => applyRecognized('append')}
                  className="inline-flex items-center gap-2 bg-sky text-ink font-extrabold px-5 py-3 rounded-full shadow-sm active:scale-95 transition-all"
                >
                  Unten anhängen
                </button>
                <button
                  type="button"
                  onClick={discardScan}
                  className="inline-flex items-center gap-2 bg-white text-ink font-bold px-5 py-3 rounded-full border-2 border-ink/15"
                >
                  Verwerfen
                </button>
              </div>
            </div>
          )}

          {scan.phase === 'done' && scan.note && <p className="text-sm font-bold text-ink">✅ Text übernommen. {scan.note}</p>}
        </div>
      </div>

      {/* SCHRITT 2 */}
      <div className="bg-gradient-to-br from-rose-50 via-amber-50/60 to-orange-50 border-2 border-coral rounded-[2rem] p-6 space-y-4">
        <div className="flex items-center gap-3">
          <span className="w-8 h-8 rounded-full bg-coral text-white font-extrabold flex items-center justify-center text-sm shrink-0">2</span>
          <div>
            <h2 className="text-xl font-extrabold text-ink">Tonspur der Eltern (Gesamtaufnahme)</h2>
            <p className="text-sm text-ink/70 mt-0.5">
              Sprich das ganze Gedicht in einem Stück ein. Sie wird bei „Gedicht anhören“ abgespielt. In den Übungen wird jede Zeile einzeln
              gebraucht: Damit dort deine Stimme zu hören ist, die Zeilen in Schritt 3 einzeln einsprechen. Sonst liest die Systemstimme die
              Zeile vor.
            </p>
          </div>
        </div>

        {micError && (
          <div role="alert" className="bg-white border border-sun text-ink text-sm font-medium p-3.5 rounded-[1.5rem]">
            {micError}
          </div>
        )}

        <div className="bg-white border-2 border-coral/80 rounded-[1.5rem] p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className={`w-14 h-14 rounded-[1.5rem] flex items-center justify-center shrink-0 transition-all ${
                isRecordingFull ? 'bg-coral text-ink animate-pulse' : fullAudioKey ? 'bg-mint/25 text-ink' : 'bg-coral/20 text-ink'
              }`}
            >
              {isRecordingFull ? <Radio className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
            </div>
            <div aria-live="polite">
              {isRecordingFull ? (
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-coral animate-ping" />
                    <span className="font-extrabold text-ink text-lg">Aufnahme läuft: {formatSeconds(recorder.seconds)}</span>
                  </div>
                  <div className="flex items-end gap-1 h-4" aria-hidden="true">
                    {[12, 16, 8, 15, 10, 16, 9, 14, 11, 16, 7, 13].map((h, i) => (
                      <span key={i} className="w-1.5 bg-coral rounded-full animate-bounce" style={{ height: `${h}px`, animationDelay: `${i * 90}ms` }} />
                    ))}
                  </div>
                </div>
              ) : busy ? (
                <span className="font-extrabold text-ink">Aufnahme wird gespeichert…</span>
              ) : fullAudioKey ? (
                <div>
                  <span className="font-extrabold text-ink block">✅ Eltern-Tonspur aufgenommen ({formatSeconds(fullAudioDuration)})</span>
                  <span className="text-xs text-ink/70 font-medium">Wird beim Speichern übernommen</span>
                </div>
              ) : (
                <div>
                  <span className="font-extrabold text-ink block">Noch keine eigene Tonspur</span>
                  <span className="text-xs text-ink/70 font-medium">Aktuell: Systemstimme bzw. Zeilen-Aufnahmen</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 w-full sm:w-auto">
            {isRecordingFull ? (
              <button
                type="button"
                onClick={handleStopRecording}
                className="w-full sm:w-auto flex items-center justify-center gap-2 bg-coral hover:bg-rose-700 text-white font-extrabold px-6 py-3.5 rounded-[1.5rem] shadow-md animate-pulse"
              >
                <Square className="w-4 h-4 fill-white" />
                <span>Aufnahme beenden</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={recordingBlocked('full')}
                  onClick={() => handleStartRecording('full')}
                  className="flex items-center gap-2 bg-coral hover:bg-rose-700 disabled:opacity-40 text-white font-extrabold px-5 py-3 rounded-[1.5rem] transition-all active:scale-95"
                >
                  <Mic className="w-4 h-4" />
                  <span>
                    {recorder.startingTarget === 'full' ? 'Mikrofon startet …' : fullAudioKey ? 'Neu einsprechen' : 'Jetzt einsprechen'}
                  </span>
                </button>

                {(fullAudioKey || stanzas.length > 0) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => togglePreview('full', (cbs) => player.playPoem({ title, fullAudioKey, stanzas }, cbs))}
                    className={`flex items-center gap-2 font-bold px-4 py-3 rounded-[1.5rem] border transition-all ${
                      playingId === 'full' ? 'bg-sun text-ink border-sun' : 'bg-cream hover:bg-sun/25 text-ink border-ink/15'
                    }`}
                  >
                    {playingId === 'full' ? (
                      <>
                        <Square className="w-4 h-4 fill-white" />
                        <span>Stopp</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-slate-700" />
                        <span>{fullAudioKey ? 'Anhören' : 'Vorschau anhören'}</span>
                      </>
                    )}
                  </button>
                )}

                {fullAudioKey && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={removeFullRecording}
                    className="p-3 rounded-[1.5rem] bg-coral/20 hover:bg-coral/20 text-ink border border-coral"
                    aria-label="Gesamt-Tonspur entfernen"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* SCHRITT 3 */}
      {stanzas.length > 0 && (
        <div className="bg-white border-2 border-ink/15 rounded-[2rem] p-6 space-y-5">
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 rounded-full bg-sky-500 text-white font-extrabold flex items-center justify-center text-sm shrink-0">3</span>
            <div>
              <h2 className="text-xl font-extrabold text-ink">Bild-Symbole & optionale Zeilen-Aufnahmen</h2>
              <p className="text-sm text-ink/70">
                Tippe auf ein Symbol, um es zu ändern. Zeilen-Aufnahmen werden in den Übungen statt der Systemstimme abgespielt.
              </p>
            </div>
          </div>

          <div className="space-y-5">
            {stanzas.map((stanza, sIdx) => (
              <div key={stanza.id} className="space-y-2.5 bg-cream p-4 rounded-[1.5rem] border border-ink/15/80">
                <span className="text-xs font-extrabold uppercase tracking-wider text-ink/70">Strophe {sIdx + 1}</span>

                {stanza.lines.map((line) => {
                  const isRecordingThis = recorder.target === line.id;
                  const textChanged = line.audioKey && normalizeText(line.text) !== normalizeText(line.anchorText);
                  return (
                    <div key={line.id} className="bg-white border border-ink/15 rounded-[1.5rem] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => setSymbolPickerLineId(line.id)}
                          aria-label={`Symbol für „${line.text}“ ändern`}
                          className="w-14 h-14 rounded-[1.5rem] bg-sun/25 hover:bg-sun/25 border-2 border-sun flex items-center justify-center text-3xl shrink-0 active:scale-95"
                        >
                          {line.symbol}
                        </button>
                        <div className="min-w-0">
                          <span className="font-bold text-ink block">{line.text}</span>
                          {textChanged && (
                            <span className="text-xs font-bold text-ink flex items-center gap-1 mt-0.5">
                              <AlertTriangle className="w-3.5 h-3.5" /> Text wurde geändert – Aufnahme prüfen
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => togglePreview(line.id, (cbs) => player.playLine(line, cbs))}
                          className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs ${
                            playingId === line.id ? 'bg-sun text-ink' : 'bg-sky/20 hover:bg-sky/20 text-ink'
                          }`}
                        >
                          {playingId === line.id ? <Square className="w-3.5 h-3.5 fill-white" /> : <Volume2 className="w-4 h-4" />}
                          <span>{playingId === line.id ? 'Stopp' : 'Hören'}</span>
                        </button>

                        {isRecordingThis ? (
                          <button
                            type="button"
                            onClick={handleStopRecording}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-coral text-white font-bold text-xs animate-pulse"
                          >
                            <Square className="w-3.5 h-3.5 fill-white" />
                            <span>Stopp {formatSeconds(recorder.seconds)}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={recordingBlocked(line.id)}
                            onClick={() => handleStartRecording(line.id)}
                            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs disabled:opacity-40 ${
                              line.audioKey ? 'bg-mint/25 text-ink' : 'bg-cream hover:bg-sun/25 text-ink'
                            }`}
                          >
                            <Mic className="w-4 h-4" />
                            <span>{recorder.startingTarget === line.id ? 'Startet …' : line.audioKey ? 'Neu' : 'Einsprechen'}</span>
                          </button>
                        )}

                        {line.audioKey && !isRecordingThis && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeLineRecording(line.id)}
                            aria-label="Zeilen-Aufnahme entfernen"
                            className="p-2 rounded-xl bg-coral/20 hover:bg-coral/20 text-ink"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SYMBOL-AUSWAHL */}
      {symbolPickerLineId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-[2rem] max-w-lg w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-extrabold text-ink">Bild-Symbol auswählen</h3>
              <button type="button" onClick={() => setSymbolPickerLineId(null)} aria-label="Schließen" className="p-2 rounded-xl bg-cream hover:bg-sun/25">
                <X className="w-5 h-5" />
              </button>
            </div>
            {SYMBOL_CATEGORIES.map((cat) => (
              <div key={cat.name} className="space-y-2">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-ink/70">{cat.name}</h4>
                <div className="grid grid-cols-5 sm:grid-cols-8 gap-2">
                  {cat.symbols.map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => updateLineSymbol(symbolPickerLineId, sym)}
                      className="h-12 rounded-xl bg-cream hover:bg-sun/25 border border-ink/15 text-2xl flex items-center justify-center active:scale-90"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SPEICHERN */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <button type="button" onClick={onCancel} className="px-6 py-3.5 rounded-[1.5rem] bg-cream hover:bg-cream font-bold text-ink">
          Abbrechen
        </button>
        <button
          type="submit"
          disabled={!canSave}
          className="px-8 py-3.5 rounded-[1.5rem] bg-mint hover:brightness-95 disabled:opacity-40 font-extrabold text-ink shadow-sm"
        >
          {busy ? 'Speichert…' : 'Gedicht & Tonspur speichern'}
        </button>
      </div>
    </form>
  );
}