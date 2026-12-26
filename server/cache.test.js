import test from 'node:test';
import assert from 'node:assert/strict';
import seed from './lines.json' with {type:'json'};
import {outcomes,key,lookup,fillBatch} from './cache.js';
import {demoDelivery} from './score.js';

test('full simulator period has grounded cached commentary and no API calls',async()=>{
  const seen=new Set();
  for(let seq=1;seq<=5916;seq++){
    const d=demoDelivery(seq%72,seq);
    seen.add(key({bat_runs:d.batRuns,extra_runs:d.extraRuns,legal:d.legal,wicket:d.wicket}));
  }
  assert.equal(seen.size,13);
  assert.deepEqual(seen,new Set(Object.keys(seed)));
  const db={query:async(_, [facts])=>({rows:[{line:seed[facts]}]})};
  for(const [facts,b] of outcomes()){
    const line=await lookup(db,{...b,seq:999,batter:'unrelated'});
    assert.ok(line);
    assert.equal(/wicket/i.test(line),b.wicket);
    assert.equal(/extra/i.test(line),!!b.extra_runs);
    assert.equal(/does not count|illegal/i.test(line),!b.legal);
    if(b.legal) assert.match(line,new RegExp(['Dot ball|No run','One run','2 runs','3 runs','4 runs','','6 runs'][b.bat_runs],'i'));
    assert.equal(line,seed[facts]);
  }
  assert.equal(await fillBatch(db),0);
});

test('reject fabricated, missing or mismatched lines',async()=>{
  for(const line of ['Batter 7 wins!', 'One run and a wicket!',undefined]){
    assert.equal(await lookup({query:async()=>({rows:[{line}]})},
      {bat_runs:1,extra_runs:0,wicket:false,legal:true}),null);
  }
});
