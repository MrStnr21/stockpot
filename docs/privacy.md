# Privacy

## On your server

- stockpot stores its data in a SQLite database, `stockpot.db`, in the
  [data directory](configure.md#environment-variables). It copies the database nightly into
  `backups/` and keeps the [newest 14 copies](install/restore.md#the-daily-backup).
- stockpot stores engine keys in plain text in the database and keeps them out of browser
  responses. See [Keys and secrets](security.md#keys-and-secrets) and the guidance on
  [protecting the data directory and backups](configure.md#environment-variables).
- The server [redacts fields whose names look like secrets](configure.md#health-logs-and-metrics)
  in its [structured logs](security.md#keys-and-secrets).

## What leaves your instance

- For engine tasks, stockpot sends note data only to engines you configure, following your
  [routing and fallback settings](engines.md#routing). For a private note, the engine receives
  only the term as [note data](engines.md#privacy).
- The Gemini engine can ground answers in Google Search under
  [Google's search grounding terms](engines.md#search-grounding-terms).
- Outside engine calls, the server makes outbound requests to check a card's source links and
  deliver Web Push to your browser's push service. It also runs the configured agent command,
  whose network access depends on your environment. See
  [Outbound requests](security.md#outbound-requests).

Each stockpot instance is [self-hosted by its owner](principles.md#out-of-scope-for-v01).
