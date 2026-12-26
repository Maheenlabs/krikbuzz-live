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
| Persistent demo balls and score | Implemented; requires PostgreSQL |
| Public match list, ball replay, WebSocket replay | Implemented |
| Responsive scoreboard and latest balls | Implemented |
| Auth, predictions, chat, AI, leaderboard | Planned |

## AI usage log

| Date | AI assistance | Human review needed |
| --- | --- | --- |
| 2026-12-26 | Codex drafted requirements, architecture, first-slice server/client code, and tests from the supplied challenge brief. | Review contract assumptions, cricket scoring scope, deployment, and all code before submission. |
