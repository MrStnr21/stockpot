---
name: stockpot-operate
description: >-
  Keep a running stockpot instance healthy. Use for backups, off-host copies, updates, switching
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

## Back up the running instance

- Read [docs/install/restore.md — The daily backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#the-daily-backup) for
  snapshot timing, retention and recovery after downtime. Keep a private off-host copy.
- On a Mac, list the snapshots with `ls -l "$HOME/Library/Application Support/stockpot/data/backups"`
  (under `STOCKPOT_HOME` or `STOCKPOT_DATA_DIR` when overridden).
- For Docker, follow [docs/install/docker.md — Back up the volume](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#back-up-the-volume)
  for a verified archive of the stopped volume, including any database side files. Keep the
  archive off the volume and follow the documented restart when you finish without updating.
- Record the running source commit with `git rev-parse HEAD` from the running checkout. For a
  published image, record the image name and tag, which this prints without opening any file:

  ```sh
  docker inspect --type container --format '{{.Config.Image}}' \
    "$(docker compose -p "$project" ps -a -q stockpot)"
  ```

- Before updating, restoring, going back or switching build paths, apply the backup rule above: a
  fresh verified archive with Docker, the newest daily snapshot and the operator's yes on a Mac.

## Update or go back

- **Docker source build.** Follow [docs/install/docker.md — Update](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#update),
  using the same Compose project name. Keep the current version recorded with its backup.
- **Published image.** For an update, follow
  [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image).
  Match the source tag to the image. A moving tag can pull a newer build than the checkout. Use
  an exact tag to pin a version. Confirm before moving the checkout or changing the image tag.
  The operator edits `compose.override.yaml` for this and for every switch or rollback below.
- **Source to published image.** Ask first and follow the switch instructions in
  [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image).
  After `git fetch --tags`, `git tag --contains <commit>` must list the release you picked. Wait
  for a release that contains the running commit if none matches.
- **Image to source, or back to an older Docker version.** Ask first, then use the earlier image
  tag or original source commit as described in
  [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image)
  and restore the pre-update backup using
  [docs/install/docker.md — Restore to a new volume](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#restore-to-a-new-volume).
  Get explicit consent before the restore.
- **macOS.** The operator runs the installed `update.sh` from
  [docs/install/macos.md — Update](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#update). First check for release tags with
  `git ls-remote --tags --refs https://github.com/MrStnr21/stockpot.git 'v*'`. With none, the script
  fails without a ref: confirm one such as `main` with the operator, say that it is unreleased code,
  and give the operator the form that names it to run in their own terminal. The script can remove old releases, so include this deletion
  in the confirmation before running it when older releases are present.
  Afterwards check `/healthz`, the agent state and the filtered log. If the new release fails,
  get approval and follow
  [docs/install/macos.md — Switch back](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#switch-back) before running another
  update. If the failed release may have migrated the database,
  the release before may not open it, and the pre-migration copy the guide mentions is deleted once
  migrations succeed. Switch back only with the operator's yes; if it then fails to start, hand the
  restore of a daily snapshot to the operator (see Restore).

## Restore

Get explicit approval for each restore and name the backup that covers the current state (the backup rule above)
before replacing it. An older version may be unable to open a newer database. Choose a version
compatible with the backup and explain which notes saved after the snapshot will be absent.

| Situation                    | Guide and effect                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Docker volume archive        | [docs/install/docker.md — Restore to a new volume](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#restore-to-a-new-volume). The replacement omits notes added since the archive. Keep the original volume and obtain consent before changing the project used for future runs or removing the original.                                                                                                                    |
| Docker daily snapshot        | [docs/install/docker.md — Restore a daily backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#restore-a-daily-backup). This replaces the database in the same volume. Notes saved after the snapshot are absent. Keep the displaced files and ask before deleting their `damaged-*` folder.                                                                                                                             |
| Host data directory or macOS | [docs/install/restore.md — Restore a backup](https://github.com/MrStnr21/stockpot/blob/main/docs/install/restore.md#restore-a-backup). Its first step stops stockpot, and the guides give no command for that on a Mac: stop here, give the operator the guide and let them stop the service and run the steps. Killing the process does not stop it: launchd starts it again within about 10 seconds. Notes saved after the snapshot are absent. |

After a restore or update, check `/healthz` and have the operator sign in and check their notes.

## Logs, stops and restarts

- For macOS log size, run `ls -lh ~/Library/Logs/stockpot/stockpot.log` at the default location.
  [docs/install/macos.md — Logs](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#logs) explains how to truncate the file in
  place. Keep the file itself in place. Respect the log folder from
  [docs/install/macos.md — Overrides](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#overrides).
- For Docker, `docker compose -p "$project" stop stockpot` stops the service.
  [docs/install/docker.md — Stop or remove the container](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#stop-or-remove-the-container)
  explains what each removal keeps. Obtain consent before volume deletion. Use the start command
  for the installed path in
  [docs/install/docker.md — Install](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#install) or
  [docs/install/docker.md — Use a published image](https://github.com/MrStnr21/stockpot/blob/main/docs/install/docker.md#use-a-published-image).
  A crash preserves the volume and Docker restarts the service when its daemon starts, unless
  the service was stopped. An interrupted job runs again after stockpot starts.
- On macOS,
  [docs/install/macos.md — What stockpot survives](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#what-stockpot-survives)
  explains automatic restart after a crash and start at login after reboot. Follow the documented
  restart in [docs/install/macos.md — Configure](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#configure). For removal,
  obtain consent and give the operator the command from
  [docs/install/macos.md — Uninstall](https://github.com/MrStnr21/stockpot/blob/main/docs/install/macos.md#uninstall) to run.
  The script stops the service and removes its launchd entry. It leaves the data, settings and log
  in place. Ask again before deleting those files.

Use `stockpot-deploy` for fresh installs, `stockpot-configure` for settings and network access,
and `stockpot-troubleshoot` for diagnosis.
