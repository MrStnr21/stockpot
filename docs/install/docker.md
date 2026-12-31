# Run stockpot with Docker

Compose can build stockpot from the checkout or pull a published image. It keeps the database in a
Docker volume and binds the port to the Docker host's IPv4 loopback address, `127.0.0.1:4321`.

## What you need

- Git, a local Docker daemon with Engine 28 or later, and the current Docker Compose plugin
  (`docker compose`). On older engines, other machines on the same network segment could reach a
  port published to localhost. See [Docker's port publishing guide](https://docs.docker.com/engine/network/port-publishing/).
- Port 4321 free on the host. The image supplies Bun, and the first run needs neither an `.env`
  file nor an API key. The backup and restore commands use Bash, `tar` and `gzip` on the host.

## Install

To build from source, use the commands below. To pull from GHCR, see [Use a published image](#use-a-published-image).

```sh
git clone https://github.com/MrStnr21/stockpot.git
cd stockpot
project=stockpot
docker compose -p "$project" config -q
docker compose -p "$project" up --build --wait --wait-timeout 120
```

Run the commands in this guide from the checkout. Set `project=stockpot` again in a new shell, or
use the project name you chose at install time. Compose names the default volume `<project>_data`,
so changing the project name on an ordinary update would start stockpot with a different volume.

Docker starts the service again after a crash or when the Docker daemon starts, for example after a
reboot, until you stop it. Where the daemon itself only starts when you log in, so does stockpot.

## Use a published image

Images are available for Linux on amd64 and arm64. Pick a version from the
[GitHub releases](https://github.com/MrStnr21/stockpot/releases) and pin its exact image tag so updates
happen when you choose. Image tags omit the leading `v`. A prerelease has only its exact tag, such as
`0.1.0-rc.1`. Stable releases have an exact tag, such as `0.1.0`. The moving tags `X.Y`, `X`
(from 1.0 onward) and `latest` follow the newest stable release in that minor line, major line and
across all lines, respectively. A moving tag can pull an image newer than your checkout, so check
out the release it currently points to. It cannot select an earlier version, so use an exact tag to
go back or restore.

Clone the repository and check out the matching Git tag. For example, for `0.1.0-rc.1`, run:

```sh
git clone https://github.com/MrStnr21/stockpot.git
cd stockpot
git switch --detach v0.1.0-rc.1
project=stockpot
```

Create `compose.override.yaml` next to `compose.yaml` with the following contents. If you already
have an override, add these settings to its existing `stockpot` service. `!reset` removes the build
configuration so Compose uses the published image.

<!-- docker-smoke: image -->

```yaml
services:
  stockpot:
    image: ghcr.io/mrstnr21/stockpot:0.1.0-rc.1
    build: !reset null
```

```sh
docker compose -p "$project" pull stockpot
docker compose -p "$project" up --no-build --wait --wait-timeout 120
```

To update, [back up the volume](#back-up-the-volume), fetch the tags with `git fetch --tags`, and
switch to the matching new Git tag. Update the `image` tag in `compose.override.yaml` and run the
same `pull` and `up` commands. Keep the same project name so Compose reuses the volume.

To switch from a local build, follow the same steps and add the override. Switch only to a release
that contains the commit your build runs: stockpot does not refuse a database written by a newer
version. After `git fetch --tags`, `git tag --contains <commit>` lists those releases. If there are
none, wait for the next release.

To go back to an earlier published version, set the checkout and the `image` tag back to it. To go
back to a source build, remove `image` and `build: !reset null` from `compose.override.yaml`
(delete the file if nothing else is left) and check out the commit that build came from. Then
[restore](#restore-to-a-new-volume) the backup taken before the update. The checkout is then on a
single commit, so run `git switch main` before you [update](#update) that source build again.

## Sign in the first time

Read the latest setup code in the log:

```sh
docker compose -p "$project" logs stockpot
```

Open `http://localhost:4321/setup` on the Docker host, enter that code and choose a password of at
least 12 characters. A restart issues a new code, and claiming the instance makes the code unusable.
On the next screen you can enter a Gemini key or skip it. Gemini is the default engine when
configured. Keep the log private and give Docker access only to people you trust.

To inspect the container's health and the app's status:

```sh
docker inspect --type container --format '{{.State.Health.Status}}' \
  "$(docker compose -p "$project" ps -q stockpot)"
curl --fail http://localhost:4321/healthz
```

The container health check expects HTTP 200. `/healthz` reports the database, job runner and engine
states without calling an engine. Check the log if the container exits or fails to become healthy.

## Configure

Set optional variables in the shell or in an `.env` file beside `compose.yaml`. Compose passes
`STOCKPOT_PUBLIC_ORIGIN`, `STOCKPOT_SOURCE_URL` and `TZ` to the container. Set the source URL to
your fork if you change the code. `TZ` defaults to UTC and sets the default time zone for digest
and scheduling settings. A time zone saved in the app takes precedence.

If you use `/metrics`, pass `STOCKPOT_METRICS_TOKEN` in the service's `environment` through a local
`compose.override.yaml` and keep the token private. See the [configuration reference](../configure.md#environment-variables).
After changing the environment, run `docker compose -p "$project" up --wait --wait-timeout 120` so
Compose can recreate the service with the new settings.

### Open it from another device

On a phone, `localhost` means the phone itself. Use the private HTTPS setup in
[Serve stockpot over HTTPS with Tailscale](tailscale.md). For Docker, keep `HOST=0.0.0.0` inside the
container and point the host's proxy at `http://127.0.0.1:4321`. Keep the loopback port mapping.
Set the origin to the exact HTTPS origin the proxy gives you and recreate the service:

```sh
export STOCKPOT_PUBLIC_ORIGIN='https://stockpot.example.ts.net'
docker compose -p "$project" up --force-recreate --wait --wait-timeout 120
```

Keep the same origin setting in future runs. The proxy should pass through the browser's `Origin`
and `Sec-Fetch-Site` headers and strip or replace forwarding headers supplied by clients.
stockpot checks `Sec-Fetch-Site` first when it is present and falls back to comparing `Origin`
with the configured public origin. The `Host` and `X-Forwarded-*` headers do not set that origin.

The plain HTTP localhost session cookie is `HttpOnly` and `SameSite=Lax`. The HTTPS origin also
makes the cookie `Secure` and gives it the `__Host-` prefix. Sign in again after switching origins.
Browsers generally allow service workers on localhost. Push also depends on the browser, permission
and how the app is installed. The Tailscale guide gives the steps for iPhone.

## Data and backups

The container runs as UID and GID `1000:1000`. Docker initializes the named volume from the image's
private `/data` directory, which has mode `0700`. Run only one stockpot instance per volume. If
you substitute a bind mount, create a separate private directory first and give the host identity
that maps to the container's `1000:1000` write access. Leave other directories and their ownership alone.

The database and its backups hold provider keys in plain text. stockpot keeps the newest 14 daily
database backups in `/data/backups/`. They share the volume's disk. Keep a private copy on another
disk or host. [Back up and restore the database](restore.md) says how the daily snapshots work; to
put one back in a container, follow [Restore a daily backup](#restore-a-daily-backup). The other
commands below are for the shipped named volume and archive the entire stopped data directory,
including `stockpot.db-wal` and `stockpot.db-shm` if present.

### Back up the volume

In Bash, create a fresh directory on the host. Keep a record of the source commit your running
image was built from with the archive, or the exact version of a published image.

```bash
backup_dir=$(mktemp -d "$HOME/stockpot-backup.XXXXXXXX")
backup="$backup_dir/data.tar.gz"
```

The following block stops stockpot and writes the archive to a temporary file. It checks the gzip
stream and the database entry before publishing the file at `$backup`. If anything fails, resolve
the error and take a new backup before updating. To resume service without updating, run
`docker compose -p "$project" up --no-build --wait --wait-timeout 120`.

<!-- docker-smoke: backup -->

```bash
(
  set -euo pipefail
  : "${project:?}" "${backup:?}"
  umask 077
  trap 'rm -f "$backup.part"' EXIT
  docker compose -p "$project" stop stockpot
  docker compose -p "$project" run --rm -T --no-deps --entrypoint sh stockpot -ec '
    test -s /data/stockpot.db
    tar -cf - -C /data .
  ' </dev/null | gzip -c >"$backup.part"
  gzip -t "$backup.part"
  tar -tzf "$backup.part" | grep -Fx './stockpot.db' >/dev/null
  mv "$backup.part" "$backup"
)
```

### Update

For a source build, update the checkout and rebuild with the same project name after copying the
verified archive off the volume. Compose replaces the container and reuses its volume. For a
published image, follow [Use a published image](#use-a-published-image).

```sh
git pull --ff-only
docker compose -p "$project" up --build --wait --wait-timeout 120
```

Stopping the container does not wait for research to finish. stockpot aborts the job in hand,
waits at most 10 seconds for it, then up to 15 more for an agent command that is slow to stop, and
exits; an interrupted job runs again at the next start. The new image applies pending database
migrations on startup and removes its temporary migration copy after success. If you need to go back to an earlier image, use the backup from before the update.

### Restore to a new volume

Use a checkout of the commit the backed-up instance ran, or a later version that supports that
database. An older image may be unable to use a newer database. With a published image, the tag in
`compose.override.yaml` selects the version, not the checkout: set it to a version that meets the
same rule. Use the same environment settings as before. In Bash, set `backup` to the path of your trusted archive and choose an unused Compose
project name, for example `restore_project=stockpot-restored`. Keep `project` set to the original
project name. Compose will use `<restore_project>_data` for the replacement.

The block checks the archive before writing to Docker. The one-shot container refuses a nonempty
volume and extracts files as `1000:1000`, preserving permissions and using its own ownership.
Only after extraction succeeds does the original service stop to free its port. If extraction
fails partway, keep the original and use a fresh replacement project for the next attempt.

<!-- docker-smoke: restore -->

```bash
(
  set -euo pipefail
  test "${project:?}" != "${restore_project:?}"
  gzip -t "$backup"
  existing=$(docker compose -p "$restore_project" ps --all --quiet)
  if [ -n "$existing" ]; then
    printf '%s\n' 'Choose a restore project with no containers.' >&2
    exit 1
  fi
  docker compose -p "$restore_project" build stockpot
  docker compose -p "$restore_project" run --rm -T --no-deps --entrypoint sh stockpot -ec '
    entries=$(find /data -mindepth 1 -maxdepth 1 -print -quit)
    if [ -n "$entries" ]; then
      printf "%s\n" "Restore volume is not empty." >&2
      exit 1
    fi
    umask 077
    tar -xzpf - --no-same-owner -C /data
    test -s /data/stockpot.db
  ' <"$backup"
  docker compose -p "$project" stop stockpot
  docker compose -p "$restore_project" up --no-build --wait --wait-timeout 120
)
```

Open stockpot at the same address, sign in with the restored owner's password and check your notes.
Once satisfied, set `project="$restore_project"` for future commands. Keep the original project
name and volume until you no longer need them. If the replacement fails to start or the data looks
wrong, stop it with `docker compose -p "$restore_project" stop stockpot`. Go back to the original
checkout, settings and project name, then start the original instance with
`docker compose -p "$project" up --no-build --wait --wait-timeout 120`.

### Restore a daily backup

This puts one of the snapshots in `/data/backups/` back into the same volume. Notes saved after the
snapshot are not in it. List the snapshots and choose one:

```sh
docker compose -p "$project" run --rm -T --no-deps --entrypoint ls stockpot /data/backups
```

In Bash, set `daily` to its file name, for example `daily=stockpot-2026-11-24.db`. The block stops
stockpot, moves the current database and its side files into a new `/data/damaged-...` folder, puts
a copy of the snapshot in their place and starts stockpot again.

<!-- docker-smoke: daily -->

```bash
(
  set -euo pipefail
  : "${project:?}" "${daily:?}"
  docker compose -p "$project" stop stockpot
  docker compose -p "$project" run --rm -T --no-deps -e "DAILY=$daily" --entrypoint sh stockpot -ec '
    cd /data
    case $DAILY in
      stockpot-????-??-??.db) ;;
      *) printf "%s\n" "Not a daily backup name." >&2; exit 1 ;;
    esac
    test -s "backups/$DAILY"
    umask 077
    cp "backups/$DAILY" restoring.db
    damaged=$(mktemp -d damaged-XXXXXXXX)
    for file in stockpot.db stockpot.db-wal stockpot.db-shm; do
      if [ -e "$file" ]; then mv "$file" "$damaged/"; fi
    done
    mv restoring.db stockpot.db
  ' </dev/null
  docker compose -p "$project" up --no-build --wait --wait-timeout 120
)
```

If the block fails, the service stays stopped: read the error before you start it again, and look
for the database in the newest `damaged-...` folder if `/data/stockpot.db` is gone. When your notes
look right, remove that folder:

```sh
docker compose -p "$project" exec stockpot sh -c 'ls -d /data/damaged-*'
docker compose -p "$project" exec stockpot rm -r /data/damaged-XXXXXXXX
```

## Stop or remove the container

`docker compose -p "$project" stop stockpot` stops the service. `docker compose -p "$project" down`
also removes the container and network and keeps the named volume. Adding `-v` to `down` deletes
that project's volume, including the database, keys and daily backups. Use it only to discard that
project's data permanently.
