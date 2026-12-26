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
  const [status, setStatus] = useState('Loading live match…');

  useEffect(() => {
    let stopped = false;
    let ws;
    let timer;
    let lastSeq = 0;
    const connect = () => {
      if (stopped) return;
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
          if (!stopped) setMatch(current => {
            const incoming = data.matches.find(item => item.id === 'demo');
            return !current || (incoming && incoming.seq >= current.seq) ? incoming : current;
          });
        }).catch(() => setStatus('Reconnecting…'));
      };
      ws.onclose = () => {
        if (stopped) return;
        setStatus('Reconnecting…');
        timer = setTimeout(connect, 1000);
      };
      ws.onerror = () => ws.close();
    };
    fetch('/api/matches').then(r => {
      if (!r.ok) throw new Error('Match unavailable');
      return r.json();
    }).then(data => {
      if (stopped) return;
      const demo = data.matches.find(item => item.id === 'demo');
      setMatch(demo);
      lastSeq = demo?.seq || 0;
      return fetch(`/api/matches/demo/balls?since=${Math.max(0, lastSeq - 12)}`);
    }).then(r => r?.json()).then(data => {
      if (stopped) return;
      // Anything newer than the snapshot arrives via socket replay.
      setBalls(data.balls.filter(ball => ball.seq <= lastSeq).reverse());
      connect();
    }).catch(() => setStatus('Unable to load match. Refresh to retry.'));
    return () => { stopped = true; clearTimeout(timer); ws?.close(); };
  }, []);

  return <main>
    <header><span className="brand">Krikbuzz <strong>Live</strong></span><span className="status" role="status">{status}</span></header>
    <Account session={session} setSession={setSession} />
    <section className="hero" aria-labelledby="match-title">
      <div className="eyebrow">DEMO MATCH · INNINGS {match?.innings ?? '—'} · CYCLE {match?.cycleId ?? '—'}</div>
      <h1 id="match-title">Live match centre</h1>
      {match ? <><div className="score" aria-live="polite">{match.runs}<span>/</span>{match.wickets}</div>
        <div className="stats"><span>Overs <strong>{match.overs}</strong></span><span>Run rate <strong>{match.runRate.toFixed(2)}</strong></span></div></>
        : <p>Waiting for the scoreboard…</p>}
    </section>
    {match?.next && <Predictions session={session} match={match} revision={revision} />}
    <Ask />
    <Chat session={session} messages={messages} setMessages={setMessages} connection={connection}/>
    <section className="feed" aria-labelledby="feed-title"><div className="section-head"><h2 id="feed-title">Ball by ball</h2><span>Latest first</span></div>
      {balls.length ? <ol>{balls.map(ball => <li key={ball.seq}>
        <span className="ball-no">#{ball.seq}</span>
        <span>{ball.wicket ? 'Wicket!' : ball.legal ? `${ball.batRuns + ball.extraRuns} run${ball.batRuns + ball.extraRuns === 1 ? '' : 's'}` : 'Extra · illegal ball'}</span>
        <small className="commentary">{lines[ball.seq] ?
          (lines[ball.seq].fallback ? 'Score summary · ' : lines[ball.seq].cached ? 'Cached AI · ' : '') + lines[ball.seq].line :
          lineError ? 'Commentary unavailable' : 'Commentary pending…'}</small>
        <small>Over {ball.over + 1}</small>
      </li>)}</ol> : <p className="empty">The next delivery will appear here.</p>}
    </section>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
