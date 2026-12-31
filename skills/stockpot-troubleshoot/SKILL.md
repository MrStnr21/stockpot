---
name: stockpot-troubleshoot
description: >-
  Diagnose a running stockpot instance with read-only health checks, Docker container or Mac
  LaunchAgent state, and filtered logs. Use for startup errors, Tailscale access, wrong setup URLs,
  sign-in problems, engine failures, missed backups or growing logs.
license: AGPL-3.0-or-later
compatibility: >-
  Use a shell on the machine that runs stockpot, with Git and either Docker Engine 28+ with
  Compose or macOS with Bun. Read the guides from the checkout or github.com.
---

# stockpot-troubleshoot

**Read the guides.** Read the local guide for the running version first. For Docker, use `docs/` in
the checkout. For macOS, use `"$STOCKPOT_HOME/current/docs/"`, with `STOCKPOT_HOME` defaulting to
`~/Library/Application Support/stockpot`. Look for top-level files such as `SECURITY.md` beside
`docs/`. Before an install or if the local copy is missing, read the linked guide on GitHub. For
plain text, replace `https://github.com/MrStnr21/stockpot/blob/` with
`https://raw.githubusercontent.com/MrStnr21/stockpot/`. When running a release, substitute its
`v…` tag for `main` in that URL. Give the operator the steps from the guide at the running version.

<!-- stockpot-safety:start -->

**The tool checks; the operator acts.** Besides reading the guides, run only the read-only checks
below. Give every other command, including commands from the guides, to the operator to run in their
terminal. Never open, list
variables from, source or edit a settings file. Ask the operator to keep settings, engine keys,
passwords, tokens, cookies, setup codes, database contents and unfiltered output out of chat.

- Release tags: `git ls-remote --tags --refs https://github.com/MrStnr21/stockpot.git 'v*'`.
  In the running checkout: `git rev-parse HEAD` and `git tag --contains <commit>` (use the commit hash).
- Health: `curl --fail http://localhost:4321/healthz`. Ask whether the operator set `HOST` or `PORT`.
  Use their port, and a specific `HOST` address in place of `localhost` (keep `localhost` for
  `0.0.0.0` or `::`; put an IPv6 address in brackets).
- Containers: `docker ps -a --filter "label=com.docker.compose.project=<project>" --format '{{.Names}} {{.Status}} {{.Image}}'`.
  Ask for the installed project name (default `stockpot`). Use the stockpot service's container name for logs.
- Mac service: `launchctl print "gui/$(id -u)/local.stockpot" >/dev/null 2>&1 && echo loaded || echo 'not loaded'`.
  Mac snapshots: `ls -l "$HOME/Library/Application Support/stockpot/data/backups"`.
  Mac log size: `ls -lh ~/Library/Logs/stockpot/stockpot.log`. Ask for any overridden folders and label.
  Use names and paths as literal arguments.
- Network: `tailscale serve status`.
- Logs: use only the complete pipeline for the installed platform, with the container name or Mac log path.

  ```sh
  docker logs "<container>" 2>&1 |
    grep -E '^(\{"level":|stockpot cannot start: invalid environment\.$|- [A-Za-z_]+ .*, got [0-9]+ characters$|stockpot: starting [A-Za-z0-9._-]+ at [0-9TZ:-]+$)' |
    grep -v 'setup code' | tail -n 100
  ```

  ```sh
  grep -E '^(\{"level":|stockpot cannot start: invalid environment\.$|- [A-Za-z_]+ .*, got [0-9]+ characters$|stockpot: starting [A-Za-z0-9._-]+ at [0-9TZ:-]+$)' ~/Library/Logs/stockpot/stockpot.log |
    grep -v 'setup code' | tail -n 100
  ```

**Ask before handing over commands.** Describe the change, what cannot be undone and which verified
backup covers it. Wait for an explicit yes in this conversation before each restore, rollback,
image/source switch, checkout or tag change, Compose project rename, uninstall, owner reset,
agent command setting (it executes on the server), volume removal (including `down -v`), or
deletion of data, backups, displaced files or releases. The same gate covers widening network reach,
including non-loopback bindings, a reverse proxy and public exposure. Before first enabling Serve,
explain that HTTPS publishes machine and tailnet names in Certificate Transparency logs. Never suggest Funnel.

**Back up before an update, restore, rollback or build switch.** Record the running commit or exact
image tag. Ask the operator to stop stockpot, make and verify a fresh copy of the stopped data with the
guide's commands (Docker: the volume archive; Mac: the data folder copy) and confirm its name. Explain
that notes saved after it are absent and that the operator handles the off-disk copy. Wait for their yes.
If the database is missing or cannot be archived, explain the gap, name the available snapshots and
operator-confirmed archives (or say there are none), and let the operator decide before proceeding.
Never suggest copying a live database or relying on the pre-migration copy, which migrations delete.

Use the account that runs stockpot and keep data and settings private. Avoid root and permission
workarounds. The operator claims the instance in their own browser. A failed health check, an exited
container or no service row means the instance is not serving as it should: continue with filtered logs. If there
is no container to query or the filter gives no explanation, ask the operator to investigate locally.
Stop at other errors or undocumented procedures. Never retry destructive steps automatically.

<!-- stockpot-safety:end -->

## Observe before changing anything

Check health and the Docker service row or Mac LaunchAgent state using the checks above.
Use [docs/configure.md — Health, logs and metrics](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#health-logs-and-metrics) to interpret database, job runner and engine status.
On Mac the service runs only while the operator is logged in; see [docs/install/macos.md — What stockpot survives](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#what-stockpot-survives)
and [docs/install/macos.md — Overrides](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#overrides). Use filtered logs for startup failures.

## Match the symptom to the guide

| Symptom                                                                       | What to check and where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container is unhealthy or exits                                               | Compare the container result and app response, then check filtered logs for the startup error. [docs/install/docker.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#sign-in-the-first-time)                                                                                                                                                                                                                                                                                                                                                                              |
| Startup names an invalid variable                                             | The server stops when it rejects a value. Verify the name and send configuration changes to `stockpot-configure`. [docs/configure.md — Environment variables](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#environment-variables)                                                                                                                                                                                                                                                                                                                                                                       |
| “Requests from another site are refused” or setup points to the wrong address | Ask the operator to compare the browser address with their configured public origin in [docs/install/tailscale.md — Set the public origin](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#set-the-public-origin). For a Docker proxy, check origin and header handling in [docs/install/docker.md — Open it from another device](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#open-it-from-another-device).                                                                                                                                                              |
| Tailscale Serve cannot reach stockpot on the Mac                              | `HOST=localhost` listens on IPv6 loopback, while Serve reaches the IPv4 loopback. Check [docs/install/tailscale.md — Listen on this Mac only](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#listen-on-this-mac-only).                                                                                                                                                                                                                                                                                                                                                                            |
| Port 4321 already in use                                                      | It must be free on the Docker host. Check [docs/install/docker.md — What you need](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#what-you-need).                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Permission denied on database or backup                                       | Ask the operator which account owns the data and which account should run stockpot. Follow ownership guidance for a private separate directory in [docs/install/docker.md — Data and backups](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#data-and-backups) or for the host account in [docs/install/restore.md — Restore a backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#restore-a-backup). Keep existing modes private.                                                                                                                                        |
| Update failed or new release does not answer                                  | Find out which version is running. Refer the operator to `stockpot-operate` before another macOS update or a Docker rollback. For macOS see [docs/install/macos.md — Switch back](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#switch-back). For Docker review [docs/install/docker.md — Update](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#update) and the backup and rollback guidance in `stockpot-operate`.                                                                                                                                                          |
| Everyone was signed out                                                       | A replaced token used again can end every session. A dropped response that carried the replacement can cause the same symptom. [docs/configure.md — First run and signing in](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#first-run-and-signing-in)                                                                                                                                                                                                                                                                                                                                                    |
| An engine is `failing` in `/healthz`                                          | The engine refused its key. The operator can re-enter the key in the app. [docs/configure.md — Health, logs and metrics](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#health-logs-and-metrics)                                                                                                                                                                                                                                                                                                                                                                                                          |
| Owner forgot the password                                                     | For Docker, stop: the guides give no reset procedure. For a host data directory, obtain explicit consent before giving the operator the reset steps in [docs/configure.md — First run and signing in](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#first-run-and-signing-in). This ends sessions and revokes device tokens once the owner is re-created. Leave the setup code and owner creation to the operator. On Mac, the operator stops and starts the service with [docs/install/macos.md — Stop and start](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#stop-and-start). |
| Daily snapshot missed                                                         | After downtime, the job runs for the latest missed day at startup. [docs/install/restore.md — The daily backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#the-daily-backup)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Mac log grew too large                                                        | The log does not rotate. Use `stockpot-operate` to give the operator [docs/install/macos.md — Logs](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#logs).                                                                                                                                                                                                                                                                                                                                                                                                                                             |

Report suspected security flaws privately using
[SECURITY.md — Reporting a vulnerability](https://github.com/MrStnr21/stockpot/blob/main/SECURITY.md#reporting-a-vulnerability).

Use `stockpot-deploy` for fresh installs, `stockpot-configure` for changes to settings or network
access, and `stockpot-operate` for backups, updates and restores.
