# Flush Poker Web · Phase 0 task for local Codex

**Status** — Phase 0 implemented. Clean-install checks and live verification passed. The attached [migration plan](docs/migration-plan.md) provides context for future phases. Only implement Phase 0 in this task.

## Starting point

Flush Poker began as a 2023 Android senior project. The goal is for friends and family to join a private, play-money Texas Hold’em table on phones and laptops. Preserve the original [Android source at 816264d](https://github.com/Bsovann/flush-poker-android/tree/816264dd7397fa21a85d3d0860c3eb06bcc98922). Use the current web folder as the project root. Inspect existing files and local instructions first, preserve unrelated changes and avoid creating a second nested project. Keep changes local.

## Deliverables

- [x] Initialize a Git repository if this is a new standalone folder. Use one npm workspace, Node.js 24 LTS, strict TypeScript, a lockfile, a suitable .gitignore, and a README for a fresh checkout.
- [x] Scaffold apps/web (React + Vite) with a minimal accessible welcome screen and apps/server (Fastify) with GET /health. Provide one root development command for both. Document local URLs and how to stop them.
- [x] Create packages/poker for framework-independent rules and packages/protocol for runtime-validated public message types. Keep private game state out of the browser. Use a minimal protocol example and smoke tests to verify boundaries.
- [x] Configure ESLint, Prettier, Vitest and a GitHub Actions workflow for pushes and pull requests. Use the same root verification commands locally and in CI.
- [x] Record the architectural boundaries and the rationale for one server, a separate rules engine, server-controlled seats and future per-player views. Include a phone layout sketch for the waiting room and poker table, with accessible action controls and a visible turn indicator.
- [x] Document proposed house rules, addressing heads-up blinds, turn order, raises, all-ins, split pots, odd chips, disconnects and rebuys. Starting defaults are 2–6 seats, 2,000 chips and 10/20 blinds.
- [x] Review the Android source map in the migration plan. Document reusable test scenarios and asset origins, leaving unverified rights clearly marked. Keep external assets out of the web build pending review.
- [x] Create machine-readable fixtures for the migration plan’s five regression cases. Include a legal betting sequence and an illegal out-of-turn move with explicit expected outcomes. Check data shape, unique cards per deal and chip arithmetic. Actual poker evaluation and betting implementation belong to Phase 1.

## Verification and handoff

From a clean dependency install run the following commands, fixing any failures within scope.

```sh
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
npm run dev
```

Verify both the browser home page and the server health response. Stop the development processes after verification. Report checks actually run, local URLs, any unverified items and the next task. Update the checklist based on evidence. No gameplay, database setup, live sockets, production deployment or remote publication is needed in this phase.

### Local results

A fresh copy of the project passed the automated checks on Node 24.19.0 and npm 10.9.4. The copy excluded installed dependencies and build output. npm used cached archives in offline mode, so the existing development session could stay available for browser checks.

| Check                  | Result                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`               | Passed. Installed 228 packages from the root lockfile.                                                                       |
| `npm run lint`         | Passed with zero warnings.                                                                                                   |
| `npm run format:check` | Passed.                                                                                                                      |
| `npm run typecheck`    | Passed across the workspace and tests.                                                                                       |
| `npm test`             | Passed all 22 Vitest tests in three files, including fixture checks, eight import restrictions and the Fastify health route. |
| `npm run build`        | Passed for the server and browser with Vite 7.3.7.                                                                           |
| `npm run dev`          | Verified the existing local session. The sandbox denied a second launch at port 3000.                                        |

- [x] The project owner confirmed both URLs. In Chrome, the [welcome page](http://127.0.0.1:5173/) showed “Server online” and the [health endpoint](http://127.0.0.1:3000/health) returned `{"version":1,"status":"ok"}`. Fastify request injection also confirmed HTTP 200 and the same body.
- [x] Confirmed shutdown after verification. The development process exited and `lsof` showed no listeners on ports 3000 or 5173.

The project remains local. The GitHub Actions workflow has not run on a hosted runner. Android asset rights remain unverified, and no Android assets were included.

See [setup and URLs](README.md), [implementation decisions](docs/architecture.md), [phone sketches](docs/phone-layout.md), [rules](docs/house-rules.md) and [Android review](docs/android-review.md).

Phase 1 has not started. Its first planned task is best-five showdown comparison and payouts against the reviewed examples.
