# Krikbuzz Live architecture plan

This design guides the first vertical slice and later phases. The challenge contract is recorded in [REQUIREMENTS.md](REQUIREMENTS.md).

## Proposed stack and flow

React mobile client; Express API and `ws` WebSocket server; PostgreSQL as durable source of truth; background worker for later AI work; optional Redis when running more than one hub. The specific LLM provider and hosting platform remain open until credentials, cost, and deployment limits are known.

```mermaid
flowchart LR
  Fan[Mobile web client] -->|public read REST| API[Express API]
  Fan <-->|/ws replay + live| Hub[WebSocket hub]
  Sim[Demo ball simulator] -->|ball transaction| DB[(Postgres)]
  API --> DB
  Hub --> DB
  Sim -->|committed ball event| Hub
  Sim -->|commentary job| Queue[Background job queue]
  Queue --> AI[LLM adapter]
  AI --> DB
  API -->|grounded Ask + moderation| AI
  Hub -. multi-instance fan-out .- Redis[(Redis pub/sub)]
```

The ball transaction assigns the next sequence, stores the delivery, and updates score state. Broadcast happens after commit. A slow or failed LLM call never holds that transaction or broadcast. The hub replays from Postgres; Redis, if added, only carries notifications.

## Data model

| Entity | Key fields and constraints | Purpose |
| --- | --- | --- |
| `users` | `id`, unique normalized `email`, password hash, `name`, server assigned `role` (`fan`/`admin`), timestamps | Authentication and role enforcement. |
| `matches` | `id` (`demo`), teams, status, current innings, next global `seq`, timestamps | Match identity and simulator cursor. |
| `innings` | `(match_id, cycle_id, innings_no)` unique, batting/bowling team, target, status | Unique innings across demo loops. |
| `balls` | `(match_id, seq)` unique; innings, over, delivery index, legal flag, bat/extras runs, wicket data, striker/bowler, committed time, commentary status/text | Immutable ordered event log; all score and player facts derive from stored ball data. |
| `score_state` | `match_id`, innings, runs, wickets, legal balls, last seq, run rate | Transactional projection for fast reads; rebuildable from `balls`. |
| `predictions` | unique `(user_id, match_id, cycle_id, innings_no, over)`; bucket, submitted time, settlement points | Prevent duplicates and settlement conflicts across loops. |
| `chat_messages` | `id`, match/user IDs, text, created time, moderation result | Durable match chat; only approved messages are visible. |
| `ai_jobs` | unique `(match_id, seq, kind)`, state, attempts, error | Idempotent asynchronous commentary and optional summary work. |

Use integer runs and legal-ball counts. Display overs as `floor(legal_balls/6).(legal_balls%6)`; run rate is `runs * 6 / legal_balls` with a defined zero-ball display. Sequence numbers remain monotonic across demo loops so reconnect cursors never become ambiguous. A finite simulated match resets match/innings state for the next loop while retaining historical balls and a new innings or cycle identifier. Exact cricket event schema and match length are design choices to settle before implementation.

## Critical algorithms

**Replay and live ordering.** On connection, register a match-scoped session, read a high-water `seq`, query all `(since, high-water]` balls in ascending order, and buffer any concurrent broadcasts. Send replay first, then buffered events above high-water in sequence order, then live events. De-duplicate by `(match_id, seq)`. On disconnect, the client reconnects with the last *received* `seq`; the REST replay endpoint provides the same recovery path. Persist before publishing. Test the boundary where a ball commits during replay.

**Score and prediction lock.** Serialize ball writes per match with a database row lock. A prediction insert takes the same match lock, accepts only the next eligible over of the current cycle/innings, and checks that its first delivery has not started, including illegal deliveries. A unique index on user, match, cycle, innings and over prevents duplicates. When the over ends, sum its runs and settle each prediction exactly once. Adjacent means `0-5` next to `6-10`, and `6-10` next to `11+`; endpoints have one neighbor. Define treatment of an unfinished over at innings end before implementation; proposed choice is to settle it using its actual runs.

**AI grounding.** Commentary receives only one structured ball event with a short instruction to produce one line; validate it contains no unsupported numbers, and use a deterministic fallback if the model fails. Ask computes supported facts (for example top scorer) in code from stored balls, passes only those facts to the LLM for wording, and checks numbers in the output against the supplied facts. Questions outside available data get a refusal. Moderation runs before storing/broadcasting chat; fail closed on model outage as a design choice, with a user-facing retry state.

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

## Step 6B admission control

All provider calls reserve a row in ai_usage under a transaction advisory lock shared by PostgreSQL workers. Check both rolling windows before sending. Reserve UTF-8 prompt bytes plus 128 formatting tokens and 512 completion tokens, then replace with actual usage. Failed requests retain their estimate. The estimate is conservative for these prompts but is not a tokenizer. Separate databases and outside clients consume provider quota independently. The local loopback mock in test mode is exempt. Only explicit batch maintenance calls the commentary model. Groq GPT OSS 20B moderation requires a strict decision enum. Unrecognized replies fail closed.

The outcome_lines primary key is a JSON tuple [bat runs, extra runs, wicket, legal]. No sequence, identity, innings or cumulative score participates. The batch tool constrains each output field with an outcome-specific enum and validates it again before writing. The checked-in seed makes coverage portable. Cache hits have cached=true and misses have fallback=true.
