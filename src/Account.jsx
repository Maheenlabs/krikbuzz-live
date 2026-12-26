import React, { useState } from 'react';

export default function Account({session,setSession}) {
  const [signup, setSignup] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch(signup ? '/api/auth/signup' : '/api/auth/login', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify(Object.fromEntries(new FormData(event.currentTarget)))
      });
      const result = await response.json();
      if (!response.ok) setError(result.error);
      else setSession(result);
    } catch {
      setError('Unable to reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }
  const title = signup ? 'Create account' : 'Log in';
  return <details className="account" id="account" onKeyDown={e=>{if(e.key==="Escape"){e.currentTarget.open=false;e.currentTarget.querySelector("summary").focus();}}}>
    <summary>{session ? session.user.name + ' · ' + session.user.role : 'Log in'}</summary>
    {session ? <div className="profile"><p role="status">Signed in as {session.user.email} ({session.user.role})</p><button onClick={()=>setSession(null)}>Sign out on this page</button></div> :
      <form onSubmit={submit} aria-label={title}>
        {signup && <label>Name<input name="name" autoComplete="name" required maxLength={80}/></label>}
        <label>Email<input type="email" name="email" autoComplete="email" required maxLength={254}/></label>
        <label>Password (8–128 characters)<input key={title} name="password" type="password"
          autoComplete={signup ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required/></label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{busy ? 'Please wait…' : title}</button>
        <button type="button" disabled={busy} onClick={() => {setSignup(!signup); setError('');}}>
          {signup ? 'Log in instead' : 'Sign up'}
        </button>
      </form>}
  </details>;
}
