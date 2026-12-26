import React, {useEffect, useRef, useState} from 'react';

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export default function Ask() {
  const [answer,setAnswer]=useState('');
  const [busy,setBusy]=useState(false);
  const input = useRef(null);
  const active = useRef(null);
  const [listening,setListening] = useState(false);
  const [hint,setHint] = useState('');
  useEffect(() => () => {
    const session = active.current;
    active.current = null;
    session?.abort();
  }, []);

  function dictate() {
    if (active.current) {
      const session = active.current;
      active.current = null;
      session.abort();
      setListening(false);
      setHint('Listening cancelled. Type or try again.');
      return;
    }
    try {
      const session = new Recognition();
      active.current = session;
      session.lang = 'en-IN';
      session.continuous = false;
      session.interimResults = false;
      function finish(message) {
        if (active.current !== session) return;
        active.current = null;
        setListening(false);
        setHint(message);
      }
      session.onresult = event => {
        if (active.current !== session) return;
        const text = event.results[0]?.[0]?.transcript?.trim();
        if (!text || text.length > 300) return finish('Try a shorter question or type it.');
        input.current.value = text;
        finish('Review or edit your question, then press Ask.');
        input.current.focus();
      };
      session.onerror = event => finish(event.error === 'not-allowed'
        ? 'Microphone access denied. Type your question instead.'
        : 'Voice input unavailable. Type or try again.');
      session.onend = () => finish('No speech detected. Type or try again.');
      setListening(true);
      setHint('Listening for your question…');
      session.start();
    } catch {
      active.current = null;
      setListening(false);
      setHint('Voice input unavailable. Type your question instead.');
    }
  }
  async function submit(event) {
    event.preventDefault();
    if (active.current || busy) return;
    const question=event.currentTarget.elements.question.value;
    setBusy(true);
    setAnswer('Checking this innings…');
    try {
      const response=await fetch('/api/matches/demo/ask',{
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({question})
      });
      const result=await response.json();
      setAnswer(response.status===429 || response.status===503 ? 'Answers are temporarily unavailable. Try again later.' : result.answer ?? result.error);
    } catch { setAnswer('Could not load match facts. Try again.'); }
    finally { setBusy(false); }
  }
  return <section id="ask" className="account feed chat">
    <h2>Ask the match</h2>
    <form onSubmit={submit}>
      <label>Current innings<input ref={input} name="question" required maxLength={300} readOnly={listening}
        placeholder="Who is the top scorer?" aria-describedby="topics" /></label>
      <small id="topics">Ask about the score, wickets, overs, run rate, top scorer, last ball, fours, sixes or extras.</small>
      <small id="voice-info">{Recognition
        ? 'English voice input replaces your draft. Your browser may send audio to its speech service.'
        : 'Voice input is unavailable in this browser. Type your question above.'}</small>
      {Recognition && <button type="button" disabled={busy} onClick={dictate} className="mic"
        aria-describedby="voice-info">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="9" y="2" width="6" height="13" rx="3"/>
          <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>
        </svg>{listening?'Cancel listening':'Use microphone'}
      </button>}
      <span role="status">{hint}</span>
      <button disabled={busy || listening}>Ask</button>
      <span role="status">{answer}</span>
    </form>
  </section>;
}
