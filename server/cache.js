import {readFileSync} from 'node:fs';
import {demoDelivery} from './score.js';
import {complete} from './provider.js';

export function key(b) {
  return JSON.stringify([b.bat_runs,b.extra_runs,b.wicket,b.legal]);
}

// One full period of the run pattern, illegal delivery and wicket schedules.
export function outcomes() {
  const all=new Map();
  for(let seq=1;seq<=12*17*29;seq++) {
    const {batRuns,extraRuns,wicket,legal}=demoDelivery(0,seq);
    const b={bat_runs:batRuns,extra_runs:extraRuns,wicket,legal};
    all.set(key(b),b);
  }
  return all;
}

export function allowed(b) {
  if(!b.legal) return ['One extra. The ball does not count.','An illegal delivery adds one extra.'];
  const runs=b.bat_runs;
  const total=runs===1?'One run':runs+' runs';
  if(b.wicket) return runs===0 ? ['Wicket! No runs added.','A wicket falls for no run.'] :
    [total+' and a wicket!', 'Wicket! '+total+' added.'];
  return runs===0 ? ['Dot ball. No run.','No runs off that delivery.'] :
    [total+' off that ball.',total+' added to the total.',total+' from the delivery.'];
}

export async function initializeCache(db) {
  await db.query('CREATE TABLE IF NOT EXISTS outcome_lines(facts text PRIMARY KEY,line text NOT NULL)');
  const seed=JSON.parse(readFileSync(new URL('./lines.json',import.meta.url),'utf8'));
  for(const [facts,b] of outcomes()) {
    if(allowed(b).includes(seed[facts])) await save(db,facts,seed[facts]);
  }
}
async function save(db,facts,line) {
  await db.query('INSERT INTO outcome_lines VALUES($1,$2) ON CONFLICT(facts) DO UPDATE SET line=excluded.line WHERE outcome_lines.line IS DISTINCT FROM excluded.line',[facts,line]);
}
export async function lookup(db,b) {
  const facts=key(b);
  const {rows:[hit]}=await db.query('SELECT line FROM outcome_lines WHERE facts=$1',[facts]);
  return hit && known.has(facts) && allowed(b).includes(hit.line) ? hit.line : null;
}
const known=outcomes();

// Explicit one-shot maintenance only. Each invocation makes at most one request.
export async function fillBatch(db) {
  const missing=[];
  for(const [facts,b] of known) {
    if(!await lookup(db,b)) missing.push([facts,b]);
    if(missing.length===7) break;
  }
  if(!missing.length) return 0;
  const properties=Object.fromEntries(missing.map(([,b],i)=>['ball'+i,{type:'string',enum:allowed(b)}]));
  const schema={type:'object',properties,required:Object.keys(properties),additionalProperties:false};
  const output=await complete('Write one concise cricket line per ball using its allowed wording. Facts are bat runs, extras, wicket, legal. No history.',
    JSON.stringify(Object.fromEntries(missing.map(([facts],i)=>['ball'+i,JSON.parse(facts)]))),true,false,schema);
  const lines=JSON.parse(output);
  let count=0;
  for(const [i,[facts,b]] of missing.entries()) {
    const line=lines['ball'+i];
    if(!allowed(b).includes(line)) continue;
    await save(db,facts,line);
    count++;
  }
  return count;
}
