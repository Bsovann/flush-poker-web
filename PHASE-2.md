# Phase 2 · Private heads-up tables

The sections below describe the original prototype. See [Phase 3](PHASE-3.md) for the current room behavior and storage and [Phase 4](PHASE-4.md) for public HTTPS configuration.

## Play a hand

1. With Node 24, run `npm ci` followed by `npm run dev` at the repository root. Open http://127.0.0.1:5173/ and create a table with a display name.
2. Copy the invite link. For a local test, open it in another browser profile or a private window. A regular second tab shares the first seat. You can also paste the link under **Join table**.
3. The host starts the hand once both players are connected. Each player begins with 2,000 play chips and blinds of 10/20. The button acts first preflop. For a quick showdown, call, then check when prompted through the river.
4. Refresh during play to resume with the same browser and table address. After settlement, the host can deal again. The button rotates and stacks carry over. An empty stack receives a 2,000-chip rebuy on that deal.

The two seats stay reserved until the table expires six hours after creation. The lobby link takes you back to the start screen. Use the table URL to return. Closing the browser or losing a connection leaves the hand waiting for the player whose turn it is. Clearing the seat cookie loses that seat. Restarting the single server clears every room, session and hand.

## Repeat the two-browser check

With the development server running, use a second terminal. Install Chromium once with `npx playwright install chromium`, then run `npm run test:browser`. Alternatively, set `CHROMIUM_PATH` to a local Chromium executable. The [browser test](tests/heads-up.ts) uses isolated desktop and mobile sessions, checks refresh and offline recovery, plays a showdown and a fold, and inspects the WebSocket frames each browser receives.

## Run across networks

Run `npm run build`, then `PUBLIC_ORIGIN=https://poker.example.com npm start` from the root with your actual public HTTPS origin. The built Fastify process serves the browser and API together. Put it behind a TLS reverse proxy that forwards the whole site, including WebSocket upgrades on `/api/rooms/:room/live`. Keep all requests on one process. The internal address defaults to `127.0.0.1:3000` and accepts `HOST` and `PORT` overrides. With the default loopback configuration you can open http://127.0.0.1:3000/ directly after building.

Use the public HTTPS address in both browsers when testing from separate networks. The invite uses the page's origin. Local loopback links work on the same computer.

## Session and message flow

- The host creates a room via `POST /api/rooms`. A random invite secret travels in the link fragment. The joining browser submits it in a JSON body to `POST /api/rooms/:room/join` and replaces the address with a clean table URL. Replacing an invite revokes the previous link. Each link expires after 30 minutes or the first successful guest admission.
- Each seat has its own random HttpOnly, SameSite=Strict cookie scoped to that room's API path. HTTPS adds Secure. The server keeps the digest and checks the browser origin and membership for each socket. A display name has no authority.
- A connection starts with a fresh snapshot. The host requests a deal with the current hand number. A move includes the hand number, an action ID and the expected engine version. Synchronous processing and the engine's receipts protect against overlapping moves and repeated debits within a hand. The browser waits for a fresh snapshot after reconnecting.
- The server builds a separate, strictly validated snapshot per seat using `viewFor`. Only the actor receives legal controls. Only a showdown reveals both live hands. Invite secrets go only to the waiting host. The hand, deck and receipt history stay on the server.

Run `npm run verify` for the project checks. [Room tests](tests/rooms.test.ts) exercise actual WebSocket delivery, origin checks, invite replacement and expiration, private views, reconnects, action validation, payouts and the second deal.
