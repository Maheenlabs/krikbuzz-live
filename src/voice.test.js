import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoice} from './voice.js';

function attempt() {
  let rec;
  const updates = [], drafts = [];
  class Mock {
    start() { rec = this; this.onstart(); }
    stop() { this.stops = (this.stops || 0) + 1; }
    abort() { this.onend(); }
  }
  const session = createVoice(Mock, msg => updates.push(msg),
    (msg, text) => { updates.push(msg); drafts.push(text); });
  session.start();
  return {session,rec,updates,drafts};
}

test('mock voice waits for final results after stop, ignores stale results and ends once', () => {
  const {session,rec,updates,drafts} = attempt();
  assert.equal(rec.interimResults,true);
  rec.onaudiostart();
  rec.onspeechstart();
  rec.onresult({results:[{isFinal:false,0:{transcript:'Run'}}]});
  assert.match(updates.at(-1),/Interim/);
  session.stop();
  session.stop();
  assert.equal(rec.stops,1);
  rec.onaudioend();
  rec.onresult({results:['Run','rate?'].map(transcript=>({isFinal:true,0:{transcript}}))});
  assert.deepEqual(drafts,[]);
  rec.onend();
  rec.onresult({results:[{isFinal:true,0:{transcript:'late'}}]});
  rec.onerror({error:'network'});
  rec.onend();
  assert.deepEqual(drafts,['Run rate?']);
  assert.match(updates.at(-1),/Final transcript/);
});

test('mock voice distinguishes service, capture, permission and empty-session failures', () => {
  for (const [error,pattern] of [['network',/network/],['no-speech',/No speech/],
    ['audio-capture',/input device/],['not-allowed',/denied/],
    ['service-not-allowed',/blocked/],['language-not-supported',/English/]]) {
    const {rec,updates,drafts} = attempt();
    rec.onerror({error});
    rec.onend();
    assert.match(updates.at(-1),pattern);
    assert.deepEqual(drafts,['']);
  }
  const {rec,updates} = attempt();
  rec.onspeechstart();
  rec.onend();
  assert.match(updates.at(-1),/Speech detected.*no transcript/);
});

test('mock voice labels partial drafts and does not overwrite after cancel or disposal', () => {
  for (const action of ['network','end','cancel','dispose']) {
    const {session,rec,drafts,updates} = attempt();
    rec.onresult({results:[{isFinal:false,0:{transcript:'How many'}}]});
    if (action==='network') rec.onerror({error:action});
    if (action==='cancel' || action==='dispose') session[action]();
    rec.onend();
    if (action==='network') assert.match(updates.at(-1),/network.*partial/);
    assert.deepEqual(drafts,action==='dispose'?[]:action==='cancel'?['']:['How many']);
  }
});

test('mock voice releases a stalled session and preserves the browser error without end', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const stalled = attempt();
  stalled.session.stop();
  t.mock.timers.tick(6000);
  assert.match(stalled.updates.at(-1),/timed out/);
  assert.deepEqual(stalled.drafts,['']);
  const failed = attempt();
  failed.rec.onerror({error:'network'});
  t.mock.timers.tick(2000);
  assert.match(failed.updates.at(-1),/network error/);
  assert.deepEqual(failed.drafts,['']);
});
