# Architecture decisions

## One workspace, one backend

Four private npm workspaces share a lockfile, strict TypeScript configuration and root verification commands. Internal packages export their TypeScript source. Node 24 runs the development entry point directly. Vite transpiles JSX, builds browser assets and uses its server build mode to produce a Node entry point. Type checking runs separately because transpilation does not establish type safety.

| Directory           | Responsibility now                                    | Allowed workspace imports                        |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------ |
| `apps/web`          | React welcome screen and an accessible status message | `@flush/protocol`                                |
| `apps/server`       | Fastify application factory and HTTP listener         | `@flush/protocol`, `@flush/poker`, `node:crypto` |
| `packages/protocol` | Versioned, strict public schemas and inferred types   | None                                             |
| `packages/poker`    | Deck, betting, ranking, payouts and player views      | None                                             |

The development script starts Fastify first, then Vite with a same-origin proxy for `/health`. Both listeners run in one process so a single interrupt stops them. A separate server factory lets tests inject a request without opening a port. Health is the entire public contract today. The server constructs and validates a fresh response. The browser checks the HTTP result and parses the payload with the same schema. Unexpected fields, including private state, fail validation.

[ESLint](../eslint.config.js) checks source imports, re-exports and dynamic imports against the permitted package entry points. Relative paths must stay in the same source tree. [Tests](../tests/boundaries.test.ts) exercise forbidden imports. Only the server will use the rules package at runtime. Health needs no rules or game state.

## Hand execution

One authoritative server gives each table a single order for actions and deadlines. Two tabs can race a timeout or resend a call, so the server will check versions and keep an action receipt to prevent a second debit. A private game night needs no cross-server coordination. Revisit partitioning only when measured load justifies it.

Keep a deterministic rules engine separate from transport and storage. Give it explicit state, cards and actions so tests can reproduce a hand without screens, network calls, timers or a database. The server dealer provides secure random indices. The engine reports legal moves, limits and results. Deadline scheduling is future server work. This also lets future practice play use the same rules.

A host can invite players and start hands. Only the server will map an authenticated session to a seat, authorize table access and apply a move. Display names and client-supplied seat IDs cannot prove ownership. A host leaving must not stop a hand.

For each recipient, build a new view containing the public board, stacks, pot, turn, permitted actions and that seat's own cards. Opponents' cards stay private until a permitted showdown. Never send the deck, session secrets or the full state for client-side filtering. Reconnects require the same authorization and a fresh view. Keep private fields out of logs and public replays.

Sessions, rooms, table coordination and persistence will live under `apps/server/src` when needed. The [hand loop](../PHASE-1.md) runs in memory without sockets or a database.

## How to read the fixtures

- [Showdowns](../tests/fixtures/showdowns.json) use rank then suit. T means ten, and c, d, h, s denote clubs, diamonds, hearts and spades. A and B identify seats. Each deal is independent. Card uniqueness applies across that deal's board and both hands.
- [Pots](../tests/fixtures/pots.json) records layers and eligible seats without inventing a winning hand. The unmatched return and the two pots sum to all three contributions.
- [Betting](../tests/fixtures/betting.json) starts each scenario at the same post-blind snapshot. The session seat is test context outside the command. The command version is the expected prior version. The snapshot version is the result. Debit measures chips taken on this delivery. A retry repeats the receipt with zero additional debit. An early check preserves the entire snapshot.

Phase 0 fixture checks validate structure, named expectations and arithmetic. Phase 1 tests also run the deals, settlements and commands against the engine.
