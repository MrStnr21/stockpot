---
name: stockpot-deploy
description: >-
  Install stockpot from source with Docker Compose, from a published Docker image, or on a Mac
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

## Choose the install path

1. Check for release tags with `git ls-remote --tags --refs https://github.com/MrStnr21/stockpot.git 'v*'`.
   A successful check with no output means there is no tagged release. Say the code is unreleased,
   use the source build on `main` for Docker or name a ref such as `main` for macOS, and record the
   checked-out commit with `git rev-parse HEAD` from the source checkout or installed release.
   If the check errors, report the error and stop.
2. Follow the guide for the chosen path:
   - **Docker from source.** Check [docs/install/docker.md — What you need](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#what-you-need)
     for Docker Engine 28 or later, Compose and a free port. Follow
     [docs/install/docker.md — Install](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#install).
   - **Published Docker image.** If there is a release, choose the exact image tag and matching
     source tag in [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image).
     Keep the exact tag as the pin. If the pull is denied, stop and offer a source build from the
     same tag. State the error without asking for registry credentials.
   - **macOS LaunchAgent.** Check [docs/install/macos.md — What you need](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#what-you-need)
     for Git and Bun. Install as the logged-in account. The installer records Bun's absolute path
     for launchd. Give the operator the installer command from
     [docs/install/macos.md — Install](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#install), with a ref such as `main`
     when there is no release tag, to run in their own terminal. Do not run it yourself. Then verify
     as below.
3. Keep the Docker Compose project name from install time for all later commands. The name selects
   the volume. Docker restarts stockpot when the daemon starts, which may be at login. On macOS
   the LaunchAgent starts at login.

## Verify and hand off

- For Docker, run the health checks in
  [docs/install/docker.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#sign-in-the-first-time).
  Use the install's Compose project name for `$project`:

  ```sh
  docker inspect --type container --format '{{.State.Health.Status}}' \
    "$(docker compose -p "$project" ps -q stockpot)"
  curl --fail http://localhost:4321/healthz
  ```

- On macOS, confirm the response with `curl --fail http://localhost:4321/healthz`. For a custom
  `PORT`, use its configured value wherever you check HTTP health.
- Confirm that `/healthz` responds with a healthy database before directing the operator to
  [docs/install/docker.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#sign-in-the-first-time)
  or [docs/install/macos.md — Sign in the first time](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#sign-in-the-first-time)
  to read the code and claim the instance in their browser.

Use `stockpot-configure` for settings and network access, `stockpot-operate` for backups and
updates, and `stockpot-troubleshoot` if a health check fails.
