# Privacy

## On your server

- `stockpot.db` in the [data directory](configure.md#environment-variables) holds categories, terms
  and aliases, notes (including private notes and notes marked deleted), cards and their sources,
  digests and actions, settings, engine usage and outcomes, the job queue, and a full-text search
  index. SQLite also writes changes to its write-ahead log (`stockpot.db-wal`).
- The database stores the owner’s password hash, hashed session and device tokens, browser records,
  and Web Push subscription endpoints and encryption keys. Engine API keys and the VAPID private key
  are stored in plaintext. Settings responses show only whether engine keys are set. For iPhone
  device pairing and revocation, see [Capture from your iPhone](install/shortcut.md). The Mac Quick
  Action keeps its token in the Mac's login keychain; see
  [Capture on a Mac](install/mac-quick-action.md#privacy-and-removal). See
  [Keys and secrets](security.md#keys-and-secrets) and
  [how to protect the data directory](configure.md#environment-variables).
- The server keeps the [latest 14 nightly database backups](install/restore.md#the-daily-backup) in
  `backups/`. A backup in progress uses a `.partial` file. A pre-migration copy
  (`stockpot.db.pre-migration`) or an export snapshot in `exports/` can contain the same secrets
  as the live database.
- [Structured logs](configure.md#health-logs-and-metrics) redact fields whose names suggest secrets.
  The initial account setup code is printed in the log so the operator can claim the instance.
- The server keeps recent category suggestions and their inputs in memory so repeated requests
  can share a result.
- The server keeps Telegram capture records (the update ID, the sender’s Telegram user ID, the note
  ID and a merged flag) to prevent repeat saves and make category buttons work, and clears records
  older than 48 hours during polling.

## In your browser

Your browser holds the session cookie, the long-lived `stockpot_browser` cookie set at sign-in,
and, if you enable notifications, a push subscription. The `stockpot_browser` cookie is a random
token that the server stores only as a hash. It lasts a year after the browser was last seen and never signs
anyone in by itself: it only lets sign-in backoff tell your browser apart from someone guessing
passwords. The service worker caches app assets in `assets-*` and the last successful copies of Today and Notes in
`pages` for offline reading. Capturing a note requires the server to be reachable.

## What leaves your instance

- When you pause typing in the capture sheet for 500 ms, stockpot can ask for category suggestions
  before you save. The suggestion prompt includes the note as typed, any supplied context and
  link, and category names and format hints. It uses the `fast` tier according to
  [the routing rules](engines.md#routing).
- Card and report prompts include the term, note as typed, saved context and link when present,
  category name and extra instructions, and earlier cards when available. For a private note, only
  its term is sent as note data, for suggestions as well as cards. Category information and other
  task settings still accompany the term. See [engine privacy](engines.md#privacy).
- Gemini receives prompts through Google's Gemini SDK. For cards and research, Gemini uses Google
  Search and URL context, so Google can fetch the saved link in the prompt. See
  [Google's search grounding terms](engines.md#search-grounding-terms). An OpenAI-compatible engine
  receives prompts at the endpoint you configure, which may be local or remote. If you configure a
  local command as an engine, stockpot hands the prompt to that subprocess. The command's network
  access depends on your environment. See [outbound requests](security.md#outbound-requests).
- The server contacts source sites to check card links. It leaves Gemini's grounding redirect links
  unchecked. The app's content security policy blocks remote images.
- An MCP client receives the note data you ask it to read using a device token. For private notes,
  it receives only the term as note content, along with metadata such as the date, category and
  available card depths. Private note text, context, URLs and existing cards stay on the server.
  Your client may pass received data to a model. When saving a card over MCP, stockpot contacts
  source sites to check links and drops grounding redirects before the check.
  See [connect an agent over MCP](install/mcp.md).
- Telegram already has the messages you send or forward to your bot. Stockpot sends fixed replies
  such as save acknowledgements, the sender's own Telegram user ID in setup mode, and category
  names on buttons and in **Saved as** replies. Requests also carry the identifiers needed for
  polling, replies and buttons, including category IDs. The bot never sends saved note text,
  context, links or cards to Telegram. See [capture from Telegram](install/telegram.md).
- Web Push goes to your browser's push service with an end-to-end encrypted payload. A private note
  appears as “a private note” in notifications. The VAPID subject is stockpot's source code URL by
  default, or the source URL set by your operator.

## Export your data

Choose **Export data** in **Settings → Account** to download
`stockpot-export-YYYY-MM-DD.json`. Only a signed-in web session can export, with one download at a
time. SQLite prepares a consistent snapshot with `VACUUM INTO`, which briefly makes the server
unresponsive. In a measurement it took about 0.85 seconds per 190 MB of database. The server
streams the JSON from the snapshot, attempts to remove the snapshot when the download finishes,
fails, is cancelled or expires after 15 minutes, and clears leftover snapshots at startup.

The JSON has `format: "stockpot-export"`, `version: 1`, a UTC `exportedAt` timestamp, and a
`tables` object. Rows use ISO 8601 UTC timestamps, JSON booleans and nested JSON values. It
includes categories, terms, aliases, notes (including private and soft-deleted notes), cards,
digests and their items, settings with both engine API keys removed, and engine run history
without job IDs. The export excludes the account, sessions, browsers, devices, push subscriptions
and keys, queued jobs, the search index and migration history. Telegram capture records are also
excluded and are removed by **Delete everything**. Keep the download private.
For restoring an instance, use the [database backup and restore guide](install/restore.md).
Cards written over MCP carry `engine: "mcp"` in the export. New notes saved by the Telegram bot
carry `source: "telegram"`.

## Delete everything

Choose **Delete everything** in **Settings → Account** and confirm with your current password.
This clears the database, including the account, notes, cards, settings, engine keys, jobs and push
keys, and ends every session and device token. It removes the instance's daily backups and partial
backups, the pre-migration copy, and export snapshots. The database schema stays in place. The
server clears the in-memory suggestion cache, restarts its schedules and prints a new setup code
to the log. Setup creates a new owner and restores the built-in categories.

The erasing tab asks the browser to drop its offline pages. On another device, the worker drops
them when opening Today or Notes redirects it to setup or sign-in. A device that stays offline can
still have old copies, and an open tab can still show what it already loaded. Subscriptions at push
services are orphaned when the instance drops their records and VAPID key. Data already sent to
engine providers cannot be recalled. Downloaded exports, copies kept elsewhere, environment files,
logs and `damaged-*` restore folders stay where they are.

If cleanup is incomplete, the confirmation names the affected files by type. For **files**, check
the logged paths and remove the leftover copies. The same message appears when the copies were
removed but the server could not confirm that the removal is on disk; the log then says that it
could not flush them, and a power cut could bring them back. For the **database**, older deleted
content may remain in free pages. Free disk space and run **Delete everything** again after setup,
or delete the database file while the service is stopped and before storing anything new. For the
**database journal**, the log names the WAL file. SQLite normally removes it when the last
connection closes on restart.

On a large database, Delete everything takes several seconds (about 12 seconds for 780 MB). The
server may stop responding while it deletes the data. If stockpot is asked to stop during that time,
it finishes the erase first. If it is killed or loses power, the next start finishes it: the log
reports it before the new setup code, along with anything it could not remove. Until that start,
the backups and the old content stay on disk, so start stockpot again after an interrupted delete.

The server treats the delete as finished only after it has flushed the removals to disk. If a
cleanup step failed, the next start tries again, but only while the instance is still empty: once
you set it up, a start deletes nothing, so remove leftover copies yourself. The nightly backup is
skipped while an empty instance waits for that start. The flush relies on the file system and the
drive: a network or virtual disk that reports data as saved too early can still bring a removed copy
back after a power cut. Removed files are not overwritten, so recovery tools may find their contents
until the disk reuses the space.

Each stockpot instance is [self-hosted by its owner](principles.md#out-of-scope-for-v01).
