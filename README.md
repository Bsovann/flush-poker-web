# Flush Poker Web

A private, play-money Texas Hold’em project for friends and family. Phase 0 provides a welcome screen, a health endpoint and reviewed examples for a future rules engine. There are no playable tables yet.

## Start locally

Install **Node.js 24 LTS** with npm. With nvm, run `nvm install` in the project root to select the version in `.nvmrc`. Check that `node --version` prints `v24.x.x`. Run all commands from this directory. No database, secrets or environment file are needed.

```sh
npm ci
npm run dev
```

Open [Flush Poker](http://127.0.0.1:5173/) and look for “Server online”. The welcome page checks the server once on load. Refresh to retry. The [Fastify health endpoint](http://127.0.0.1:3000/health) should return HTTP 200 with `{"version":1,"status":"ok"}`. Vite proxies [the web origin's health path](http://127.0.0.1:5173/health) to the same handler.

Press **Ctrl+C** in the terminal to stop both servers. Restart after server changes. Vite reloads browser changes. If startup fails because a port is in use, free port 3000 or 5173 and retry.

## Verify a fresh checkout

The [push and pull request workflow](.github/workflows/verify.yml) runs these commands on Node 24.

```sh
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
```

Use `npm run format` to apply Prettier. The build writes `apps/web/dist` and `apps/server/dist`. For the manual smoke check, start development as above, open the welcome page and check the HTTP response with `curl -i http://127.0.0.1:3000/health`. Stop both listeners afterwards.

## Project guide

- [Phase 0 checklist and verification](PHASE-0.md) and [migration plan](docs/migration-plan.md)
- [Architecture and implementation decisions](docs/architecture.md)
- [Proposed house rules](docs/house-rules.md) and [phone layouts](docs/phone-layout.md)
- [Android review and asset inventory](docs/android-review.md) for the [original project at 816264d](https://github.com/Bsovann/flush-poker-android/tree/816264dd7397fa21a85d3d0860c3eb06bcc98922)
- [Regression data](tests/fixtures/) and [fixture checks](tests/fixtures.test.ts)
