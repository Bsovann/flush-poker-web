# Phase 4 · Private beta

The beta supports private, play-chip tables for two to six players. Give the host code only to people who should create tables. Players join with a regular room invite. Replacing the host code takes effect on restart and existing room invitations keep their usual validity.

## Install the Ubuntu package

Every branch push runs **Verify → Build Debian package** for the commit at the tip of the push. Download the artifact named `flush-poker-deb-<commit SHA>` from that run. GitHub Actions release commits produce the same artifact in their **Release** run. Extract the artifact ZIP and verify the bundled SHA-256 checksum with `sha256sum -c <checksum-file>`.

The package targets Ubuntu 24.04 on amd64 and includes the compiled app, production dependencies, Node 24, Caddy and both systemd units. Copy the `.deb` to the VPS. Allow inbound TCP 80 and 443, keep TCP 3000 private, and use a server with no other service on ports 80 and 443.

```sh
sudo apt install ./flush-poker-beta_*.deb
sudo flush-poker-configure YOUR_STATIC_IPV4_OR_HOSTNAME
```

Use a public static IPv4 address or a hostname whose DNS points at the VPS. The configuration command generates both beta credentials, starts the services and configures public HTTPS. From another device, verify `https://YOUR_STATIC_IPV4_OR_HOSTNAME/health` with normal TLS verification. If the certificate is pending, check `sudo journalctl -u flush-poker-https -n 60 --no-pager`. Read the host code privately on the VPS with `sudo grep '^BETA_HOST_CODE=' /etc/flush-poker/beta.env`.

The package uses `/var/lib/flush-poker/tables.sqlite`. For a backup, run `sudo /usr/lib/flush-poker/bin/node /usr/lib/flush-poker/app/scripts/table-backup.ts SOURCE NEW_DESTINATION` with absolute paths. Package removal leaves configuration and SQLite state for recovery. Update the package to update its bundled runtimes. For a local package build on Linux amd64, run `npm ci`, `npm run build`, then `bash scripts/build-deb.sh`. Find the package and checksum in `dist/deb`.

## Configure a single server

Use Node 24 on an always-on host with persistent storage. Build the approved release with `npm ci` and `npm run build`, then run `npm start` at the repo root under the hosting service or process supervisor. Put the server behind a TLS proxy that forwards HTTP and WebSocket upgrades on the same origin. Leave the upstream reachable only by that proxy.

| Setting              | Production value                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`      | Exact external HTTPS origin, such as `https://poker.example.com`                                                     |
| `TABLE_DB_PATH`      | Absolute path on a private persistent volume, such as `/var/lib/flush-poker/tables.sqlite`                           |
| `BETA_HOST_CODE`     | Random host code generated with `openssl rand -hex 24`                                                               |
| `BETA_METRICS_TOKEN` | Separate random token generated the same way                                                                         |
| `HOST`, `PORT`       | Internal bind address and port. Defaults are `127.0.0.1` and `3000`                                                  |
| `TRUSTED_PROXY`      | Set to the precise address or CIDR of the trusted proxy, such as `127.0.0.1` for a reverse proxy on the same machine |

Store the two secrets in the host’s secret settings. Configure the trusted proxy to supply the real client IP. Leave `TRUSTED_PROXY` unset when connecting directly. If a reverse proxy is present and untrusted, every player is counted under the proxy address. Limit access to the backend port and avoid trusting unrestricted forwarded headers.

The app allows 12 room creations, 36 join attempts, and 60 WebSocket upgrades per minute per IP. It caps concurrent connections at 48 per IP, three per seat, and 400 overall. A socket can submit 40 messages per ten seconds. Shared Wi-Fi and privacy relays can put multiple players under one IP. Test a full table from a shared network and adjust based on observed traffic. Keep an edge request limit for unauthenticated traffic as part of the live proxy setup.

## Restore and retention

The server removes rooms after six hours. Keep database files and SQLite sidecars on the mounted volume. Back up to a separate private, encrypted location and delete backups within 24 hours, including copies in any provider snapshot policy. Web/API access logs should omit cookies, authorization headers, request bodies, and private room data. Restrict log access and use aggregate metrics for beta troubleshooting.

Use SQLite’s online backup through the included command. The destination file must be new, and the command checks integrity before reporting success.

```sh
npm run table:copy -- /var/lib/flush-poker/tables.sqlite /private-backups/tables-rehearsal.sqlite
npm run table:copy -- /private-backups/tables-rehearsal.sqlite /var/lib/flush-poker/restored.sqlite
```

Before restoring production, stop the process, point `TABLE_DB_PATH` at the restored file, and restart the compatible app version. Leave the previous file and sidecars together for rollback. Inspect a known room and verify the recovered chip totals. A restore can lose moves made after the backup. Treat expired seats and invitations as expired. Test this with a fresh room before beta night, and make app releases between games while you are testing operational recovery.

## Monitoring

Use `GET /health` for an uptime check. Scrape `GET /ops/metrics` using `Authorization: Bearer <BETA_METRICS_TOKEN>`. It reports aggregate room/socket counts, admissions, limits, command timing, errors, and event-loop delay. Configure the scraper with job name `flush-poker` and load the [Prometheus alert rules](ops/beta-alerts.yml). Store the token in the scraper’s secret settings. Connect the alerts to whoever is running the beta and verify that a staging server stop triggers and clears an alert. Set a host disk-space alert as well. Use the game smoke test alongside uptime monitoring.

## Rehearse before sending invitations

- Run `npm run verify` and `npm run test:beta-load`. The default load rehearsal targets twice a ten-table beta using a disposable SQLite database and 20 six-player tables on loopback. Pass another count with `npm run test:beta-load -- 30`. It checks that every room settles two complete hands, balances stay correct, and the 95th-percentile move-to-view time stays below one second on the test machine.
- Point the [Chromium check](tests/heads-up.ts) at staging with `BETA_TEST_ORIGIN` and the staging `BETA_HOST_CODE`. Run `npm run test:browser` after installing Chromium via Playwright or setting `CHROMIUM_PATH`. It covers desktop and phone widths, invite access, keyboard interaction, reconnect and private cards.
- Rehearse one real six-person game on HTTPS with someone on mobile data. Check hosting, resume on refresh, calculate an unequal-stack side pot, restart mid-hand and watch the room recover. Record player-reported join failures, unclear controls and disconnects before opening more tables.
- Keep the beta invite-only and the chips nonredeemable. Share the on-site privacy notice and tell players how to report a problem.
