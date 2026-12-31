# Run stockpot on a Mac

This guide installs stockpot as a LaunchAgent: macOS starts it when you log in, and starts it again
whenever it stops. The scripts in `deploy/macos/` build a release from the source, keep your data
apart from it, and update it in place.

## What you need

- macOS, logged in as the account that will run stockpot. Nothing here needs `sudo`.
- `git`, from the Xcode command line tools (`xcode-select --install`).
- [Bun](https://bun.sh), installed for your account. The installer records where `bun` is, because
  launchd starts the agent without your shell's `PATH`.

## Install

Clone the repository anywhere, and run the installer from it:

```sh
git clone https://github.com/MrStnr21/stockpot.git
sh stockpot/deploy/macos/install.sh
```

The installer builds the highest stable release, or the newest prerelease while there is no stable
one. Until the first release is tagged, name a ref instead: a tag, a branch or a commit, such as
`sh stockpot/deploy/macos/install.sh main`.

It then:

1. creates `~/Library/Application Support/stockpot`, readable by you alone;
2. writes the settings file `stockpot.env` there, from a commented template;
3. fetches and builds the release in `releases/`, and points the link `current` at it;
4. writes `~/Library/LaunchAgents/local.stockpot.plist` and loads it;
5. waits up to a minute for `http://localhost:4321/healthz` to answer 200.

The clone is needed only to run the installer once: later updates use the scripts of the installed
release. Running the installer again is safe. It rewrites the plist and restarts stockpot, and keeps
the settings file and the data.

Everything stockpot keeps is in one folder:

| Path, in `~/Library/Application Support/stockpot` | What it holds                                               |
| ------------------------------------------------- | ----------------------------------------------------------- |
| `data/`                                           | The database and its daily `backups/` (`STOCKPOT_DATA_DIR`) |
| `stockpot.env`                                    | Your settings, read every time stockpot starts              |
| `releases/`                                       | The built releases: the running one and the one before it   |
| `current`                                         | A link to the running release                               |

## Configure

`stockpot.env` holds the variables the [configuration reference](../configure.md#environment-variables) lists, one
`KEY='value'` per line in shell syntax. Uncomment a line and change its value:

```sh
PORT='4321'
HOST='127.0.0.1'
STOCKPOT_PUBLIC_ORIGIN='https://stockpot.example.ts.net'
```

This example suits stockpot behind `tailscale serve`, which your phone opens over HTTPS.
[Serve stockpot over HTTPS with Tailscale](tailscale.md) explains its `HOST` and
`STOCKPOT_PUBLIC_ORIGIN`.

The data folder is `data/` unless you set `STOCKPOT_DATA_DIR`. The file may hold secrets, such as
the agent command and the metrics token, so it is readable by you alone (`600`); keep it that way.
Updates and new installs never overwrite it.

stockpot reads the file only when it starts, so restart it after a change:

```sh
launchctl kickstart -k gui/$(id -u)/local.stockpot
```

A value stockpot rejects stops it with a message in the log naming the variable. launchd then tries
again every 10 seconds, and each try adds the same message, until you fix the file.

## Sign in the first time

Until you create the owner, stockpot writes a one-time setup code to its log every time it starts
([First run and signing in](../configure.md#first-run-and-signing-in)). Find it with:

```sh
grep 'setup code' ~/Library/Logs/stockpot/stockpot.log | tail -n 1
```

Open `/setup`, enter the code and choose a password.

## Logs

stockpot writes everything, its own lines and any error, to `~/Library/Logs/stockpot/stockpot.log`.
The file is readable by you alone, because it holds the setup code until the owner exists.

Nothing rotates the file, so it grows until you empty it. Check its size now and then:

```sh
ls -lh ~/Library/Logs/stockpot/stockpot.log
```

To empty it, truncate it in place. This is safe while stockpot runs, because it keeps writing at the
end of the file:

```sh
: > ~/Library/Logs/stockpot/stockpot.log
```

Do not delete or move the file instead: stockpot would keep writing to the old one until it restarts.

## Stop and start

launchd starts stockpot again whenever it stops, so killing the process does not keep it stopped. To
stop it, for a backup, a restore or a password reset, unload the agent. The commands below and in the
next sections use these names, so set them first in each new terminal. If you installed with
[overrides](#overrides), export the same ones before you do:

```sh
home="${STOCKPOT_HOME:-$HOME/Library/Application Support/stockpot}"
label="${STOCKPOT_LABEL:-local.stockpot}"
data="$home/data"
domain="gui/$(id -u)"
service="$domain/$label"
plist="$HOME/Library/LaunchAgents/$label.plist"
```

If `stockpot.env` sets `STOCKPOT_DATA_DIR`, then set `data` to that folder, as an absolute path: a
relative one there starts from `$home/data`.

Stop it, and wait until the server has let go of the database:

<!-- macos-spec: stop -->

```sh
launchctl bootout "$service"
while launchctl print "$service" >/dev/null 2>&1 || lsof "${data:?}/stockpot.db" >/dev/null 2>&1; do sleep 1; done
```

launchd gives the server a minute to finish. Go on only when the second command ends by itself. If it
takes longer, press Control-C and find out why: `launchctl print "$service"` still finds the agent, so
stop it again, or `lsof "$data/stockpot.db"` names a program that has the database open, so close it.
Then run both commands again. `No such process` from the first one means that the agent was not loaded.

Start it again:

<!-- macos-spec: start -->

```sh
launchctl bootstrap "$domain" "$plist"
```

A stopped stockpot also starts when you next log in, so finish what you stopped it for before you log
out or restart the Mac.

## Update

### Back up first

A new release may change the database in a way the release before it cannot use, so going back needs
a copy made before the update. [Stop stockpot](#stop-and-start), then copy the data folder and
compare the copy with it:

<!-- macos-spec: backup -->

```sh
backup="$(mktemp -d "$HOME/stockpot-backup.XXXXXXXX")" &&
  cp -pR "${data:?}/." "$backup/data" &&
  test -s "$backup/data/stockpot.db" &&
  diff -r "$data" "$backup/data" &&
  echo "The backup is complete: $backup"
```

Update only when it prints that the backup is complete, and note the folder. Then
[start stockpot](#stop-and-start) and update right away: notes saved after the copy are not in it.

The copy holds your notes and engine keys, and only you can read it. Nothing removes it, not even
**Delete everything** in the app, so delete it yourself once the new release works.

### Run the update

Run the update script of the installed release. Like the installer, it takes the highest stable
release, or the ref you name:

```sh
sh ~/Library/Application\ Support/stockpot/current/deploy/macos/update.sh
sh ~/Library/Application\ Support/stockpot/current/deploy/macos/update.sh main
```

A prerelease, such as `v0.2.0-rc.1`, is never chosen while a stable release exists, even when it is
newer. To try one, name its tag:

```sh
sh ~/Library/Application\ Support/stockpot/current/deploy/macos/update.sh v0.2.0-rc.1
```

The choice is not remembered. An update without a ref goes back to the highest stable release, so
until the stable version of your prerelease is out, name the tag each time: an older release may not
open the database a newer one migrated.

The script builds the new release in a folder of its own, switches `current` to it, restarts
stockpot and waits up to a minute for `/healthz` to answer 200. When the build fails, it removes the
new folder and stockpot keeps running the old release. Only one update runs at a time.

At its start the new release applies its database migrations. It copies the database to
`data/stockpot.db.pre-migration` while they run and removes that copy when they end, so it is not a
backup to go back to. The update script never touches the data folder itself. It keeps the new
release and the one before it, and removes older ones.

### Switch back

When the new release does not answer, the update says so and names the release before it. Look at the
[log](#logs) first. To go back to that release:

1. [Stop stockpot](#stop-and-start). launchd keeps starting the new release until you do.
2. Decide whether the database has to go back too. A migration that failed left it as it was, and the
   log has the error. A migration that finished changed it, and the old release may start on the
   changed database and then fail or damage it. When you are not sure, put it back.

   To put it back, set `backup` to the folder you noted before the update, such as
   `backup="$HOME/stockpot-backup.a1B2c3D4"`. These commands keep the current database in a new
   `damaged-…` folder and copy the one from before the update in:

   <!-- macos-spec: restore -->

   ```sh
   (
     set -eu
     test -s "${backup:?}/data/stockpot.db"
     cd "${data:?}"
     damaged="damaged-$(date +%Y%m%d-%H%M%S)"
     mkdir "$damaged"
     mv -n stockpot.db* "$damaged"/
     cp -p "$backup"/data/stockpot.db* .
     echo "The database is back. The one it replaced is in $data/$damaged"
   )
   ```

   Go on only when it prints that the database is back. Without a copy from before the update, use
   the newest daily backup from before it: follow steps 2 and 3 of
   [Restore a backup](restore.md#restore-a-backup), then come back here.

3. Point `current` at the old release. Do this before you start stockpot, or the new release migrates
   the database again:

   ```sh
   ls "$home/releases"
   ln -sfh "releases/<the release before>" "$home/current"
   ```

4. [Start stockpot](#stop-and-start), open the app and check your notes. Notes saved after the copy
   was made are only in the `damaged-…` folder. Delete that folder when you no longer need it.

Switch back before you run another update. An update keeps only the release it replaces, so an
update run while `current` points at the release that failed would remove the one that worked.

## What stockpot survives

- **A crash or `kill -9`.** launchd starts it again within about 10 seconds.
- **A reboot.** It starts again when you log in, not before: a LaunchAgent runs in your login
  session. With FileVault on, the disk stays locked until you log in anyway.
- **An update.** The data folder and the settings file are kept; see [Update](#update).
- **Uninstalling.** The data, the settings and the log are kept; see below.

For backups of the database, see [Back up and restore the database](restore.md).

## Uninstall

```sh
sh ~/Library/Application\ Support/stockpot/current/deploy/macos/uninstall.sh
```

It stops stockpot and removes the plist, so it no longer starts when you log in. It keeps
`~/Library/Application Support/stockpot` and the log, and prints the command that removes them. The
data holds your notes and engine keys, so remove it only when you are sure.

## Overrides

Every script reads these variables, for a second instance, a test install or a fork. Set them for
each script you run, the same way each time:

| Variable           | Default                                    | What it sets                                      |
| ------------------ | ------------------------------------------ | ------------------------------------------------- |
| `STOCKPOT_HOME`    | `~/Library/Application Support/stockpot`   | The folder with the data, settings and releases   |
| `STOCKPOT_LOG_DIR` | `~/Library/Logs/stockpot`                  | The folder of `stockpot.log`                      |
| `STOCKPOT_LABEL`   | `local.stockpot`                           | The agent's label, and the name of its plist      |
| `STOCKPOT_REPO`    | `https://github.com/MrStnr21/stockpot.git` | The repository that releases are fetched from     |
| `STOCKPOT_BUN`     | `bun` on your `PATH`                       | The absolute path of the `bun` that runs stockpot |

For example, a second instance from your fork. It needs a port of its own, so write its settings
file before you install: the installer never overwrites one that exists.

```sh
export STOCKPOT_HOME=/Users/you/stockpot-test STOCKPOT_LABEL=local.stockpot-test
export STOCKPOT_LOG_DIR=/Users/you/stockpot-test/logs
export STOCKPOT_REPO=https://github.com/you/stockpot.git
mkdir -p "$STOCKPOT_HOME"
printf "PORT='4322'\n" > "$STOCKPOT_HOME/stockpot.env"
sh stockpot/deploy/macos/install.sh main
```
