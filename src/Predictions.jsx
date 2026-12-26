import React, {useEffect, useState} from 'react';

export default function Predictions({match,session,revision}) {
  const {innings,over} = match.next;
  const [data,setData] = useState(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [reload,refresh] = useState(0);
  const [offline,setOffline] = useState(false);
  const token = session?.token;
  useEffect(()=>{
    let active = true;
    fetch('/api/matches/demo/leaderboard',{headers:token ? {Authorization:'Bearer '+token} : {}})
      .then(response=>{
        if(!response.ok) throw Error();
        return response.json();
      }).then(result=>{
        if(active) { setData(result); setOffline(false); }
      }).catch(()=>{ if(active) setOffline(true); });
    return ()=>{active=false;};
  },[token,revision,innings,over,reload,match.overs.split('.')[0]]);
  const picked = data?.mine.find(p=>p.innings===innings && p.over===over);
  async function predict(bucket) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/matches/demo/predictions',{
        method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({innings,over,bucket})
      });
      const result = await response.json();
      if(!response.ok) setError(result.error);
      else setData(old=>({...old,mine:[{...result,points:null},...old.mine]}));
    } catch { setError('Could not confirm your pick. Check the saved picks below.'); }
    finally { refresh(n=>n+1); setBusy(false); }
  }
  return <section id="predict" className="feed picks" aria-label="Predictions and leaderboard">
    <h2>Predict the runs</h2>
    <p role="status">Innings {innings} · Over {over+1} · {picked ? 'Pick saved' : 'Open until the first delivery'}</p>
    {session?.user.role==='fan' ?
      <div role="group" aria-label="Choose a runs bucket">
        {['0-5','6-10','11+'].map(bucket=><button key={bucket} disabled={offline || !data || busy || !!picked}
          aria-pressed={picked?.bucket===bucket} onClick={()=>predict(bucket)}>{bucket}</button>)}
      </div> : <p>Log in as a fan to predict.</p>}
    <p>One pick per over. Earn 10 points for an exact match or 3 for a neighboring bucket.</p>
    {error && <p role="alert">{error}</p>}
    {offline && <button onClick={()=>refresh(n=>n+1)}>Retry loading scores</button>}
    <div aria-live="polite">{data?.mine.map(p=><p key={p.innings+'-'+p.over}>
      Innings {p.innings} · Over {p.over+1} · {p.bucket} runs · {p.points!==null ?
        'Settled · +'+p.points+' pts' : p===picked ? 'Saved' : 'Locked'}
    </p>)}</div>
    <h2 id="ranks">Leaderboard</h2>
    {offline && !data ? <p>Scores unavailable.</p> : !data ? <p>Loading scores…</p> : !data.leaderboard.length ? <p>Ranks appear after a predicted over ends.</p> :
      <ol aria-label="Fan rankings">{data.leaderboard.map(row=><li key={row.id}>
        <strong>#{row.rank}</strong><span>{row.name}</span>{row.points} pts
      </li>)}</ol>}
  </section>;
}
