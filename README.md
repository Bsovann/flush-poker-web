# Flush Poker Web

A private, play-money Texas Hold’em project for friends and family. Phase 3 supports private tables for two to six players with live betting, reactions and recovery after a server restart.

Developers and AI assistants should start with [AGENTS.md](AGENTS.md) for the contribution procedure, commit format and pre-review checks.

## Start locally

Install **Node.js 24 LTS** with npm. With nvm, run `nvm install` in the project root to select the version in `.nvmrc`. Check that `node --version` prints `v24.x.x`. Run all commands from this directory. No database, secrets or environment file are needed.

```sh
npm ci
npm run dev
```

To follow a complete heads-up deal without starting the servers, run `npm run demo:hand` after installation. See the [Phase 1 engine guide](PHASE-1.md) for the API, tests and scope.

Open [Flush Poker](http://127.0.0.1:5173/), create a table and share its invite link with another browser profile. Once at least two players are connected and ready, the host can start the hand. See [Phase 3](PHASE-3.md) for turn timers, SQLite storage and the six-browser check.

The [Fastify health endpoint](http://127.0.0.1:3000/health) should return HTTP 200 with `{"version":1,"status":"ok"}`. Vite proxies [the web origin's health path](http://127.0.0.1:5173/health) to the same handler.

Closing a browser or losing a connection can produce a single `Table WebSocket client disconnected` notice per affected connection in development. If this happens during play, check that the table returns to **Connected**. Vite still reports failed connection attempts and backend errors separately.

Press **Ctrl+C** in the terminal to stop both servers. Restart after server changes. Vite reloads browser changes. If startup fails because a port is in use, free port 3000 or 5173 and retry.

## Verify a fresh checkout

The [push and pull request workflow](.github/workflows/verify.yml) runs these commands on Node 24. The release review tests use Bash and jq on the CI runner and skip locally if those tools are missing.

```sh
npm ci
npm run verify
```

`npm run verify` checks the release preview, lint, formatting, types, tests and both builds. Use `npm run format` to apply Prettier. The build writes `apps/web/dist` and `apps/server/dist`. For the manual smoke check, start development as above, open the welcome page and check the HTTP response with `curl -i http://127.0.0.1:3000/health`. Stop both listeners afterwards.

## Before opening a pull request

Run `npm run verify` and follow the [branch and title check](AGENTS.md#before-requesting-review). For immediate commit feedback, enable the [commit message hook](.githooks/commit-msg) once per clone with `git config --local core.hooksPath .githooks`. If you already use custom hooks, integrate this check into your existing hook instead of replacing it.

**Push checks** compare topic branches with the default branch before a PR exists. **Pull request checks** run on PR creation, updates, title edits, reopening and marking ready. They check the actual target branch, commits and PR title, validate newly added fragments, then run verification and the server smoke test. Both jobs run independently of the local hook.

To enforce this on GitHub, require pull requests and the **Pull request checks** status in the default branch ruleset once the job has run. Keep an authorized path for the [release workflow](.github/workflows/release.yml) to push its release commit and tag. Review changes to workflows, hooks and policy scripts carefully because they control future checks.

## Changes and releases

Copy the [change template](changelog/fragment/00000-template.yml) to a uniquely named YAML file in the same folder. Keep only the relevant entries and run `npm run release:preview` to see the proposed version and notes. Commit the fragment with the change.

Merging an approved pull request from an `rc/*` branch in this repository into `master` starts **Actions → Release** automatically. The workflow calculates the version, updates the [changelog](changelog/changelog.md), verifies the result and tags the release. Manual runs remain available on the default branch. See the [versioning policy](docs/versioning.md) for examples and local use.

## Private beta

Use the [Phase 4 runbook](PHASE-4.md) for HTTPS hosting, host codes, monitoring, recovery and the launch rehearsal.

## Project guide

- [Phase 0 checklist and verification](PHASE-0.md) and [migration plan](docs/migration-plan.md)
- [Architecture and implementation decisions](docs/architecture.md)
- [House rules](docs/house-rules.md) and [phone layouts](docs/phone-layout.md)
- [Android review and asset inventory](docs/android-review.md) for the [original project at 816264d](https://github.com/Bsovann/flush-poker-android/tree/816264dd7397fa21a85d3d0860c3eb06bcc98922)
- [Regression data](tests/fixtures/) and [fixture checks](tests/fixtures.test.ts)
