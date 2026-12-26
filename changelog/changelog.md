# Changelog

## 1.0.0 · 2026-12-26

### Breaking changes

- (protocol) Refresh cached Phase 2 clients and update protocol consumers to room snapshot version 2 for six-seat tables, turn deadlines and payouts.

### New features

- (ci) Check the Title: Description format and changelog entries before merging.
- (contributors) Add a development guide and a local hook for checking commit messages.
- (tables) Invite a friend to play heads-up Texas Hold’em in the browser and resume your seat after a refresh.
- (tables) Invite up to five friends and manage sit-outs, top-ups and hosting between hands.
- (tables) Recover seats and hands after a server restart with SQLite storage and server-owned turn timers.
- (table) Show side-pot payouts and send emoji reactions with a mute control.

### Bug fixes

- (server) Keep tables online and retry cleanup after a temporary database failure.
- (table) Keep controls locked until the server answers the pending request.
- (table) Discard reactions received while muted so they stay hidden after unmuting.

## 0.1.0 · 2026-12-26

### New features

- (web) Show a welcome page and the server's connection status.
- (poker) Run hands for two to six players with side pots, split payouts and private player views.
- (demo) Replay a complete heads-up hand from the command line.
