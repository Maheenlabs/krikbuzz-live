import React, {useState} from 'react';

export default function Ask() {
  const [answer,setAnswer]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event) {
    event.preventDefault();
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
      <label>Current innings<input name="question" required maxLength={300}
        placeholder="Who is the top scorer?" aria-describedby="topics" /></label>
      <small id="topics">Try “Score”, “Wickets”, “Run rate” or “Top scorer”.</small>
      <button disabled={busy}>Ask</button>
      <span role="status">{answer}</span>
    </form>
  </section>;
}
