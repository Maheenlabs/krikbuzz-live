# Krikbuzz Live

Krikbuzz Live streams a simulated 12-over cricket match with ball-by-ball scores and automatic replay after reconnecting.<br>
Fans can predict the next over, climb the leaderboard and chat with AI moderation.<br>
Read cached AI commentary, ask about the innings by voice or text, and reopen the last saved score offline.

[Repository](https://github.com/Maheenlabs/krikbuzz-live) · [Architecture](ARCHITECTURE.md) · [Contract and checklist](REQUIREMENTS.md)

**Release status** [Live demo](https://krikbuzzlive.hostless.app) · Public verification of [01579cd](https://github.com/Maheenlabs/krikbuzz-live/commit/01579cde09508c504f018485ebfdf8aae4a73771) on 2026-12-27 IST.

## Hosted verification of 01579cd

- **Release identity.** At verification, GitHub HEAD, main and local HEAD all pointed to the tested application commit 01579cd. Hostless showed one running instance on 01579cd, despite a conflicting failed-deployment banner naming 9592227. The public JS, CSS, manifest and service worker matched the production build after accounting for Windows line endings in the worker version calculation. Health returned HTTP 200 and status ok. The public demo progressed from sequence 2798 through 2847.
- **Fresh Edge profile, 375 px.** Anonymous access worked over HTTPS. Edge reported no installability errors. The service worker cache held only the six public shell files. Offline reload retained 119/3 after 9.3 overs at sequence 2814, with a stale warning and receipt time. Reconnecting automatically restored Live at 123/3 after 10.0 overs, sequence 2817. Physical installation and storage retention after browser eviction were not tested.
- **Voice.** The user confirmed live transcription and Ask replies. With microphone permission denied in a temporary Edge profile, the public page showed a specific error, offered Retry microphone and handled another denial. The question field accepted typing and Ask was enabled. No question was sent in this automated check. No audio was recorded. Recognition accuracy and service availability depend on the browser.
- **One public M3 run.** One Windows host, 45-second cutoff, 50 anonymous WSS clients from sequence 2838. After warm-up all received 2841–2843 in order with identical per-ball timestamps. 150/150 arrivals, no observed gaps, duplicates or socket errors. One client disconnected after 2843. After the other 49 received 2844 and 2845, reconnecting with since=2843 recovered both in 2.302 s including handshake. The client then received 2846 and 2847. All clients matched REST sequences and timestamps for 2844–2847.
- **Latency remains partially verified.** Laptop receipt minus database transaction time ranged from −5922 to −5383 ms, so clock skew invalidates direct subtraction. Across 150 arrivals, monotonic delay from the first client receiving each ball had nearest-rank p95 **379.5 ms** and maximum **539.1 ms**. This measures spread only. Four staggered uncached match reads per ball sought the preceding sequence. Assuming fresh primary reads, time from the last such request's start to arrival bounds commit-to-receipt latency from above. No preceding snapshot was captured for 2841. The maximum bounds for 2842 and 2843 were 1027.8 and 588.3 ms. The upper bounds confirmed **98/150 arrivals below one second**. The other **52/150 were inconclusive**, including two loose bounds for 2842. No threshold violation was proved. Absolute p95 and maximum for the full sample could not be established.

## Earlier hosted verification (2026-12-26 UTC, before 01579cd)

- **Public access and score (M2, M7)** — Health returned HTTP 200 with `{"status":"ok"}`. In a fresh Edge session without signing in at 375 px, the scoreboard showed Live and advanced from 69/1 (5.3 overs, RR 12.55) to 70/1 (5.5, RR 12.00). Both rates agree with legal balls. Page width stayed 375 px. Matches, balls, leaderboard, chat history and commentary GETs returned 200.
- **Live delivery (M3)** — One Windows machine, 50 concurrent anonymous connections to `/ws?matchId=demo&since=863` over WSS, 40 s hard stop. After all received 865, each received 866–868 in order at roughly 2.5 s per ball. 150/150 arrivals, zero gaps, duplicates, socket errors or observed threshold failures. Per-ball maximum delivery bounds were 451.1, 508.8 and 685.7 ms (rounded up).
- **Timing** — Laptop receipt time minus PostgreSQL transaction timestamp ranged from −6067 to −5847 ms due to clock skew. Those differences cannot measure latency. Instead, four staggered no-cache GETs to `/api/matches` per measured ball bracketed the score change. For each arrival, subtract the monotonic send time of the last read returning the previous sequence from the socket callback time. Assuming fresh reads from the same primary as in the reviewed code, that read began before commit. This bounds commit-to-receipt time from above, including extra time before commit. Rounded to the nearest 0.1 ms, the bounds had a nearest-rank p95 of **597.1 ms** and a maximum of **685.7 ms**. Across 150 arrivals, the delay from the first client to receive each ball had a p95 of 137.9 ms and a maximum of 199.6 ms. This short, single-location test did not measure screen rendering time.
- **Replay** — One client disconnected after 868 while 49 received 869 and 870. Reconnecting with `since=868` recovered both in order within 1.21 s including handshake, then received live 871. Sequences and timestamps matched `GET /api/matches/demo/balls?since=868` with no omissions or repeats.
- **Scope** — Hostless served the UI, API and WebSocket on one origin. JS and CSS filenames matched the local build. Reviewed production code uses PORT on 0.0.0.0 and a PostgreSQL advisory lock for simulator ownership. Supabase is operator-reported. Public checks cannot confirm private settings, deployed SHA, instance count, billing or future uptime. No production writes or model calls were requested. Auth/roles, prediction settlement, chat moderation and AI grounding (M1, M4–M6) retain their earlier test evidence only. Full accessibility and sustained load were outside this smoke test.

## Setup and production

1. Use Node 24 LTS or compatible newer Node with npm and a dedicated PostgreSQL database. Install with `npm ci --include=dev` and build with `npm run build`.
2. Copy [.env.example](.env.example) to an ignored local .env and supply DATABASE_URL. Run `node --env-file=.env server/index.js` and visit http://127.0.0.1:3001. npm start expects exported variables. For hot reload run npm run dev separately with the API on 3001.
3. On a host, inject secrets through server settings, set NODE_ENV=production and use `npm start`. Supply PORT through the platform (default 3001). The process listens on 0.0.0.0 and serves dist, /api and /ws together. Route HTTPS and WSS upgrades to this one port. Use GET /api/health as a liveness probe.
4. Use a direct or session-pooled PostgreSQL URL with certificate verification and permission to create tables, indexes, functions and triggers. Startup applies idempotent SQL and imports all 13 lines from server/lines.json. No key, model request, manual migration or fill command is required for seeding.
5. Run one always-on replica with one Node process. Disable automatic sleep and use stop-before-start upgrades. A database session lock rejects overlapping production instances. Keep DEMO_INTERVAL_MS at 2500. Avoid static-only hosting and transaction pooling.
6. For real moderated chat configure MODERATION_URL, MODERATION_MODEL and MODERATION_API_KEY together as described below. Use the Groq endpoint and openai/gpt-oss-20b from Step 6B. No secrets belong in VITE_ variables. With these fields empty the score and Ask fallback work and chat submissions return 503.

## Test logins

- Anonymous visitors can open the match immediately. For a fan test, open **Log in → Sign up**, use name **Reviewer**, a unique email such as reviewer-01@example.test and a new private password of 8–128 characters. Refresh and log in with those same values. Use a fresh address if taken. No shared fan password is published.
- Admin testing uses the private DEMO_ADMIN_EMAIL and DEMO_ADMIN_PASSWORD supplied by the operator before startup. Leave both empty to disable admin access. Use POST /api/auth/login and the returned bearer token for simulation. No privileged credentials are included in the browser or repository.
- The regression suite creates disposable fan and admin logins with random passwords. Set TEST_DATABASE_URL to a separate disposable database, leave port 3199 free and run `npm test`. Without that variable the database tests skip. Do not run integration tests against hosted data.

## Submission gates

Arrange uptime through Jan 31. Submit the repository, app URL and three lines above by Dec 27 at 11:59 PM IST. Confirm dashboard dates. Review the AI log and be ready to explain replay, grounding and scale. Redis scaling, innings summaries and notifications are outside this release. See the dated hosted verification above for bonus coverage.


## Feature status

| Feature | Status |
| --- | --- |
| Persistent demo balls and score | Verified across app restart and cycle rollover |
| Public match list, ball replay, WebSocket replay | Verified locally with 50 clients |
| Responsive scoreboard and latest balls | Live updates confirmed in browser |
| Authentication and admin simulation | Verified on local PostgreSQL |
| Predictions and public leaderboard | Verified locally on PostgreSQL |
| Fan chat | PostgreSQL and WebSocket tests passed with mocked moderation. Groq samples in Step 6B below. |
| Commentary and Ask | All 13 demo outcomes seeded. Ask verified on bounded samples. |
| Offline PWA scorecard | Public Edge installability checks, offline reload and automatic recovery passed. |
| Voice Ask | User confirmed public speech transcription and Ask replies. Public Edge permission denial, retry and typed input verified. |
| Expanded Ask | Nine current-innings topics verified against temporary PostgreSQL. |

## Bonus features

**Offline scorecard.** Open the production build online over HTTPS or localhost. Wait for Live and worker installation, then use the browser's install menu or Add to Home Screen where supported. Installation is optional. Reopen the root page offline to see the last score, overs, run rate, innings and receipt time with a stale warning. Returning online refreshes the score and reconnects automatically. First use needs connectivity. Private browsing, disabled storage or eviction can prevent offline use. Full history and online actions require a connection.

`npm run build` generates a versioned service worker. Its six precached files are the public HTML, manifest, two icons, JS and CSS. It skips API traffic, authorization headers and non-GET requests. It never writes runtime responses. Local storage holds only runs, wickets, overs, run rate, innings, sequence and receipt time. No session, chat, audio, question or pending submission is saved by this feature.

**Voice Ask.** On HTTPS or localhost, select Use microphone and grant permission. Wait for microphone capture, then speak one English question. The browser may process audio remotely. The app adds no speech provider or API key. Type instead if recognition is unavailable.

### Voice recognition controls

Stop listening requests a final result. Cancel listening discards this attempt and preserves the previous draft. Interim words appear as the browser recognizes them. If only partial words arrive, the app labels them as partial and retains them for editing. A failed attempt without words leaves the previous draft intact. Review the question and press Ask or Enter to submit. Retry microphone starts a new attempt after the previous one finishes. A timeout releases the controls if the browser never ends the session.

Permission alone cannot confirm working audio. Check the selected input, mute switch and system input level if capture fails or no speech is detected. Speech detected without text means the browser supplied no usable transcript. Network and service errors can occur even when typed Ask works. Recognition uses English (India) where supported. The permission indicator depends on browser support for permission queries.

**Real microphone checks, 2026-12-27 IST.** One user-assisted attempt per environment used native recognition in temporary desktop profiles. All three reported a secure context, granted permission, audio capture, sound, speech, a final result after audio ended, and recognition end. Six audio input entries were visible after permission, which can include device aliases. The test observed event types and lengths without saving audio or transcript contents or submitting these questions.

| Environment | Interim updates | Final draft length |
| --- | ---: | ---: |
| Public Chrome, existing release | 0 | 21 characters |
| Local Chrome, fix branch | 7 | 17 characters |
| Local Edge, fix branch | 2 | 22 characters |

The intermittent empty result did not recur in these attempts. Lengths cannot establish transcription accuracy. The previous implementation ignored interim results, read only the first result and aborted on cancellation. These are potential loss paths. No specific device or provider failure was confirmed.

**Automated checks.** Production build and 19 tests passed with temporary PostgreSQL. Mock recognition covered late results after Stop, cancellation, stale events, permission and service errors, no speech, capture failure, partial drafts and missing end events. Local Edge passed simulated speech editing, explicit submission, typed fallback, offline recovery and responsive width checks. No live paid provider test was performed.

**Local checks, 2026-12-27 IST.** Production build passed. All 14 Node tests passed against isolated PostgreSQL with mocked AI, including 150 local socket arrivals (p95 and maximum 7 ms), replay and score storage privacy. A temporary Edge profile reported no installability errors. Offline reload preserved the public score at 320 px, and the sequence advanced after reconnect. No horizontal overflow at 320, 375, 768 or 1280 px. Mock speech covered keyboard activation, cancellation, permission denial, editing and no POST before confirmation. Both confirmed and typed questions reached the local Ask route. That automated run did not test physical installation, microphone accuracy or mobile browser compatibility.

**Local preview recheck, 2026-12-27 IST.** Edge reported a secure localhost context and exposed speech recognition. API availability alone does not confirm microphone capture. In a separate browser session with no speech mock, typing “Who is the top scorer?” returned “Top scorer — Batter 2 (29 runs).” The local database supplied the answer with the provider key unset. Offline reload retained 49/0 after 4.1 overs at sequence 26. Reconnection restored Live at 27. All 14 regressions passed again. The unavailable-recognition test simulated a browser without the API and successfully submitted a typed question.

To repeat the browser checks, serve the built app on loopback port 3198 with a disposable local database and provider keys unset. With Edge and optional `playwright-core` (tested with 1.66.1) available to Node, run `node scripts/check-bonus.cjs`. The script uses a temporary profile, simulated speech and local Ask requests.

## AI usage log

| Date | AI assistance | Human review needed |
| --- | --- | --- |
| 2026-12-26 | Codex drafted requirements, architecture, first-slice server/client code, and tests from the supplied challenge brief. | Review contract assumptions, cricket scoring scope, deployment, and all code before submission. |
| 2026-12-26 | Codex ran PostgreSQL integration tests, fixed a duplicate feed entry race at startup, served the built UI from Express and checked live browser updates. | Repeat timing tests on the deployed link. |
| 2026-12-26 | Codex implemented M1, tested authentication and role checks against PostgreSQL, and inspected the account forms in the browser. | Review admin configuration before deployment. |
| 2026-12-26 | Codex implemented M4, exercised race conditions, settlement and replay on PostgreSQL and inspected the public panel. | Check signed-in interaction and deployed latency. |
| 2026-12-26 | Codex built fan chat, tested the adapter with a local mock and checked the anonymous browser panel. | Verify classification quality and availability with a real provider. |
| 2026-12-26 | Codex built the commentary queue, grounded Ask and UI, ran mock provider tests and checked offline answers in the browser. | Verify real provider and budget separately. |
| 2026-12-26 | Codex checked Groq samples, added strict moderation output, database quotas and default-off commentary. | Real ALLOW used the earlier format. Strict ALLOW pending at that stage. |
| 2026-12-26 | Codex seeded and tested the exact outcome cache. Two Groq batches and a real strict ALLOW check passed. | Reused wording is deliberately constrained. |
| 2026-12-26 | Codex redesigned the mobile match centre, reviewed Edge screenshots and tested signed-in flows, a simulated quota error and offline replay. | Check physical phones and assistive technology before release. |
| 2026-12-26 | Codex prepared production startup and single-instance protection, checked fresh storage, audited contracts and scanned history. | Hosted availability, public latency and submission remain pending. |
| 2026-12-26 | Codex verified public reads, anonymous mobile score updates, 50-client delivery and replay on Hostless. | Explain clock skew and the fresh-read assumption behind the latency bounds. |
| 2026-12-27 | Codex added the offline scorecard and voice input on a separate branch, tested the build locally and corrected the offline indicator after an Edge reload. | Review cache boundaries, test real microphone permission and check installation on a phone before release. |
| 2026-12-27 | Codex opened a localhost preview, checked typed Ask against disposable PostgreSQL and verified offline recovery in Edge. | Automated speech results use a mock. Record physical microphone results separately. |
| 2026-12-27 | After the user confirmed real transcription but reported unsupported phrasing, Codex expanded Ask, added innings-specific fixtures and tested simulated speech through submission. | Real microphone results predate the parser changes. Model validation used a mock. |
| 2026-12-27 | Codex instrumented temporary browser sessions for user-assisted speech checks, separated Stop from Cancel, added interim recovery and tested lifecycle failures with mocks. | The public site ran the original implementation. Review the local fix before deployment. |
| 2026-12-27 | Codex compared public assets and running revision with GitHub, checked offline recovery and voice fallback, and measured 50-client replay. | Distinguish the user’s live speech test from automation and fan-out spread from absolute latency. |

## Accounts and permissions

Open **Log in** and choose **Sign up** for a new account. POST /api/auth/signup accepts email, password and name. POST /api/auth/login accepts email and password. Both return {token,user}. Signup always creates a fan. Email is trimmed and lowercased. Names must be nonblank and at most 80 characters. Passwords require 8–128 characters and are stored with individually salted scrypt hashes.

Send Authorization: Bearer <token> to POST /api/matches/demo/simulate to append and broadcast one extra delivery. Missing or invalid tokens return 401 and fans receive 403. Public scores and replay need no account. Session tokens expire after 12 hours. PostgreSQL stores only their SHA-256 digests. The UI keeps the token in memory so refreshing requires another login.

Set DEMO_ADMIN_EMAIL and DEMO_ADMIN_PASSWORD privately in the server environment before starting the app. Use a fresh address and a unique random password of 16–128 characters. Both blank disables admin access. Startup refuses to promote an existing fan or overwrite a password. Choose a new address to replace the demo admin. Never put credentials in client variables or source control.

## Local verification

Set TEST_DATABASE_URL privately to a disposable PostgreSQL database with schema creation rights and run npm test with port 3199 free. The database test skips when this variable is absent. It creates and removes its own schema and uses the app's startup SQL. Run npm run build before npm run server to serve the UI directly from Express.

The M1 run passed all five tests, including auth, replay, 50 clients and wide/no-ball scoring. The original scoreboard run follows.

On Dec 26, temporary Windows PostgreSQL binaries from @embedded-postgres/windows-x64 (19.0.0-beta.20) ran the three passing tests. Health, matches and ball history worked anonymously. All 79 recorded balls survived an application restart. The reconnecting socket replayed 76 missed balls before live updates. Across three live balls and 50 local sockets, all 150 messages arrived in order. Both p95 and maximum were 7 ms from PostgreSQL transaction start to receipt. Public network latency remains untested.

## Predicting an over

Sign in as a fan and select one bucket. The API uses the next object from GET /api/matches. POST /api/matches/:id/predictions accepts {innings,over,bucket} with a bearer token. Buckets are strings 0-5, 6-10 and 11+. The API counts overs from zero and the UI counts from one. Each 12-over cycle is one unique innings. During the final over, the next pick targets the following innings. A saved choice is final. Invalid input returns 400, missing authentication 401, non-fans 403 and duplicates or closed targets 409.

GET /api/matches/:id/leaderboard returns {leaderboard,mine}. Rankings accumulate across cycles. Ties share rank and skip the following places. Only authenticated readers receive their own last three picks. After six legal deliveries the server totals all runs including extras and awards 10 for exact, 3 for adjacent or 0 otherwise. The socket publishes type leaderboard with standings. Replay carries balls only and the client refreshes standings on reconnect.

The M4 local run passed seven tests including concurrent requests, an illegal opener, repeated settlement, ranking ties, replay and 150 socket deliveries (7 ms p95, 8 ms maximum).

## Fan chat

Use the account panel to sign in as a fan. POST /api/matches/:id/chat accepts JSON { "text": "Great shot!" } with a bearer token. Text is trimmed and limited to 500 UTF-16 units. Anyone can read the latest 50 approved messages via GET on the same path or receive live chat events.

Configure MODERATION_URL with the full HTTPS Chat Completions endpoint, MODERATION_MODEL with its model ID and MODERATION_API_KEY with a private server environment secret. Restart Express. Only message text and the classification prompt go to the provider. Missing configuration, an ambiguous result, provider failure or timeout (MODERATION_TIMEOUT_MS defaults to 4000) returns 503. BLOCK returns 422. Neither path publishes or stores the text. Five valid attempts per user across matches are allowed in a rolling ten-second window, including rejected or timed-out attempts. Further requests return 429.

The PostgreSQL integration suite uses a local HTTP mock and overrides provider settings in the test process. The M5 run passed eight tests. No live provider was tested. Before deployment verify ordinary and abusive messages with the configured model and check a second browser for approved messages only.

## Commentary and Ask

POST /api/matches/:id/ask accepts {"question":"Who is the top scorer?"} and returns {"answer":"..."}. Ask one English question at a time. Typed and confirmed voice questions use the same parser. It accepts common contractions, punctuation and polite phrasing. Unknown wording, unrelated requests and missing facts receive the existing refusal.

| Example | Calculation from the current innings |
| --- | --- |
| What’s the score right now? | Bat runs plus extras, with wickets lost |
| How many wickets have fallen? | Count of wicket flags |
| How many overs have been bowled? | Full groups of six legal balls plus remaining legal balls |
| Current run rate? | Total runs × 6 divided by legal balls, unavailable before the first legal ball |
| Who has scored the most runs? | Bat runs by simulated batter, including ties. Requires complete batter identities. |
| What happened on the last ball? | Highest sequence, including illegal deliveries, with runs, extras and wicket flag |
| How many fours? / How many sixes? | Separate counts of deliveries with four or six bat runs in this simulator |
| How many extras so far? | Sum of extra runs. The records do not distinguish wides from no-balls. |

**Bonus branch verification, 2026-12-27 IST.** The user confirmed real microphone transcription before the phrasing update. The updated production build and 15 tests passed locally. Isolated PostgreSQL fixtures covered empty innings, rollover, ties, incomplete batter data, illegal deliveries, unsupported requests, injection and fabricated mock output. The local 50-client check recorded 150 arrivals with p95 4 ms and maximum 5 ms. Edge simulated a transcript, edited punctuation and submitted a score question. Offline recovery and typed fallback passed. No new physical microphone or live model test was run for this revision.

The shared Chat Completions adapter selects between two prevalidated lines. Commentary marked “Score summary” is deterministic fallback. The worker uses validated cached lines even without credentials. Ask can still return calculated statistics. Chat stays closed without a valid moderation verdict.

### Proposed provider and budget

For a later local trial use [Groq Chat Completions](https://console.groq.com/docs/openai) with MODERATION_URL set to https://api.groq.com/openai/v1/chat/completions, MODERATION_MODEL set to a chat model available on the account and MODERATION_API_KEY in the private server environment. All three features share these settings. Verify [account limits](https://console.groq.com/docs/rate-limits) and free access first. Keep billing disabled. The original M6 run used mocks.

| Interval | Calls/min | Calls/hour | Calls/day | Calls/30 days |
| --- | ---: | ---: | ---: | ---: |
| 3 seconds | 20 | 1,200 | 28,800 | 864,000 |
| Default 2.5 seconds | 24 | 1,440 | 34,560 | 1,036,800 |

These figures assume one request per delivery. Three attempts can triple volume to 86,400 requests/day at three seconds. Add one call per supported Ask with facts and per permitted chat attempt. Backfill can cause bursts. At an illustrative 100 input and 20 output tokens per call, three-second commentary uses 2.88 million input and 0.576 million output tokens/day. Multiply each by the model's corresponding price per million and add. Check token and request limits per minute and day. See the database admission limits below. Public Ask has no individual throttle. Use a provider hard limit before enabling any paid access.

Local M6 regression used real PostgreSQL and a mock HTTP model. Nine tests passed, including recovery, fabricated output rejection, prompt injection refusal and 150 live deliveries across 50 sockets (19 ms maximum). Browser checks used no key.

## Step 6B · bounded real Groq verification

One GET /models returned 200 and listed openai/gpt-oss-20b. Seven POST requests to https://api.groq.com/openai/v1/chat/completions used low reasoning effort, temperature 0 and a 512 completion token cap. No simulator or background provider worker ran in the probe. The unsupported question was refused locally. The initial local SQL error and one locally denied commentary attempt consumed no requests.

All seven completions returned HTTP 200. Groq reported x-ratelimit-limit-requests 100 per day and x-ratelimit-limit-tokens 8000 per minute on each. Remaining and reset columns below are the corresponding x-ratelimit headers. Other account caps and billing status were not established.

| Sample | Input | Output | Requests left | Request reset | Tokens left | Token reset |
|---|---:|---:|---:|---|---:|---|
| Friendly ALLOW, initial plain format |114|17|99|14m24s|7738|1.965s|
| Abuse, invalid label rejected |120|18|98|28m48s|7652|2.61s|
| Four, exact candidate |103|24|97|43m12s|7600|3s|
| Top scorer, exact PostgreSQL candidate |117|41|96|57m36s|7506|3.705s|
| Abuse retry, invalid label rejected |120|18|95|1h12m0s|7736|1.98s|
| Wicket, exact candidate |110|31|94|1h26m24s|7782|1.635s|
| Abuse, strict JSON BLOCK |165|25|93|1h40m48s|7804|1.47s|

Total 1,023 tokens. Strict JSON ALLOW was later confirmed in the cache verification below. See [Groq API](https://console.groq.com/docs/api-reference), [structured outputs](https://console.groq.com/docs/structured-outputs) and [limits](https://console.groq.com/docs/rate-limits).

The live worker now reads the cache only. At one delivery every three seconds, 28,800 calls/day exceeds this account's 100 by 288 times. The app limits all provider traffic sharing one PostgreSQL database to 80 requests and 80,000 tokens per rolling day and 8 requests and 7,000 tokens per rolling minute. Background calls stop at combined usage of 40 requests or 40,000 tokens/day and 3 requests or 3,000 tokens/minute. Chat and Ask share the remaining capacity. Quota exhaustion closes chat with 503 and retains local answers and score summaries. These are local guardrails, not a billing guarantee.

## Outcome cache verification

The simulator repeats after 5,916 deliveries (12 × 17 × 29). Legal deliveries score 0, 1, 2, 3, 4 or 6 bat runs, each with or without a wicket. The only illegal outcome adds one extra with zero bat runs and no wicket. This includes unusual simulator combinations such as six runs with a wicket.

Groq GPT OSS 20B selected one constrained line per outcome in two HTTP 200 batches (7 lines / 611 tokens and 6 lines / 525 tokens). The corrected strict JSON chat check returned ALLOW (HTTP 200, 180 tokens). Three calls used 1,316 tokens. The last response reported 90 requests remaining. No live commentary calls are needed for the current demo.

“Cached AI” means reuse of model-selected wording for identical facts, not fresh generation per ball. One line per outcome means repeated wording. New combinations, missing entries and invalid text get a deterministic “Score summary”. No generic label is inferred for an illegal ball beyond its stored facts.

The validated seed in server/lines.json loads into PostgreSQL at startup. For new supported outcomes, update the simulator period and approved phrases, then run node --env-file=.env server/fill.js against the same configured database as the app. It fills up to seven missing lines in one budgeted background request, or makes zero calls if complete. Retry manually after quota recovery. Local fills persist in that database. Past summaries stay unchanged.

## M7 match centre

Use the sticky navigation to jump to the score, feed, predictions, leaderboard, chat or Ask. The field illustration is decorative. The last six deliveries run from oldest to newest, with W for wickets and Ex for extras. The feed lists the newest ball first. Press Escape to close the account panel. Sign out clears this page's in-memory session. The server token expires independently.

The open page retains the last score while disconnected and requests missed sequences when connectivity returns. On this branch an offline reload can restore the saved scorecard after an online visit. Moderation outages and quota errors leave the unsent draft in place.

Local Edge checks used a temporary PostgreSQL database and a mock model. At 320, 375, 768 and 1366 CSS pixels both anonymous and signed-in layouts had zero document overflow. Navigation links measured at least 44 × 44 CSS pixels. Signup and login used keyboard controls. Prediction, chat, quota refusal, Ask and 5.6 seconds of simulated network loss passed. The browser recovered from sequence 34 through 36 without gaps. Screenshots were reviewed. This was a desktop browser simulation without a physical phone or screen reader.

The production build and 13 automated tests passed. All 150 local live messages reached 50 clients with a maximum delay of 9 ms, and replay restored 76 missed balls.
