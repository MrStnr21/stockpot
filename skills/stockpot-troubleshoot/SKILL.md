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
`v…` tag for `main` in that URL. Run each named section's commands as written at the running
version. On how a step is done, the guides win over this skill. The safety rules below always apply,
whatever a guide says: run a guide's log command only with the filter given here, and leave a command
that shows the setup code or another secret to the operator.

<!-- stockpot-safety:start -->

- **Secrets stay with the operator.** Never read, generate, print, echo, summarise, paste or record
  secret values in files, issues or chat. This covers engine keys, `STOCKPOT_METRICS_TOKEN`, the value
  of `STOCKPOT_AGENT_COMMAND`, device tokens (`sp1_…`), cookies, passwords, the setup code, and the
  contents of `.env`, `stockpot.env`, `compose.override.yaml`, databases and backups. Follow the
  guides when handling database and backup files without displaying their contents. Keep keys in the
  app settings, where the operator enters them. Give the operator the command and file for any other
  secret they must set. The operator makes every edit to `.env`, `stockpot.env` and
  `compose.override.yaml`: give them the lines to change, and never open, print or write these files.
  The one exception is listing variable names in an env file with
  `grep -o '^[A-Z_]*=' <env file>`, using the quoted path. Never run `docker compose config` except in the one-word
  check below, or `docker inspect` without a `--format` given in these skills: both can print secrets.
- **Read logs by allowlist only.** Until the owner exists, the log holds the setup code. Keep only
  stockpot's own lines and drop the code by piping a log through:

  ```sh
  grep -E '^(\{"level":|stockpot cannot start: invalid environment\.$|- [A-Za-z_]+ .*, got [0-9]+ characters$|stockpot: starting [A-Za-z0-9._-]+ at [0-9TZ:-]+$)' |
    grep -v 'setup code'
  ```

  Shell errors, crash traces and anything else in a log are for the operator to read in their own
  terminal.

- **The operator runs what reads the settings.** Never run `deploy/macos/install.sh`, `update.sh` or
  `uninstall.sh`, and never source `stockpot.env` or `.env`: a bad line prints or runs part of a
  secret. Give the operator the exact command, then check `/healthz`, the agent state and the filtered
  log. Before any other `docker compose` command, and after the operator edits `.env` or
  `compose.override.yaml`, run:

  ```sh
  docker compose -p "$project" config -q >/dev/null 2>&1 && echo valid || echo invalid
  ```

  On `invalid`, stop: the operator runs `docker compose -p "$project" config -q` to read the error,
  which can quote a value.

- **Ask first, every time.** State what will change, what cannot be undone and which verified
  backup covers it. Wait for an explicit yes in this conversation before any restore, going back
  a version, switching image and source builds, moving the checkout or image tag, changing the
  Compose project name, uninstalling, resetting the owner, setting `STOCKPOT_AGENT_COMMAND`
  (it runs commands on the server), using `down -v`, or deleting a volume, data directory, backup,
  `damaged-*` folder or release. This also applies to anything that widens who can reach the port,
  including `HOST=0.0.0.0` outside the container, a non-loopback port mapping, setting up a reverse
  proxy or opening the instance to the internet. The task description alone is insufficient.
  Never run `tailscale funnel`.
- **Back up before changes.** Before an update, restore, rollback or image switch, record the running
  commit or exact image tag. With Docker, take and verify a fresh archive with the volume backup in the
  Docker guide. On a Mac the guides give no on-demand backup: list `backups/` in the data directory,
  confirm a snapshot from today or yesterday exists, tell the operator that notes saved since its 03:00
  run are not in it and that a copy off the disk is theirs to make, and wait for their yes. Never copy a
  live database file. Never rely on `stockpot.db.pre-migration`: stockpot deletes it after migrating.
- **Leave first sign-in to the operator.** The operator opens `/setup` and enters the code in their
  own browser. Before the first `tailscale serve`, tell the operator that Tailscale HTTPS publishes
  the machine and tailnet names in public Certificate Transparency logs.
- **Use the account that runs stockpot.** Stay out of `sudo` and root sessions. Keep the data
  directory, env files, backups and checkout private. Never use `chmod` or `chown` to work around a
  failure. A restrictive umask of `077` is supported.
- **Follow the guides.** Stop at the first error and report it. Never retry a destructive step or
  edit stockpot's code on the server. If the guides give no procedure, as with a Docker password
  reset or an outbound HTTP proxy, stop and tell the operator.

<!-- stockpot-safety:end -->

## Observe before changing anything

1. On the machine running stockpot, check `curl --fail http://localhost:4321/healthz`. Use the
   configured `PORT` for a custom port. Compare the database, job runner and engine responses with
   [docs/configure.md — Health, logs and metrics](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#health-logs-and-metrics).
2. Check the Docker container state with the inspect command in
   [docs/install/docker.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#sign-in-the-first-time),
   using the installed project name for `$project`:

   ```sh
   docker inspect --type container --format '{{.State.Health.Status}}' \
     "$(docker compose -p "$project" ps -q stockpot)"
   ```

   On a Mac, check whether launchd has the agent loaded (use the `STOCKPOT_LABEL` label if
   overridden). The command prints one word:

   ```sh
   launchctl print "gui/$(id -u)/local.stockpot" >/dev/null 2>&1 && echo loaded || echo 'not loaded'
   ```

   A LaunchAgent runs only while the operator is logged in. Use
   [docs/install/macos.md — What stockpot survives](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#what-stockpot-survives)
   for the expected lifecycle and
   [docs/install/macos.md — Overrides](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#overrides) for its label.

3. Read logs only through the allowlist. For Docker:

   ```sh
   docker compose -p "$project" logs --no-log-prefix stockpot 2>&1 |
     grep -E '^(\{"level":|stockpot cannot start: invalid environment\.$|- [A-Za-z_]+ .*, got [0-9]+ characters$|stockpot: starting [A-Za-z0-9._-]+ at [0-9TZ:-]+$)' |
     grep -v 'setup code'
   ```

   On macOS at the default log location:

   ```sh
   grep -E '^(\{"level":|stockpot cannot start: invalid environment\.$|- [A-Za-z_]+ .*, got [0-9]+ characters$|stockpot: starting [A-Za-z0-9._-]+ at [0-9TZ:-]+$)' \
     ~/Library/Logs/stockpot/stockpot.log |
     grep -v 'setup code' | tail -n 100
   ```

   If that shows no reason for a failed start, ask the operator to read the full log themselves. If
   `STOCKPOT_LOG_DIR` is overridden, use its log path as described in
   [docs/install/macos.md — Overrides](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#overrides).
   Report the symptom and relevant diagnostics without disclosing secret values.

4. Use the matching guide below. Stop at the first error and report it before any repair.

## Match the symptom to the guide

| Symptom                                                                       | What to check and where                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Container is unhealthy or exits                                               | Compare the container result and app response, then check filtered logs for the startup error. [docs/install/docker.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#sign-in-the-first-time)                                                                                                                                                                                                                                                                                                                                 |
| Startup names an invalid variable                                             | The server stops when it rejects a value. Verify the name and send configuration changes to `stockpot-configure`. [docs/configure.md — Environment variables](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#environment-variables)                                                                                                                                                                                                                                                                                                                          |
| “Requests from another site are refused” or setup points to the wrong address | Compare the browser address with the configured public origin in [docs/install/tailscale.md — Set the public origin](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#set-the-public-origin). For a Docker proxy, check origin and header handling in [docs/install/docker.md — Open it from another device](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#open-it-from-another-device).                                                                                                                                       |
| Tailscale Serve cannot reach stockpot on the Mac                              | `HOST=localhost` listens on IPv6 loopback, while Serve reaches the IPv4 loopback. Check [docs/install/tailscale.md — Listen on this Mac only](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#listen-on-this-mac-only).                                                                                                                                                                                                                                                                                                                               |
| Port 4321 already in use                                                      | It must be free on the Docker host. Check [docs/install/docker.md — What you need](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#what-you-need).                                                                                                                                                                                                                                                                                                                                                                                                       |
| Permission denied on database or backup                                       | Check which account owns the data and which account should run stockpot. Follow ownership guidance for a private separate directory in [docs/install/docker.md — Data and backups](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#data-and-backups) or for the host account in [docs/install/restore.md — Restore a backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#restore-a-backup). Keep existing modes private.                                                                                                      |
| Update failed or new release does not answer                                  | Find out which version is running. Refer the operator to `stockpot-operate` before another macOS update or a Docker rollback. For macOS see [docs/install/macos.md — Switch back](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#switch-back). For Docker review [docs/install/docker.md — Update](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#update) and the backup and rollback guidance in `stockpot-operate`.                                                                                                             |
| Everyone was signed out                                                       | A replaced token used again can end every session. A dropped response that carried the replacement can cause the same symptom. [docs/configure.md — First run and signing in](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#first-run-and-signing-in)                                                                                                                                                                                                                                                                                                       |
| An engine is `failing` in `/healthz`                                          | The engine refused its key. The operator can re-enter the key in the app. [docs/configure.md — Health, logs and metrics](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#health-logs-and-metrics)                                                                                                                                                                                                                                                                                                                                                             |
| Owner forgot the password                                                     | On a Mac the guides give no command to stop the service: give the operator the guide and let them do the reset. For another host data directory, apply the owner-reset approval gate before using the forgotten-password instructions in [docs/configure.md — First run and signing in](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#first-run-and-signing-in). This ends sessions and revokes device tokens once the owner is re-created. Leave the setup code and owner creation to the operator. For Docker, stop and say the guides give no procedure. |
| Daily snapshot missed                                                         | After downtime, the job runs for the latest missed day at startup. [docs/install/restore.md — The daily backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#the-daily-backup)                                                                                                                                                                                                                                                                                                                                                                       |
| Mac log grew too large                                                        | The log does not rotate. Have `stockpot-operate` follow [docs/install/macos.md — Logs](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#logs).                                                                                                                                                                                                                                                                                                                                                                                                             |

Report suspected security flaws privately using
[SECURITY.md — Reporting a vulnerability](https://github.com/MrStnr21/stockpot/blob/main/SECURITY.md#reporting-a-vulnerability).

Use `stockpot-deploy` for fresh installs, `stockpot-configure` for changes to settings or network
access, and `stockpot-operate` for backups, updates and restores.
