---
name: stockpot-operate
description: >-
  Guide operators through maintaining a running stockpot instance. Use for backups, off-host copies, updates, switching
  between Docker images and source builds, rollback, restore, log rotation, restarts, stopping,
  and uninstalling Docker Compose or macOS LaunchAgent installs.
license: AGPL-3.0-or-later
compatibility: >-
  Use a shell on the machine that runs stockpot, with Git and either Docker Engine 28+ with
  Compose or macOS with Bun. Read the guides from the checkout or github.com.
---

# stockpot-operate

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

## Backups and updates

- Explain snapshot timing, retention and missed runs using [docs/install/restore.md — The daily backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#the-daily-backup).
  Give Docker operators [docs/install/docker.md — Back up the volume](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#back-up-the-volume) to archive the stopped volume, verify the
  archive, keep a private off-host copy and restart when finished.
- **Docker source.** After the backup and checkout-change gate, give the operator [docs/install/docker.md — Update](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#update)
  with the installed project name.
- **Published image.** Give the operator the matching tagged checkout and exact image instructions
  from [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image) after confirmation. A moving tag can outpace the checkout.
  For source to image, give the operator the guide's tag-fetch command, then check that the chosen
  release contains the running commit. If none does, wait. For image to source or rollback, identify
  the original commit or image tag and obtain separate approval for restoring the pre-update archive.
- **Mac.** Check release tags. With none, agree on an explicit ref such as `main` and explain that
  it is unreleased. Give the operator [docs/install/macos.md — Back up first](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#back-up-first).
  Confirm that copy and any removal of old releases before giving the operator [docs/install/macos.md — Update](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#update). If startup fails, get approval and give the operator [docs/install/macos.md — Switch back](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#switch-back) before
  another update. The old release goes on a database it can use: after a migration that finished, or when
  unsure, the operator puts back the copy from before the update while stockpot is stopped.

## Restore

For each restore, name the recovery point, the backup covering the current state and the notes the
operator will lose. After their explicit yes, give them the applicable instructions:

- [docs/install/docker.md — Restore to a new volume](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#restore-to-a-new-volume) for a volume archive. Keep the original volume. Ask again before
  removing it or switching projects.
- [docs/install/docker.md — Restore a daily backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#restore-a-daily-backup) for a daily snapshot in the same volume. Keep displaced files
  and ask before deleting their `damaged-*` directory.
- [docs/install/restore.md — Restore a backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#restore-a-backup) for host data. On Mac, the operator stops and starts the service with
  [docs/install/macos.md — Stop and start](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#stop-and-start). Killing the process allows launchd to restart it.

After an update or restore, check service state, filtered logs and health. Ask the operator to sign
in and verify their notes.

## Logs and service maintenance

- For a large Mac log, check its size and give the operator the in-place truncation instructions in
  [docs/install/macos.md — Logs](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#logs), using their log folder from [docs/install/macos.md — Overrides](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#overrides).
- Give Docker operators [docs/install/docker.md — Stop or remove the container](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#stop-or-remove-the-container) for a stop or removal, subject to the
  volume-deletion gate. To start a stopped service again, give them the command that resumes without an
  update, in [docs/install/docker.md — Back up the volume](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#back-up-the-volume). The install steps are for a new checkout.
  The volume survives a crash. Docker restarts the service with the daemon unless it was stopped.
- On Mac, explain crash recovery and start at login with [docs/install/macos.md — What stockpot survives](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#what-stockpot-survives). Give the
  operator the restart command in [docs/install/macos.md — Configure](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#configure). After consent, give them [docs/install/macos.md — Uninstall](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#uninstall)
  for removal. The script leaves data, settings and logs in place. Ask again before deletion.

Use `stockpot-deploy` for fresh installs, `stockpot-configure` for settings and network access,
and `stockpot-troubleshoot` for diagnosis.
