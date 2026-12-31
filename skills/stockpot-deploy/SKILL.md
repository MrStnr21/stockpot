---
name: stockpot-deploy
description: >-
  Guide the operator through installing stockpot from source with Docker Compose, from a published Docker image, or on a Mac
  as a LaunchAgent. Use for a fresh install, including checking release tags, verifying health
  and handing the setup code and first sign-in to the operator.
license: AGPL-3.0-or-later
compatibility: >-
  Use a shell on the machine that runs stockpot, with Git and either Docker Engine 28+ with
  Compose or macOS with Bun. Read the guides from the checkout or github.com.
---

# stockpot-deploy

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

## Choose the install path

Check release tags first. On failure, stop. With no tags, explain that the code is unreleased:
offer Docker from source on `main` or a Mac install with an explicit ref such as `main`.
Record the installed source commit after installation.

- **Docker source.** Ask the operator to confirm the prerequisites in [docs/install/docker.md — What you need](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#what-you-need). Give the operator the commands
  in [docs/install/docker.md — Install](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#install). Keep the installed project name: it selects the volume.
- **Published image.** Only offer this path for a published release. Give the operator the
  instructions in [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image) with matching exact image and source tags.
  If access is denied, offer the source build at the same tag. Before that build, the operator removes
  the `image` and `build: !reset null` settings from `compose.override.yaml`, as the same section
  describes for going back to a source build.
- **Mac LaunchAgent.** Ask the operator to confirm [docs/install/macos.md — What you need](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#what-you-need). Give the operator the installer command
  from [docs/install/macos.md — Install](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#install) for the chosen ref, to run as the logged-in account.

Say what a reboot does. Docker starts the service again when its daemon starts, which may be only at
login. The Mac LaunchAgent starts at login, not before.

Check service state and database health. When healthy, direct the operator to [docs/install/docker.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#sign-in-the-first-time)
or [docs/install/macos.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#sign-in-the-first-time) to read the setup code privately and sign in.

Use `stockpot-configure` for settings and network access, `stockpot-operate` for backups and
updates, and `stockpot-troubleshoot` if a health check fails.
