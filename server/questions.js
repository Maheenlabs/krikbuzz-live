// Match a complete request. Never extract a supported phrase from arbitrary instructions.
const topics = [
  ['score', /^(?:(?:current|live|team|total|match) )?score(?: of the match)?$|^how many runs (?:have we scored|has the team scored|are on the board)$/],
  ['wickets', /^(?:how many |number of )?wickets(?: lost| have fallen| have been lost| have we lost| are down| down| fell)?$/],
  ['overs', /^(?:how many |number of )?overs(?: bowled| played| have been bowled| have been played| have we played| have gone by| are done)?$/],
  ['rate', /^(?:current |team )?(?:run rate|runrate|runs per over)$/],
  ['top', /^(?:who(?: is|s) )?(?:currently )?(?:the )?(?:current )?(?:top|highest|leading) (?:run )?(?:scorers?|scoring batter)$|^(?:who(?: has|s)? (?:scored|made|got)|who has) (?:the )?(?:most|highest) runs$/],
  ['latest', /^(?:what happened (?:on |off |in )?|what was |how many runs (?:on|off) )?(?:the )?(?:last|latest|most recent|previous) (?:ball|delivery)$/],
  ['fours', /^(?:how many |number of )?(?:fours|4s)(?: hit| are hit| were hit| have been hit| have we hit| have been scored| were scored| are there)?$/],
  ['sixes', /^(?:how many |number of )?(?:sixes|6s)(?: hit| are hit| were hit| have been hit| have we hit| have been scored| were scored| are there)?$/],
  ['extras', /^(?:how many |number of |total )?(?:extras|extra runs)(?: conceded| given| were given| have been given| have been conceded| are there)?$/],
];

export function topicFor(question) {
  const q = question.normalize('NFKC').toLowerCase()
    .replace(/[’'‘]/g, '').replace(/[,.?!:;“”"…–—-]+/g, ' ').trim().replace(/\s+/g, ' ')
    .replace(/^please /, '').replace(/^(?:(?:can|could|would) you )?(?:please )?(?:tell|show|give) me /, '')
    .replace(/^(?:whats|what is|how much is) /, '').replace(/^the /, '')
    .replace(/^total number of /, 'number of ')
    .replace(/ please$/, '').replace(/ (?:right now|now|so far|currently|at the moment)$/, '')
    .replace(/ (?:in |for |of )?(?:this|the current) innings$/, '')
    .replace(/ (?:in|of) (?:this|the) match$/, '')
    .replace(/ (?:now|so far|right now)$/, '');
  return topics.find(([, pattern]) => pattern.test(q))?.[0];
}
