export function nextScore(previous, ball) {
  const legalBalls = previous.legalBalls + (ball.legal ? 1 : 0);
  const runs = previous.runs + ball.batRuns + ball.extraRuns;
  return {
    runs,
    wickets: previous.wickets + (ball.wicket ? 1 : 0),
    legalBalls,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls ? Number((runs * 6 / legalBalls).toFixed(2)) : 0,
  };
}

export function demoDelivery(legalBalls, seq) {
  const pattern = [1, 0, 4, 2, 1, 6, 0, 3, 1, 0, 2, 4];
  const illegal = seq % 17 === 0;
  return {
    legal: !illegal,
    batRuns: illegal ? 0 : pattern[(seq - 1) % pattern.length],
    extraRuns: illegal ? 1 : 0,
    wicket: !illegal && seq % 29 === 0,
    over: Math.floor(legalBalls / 6),
  };
}
