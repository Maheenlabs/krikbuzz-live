import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import Account from './Account.jsx';

import Predictions from './Predictions.jsx';

import Chat, {mergeChat} from './Chat.jsx';

import Ask from './Ask.jsx';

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
  const [match, setMatch] = useState(null);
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
  const [status, setStatus] = useState('Connecting…');

  useEffect(() => {
    let stopped = false;
    let ws;
    let timer;
    let lastSeq = 0;
    const connect = () => {
      if (stopped) return;
      if (!navigator.onLine) { setStatus('Offline'); return; }
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${location.host}/ws?matchId=demo&since=${lastSeq}`);
      ws.onopen = () => { setStatus('Live'); reconnected(n=>n+1); refreshBoard(n=>n+1); };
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
        fetch('/api/matches').then(r => r.json()).then(data => {
          if (!stopped && ws.readyState===1) setMatch(current => {
            const incoming = data.matches.find(item => item.id === 'demo');
            return !current || (incoming && incoming.seq >= current.seq) ? incoming : current;
          });
        }).catch(() => ws.close());
      };
      ws.onclose = () => {
        if (stopped) return;
        setStatus(navigator.onLine?'Reconnecting…':'Offline');
        timer = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    };
    const start = () => fetch('/api/matches').then(r => {
      if (!r.ok) throw new Error('Match unavailable');
      return r.json();
    }).then(data => {
      if (stopped) return;
      const demo = data.matches.find(item => item.id === 'demo');
      if(!demo) throw Error();
      setMatch(demo);
      lastSeq = demo?.seq || 0;
      return fetch(`/api/matches/demo/balls?since=${Math.max(0, lastSeq - 12)}`);
    }).then(r => r?.json()).then(data => {
      if (stopped) return;
      // Anything newer than the snapshot arrives via socket replay.
      setBalls(data.balls.filter(ball => ball.seq <= lastSeq).reverse());
      connect();
    }).catch(() => {
      if(stopped) return;
      setStatus(navigator.onLine?'Unavailable':'Offline');
      timer=setTimeout(start,4000);
    });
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
      {status!=='Live' && <p role="status">{match?'Showing the last received score. Reconnecting automatically.':'Waiting for match data. Retrying automatically.'}</p>}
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
          {balls.length ? balls.slice(0,6).reverse().map(ball=><Mark key={ball.seq} ball={ball}/>) : 'Waiting for play'}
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
          </li>)}</ol> : <p>{match?'Waiting for the first delivery.':'Loading deliveries…'}</p>}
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
