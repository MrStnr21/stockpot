---
name: stockpot-configure
description: >-
  Guide the operator through configuring a running stockpot instance. Use for Docker Compose or Mac environment settings,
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

## Find and apply settings

- Read [docs/configure.md — Environment variables](https://github.com/MrStnr21/stockpot/blob/main/docs/configure.md#environment-variables) for
  `STOCKPOT_DATA_DIR`, `PORT`, `HOST`, `STOCKPOT_PUBLIC_ORIGIN`, `STOCKPOT_SOURCE_URL`,
  `STOCKPOT_AGENT_COMMAND`, `STOCKPOT_SUGGEST_COMMAND` and `STOCKPOT_METRICS_TOKEN`. Use the operator's source URL for a
  modified instance. The time zone saved in the app takes precedence over the host default or
  Docker's `TZ`.
- **Docker.** Use [docs/install/docker.md — Configure](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#configure) for
  `.env` beside `compose.yaml` or the environment of the shell running Compose. Compose forwards
  only the settings the guide lists. For metrics, the operator sets the variable in the service
  environment through `compose.override.yaml` beside `compose.yaml`. Give the operator the guide's recreate command with the installed project name.
- **macOS.** Use [docs/install/macos.md — Configure](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#configure) for
  `stockpot.env` under `STOCKPOT_HOME`. Give the operator the documented restart command:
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
before giving the operator these sections in order:

1. [docs/install/tailscale.md — Listen on this Mac only](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#listen-on-this-mac-only).
   Use `127.0.0.1` for `HOST`. Avoid `localhost` and `0.0.0.0`.
2. [docs/install/tailscale.md — Start Tailscale Serve](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#start-tailscale-serve).
3. [docs/install/tailscale.md — Set the public origin](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#set-the-public-origin).
4. [docs/install/tailscale.md — Check it](https://github.com/MrStnr21/stockpot/blob/main/docs/install/tailscale.md#check-it).
   Confirm the address with `tailscale serve status` and have the operator check it on their phone.

For a Docker reverse proxy, give the operator
[docs/install/docker.md — Open it from another device](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#open-it-from-another-device).
Ask them to keep the loopback port mapping, use the exact HTTPS origin, pass the browser's `Origin` and
`Sec-Fetch-Site`, and strip or replace client-supplied forwarding headers. Give the operator the recreate instructions and ask them to confirm the origin. To expose the instance to the internet, get explicit approval
first and give the operator [docs/security.md — Running exposed](https://github.com/MrStnr21/stockpot/blob/main/docs/security.md#running-exposed).

Use `stockpot-deploy` for installation, `stockpot-operate` for service maintenance and backups,
and `stockpot-troubleshoot` to diagnose failures.
