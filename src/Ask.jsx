import React, {useEffect, useRef, useState} from 'react';
import {createVoice} from './voice.js';

const Recognition = window.isSecureContext && (window.SpeechRecognition || window.webkitSpeechRecognition);

export default function Ask() {
  const [answer,setAnswer]=useState('');
  const [busy,setBusy]=useState(false);
  const input = useRef(null);
  const active = useRef(null);
  const [listening,setListening] = useState(false);
  const [hint,setHint] = useState('');
  const [finishing,setFinishing] = useState(false);
  const [permission,setPermission] = useState('');
  useEffect(() => {
    let alive = true, status;
    const changed = () => setPermission(status.state);
    navigator.permissions?.query({name:'microphone'}).then(result => {
      if (!alive) return;
      status = result;
      changed();
      status.addEventListener('change',changed);
    }).catch(()=>{}); // Some browsers support speech but not microphone permission queries.
    return () => {
      alive = false;
      status?.removeEventListener('change',changed);
      active.current?.dispose();
      active.current = null;
    };
  }, []);

  function dictate() {
    if (active.current || busy) return;
    try {
      const session = createVoice(Recognition, (message, waiting=false) => {
        if (active.current !== session) return;
        setHint(message);
        setFinishing(waiting);
      }, (message, words) => {
        if (active.current !== session) return;
        active.current = null;
        setListening(false);
        setFinishing(false);
        setHint(message);
        if (words) {
          input.current.value = words;
          input.current.focus();
        }
      });
      active.current = session;
      setListening(true);
      setHint('Starting recognition. Allow microphone access if prompted…');
      session.start();
    } catch (error) {
      active.current = null;
      setListening(false);
      setHint('Voice input could not start (' + error.name + '). Type your question instead.');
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
      <small id="voice-info">{!window.isSecureContext
        ? 'Voice input requires HTTPS or localhost. Type your question above.'
        : Recognition
        ? 'English voice input replaces your draft. Your browser may send audio to its speech service.'
        : 'Voice input is unavailable in this browser. Type your question above.'}</small>
      {Recognition && permission && <small>Microphone permission · {permission==='prompt'?'Ask on use':permission}</small>}
      {Recognition && <button type="button" disabled={busy || finishing}
        onClick={listening ? ()=>active.current?.stop() : dictate} className="mic"
        aria-describedby="voice-info">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="9" y="2" width="6" height="13" rx="3"/>
          <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>
        </svg>{listening ? 'Stop listening' : hint ? 'Retry microphone' : 'Use microphone'}
      </button>}
      {listening && <button type="button" onClick={()=>active.current?.cancel()}>Cancel listening</button>}
      <span className="voice-status" role="status" aria-atomic="true">{hint}</span>
      <button disabled={busy || listening}>Ask</button>
      <span role="status">{answer}</span>
    </form>
  </section>;
}
