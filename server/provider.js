import {reserve,reconcile} from './budget.js';

export async function complete(system,text,background=false,classification=false, schema=null) {
  const { MODERATION_URL, MODERATION_API_KEY, MODERATION_MODEL } = process.env;
  if (!MODERATION_API_KEY || !MODERATION_MODEL) throw Error('Unconfigured');
  const url = new URL(MODERATION_URL);
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1') throw Error('Requires HTTPS');
  const mock = url.hostname === '127.0.0.1' && process.env.NODE_ENV === 'test';
  const id = mock ? null : await reserve(Buffer.byteLength(system+text+JSON.stringify(schema))+640,background);
  const structured = classification && MODERATION_MODEL==='openai/gpt-oss-20b';
  const response = await fetch(url, {
    method:'POST', redirect:'error',
    signal:AbortSignal.timeout(Math.min(10000, Math.max(100, Number(process.env.MODERATION_TIMEOUT_MS) || 4000))),
    headers:{Authorization:'Bearer '+MODERATION_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({
      model:MODERATION_MODEL, max_completion_tokens:512,
      ...(MODERATION_MODEL==='openai/gpt-oss-20b' ? {reasoning_effort:'low',temperature:0} : {}),
      ...(schema ? {response_format:{type:'json_schema',json_schema:{name:'commentary',strict:true,schema}}} : {}),
      ...(structured ? {response_format:{type:'json_schema',json_schema:{
        name:'decision',strict:true,schema:{type:'object',additionalProperties:false,
          properties:{decision:{type:'string',enum:['BLOCK','ALLOW']}},required:['decision']}
      }}} : {}),
      messages:[
        {role:'system',content:system},
        {role:'user',content:text}
      ]
    })
  });
  if (!response.ok) throw Error('Provider unavailable');
  const body=await response.json();
  if (!mock) await reconcile(id,body.usage?.total_tokens);
  const choice = body.choices?.[0];
  const verdict = choice?.message?.content?.trim();
  if (choice?.finish_reason !== 'stop' || !verdict) throw Error('Invalid completion');
  return structured ? JSON.parse(verdict).decision : verdict;
}

export async function grounded(lines,background=false) {
  const output = await complete('Return exactly one of the supplied cricket lines verbatim. Choose the most natural line.', JSON.stringify(lines),background);
  if (!lines.includes(output)) throw Error('Unsupported output');
  return output;
}
