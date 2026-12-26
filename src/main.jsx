import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import Account from './Account.jsx';

import Predictions from './Predictions.jsx';

import Chat, {mergeChat} from './Chat.jsx';

import Ask from './Ask.jsx';
import {readScore, saveScore} from './scoreCache.js';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    console.warn('Offline app shell unavailable');
  });
}

function mergeLines(previous,lines) {
  const next = {...previous};
  for(const line of lines) next[line.seq]=line;
  return Object.fromEntries(Object.entries(next).slice(-50));
}

import Field from './Field.jsx';

function Mark({ball}) {
  const runs=ball.batRuns+ball.extraRuns;
  const label=ball.wicket?'W':!ball.legal?'Ex':runs;
  return <b className={'mark m'+label}>{label}</b>;
}

function App() {
  const [lines,setLines]=useState({});
  const [lineError,setLineError]=useState(false);
  const [messages,setMessages] = useState([]);
  const [connection,reconnected] = useState(0);
  const [session,setSession] = useState(null);
  const [revision,refreshBoard] = useState(0);
  const [match, setMatch] = useState(readScore);
  useEffect(() => {
    if (match?.id === 'demo') saveScore(match);
  }, [match]);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/matches/demo/commentary',{signal:controller.signal})
      .then(r=>r.json()).then(data=>{
        setLines(old=>mergeLines(old,data.lines));
        setLineError(false);
      }).catch(()=>{if(!controller.signal.aborted) setLineError(true);});
    return ()=>controller.abort();
  },[connection]);
  const [balls, setBalls] = useState([]);
  const [status, setStatus] = useState(navigator.onLine ? 'Connecting…' : 'Offline');

  useEffect(() => {
    let stopped = false;
    let ws;
    let timer;
    let lastSeq = 0;
    let starting = false;
    const connect = () => {
      if (stopped) return;
      if (!navigator.onLine) { setStatus('Offline'); return; }
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${location.host}/ws?matchId=demo&since=${lastSeq}`);
      const socket = ws;
      const updateScore = () => fetch('/api/matches', {cache:'no-store'}).then(r => r.json()).then(data => {
        if (stopped || ws !== socket || socket.readyState !== WebSocket.OPEN) return;
        const incoming = data.matches.find(item => item.id === 'demo');
        if (!incoming) throw Error();
        const savedAt = Date.now();
        setMatch(current => !current || incoming.seq >= current.seq ? {...incoming, savedAt} : current);
        setStatus('Live');
      }).catch(() => socket.close());
      ws.onopen = () => { updateScore(); reconnected(n=>n+1); refreshBoard(n=>n+1); };
      ws.onmessage = event => {
        const ball = JSON.parse(event.data);
        if (ball.type === 'commentary') {
          setLines(old=>mergeLines(old,[ball]));
          return;
        }
        if (ball.type === 'chat' && ball.matchId === 'demo') {
          setMessages(current=>mergeChat(current,[ball]));
          return;
        }
        if (ball.type === 'leaderboard') refreshBoard(n=>n+1);
        if (ball.type !== 'ball' || ball.seq <= lastSeq) return;
        lastSeq = ball.seq;
        setBalls(current => [ball, ...current].slice(0, 12));
        updateScore();
      };
      ws.onclose = () => {
        if (stopped) return;
        setStatus(navigator.onLine?'Reconnecting…':'Offline');
        timer = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    };
    const start = async () => {
      if (starting || stopped || !navigator.onLine) return;
      starting = true;
      try {
        const r = await fetch('/api/matches', {cache:'no-store'});
        if (!r.ok) throw new Error('Match unavailable');
        const data = await r.json();
        if (stopped) return;
        const demo = data.matches.find(item => item.id === 'demo');
        if(!demo) throw Error();
        setMatch({...demo, savedAt:Date.now()});
        lastSeq = demo?.seq || 0;
        const history = await fetch(`/api/matches/demo/balls?since=${Math.max(0, lastSeq - 12)}`);
        const {balls} = await history.json();
        if (stopped) return;
        // Anything newer than the snapshot arrives via socket replay.
        setBalls(balls.filter(ball => ball.seq <= lastSeq).reverse());
        connect();
      } catch {
        if(stopped) return;
        setStatus('Offline or unreachable');
        timer=setTimeout(start,4000);
      } finally { starting = false; }
    };
    const offline=()=>{setStatus('Offline');ws?.close();};
    const online=()=>{
      if(!ws || ws.readyState===WebSocket.CLOSED) {
        clearTimeout(timer);
        if(ws) connect(); else start();
      }
    };
    window.addEventListener('offline',offline);
    window.addEventListener('online',online);
    start();
    return () => {
      window.removeEventListener('offline',offline);
      window.removeEventListener('online',online);
      stopped = true; clearTimeout(timer); ws?.close(); };
  }, []);


  return <>
    <a className="skip" href="#score">Skip to score</a>
    <header><div className="wrap bar">
      <div className="brand"><i aria-hidden="true"/>Krikbuzz <strong>Live</strong></div>
      <Account session={session} setSession={setSession}/>
    </div></header>
    <nav aria-label="Match centre"><div className="wrap">
      {[['score','Score'],['balls','Feed'],['predict','Predict'],['ranks','Leaderboard'],['chat','Chat'],['ask','Ask']].map(([id,label])=>
        <a href={'#'+id} key={id}>{label}</a>)}
    </div></nav>
    <main className="wrap">
      <div className="intro" id="score" tabIndex={-1}><h1>Match centre</h1>
        <span className={'status '+(status==='Live'?'live':'')} role="status">{status}</span>
      </div>
      {status!=='Live' && <p className="stale" role="status">{match
        ? 'Score may be stale · Last received ' + new Date(match.savedAt).toLocaleString() + '.'
        : 'No score available yet.'} Reconnecting automatically.</p>}
      <section className="hero" aria-label="Demo match score">
        <Field/>
        <div className="summary">
          <div className="eyebrow">Demo match · 12 overs</div>
          {match ? <>
            <div className="score" aria-live="polite" aria-atomic="true">
              <span aria-hidden="true">{match.runs}<em>/</em>{match.wickets}</span>
              <span className="sr">{match.runs} runs for {match.wickets} wickets after {match.overs} overs</span>
            </div>
            <div className="stats"><div>Overs<b>{match.overs}</b></div><div>Run rate<b>{match.runRate.toFixed(2)}</b></div><div>Innings<b>{match.innings}</b></div></div>
          </> : <p>Loading score…</p>}
        </div>
        <div className="recent"><strong>Last six</strong>
          {balls.length ? balls.slice(0,6).reverse().map(ball=><Mark key={ball.seq} ball={ball}/>) : status==='Offline'?'Unavailable offline':'Waiting for play'}
        </div>
      </section>
      <div className="columns">
        <section id="balls" className="feed" aria-labelledby="feed-title">
          <div className="section-head"><h2 id="feed-title">Ball by ball</h2><small>Latest first</small></div>
          {balls.length ? <ol>{balls.map(ball=><li key={ball.seq}>
            <Mark ball={ball}/>
            <div><strong>{ball.wicket?'Wicket':!ball.legal?'Extra':ball.batRuns===0?'Dot ball':ball.batRuns===1?'1 run':ball.batRuns+' runs'}</strong>
              <small>Over {ball.over+1} · #{ball.seq}</small>
              <p>{lines[ball.seq]?.line ?? (lineError?'Commentary unavailable':'Commentary pending…')}
                {lines[ball.seq] && <small>{lines[ball.seq].fallback?'Score summary':lines[ball.seq].cached?'Cached AI':'AI'}</small>}
              </p>
            </div>
          </li>)}</ol> : <p>{status==='Offline'?'Connect to see deliveries.':match?'Waiting for the first delivery.':'Loading deliveries…'}</p>}
        </section>
        <div className="side">
          {match?.next ? <Predictions session={session} match={match} revision={revision}/> : <section id="predict" className="feed">Waiting for predictions and ranks…</section>}
          <Chat session={session} messages={messages} setMessages={setMessages} connection={connection}/>
          <Ask/>
        </div>
      </div>
    </main>
  </>;
}
createRoot(document.getElementById('root')).render(<App />);
