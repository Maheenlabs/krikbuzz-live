import test from 'node:test';
import assert from 'node:assert/strict';
import {readScore, saveScore} from './scoreCache.js';

test('score storage keeps only public scalar fields and tolerates blocked or damaged storage', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  let raw;
  const storage = {
    setItem(key, value) { raw = value; },
    getItem() { return raw; }
  };
  Object.defineProperty(globalThis, 'localStorage', {value:storage, configurable:true});
  const facts = {runs:21,wickets:2,innings:9,overs:'2.2',seq:602,runRate:9};
  saveScore({...facts, token:'excluded', user:{name:'private'}, next:{over:3}});
  const {savedAt,...stored} = JSON.parse(raw);
  assert.deepEqual(stored,facts);
  assert.deepEqual(readScore(),{...facts,savedAt});
  saveScore({...facts,overs:{text:'private'}});
  assert.deepEqual(readScore(),{...facts,savedAt});
  raw = '{';
  assert.equal(readScore(),null);
  storage.getItem = storage.setItem = () => { throw Error('blocked'); };
  assert.equal(readScore(),null);
  assert.doesNotThrow(()=>saveScore(facts));
});
