const key = 'krikbuzz:demo:score:v1';

function publicScore({runs, wickets, overs, innings, runRate, seq, savedAt}) {
  if (![runs, wickets, innings, seq, savedAt].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !Number.isFinite(runRate) || typeof overs !== 'string' || !/^\d+\.[0-5]$/.test(overs)) return null;
  return {runs, wickets, overs, innings, runRate, seq, savedAt};
}

export function readScore() {
  try { return publicScore(JSON.parse(localStorage.getItem(key))); }
  catch { return null; }
}

export function saveScore(match) {
  try {
    const score = publicScore({...match, savedAt:match.savedAt ?? Date.now()});
    if (score) localStorage.setItem(key, JSON.stringify(score));
  } catch { /* Storage is optional. Keep the live score working. */ }
}
