// Spracherkennung für das Nachsprechen (Web Speech API). Auf iOS heißt sie webkitSpeechRecognition.
// Hinweis Datenschutz: Die Erkennung läuft bei Apple (iOS) bzw. Google (Chrome) über deren Dienste,
// nicht vollständig auf dem Gerät. Deshalb ist sie in der App nur eingeschaltet, wenn die Eltern das wählen.

export function speechRecognitionAvailable() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// Ein Durchlauf: start() beginnt sofort (muss in einer Tipp-Geste laufen), stop() liefert den Text.
export function createSpeechCheck() {
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let text = '';
  let error = null;
  let resolveStop = null;
  let ended = false; // iOS beendet die Erkennung nach einer Sprechpause manchmal selbst

  const finish = () => {
    if (resolveStop) {
      const resolve = resolveStop;
      resolveStop = null;
      resolve({ text: text.trim(), error });
    }
  };

  return {
    start() {
      if (!Rec) return 'Spracherkennung ist auf diesem Gerät nicht verfügbar.';
      try {
        rec = new Rec();
        rec.lang = 'de-DE';
        rec.interimResults = false;
        rec.continuous = true;
        rec.maxAlternatives = 1;
        text = '';
        error = null;
        rec.onresult = (e) => {
          for (let i = e.resultIndex; i < e.results.length; i += 1) {
            if (e.results[i].isFinal) text += ` ${e.results[i][0].transcript}`;
          }
        };
        rec.onerror = (e) => {
          error = e?.error || 'error';
        };
        ended = false;
        rec.onend = () => {
          ended = true;
          finish();
        };
        rec.start();
        return null;
      } catch (err) {
        rec = null;
        return `Spracherkennung konnte nicht starten (${err?.name || 'Fehler'}).`;
      }
    },

    stop() {
      return new Promise((resolve) => {
        if (!rec) {
          resolve({ text: '', error: 'not-started' });
          return;
        }
        if (ended) {
          // Schon von selbst beendet: Ergebnis sofort liefern
          resolve({ text: text.trim(), error });
          return;
        }
        resolveStop = resolve;
        try {
          rec.stop();
        } catch {
          finish();
        }
        // Falls onend nicht kommt (iOS), nach kurzer Zeit trotzdem weitermachen
        setTimeout(finish, 2500);
      });
    },

    abort() {
      try {
        rec?.abort();
      } catch {
        // Ignorieren
      }
      rec = null;
      finish();
    }
  };
}
