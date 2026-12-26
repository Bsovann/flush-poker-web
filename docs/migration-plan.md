# Flush Poker Web
## Migration plan · Draft 1

**First release goal** — A family member opens an invite on their phone, picks a name, and joins a private Texas Hold’em table. Everyone can play several hands, react to a big win, and recover their seat after a refresh. Nobody needs to install an app or run a server.

**First milestone** — Two people on different networks play one complete heads-up hand, see the correct payout, and start the next hand with the dealer button moved. This is the earliest useful demonstration of the full system.

### Proposed scope

| First private beta | After the first game nights |
| --- | --- |
| No-limit Texas Hold’em, 2–6 seats, play chips with no cash value | More variants, tournament formats and table sizes |
| Guest sessions, private invite links, waiting room and host controls | Optional accounts, saved groups and persistent statistics |
| Mobile and desktop table, action history, turn indicator, reactions and mute | Text chat with moderation, richer social features |
| Recovery after disconnects, timeouts and server restarts | Practice with bots using the same rules, hand review and replay |

These are proposed defaults. Start with one table format, 2,000 chips per seat and 10/20 blinds. Allow chip top-ups between hands only and record them separately from winnings. Exclude payments, real-money wagering and public matchmaking from this plan.

## 1. Preserve the 2023 project and extract what works

Keep the [Android repository at 816264d](https://github.com/Bsovann/flush-poker-android/tree/816264dd7397fa21a85d3d0860c3eb06bcc98922) intact. Create a sibling repository called `flush-poker-web` when implementation begins. Link the two projects in their documentation and keep a source map of any migrated code, fixtures and artwork. This keeps the original build and history available while the web project evolves independently.

| Android evidence | Migration decision |
| --- | --- |
| [Hand tests](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/test/java/com/example/flush_poker_android/HandTest.java#L41-L187) and [deck tests](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/test/java/com/example/flush_poker_android/DeckTest.java) | Review each example against Hold’em rules. Carry valid deals forward as language-independent test data with named expected winners. |
| [Hand.compareHands](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/Hand.java#L32-L59) assigns 1 to a royal flush and 10 to high card. [Practice winner selection](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/PracticeModeGameController.java#L344-L359) prefers larger numbers and returns one winner. | Evaluate the best five of seven cards. Compare category and tie-break ranks, then return every eligible winner for each pot. Test payouts independently of numerical rank conventions. |
| [Practice controller](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/PracticeModeGameController.java#L21-L61) depends on Android UI and threading. [Practice test setup](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/test/java/com/example/flush_poker_android/TexasHoldEmGamePracticeModeTest.java#L15-L23) calls startGame on an uninitialized field. | Use a single engine with an explicit starting state. Supply deck order in tests and run whole hands without screens, sockets or sleeps. |
| [ClientPlayer](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/ClientPlayer.java#L44-L45) targets port 9898. [GameController](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/GameController.java#L58-L89) listens on 9999. [PlayerActionMessage](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Logic/Utility/PlayerActionMessage.java) carries a name and action. | Retire Wi-Fi discovery, peer hosting and object streams. Host each table online and identify the acting seat from its server session. |
| [Practice screen and bots](https://github.com/Bsovann/flush-poker-android/blob/816264d/app/src/main/java/com/example/flush_poker_android/Client/PracticeActivity.java#L110-L124) and [artwork](https://github.com/Bsovann/flush-poker-android/tree/816264d/app/src/main/res/drawable) | Keep the practice concept and recognizable parts of the visual style. Inventory asset origins and reuse rights before publishing. Rebuild the layout for touch, keyboard and different screen sizes. |

These findings come from static review of the Android source and tests. The original application was not run.

## 2. Architecture for a small team

Use one TypeScript workspace, one browser app, one backend process and one managed PostgreSQL database. A single language keeps the client and server contracts easy to change together. The browser can render every screen from the data the server explicitly sends it.

```text
flush-poker-web/
  apps/
    web/                 React + Vite, lobby, table, controls, reconnect UI
    server/              Node.js + Fastify, HTTPS and secure WebSockets
      src/
        sessions/        guest identity and expiration
        rooms/           invites, seats, host permissions and presence
        tables/          command ordering, deadlines and private views
        persistence/     database transactions and recovery
  packages/
    poker/               pure Hold’em rules, scoring and payouts
    protocol/            versioned message schemas and public types
  tests/
    fixtures/            reviewed deals, actions and expected results
    e2e/                 Playwright tests with independent browsers
  docs/                  rules, architecture decisions and operations
```

**Dependency rules**

- The poker engine accepts state and a legal action, then returns the next state and results. It has no dependency on React, network connections, timers or a database. Production deals use a secure server shuffle. Tests inject known decks.
- The server imports the engine and protocol. The web app imports the protocol only. Validate external messages at runtime and enforce these import boundaries in CI.
- Keep rules in one place. The engine reports legal actions and raise limits, the browser renders them, and the server checks every submitted move. A future bot gets the same information and options as a human seat.
- The room host controls invitations and starts hands. Only the server deals cards, resolves bets and moves chips. A host leaving should never terminate a live hand.

## 3. What happens during a game

1. **Create and invite.** Issue a random guest session in a Secure, HttpOnly, SameSite cookie. Store a digest and expiry server-side. Create a room with a revocable, expiring invite. Exchange the invite for membership and remove it from the visible URL. Keep secrets out of logs.
2. **Join.** Validate the invitation, room capacity and any host restrictions. Assign a stable player ID and seat. A display name can change. A fresh visitor with the link cannot reclaim another guest’s seat. New arrivals wait until the next deal.
3. **Deal.** Establish a secure WebSocket, check its origin and session, and authorize room access. The server posts blinds and deals. Send each player a separate view containing the public board, stacks, pot, allowed actions and only their own private cards. Reveal opponents’ cards only when showdown rules allow.
4. **Act.** A command carries a table ID, hand ID, unique action ID, expected state version, move and optional amount. Resolve the actor from the session. Process commands in order per table. Reject invalid actions, return the prior result on a retry and resync stale clients.
5. **Commit and notify.** For the beta, atomically persist the new version, protected table state, action receipt and any payout before sending updates. A crash after commit must never cause a second debit or payout. Keep private state out of public replay data and application logs.
6. **Reconnect.** Restore membership from the session and send a fresh filtered view. The server owns turn deadlines. On timeout, check if legal, otherwise fold. Sit absent players out on the next deal. Offer host transfer between hands. Explain that clearing guest cookies loses seat recovery in the first release.
7. **Close.** End inactive rooms, expire sessions and invites, and delete private hand data after its recovery purpose ends. Keep reactions separate from hand state, rate-limit them and support local mute.

## 4. Delivery sequence

Each phase ends with a demonstration or test that lets us decide whether to proceed.

| Phase | Work | Exit check |
| --- | --- | --- |
| **0 · Rules and project setup** | Record table rules, sketch the phone layout, review Android fixtures, set up the workspace, CI and local start command. | A clean checkout runs type checks and tests. Reviewed winner, tie and betting examples have explicit expected outcomes. |
| **1 · One hand in a test** | Build a heads-up engine with blinds, folds, calls, checks, raises, all-ins, board progression, showdown and button rotation. | A fixed deck reproduces a complete hand. Invalid moves leave state unchanged. Stack totals plus committed chips stay constant. |
| **2 · One hand online** | Add guest identity, invite links, two seats, private views and a minimal responsive table. Use in-memory tables for this internal demo and disclose that a restart clears them. | Two people on separate networks finish a hand and deal again. A refresh restores the correct seat. Inspect actual network messages to confirm hole-card privacy. |
| **3 · Family table** | Extend to six seats, side pots, split pots, uncalled bets, short all-ins, sit-outs, host transfer, reactions and mute. Add durable state, retries, deadlines and server recovery. | Three players with unequal stacks settle correctly. Six browsers complete multiple hands. Restart mid-hand and retry the final action without duplicating chips. |
| **4 · Private beta** | Deploy behind HTTPS, run mobile accessibility and load tests, check backups and restore, set retention limits and add operational alerts. | A family group joins from phones and laptops without developer assistance and plays a full session. Record join failures, confusing controls and reconnect problems. |
| **5 · Practice and expansion** | Add bot opponents using the same engine. Use beta feedback to prioritize accounts, saved groups, chat and more variants. | The same scripted deal and moves produce identical results in practice and online. Bots cannot inspect other players’ cards. |

### First regression cases

| Scenario | Expected result |
| --- | --- |
| Board A♣ 9♦ 7♥ 4♠ 2♣. Seats hold A♦ K♣ and Q♠ J♠. | Pair of aces beats high card. This catches the reversed ordering in the Android practice controller. |
| Same board. Seats hold A♦ K♣ and A♥ Q♠. | The king kicker wins. |
| Board 10♠ J♠ Q♠ K♠ A♠. | All eligible players play the board and split the pot. |
| Three players commit 50, 100 and 200 chips, with no other contributions. | Return the unmatched 100 chips. Award the 150 main pot among all three and the 100 side pot among the two deeper stacks. |
| A player submits the same call twice after a dropped acknowledgment. | Apply one debit. Both responses refer to the same accepted action. |

Also cover ace-low straights, odd chips, heads-up blind order, minimum raises, action reopening after a short all-in, folded players, simultaneous timeout and action, and cross-room access. Run randomized legal hands to check unique cards, no negative balances and chip conservation.

## 5. Growth and maintenance

- **Start small.** Serve the web build and socket endpoint under one origin on a host that supports long-lived connections. Use a single region near the first players. Keep local development reproducible and maintain separate staging and production data.
- **Measure before adding services.** Track active tables, reconnect success, rejected moves, action-to-update latency, database commit time and event-loop delay. Load-test at twice the expected beta concurrency. Investigate sustained slow updates and stalled hands before adding machines.
- **Scale across tables.** When a single process reaches its tested capacity, partition by table ID. Assign one active writer per table and enforce ownership with database versions or leases that reject stale writers. Restore from the last committed snapshot on failover. Add a broker only when cross-instance routing requires it.
- **Protect future changes.** Version database migrations, table snapshots and the wire protocol. Test restore and rollback before releases. Keep active hands on compatible rules through a deployment. Document decisions and the recovery procedure alongside the code.

## 6. First three implementation pull requests

1. **Project foundation** — Workspace, dependency checks, local setup, CI, rules document, Android source map and reviewed test fixtures.
2. **Showdown and payouts** — Best-five comparison, equal hands, split pots, side-pot eligibility and chip conservation tests. No web UI dependency.
3. **Heads-up game loop** — Deterministic action sequence from blinds through the next deal, with invalid action tests and separate player views. Follow with the first two-browser demo.

The first product decision to revisit after that demo is how the family wants to play. A casual table with top-ups lets late arrivals join easily. A tournament requires elimination, blind schedules and different rejoin rules. The draft assumes the casual format.
