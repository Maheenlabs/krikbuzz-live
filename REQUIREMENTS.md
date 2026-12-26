# Krikbuzz Live requirements

Source: challenge brief and submission checklist supplied in this conversation. This document preserves the required paths, field names, and behavior. Details the brief leaves open are marked **design choice** and must not be mistaken for a required contract.

## Exact contract matrix

| Surface | Request or event | Required response or rule | Verification |
| --- | --- | --- | --- |
| Health | `GET /api/health` | `{ "status": "ok" }` | Exact body and success status. |
| Signup | `POST /api/auth/signup` with `{email,password,name}` | `{ "token": "...", "user": {...} }`; bearer token; new users are fans | Valid signup, duplicate email, invalid input; role cannot be self assigned. |
| Login | `POST /api/auth/login` with `{email,password}` | `{ "token": "...", "user": {...} }` | Correct and incorrect credentials; token authenticates protected routes. |
| Matches | `GET /api/matches` | Match list; always-live match has id `demo` | Demo match discoverable. Response shape beyond list is unspecified. |
| Ball replay | `GET /api/matches/:id/balls?since=<seq>` | `{ "balls": [...] }`; **every** ball after `seq` | Strictly increasing, gap-free sequences after known `seq`; empty when caught up. |
| Live socket | `/ws?matchId=<id>&since=<seq>` | Every ball is JSON with `"type":"ball"` and increasing integer `"seq"` | Replay all missed balls in order before live balls; 50 clients receive every ball within 1 second. |
| Prediction | `POST /api/matches/:id/predictions` with `{innings,over,bucket}` | `bucket` is `0-5`, `6-10`, or `11+`; one per fan per over, only for the next eligible over, before its first delivery | Reject duplicate, invalid bucket, late submission, wrong cycle/over; score 10 exact, 3 adjacent, 0 otherwise after over. |
| Leaderboard | `GET /api/matches/:id/leaderboard` | Live ranked prediction scores | Points and ranking match settled overs. Response shape unspecified. |
| Chat | `POST /api/matches/:id/chat` with `{text}` | Match chat is realtime; 5 messages per 10 seconds; abusive text blocked with HTTP 422 | Rate boundary, moderation rejection, and socket fan-out. |
| Ask | `POST /api/matches/:id/ask` with `{question}` | `{ "answer": "..." }`; answers use stored data, refuse unsupported questions | Exact known statistic, unknown statistic, prompt injection, and no invented numbers. |
| Simulator control | `POST /api/matches/:id/simulate` | Admin only | Fan and unauthenticated requests rejected; admin permitted. Payload and response unspecified. |

Access assumption approved for this build: `GET /api/matches`, `GET /api/matches/:id/balls`, `GET /api/matches/:id/leaderboard`, and `/ws` are public reads. Predictions and chat require a bearer token; simulator control requires an admin token. Authentication for Ask is a design choice to settle when that feature is built. Exact HTTP error shapes and most read response shapes are unspecified; use consistent structured errors internally.

Prediction assumption approved for later implementation: only the next eligible over in the current innings/cycle accepts predictions. Its first delivery locks it, even if that delivery is a wide or no-ball. An immutable cycle identifier and innings identifier distinguish later demo loops; uniqueness and settlement keys include both. These are implementation assumptions because the brief leaves cycle representation open.

## Mandatory behavior

| ID | Requirement | Acceptance condition |
| --- | --- | --- |
| M1 | Signup/login; fan and admin roles enforced by server | A client supplied `role=admin` cannot gain admin rights; only admin can call simulate. |
| M2 | Durable, sequenced delivery and ball-correct score | A committed ball and its `seq` survive restart; runs, wickets, legal-ball overs, and run rate recompute correctly. Wides/no-balls do not advance legal balls. |
| M3 | Fast fan-out and reliable reconnect | Every ball reaches each of 50 live clients within 1 second of commit; reconnect from last seen `seq` yields every later ball exactly once, ordered before live traffic. |
| M4 | Next-over predictions | One fan has at most one prediction per `(match, innings, over)`; start-of-over lock uses server state; settlement gives 10/3/0 points and refreshes leaderboard. |
| M5 | Chat | Messages broadcast by match; sixth message in a rolling 10 seconds is rejected; abusive message returns 422 and is never stored or broadcast. |
| M6 | Grounded AI | Every ball eventually has one-line commentary based only on that ball; generation cannot delay ball commit/broadcast. Ask answers use stored facts and refuse unsupported claims. |
| M7 | Mobile and accessible UX | Scoreboard, ball feed, predictions, leaderboard, chat, and Ask work at phone width; loading, empty, and error states; keyboard use, labels, focus, and screen-reader announcements. |
| Demo | Continuous simulator | Match `demo` produces at least one ball every 3 seconds and loops forever, including innings/match reset behavior with sequences still increasing. |

## Optional scope

| ID | Feature | Decision gate |
| --- | --- | --- |
| G1 | Redis pub/sub across two WebSocket instances | Add after single-instance correctness and 50-client test; preserve replay source of truth in storage. |
| G2 | AI innings summary with three highlights | Add after grounded per-ball commentary and Ask pass. |
| Bonus | Wicket push, offline PWA scorecard, voice Ask | Choose only after mandatory behavior and live deployment pass. |

## Evaluation and submission gates

| Gate | Weight or deadline | Evidence to prepare |
| --- | --- | --- |
| Auth/roles; feed/model; realtime; predictions; chat; AI; engineering | 10 / 12 / 20 / 15 / 10 / 18 / 15 points | Contract and unit tests, 50-client latency run, replay trace, screenshots, commit history. |
| Bonus | Up to +30 | Working live feature, demonstrated separately. |
| Repository | Fresh public repo created after Dec 21; no secrets in repo or history | GitHub metadata; secret scan of current tree and history. |
| Deployment | Incognito live link remains up until Jan 31 | Incognito smoke test and uptime plan. |
| README | Setup, `.env.example`, test logins, feature status, AI usage log | README checklist before submission. Do not publish real credentials. |
| Files | `ARCHITECTURE.md`, required endpoint and tool names exactly | Final docs and route audit. The brief specifies no additional tool names. |
| Submission | Repo link, app link, three-line description by Dec 27, 11:59 PM IST | Dashboard submission receipt. |
| Walkthrough | 50% project / 50% AI walkthrough; solo work | Explain replay, grounded numbers, and first bottleneck at 100,000 fans. |

## Acceptance test plan

1. Run route contract tests for exact methods, paths, request keys, and mandated response keys.
2. Simulate legal balls, wides, no-balls, wickets, over completion, innings reset, and restart; compare materialized score with a replay calculation.
3. Connect 50 clients, record commit and receipt times, then disconnect and reconnect selected clients from their last `seq`; assert ordered complete delivery and latency under 1 second.
4. Race duplicate predictions against the same over and submissions at the first ball; assert one row and server-side lock. Settle buckets at 0-5, 6-10, and 11+ boundaries and verify points.
5. Send six chat messages within 10 seconds, abusive content, and messages across two matches; assert rate limit, 422 rejection, and match isolation.
6. Disable/slow the LLM during balls; assert live delivery still meets latency and commentary later completes or shows a safe fallback. Ask known and unknown statistics and verify every numeric answer against storage.
7. Review mobile widths, keyboard flow, screen reader labels, empty/loading/error states, incognito deployment, secret scan, and README/submission checklist.
