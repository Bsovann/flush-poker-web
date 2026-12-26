# Phase 3 · Family tables

Create a table and share its link with up to five friends. Invite links expire after 30 minutes and can be replaced by the host. Seats are reserved for six hours. Players who join mid-hand wait for the next deal. You can mark yourself as sitting out at any time. The next deal includes connected players who are ready and have chips. Keep at least two ready seats to deal.

Players have 30 seconds per move. The server checks when possible or folds when a call is owed. A disconnected seat retains its place in the current hand, and the clock keeps running. After settlement, use **Table settings** to top up an eligible stack or transfer hosting. When the host is offline, another connected player can take over between hands. Reactions are rate-limited and players can mute them locally. Unmuting shows only new reactions.

The browser wraps each WebSocket command in `{ requestId, request }` with a positive integer ID. Only the sending socket receives `{ type: 'ack', requestId }`, with an additional `error` message on rejection. Table updates and reactions can arrive while controls wait for this reply. Clients that send bare commands still receive the original broadcasts and errors.

## Storage and deployment

Run Node 24 and use the same build and HTTPS setup as Phase 2. Set `TABLE_DB_PATH` to a database on a persistent, private volume for the single Fastify process. The defaults are `.data/dev.sqlite` for development and `.data/tables.sqlite` for the production build. Keep the database and its SQLite sidecar files on the same volume. The database contains private table state, so give access only to the server operator.

A single SQLite write stores each accepted room update before the server sends it to clients. The same database restores seats, hands, deadlines and accepted actions on restart. An elapsed turn resolves on recovery, and the next actor gets a fresh deadline. The server removes expired rooms and retries failed invite and room cleanup on the next 30-second sweep. Phase 2 rooms lived in memory, so finish those sessions before deploying. Refresh cached Phase 2 clients to load room protocol version 2. Health stays on version 1.

## Verify

Run `npm run verify` for the full suite. The tests cover unequal-stack side pots, a timed-out disconnected actor, late joins, six seats, host transfer, private views and retrying an action and settlement across restarts. With `npm run dev` running, use `npm run test:browser` to exercise heads-up and six-browser play. See [Phase 2](PHASE-2.md) for Chromium setup.
