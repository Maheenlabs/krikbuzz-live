# Krikbuzz Live

Live cricket match centre. This first slice shows a continuously simulated `demo` match with a persistent score, ball feed, public REST replay, and WebSocket replay. Auth, predictions, chat, and AI are planned but not implemented.

## Local setup

Requires Node.js and PostgreSQL. Create a PostgreSQL database named `krikbuzz_live`; set `DATABASE_URL` as shown in [.env.example](.env.example). The application creates its first-slice tables on server start. Do not commit a real `.env` file.

1. Run `npm install`.
2. Set `DATABASE_URL` in your environment, then run `npm run server`.
3. In another terminal, run `npm run dev` and open the Vite URL.
4. Run `npm test` and `npm run build` to check the score logic and client build.

The server uses port 3001 by default. `GET /api/health`, `GET /api/matches`, `GET /api/matches/demo/balls?since=0`, and `/ws?matchId=demo&since=0` are public. The simulator writes a delivery every 2.5 seconds by default.

## Feature status

| Feature | Status |
| --- | --- |
| Persistent demo balls and score | Verified across app restart and cycle rollover |
| Public match list, ball replay, WebSocket replay | Verified locally with 50 clients |
| Responsive scoreboard and latest balls | Live updates confirmed in browser |
| Auth, predictions, chat, AI, leaderboard | Planned |

## AI usage log

| Date | AI assistance | Human review needed |
| --- | --- | --- |
| 2026-12-26 | Codex drafted requirements, architecture, first-slice server/client code, and tests from the supplied challenge brief. | Review contract assumptions, cricket scoring scope, deployment, and all code before submission. |
| 2026-12-26 | Codex ran PostgreSQL integration tests, fixed a duplicate feed entry race at startup, served the built UI from Express and checked live browser updates. | Repeat timing tests on the deployed link. |

## Local verification

Set TEST_DATABASE_URL privately to a disposable PostgreSQL database with schema creation rights and run npm test with port 3199 free. The database test skips when this variable is absent. It creates and removes its own schema and uses the app's startup SQL. Run npm run build before npm run server to serve the UI directly from Express.

On Dec 26, temporary Windows PostgreSQL binaries from @embedded-postgres/windows-x64 (19.0.0-beta.20) ran the three passing tests. Health, matches and ball history worked anonymously. All 79 recorded balls survived an application restart. The reconnecting socket replayed 76 missed balls before live updates. Across three live balls and 50 local sockets, all 150 messages arrived in order. Both p95 and maximum were 7 ms from PostgreSQL transaction start to receipt. Public network latency remains untested.
