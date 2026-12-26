export async function complete(system,text) {
  const { MODERATION_URL, MODERATION_API_KEY, MODERATION_MODEL } = process.env;
  if (!MODERATION_API_KEY || !MODERATION_MODEL) throw Error('Unconfigured');
  const url = new URL(MODERATION_URL);
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1') throw Error('Requires HTTPS');
  const response = await fetch(url, {
    method:'POST', redirect:'error',
    signal:AbortSignal.timeout(Math.min(10000, Math.max(100, Number(process.env.MODERATION_TIMEOUT_MS) || 4000))),
    headers:{Authorization:'Bearer '+MODERATION_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({
      model:MODERATION_MODEL,
      messages:[
        {role:'system',content:system},
        {role:'user',content:text}
      ]
    })
  });
  if (!response.ok) throw Error('Provider unavailable');
  const choice = (await response.json()).choices?.[0];
  const verdict = choice?.message?.content?.trim();
  if (choice?.finish_reason !== 'stop' || !verdict) throw Error('Invalid completion');
  return verdict;
}

export async function grounded(lines) {
  const output = await complete('Return exactly one of the supplied cricket lines verbatim. Choose the most natural line.', JSON.stringify(lines));
  if (!lines.includes(output)) throw Error('Unsupported output');
  return output;
}
