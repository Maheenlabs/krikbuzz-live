import React, {useEffect, useState} from 'react';

export function mergeChat(current, incoming) {
  const messages = new Map([...current,...incoming].map(item=>[item.id,item]));
  return [...messages.values()].sort((a,b)=>Number(a.id)-Number(b.id)).slice(-50);
}

const path = '/api/matches/demo/chat';

export default function Chat({session,messages,setMessages,connection}) {
  const [text,setText] = useState('');
  const [pending,setPending] = useState(false);
  const [notice,setNotice] = useState('');
  const [history,setHistory] = useState('Loading chat…');
  const [retry,setRetry] = useState(0);
  useEffect(()=>{
    const controller = new AbortController();
    fetch(path,{signal:controller.signal}).then(async response=>{
      if(!response.ok) throw Error();
      const data = await response.json();
      setMessages(current=>mergeChat(current,data.messages));
      setHistory('');
    }).catch(()=>{if(!controller.signal.aborted) setHistory('Chat history unavailable.');});
    return ()=>controller.abort();
  },[connection,retry,setMessages]);

  async function submit(event) {
    event.preventDefault();
    if(pending || !text.trim()) return;
    setPending(true);
    setNotice('Checking message…');
    try {
      const response = await fetch(path,{method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.token},
        body:JSON.stringify({text})});
      const result = await response.json();
      if(!response.ok) { setNotice(response.status===503?'Moderation unavailable or quota reached. Your message was not sent. Try again later.':result.error); return; }
      setMessages(current=>mergeChat(current,[result]));
      setText('');
      setNotice('Message sent.');
    } catch { setNotice('Could not confirm delivery. Check chat before retrying.'); }
    finally { setPending(false); }
  }
  return <section id="chat" className="feed account chat" aria-labelledby="chat-title">
    <h2 id="chat-title">Fan chat</h2>
    {history && <p role="status">{history} {history.includes('unavailable') &&
      <button onClick={()=>setRetry(n=>n+1)}>Retry</button>}</p>}
    {!history && !messages.length && <p>Start the conversation.</p>}
    <div role="log" aria-label="Latest messages" tabIndex={0}>
      {messages.slice().reverse().map(message=><p key={message.id}>
        <strong>{message.name}</strong> <time dateTime={message.createdAt}>
          {new Date(message.createdAt).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}
        </time><br/>{message.text}</p>)}
    </div>
    {session?.user.role==='fan' ? <form onSubmit={submit}>
      <label>Message<input value={text} onChange={e=>setText(e.target.value)} required
        readOnly={pending} maxLength={500} aria-describedby="chat-limit"/></label>
      <small id="chat-limit">{text.length}/500 · Up to 5 attempts per 10 seconds. Messages are moderated before posting.</small>
      <button disabled={pending || !text.trim()}>Send</button>
      <span role="status" className={notice && !pending && notice!=="Message sent." ? "warning" : ""}>{notice}</span>
    </form> : <p>Log in as a fan to send messages.</p>}
  </section>;
}
