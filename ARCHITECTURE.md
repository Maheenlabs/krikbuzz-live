# Krikbuzz Live architecture

[API contract and acceptance criteria](REQUIREMENTS.md) · [Hosting and test logins](README.md)

## Production flow

One Node process serves the React build with Express and handles WebSocket upgrades with ws. It takes PostgreSQL session advisory lock 6517302 before startup SQL. A second instance exits before starting a simulator. Use direct or session-pooled connections. A lost owner connection terminates the process so the host can restart it. This design trades rolling upgrades for one writer and consistent local fan-out.

```mermaid
flowchart LR
  Web[React client] -->|HTTPS| API[Express]
  Web <-->|WSS replay and updates| Hub[ws hub]
  Timer[Demo simulator] -->|transaction| DB[(PostgreSQL)]
  API --> DB
  Timer -->|after commit| Hub
  API -->|approved chat and admin delivery| Hub
  DB -->|history| Hub
  DB -->|pending jobs and outcome cache| Worker[Commentary worker]
  Worker -->|saved lines| DB
  Worker --> Hub
  API -->|Ask and moderation| Budget[PostgreSQL usage ledger]
  Batch[Manual cache fill] --> Budget
  Budget --> Groq[Groq adapter]
```

## Data model

| Relation | Keys and purpose |
| --- | --- |
| users, sessions | Unique normalized email, scrypt hash, role, recent chat attempt timestamps. Expiring session digests reference users. |
| matches | Match ID, sequence cursor, cycle and innings, striker and partner, runs, wickets and legal-ball count. This row holds the scoreboard projection. |
| balls | Primary key (match_id, seq). Cycle, innings, over, legality, bat runs, extras, wicket, batter and timestamp form the replay log. |
| predictions | Primary key (match_id, innings, over_no, user_id). Null points mean unsettled. |
| chat_messages | ID, match, fan, approved text and time. Match and ID index supports recent history. |
| commentary, outcome_lines | One job and result per ball, including lease, attempts and source flags. Exact outcome tuples identify reusable lines. |
| ai_usage | Request ID, timestamp, token reservation and background flag for rolling budgets. |

Each demo cycle is one 72-legal-ball innings. Sequence numbers increase across cycles. Overs display completed overs and the remainder modulo six. Run rate is six times total runs divided by legal balls, displayed as zero before the first legal ball. Replay is unpaginated. Long-running matches increase storage and reconnect costs. Back up the database before upgrades. Startup DDL is additive and has no automatic rollback.

## Critical algorithms

**Replay and live ordering.** On connection, register a match-scoped session, read a high-water `seq`, query all `(since, high-water]` balls in ascending order, and buffer any concurrent broadcasts. Send replay first, then buffered events above high-water in sequence order, then live events. De-duplicate by `(match_id, seq)`. On disconnect, the client reconnects with the last *received* `seq`; the REST replay endpoint provides the same recovery path. Persist before publishing. Test the boundary where a ball commits during replay.

**Score and prediction lock.** Serialize ball writes per match with a database row lock. A prediction insert takes the same match lock, accepts only the next eligible over of the current cycle/innings, and checks that its first delivery has not started, including illegal deliveries. The primary key on match, innings, over and user prevents duplicates. Each demo cycle has a unique innings identifier. When the over ends, sum its runs and settle each prediction exactly once. Adjacent means `0-5` next to `6-10`, and `6-10` next to `11+`; endpoints have one neighbor. The demo ends after exactly 72 legal deliveries, so the final over always completes.

**AI grounding.** The worker validates cached text against the exact delivery facts and falls back to a score summary. Ask computes supported facts (for example top scorer) in code from stored balls, passes only those facts to the LLM for wording, and accepts only an exact precomputed candidate. Questions outside available data get a refusal. Moderation runs before storing/broadcasting chat; fail closed on model outage as a design choice, with a user-facing retry state.

## Phase-by-phase implementation plan

| Phase | Deliverable | Exit test |
| --- | --- | --- |
| 1. Contract and design | These documents; resolve unspecified schemas and deployment choice | Review of contract matrix and data model. |
| 2. First vertical slice | PostgreSQL demo event writer, score projection, public match/ball APIs, WebSocket replay, mobile score | Score tests, build, database restart and 50-client tests when PostgreSQL is available. |
| 3. Auth | Schema, migrations, signup/login, bearer middleware, admin provisioning | Auth/role tests. |
| 4. Realtime hardening | Reconnect soak tests and multi-client latency | 50-client ordered delivery and <1 second fan-out. |
| 5. Engagement | Prediction locking/settlement/leaderboard; chat rate limit/moderation | Race, boundary, and isolation tests. |
| 6. AI and UI | Async commentary, grounded Ask, responsive accessible interface | LLM outage and no-invented-number tests; mobile/keyboard review. |
| 7. Release | Deployment, incognito smoke test, README and `.env.example`, secrets/history scan, submission | Live link, checklist, and dashboard receipt before deadline. |

## Trade-offs and scale

| Choice | Benefit | Cost or limit |
| --- | --- | --- |
| Postgres event log plus score projection | Durable replay and fast scoreboard | Must keep projection transactionally consistent and test rebuilds. |
| Single hub first | Simple ordering and fast delivery | One process is a fan-out bottleneck and failure point. |
| Redis for multiple hubs later | Broadcasts across instances | Pub/sub alone can drop messages; clients still replay from Postgres. |
| Exact outcome cache | Live path stays fast | Commentary may arrive after the ball; wording repeats. |
| Server-side prediction lock | Fair under concurrent submissions | Requires serialized match writes, which may limit simulator throughput. |

At 100,000 fans, socket connection memory and outbound bandwidth are likely to fail first, followed by hot match fan-out and reconnect query load. Scale hubs horizontally, use Redis notification fan-out, bound per-client queues, shard connection load, and index `(match_id, seq)` for replay. Measure before optimizing. A single Postgres instance remains the durable replay authority until load data warrants partitioning.

## M4 implementation

The demo has one innings per cycle. Its public innings ID equals cycle_id, including when reading older ball rows. The predictions primary key is (match_id, innings, over_no, user_id). Under the same match row lock used by the simulator, read the last committed delivery by sequence. Only the following over is eligible, even when the last delivery was illegal. Wrap over 11 to over 0 of the next innings. A transaction settling the sixth legal delivery updates only rows with null points before commit. Repeated settlement cannot increment totals. Rank settled totals across cycles with SQL RANK. The hub broadcasts after commit. The public read restores state after a missed broadcast.

## M5 fan chat

The API checks the match, fan session and text. A PostgreSQL user row lock serializes concurrent submissions across matches. A second statement reads database time after lock acquisition and keeps only attempts newer than ten seconds. It reserves a slot if fewer than five remain. Only timestamps are retained for this limit.

Release the connection before requesting an LLM verdict. Only a completed ALLOW reply permits insertion into chat_messages. After commit, send a chat event with id, matchId, name, text and createdAt to sockets for that match. Ball cursors remain independent. React renders plain text, merges the latest 50 approved rows by ID on reconnect and never adds a draft to the feed. The separate insert and broadcast leave a crash window recoverable via history. Classification quality depends on the provider.

## M6 delivery and grounding

PostgreSQL inserts one commentary job per (match_id, seq) in the delivery transaction. The job becomes visible on commit. Startup backfills missing rows. The simulator immediately broadcasts the existing ball event independently of provider work. A polling worker claims one row with SKIP LOCKED and a 15-second lease. A conditional write checks attempt number and absence of a line. The worker only reads outcome_lines and never calls the provider. It validates the tuple and text on every lookup and emits a labeled summary on misses. Completed rows are published as separate commentary events and GET /api/matches/:id/commentary restores the latest 50 on reconnect.

The simulator stores the striker before applying runs, wicket replacement and over-end strike rotation. PostgreSQL groups current-cycle balls by batter. Extras count toward team totals only. Ask recognizes whole questions locally, includes tied leaders and refuses missing data. No raw question is sent to the model. Both features accept only exact candidate sentences constructed from the relevant data. This deliberately limits language variety. Invalid Ask output returns the calculated fact. Commentary falls back after bounded retries.

### Ask and voice input

Typed input and reviewed speech transcripts follow the same POST route. The server normalizes case, punctuation and supported phrasing, then checks the whole question against nine allowed topics. A single PostgreSQL statement joins balls to the current match, cycle and innings. It calculates totals, tied leaders and the latest delivery in one snapshot, so a rollover cannot mix innings. Empty innings yield no row. Missing batter identities disable only the leader answer. The simulator records bat runs and extras separately but does not label the type of extra. Only precomputed answer choices reach the provider. A response outside that exact set or a provider failure returns the calculated answer.

The browser keeps one speech session active through the end event. Stop requests final words, Cancel preserves the previous draft and a timeout releases stuck controls. The user reviews text before submission. The app stores no audio. Browser speech services may process audio remotely.

### Offline scorecard

The production worker precaches only the versioned public shell. API requests, authorization headers and non-GET requests bypass the cache. Local storage holds only the score, wickets, overs, innings, run rate, sequence and receipt time. On an offline reload the browser labels that snapshot stale. On reconnect it refreshes from the public API and resumes WebSocket updates.

## Step 6B admission control

All provider calls reserve a row in ai_usage under a transaction advisory lock shared by PostgreSQL workers. Check both rolling windows before sending. Reserve UTF-8 prompt bytes plus 128 formatting tokens and 512 completion tokens, then replace with actual usage. Failed requests retain their estimate. The estimate is conservative for these prompts but is not a tokenizer. Separate databases and outside clients consume provider quota independently. The local loopback mock in test mode is exempt. Only explicit batch maintenance calls the commentary model. Groq GPT OSS 20B moderation requires a strict decision enum. Unrecognized replies fail closed.

The outcome_lines primary key is a JSON tuple [bat runs, extra runs, wicket, legal]. No sequence, identity, innings or cumulative score participates. The batch tool constrains each output field with an outcome-specific enum and validates it again before writing. The checked-in seed makes coverage portable. Cache hits have cached=true and misses have fallback=true.
