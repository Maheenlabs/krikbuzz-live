const errors = {
  'not-allowed': 'Microphone access denied. Check browser and system permissions.',
  'service-not-allowed': 'The browser blocked its speech service.',
  'audio-capture': 'Cannot capture microphone audio. Check your input device and other apps.',
  'no-speech': 'No speech detected. Check the selected microphone and input level.',
  network: 'Speech service network error. Check your connection or try another browser.',
  'language-not-supported': 'The browser does not support English (India) recognition.',
  aborted: 'Recognition was interrupted.',
};

// One recognizer per attempt. Keep ownership through stop() until end, including late results.
export function createVoice(Recognition, update, done) {
  const rec = new Recognition();
  rec.lang = 'en-IN';
  rec.continuous = false;
  rec.interimResults = true;
  let closed = false, stopping = false, cancelled = false;
  let audio = false, speech = false, final = false;
  let text = '', failure = '', timer;

  function progress(message) {
    if (!closed && !failure && !stopping && !final) update(message);
  }
  function abort() {
    try { rec.abort(); } catch { /* The browser may have already ended capture. */ }
  }
  function finish() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    if (cancelled) return done('Listening cancelled. Your draft is unchanged.', '');
    if (text.length > 300) return done(failure + ' Question exceeds 300 characters. Try a shorter question.', '');
    if (text) {
      const notice = final ? 'Final transcript received.' : 'Only a partial transcript was available.';
      return done([failure, notice, 'Review or edit before pressing Ask.'].filter(Boolean).join(' '), text);
    }
    const reason = speech ? 'Speech detected, but the browser returned no transcript.'
      : audio ? 'Audio capture ended without a transcript. Check your microphone input.'
      : 'Recognition ended before microphone capture was confirmed.';
    done((failure || reason) + ' Retry or type your question.', '');
  }
  function watchdog(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (closed) return;
      failure ||= 'Speech service timed out.';
      finish();
      abort();
    }, ms);
  }
  function stop() {
    if (closed || stopping) return;
    stopping = true;
    update('Stopping microphone. Waiting for the final transcript…', true);
    watchdog(6000);
    try { rec.stop(); }
    catch { failure = 'The browser could not stop recognition normally.'; finish(); abort(); }
  }
  rec.onstart = () => progress('Recognition started. Waiting for microphone audio…');
  rec.onaudiostart = () => {
    audio = true;
    progress('Microphone active. Speak now.');
  };
  rec.onsoundstart = () => progress('Sound detected. Listening for speech…');
  rec.onspeechstart = () => {
    speech = true;
    progress('Speech detected. Listening…');
  };
  rec.onspeechend = () => progress('Speech ended. Waiting for a transcript…');
  rec.onaudioend = () => progress('Microphone stopped. Waiting for a transcript…');
  rec.onresult = event => {
    if (closed || cancelled || failure) return;
    const results = Array.from(event.results);
    const words = results.map(r => r[0]?.transcript?.trim()).filter(Boolean).join(' ');
    if (!words) return;
    text = words;
    final = results.every(r => r.isFinal);
    if (final) {
      update('Final transcript received. Finishing…', true);
      watchdog(6000);
    } else update('Interim transcript · ' + words, stopping);
  };
  rec.onnomatch = () => {
    if (closed || cancelled || failure) return;
    failure = 'The browser could not match the speech.';
    update(failure, true);
    watchdog(3000);
  };
  rec.onerror = event => {
    if (closed || cancelled) return;
    failure = errors[event.error] || 'Speech recognition error (' + event.error + ').';
    update(failure, true);
    watchdog(2000);
  };
  rec.onend = finish;
  return {
    start() {
      watchdog(30000);
      try { rec.start(); }
      catch (error) {
        failure = 'Recognition could not start (' + error.name + ').';
        finish();
      }
    },
    stop,
    cancel() {
      if (closed || cancelled) return;
      cancelled = true;
      stopping = true;
      update('Cancelling…', true);
      watchdog(1500);
      abort();
    },
    dispose() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      abort();
    }
  };
}
