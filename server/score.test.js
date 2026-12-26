import test from 'node:test';
import assert from 'node:assert/strict';
import { demoDelivery, nextScore } from './score.js';

test('legal overs and run rate follow committed ball data', () => {
  let score = { runs: 0, wickets: 0, legalBalls: 0 };
  for (let i = 0; i < 6; i++) score = nextScore(score, { legal: true, batRuns: 1, extraRuns: 0, wicket: false });
  assert.deepEqual(score, { runs: 6, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 6 });
  score = nextScore(score, { legal: false, batRuns: 0, extraRuns: 1, wicket: false });
  assert.deepEqual(score, { runs: 7, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 7 });
  score = nextScore(score, { legal: true, batRuns: 0, extraRuns: 0, wicket: true });
  assert.deepEqual(score, { runs: 7, wickets: 1, legalBalls: 7, overs: '1.1', runRate: 6 });
});

test('demo illegal ball does not advance the over', () => {
  const ball = demoDelivery(11, 17);
  assert.deepEqual(ball, { legal: false, batRuns: 0, extraRuns: 1, wicket: false, over: 1 });
});

test('wide and no-ball with four bat runs keep the same legal count', () => {
  const wide = nextScore({runs:5,wickets:0,legalBalls:5}, {legal:false,batRuns:0,extraRuns:1});
  assert.equal(wide.runs,6);
  const noBall = nextScore(wide,{legal:false,batRuns:4,extraRuns:1});
  assert.deepEqual(noBall,{runs:11,wickets:0,legalBalls:5,overs:'0.5',runRate:13.2});
});

import { points, target } from './predictions.js';
test('bucket edges and cycle rollover',()=>{
  for(const [runs,expected] of [[0,[10,3,0]],[5,[10,3,0]],[6,[3,10,3]],[10,[3,10,3]],[11,[0,3,10]]])
    assert.deepEqual(['0-5','6-10','11+'].map(b=>points(runs,b)),expected);
  assert.deepEqual(target(3,11),{innings:4,over:0});
});
