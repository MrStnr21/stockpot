---
name: stockpot-configure
description: >-
  Configure a running stockpot instance. Use for Docker Compose or Mac environment settings,
  time zone, source URL, metrics, the agent command, and HTTPS from a phone through Tailscale or
  a reverse proxy.
license: AGPL-3.0-or-later
compatibility: >-
  Use a shell on the machine that runs stockpot, with Git and either Docker Engine 28+ with
  Compose or macOS with Bun. Read the guides from the checkout or github.com.
---

# stockpot-configure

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

## Find and apply settings

- Read [docs/configure.md — Environment variables](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#environment-variables) for
  `STOCKPOT_DATA_DIR`, `PORT`, `HOST`, `STOCKPOT_PUBLIC_ORIGIN`, `STOCKPOT_SOURCE_URL`,
  `STOCKPOT_AGENT_COMMAND` and `STOCKPOT_METRICS_TOKEN`. Use the operator's source URL for a
  modified instance. The time zone saved in the app takes precedence over the host default or
  Docker's `TZ`.
- **Docker.** Use [docs/install/docker.md — Configure](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#configure) for
  `.env` beside `compose.yaml` or the environment of the shell running Compose. Compose forwards
  only the settings the guide lists. For metrics, the operator sets the variable in the service
  environment through `compose.override.yaml` beside `compose.yaml`. Keep the installed project
  name as `$project`. Check the files with
  `docker compose -p "$project" config -q >/dev/null 2>&1 && echo valid || echo invalid` and follow the
  guide to recreate the service.
- **macOS.** Use [docs/install/macos.md — Configure](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#configure) for
  `stockpot.env` under `STOCKPOT_HOME`. Apply the documented restart:
  `launchctl kickstart -k gui/$(id -u)/local.stockpot`. Use the label specified by `STOCKPOT_LABEL`
  when overridden, as described in [docs/install/macos.md — Overrides](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#overrides).
- For metrics, give the operator the settings and token instructions from
  [docs/configure.md — Health, logs and metrics](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#health-logs-and-metrics).
  For the agent command, ask first and have the operator set the value using
  [docs/configure.md — Environment variables](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#environment-variables) and
  [docs/engines.md — The agent command](https://github.com/MrStnr21/stockpot/blob/main/docs/engines.md#the-agent-command). Engine keys are entered
  by the operator in the app.
- Verify `/healthz` after the change. A rejected value stops the server and the log names the
  variable. Use `stockpot-troubleshoot` to diagnose startup errors.

## Set up HTTPS

Ask first before widening reach. For Tailscale on macOS, disclose the certificate log behaviour
in [docs/install/tailscale.md — The address is public](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#the-address-is-public)
before enabling HTTPS or starting Serve. Follow these sections in order:

1. [docs/install/tailscale.md — Listen on this Mac only](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#listen-on-this-mac-only).
   Use `127.0.0.1` for `HOST`. Avoid `localhost` and `0.0.0.0`.
2. [docs/install/tailscale.md — Start Tailscale Serve](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#start-tailscale-serve).
3. [docs/install/tailscale.md — Set the public origin](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#set-the-public-origin).
4. [docs/install/tailscale.md — Check it](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#check-it).
   Confirm the address with `tailscale serve status` and have the operator check it on their phone.

For a Docker reverse proxy, follow
[docs/install/docker.md — Open it from another device](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#open-it-from-another-device).
Keep the loopback port mapping. Use the exact HTTPS origin, pass the browser's `Origin` and
`Sec-Fetch-Site`, and strip or replace client-supplied forwarding headers. Recreate the service as
directed and confirm the origin. To expose the instance to the internet, get explicit approval
first and apply [docs/security.md — Running exposed](https://github.com/MrStnr21/stockpot/blob/main/docs/security.md#running-exposed).

Use `stockpot-deploy` for installation, `stockpot-operate` for service maintenance and backups,
and `stockpot-troubleshoot` to diagnose failures.
