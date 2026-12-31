# Changelog

All notable changes to stockpot are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Prereleases use the notes in `[Unreleased]`. Stable releases use a dated version section.

## [Unreleased]

### Added

- A Bun workspace with the Astro server, Svelte and Tailwind in `packages/app`, and shared UI
  primitives and tokens in `packages/ui`
  ([#1](https://github.com/MrStnr21/stockpot/issues/1)).
- Linting with import boundaries between layers, formatting, type checks and Git hooks
  ([#2](https://github.com/MrStnr21/stockpot/issues/2)).
- A test harness for unit, database and end-to-end tests
  ([#3](https://github.com/MrStnr21/stockpot/issues/3)).
- CI workflows, Dependabot, issue forms and secret scanning
  ([#4](https://github.com/MrStnr21/stockpot/issues/4)).
- The AGPL-3.0-or-later license, SPDX headers in every source file and third-party notices
  ([#5](https://github.com/MrStnr21/stockpot/issues/5)).
- Engineering principles, architecture, contributor guidelines, the contributing guide, security
  and support policies, this changelog, the roadmap, and a check for broken links in the docs
  ([#6](https://github.com/MrStnr21/stockpot/issues/6)).
- A Docker image and Compose setup with backup and restore instructions
  ([#58](https://github.com/MrStnr21/stockpot/issues/58)).
- A tag-triggered workflow that publishes amd64 and arm64 images to GHCR and creates a GitHub
  release from this changelog
  ([#59](https://github.com/MrStnr21/stockpot/issues/59)).
- Security headers and a Content Security Policy for the web app. Signed-in API writes now return
  429 with a retry time when their rate limit is reached. OpenAI-compatible engines require the
  final base URL and refuse redirects to keep credentials on the configured endpoint
  ([#60](https://github.com/MrStnr21/stockpot/issues/60)).
- A static documentation site with `llms.txt`, `llms-full.txt` and Markdown copies of its pages
  ([#61](https://github.com/MrStnr21/stockpot/issues/61)).
- Agent Skills for operators: deploy, configure, operate and troubleshoot
  ([#62](https://github.com/MrStnr21/stockpot/issues/62)).
- JSON data export, password-confirmed deletion from Settings, and a privacy guide
  ([#63](https://github.com/MrStnr21/stockpot/issues/63)).
- A Mac Quick Action that saves the selected text in any app as a note, from a hotkey or the
  Services menu, with its setup guide linked from **Settings › Integrations**
  ([#68](https://github.com/MrStnr21/stockpot/issues/68)).

### Changed

- The first card of every format but a word's is now one full answer: how the thing works, a worked
  example, what it costs, two to four current alternatives with a pro and a con each, and how to
  decide. The engine is asked to check each alternative on a page it opens, and the card links that page. One without a page says **Not checked**, and a card from the agent command says that stockpot cannot confirm the pages were opened. Sources say what they back, and helpful abbreviations are spelled out. Cards written
  before keep their old layout ([#203](https://github.com/MrStnr21/stockpot/issues/203)).

- A card is now one page to read from top to bottom. Every card but a word's loses the depth switch and
  **Deeper**, in the card, in Today and in capture: its first card is the whole answer. Levels written
  before follow it on the same page, and one asked for before the upgrade is added when its job succeeds. A term
  captured again gets a card of its own. English words keep their card, Nuance and Practice
  ([#204](https://github.com/MrStnr21/stockpot/issues/204)).

- New instances use `gemini-3.5-flash-lite` for Gemini's `standard` tier, the model Google has routed the
  retired `gemini-2.5-flash` to since 2026-12-01. Saved model names are not changed; the engine guide
  explains the retired names, their billing and the limits of a free key
  ([#230](https://github.com/MrStnr21/stockpot/issues/230)).

- stockpot has a new mark, a folded note in an inbox tray: in the browser tab, on the Home Screen, in
  the sidebar and through setup and sign-in. The colours of the interface stay as they were. A Home
  Screen icon added earlier can keep the old picture until you add the app again
  ([#226](https://github.com/MrStnr21/stockpot/issues/226)).

### Removed

- The Telegram bot, its setup guide and its environment variables. Notes it saved stay as they are,
  and leftover `STOCKPOT_TELEGRAM_*` variables are ignored, so you can delete them and revoke the
  token in BotFather ([#207](https://github.com/MrStnr21/stockpot/issues/207)).

### Fixed

- The Mac guide and the updater's messages now say how to stop the service, copy the data folder before
  an update and switch back. Before, they pointed to the pre-migration copy, which is gone once a
  migration succeeds ([#228](https://github.com/MrStnr21/stockpot/issues/228)).
- The Mac installer and updater now pick the highest stable release, and a prerelease only when no
  stable one exists. Before, `v0.1.0-rc.1` was chosen over `v0.1.0`. To run a prerelease, name its
  tag ([#227](https://github.com/MrStnr21/stockpot/issues/227)).
- A new note now enters the next morning digest and its push ahead of unread cards already shown.
  Before, a full digest of unread private or expiring cards came back unchanged. Today also catches
  up by itself after it opened a stored copy because the server was slow
  ([#201](https://github.com/MrStnr21/stockpot/issues/201)).
- A failed background job, such as a research card, now writes a log line with its kind, id and a
  reason that is safe to print, including the redirect reason of an OpenAI-compatible engine
  ([#145](https://github.com/MrStnr21/stockpot/issues/145)).
- An engine that is the only one configured now takes every call. Before, an instance with only the
  agent command set wrote no cards, because the starting fallback order does not list it
  ([#162](https://github.com/MrStnr21/stockpot/issues/162)).
- A card job fails at once when no engine can take it. The warning says no engine is configured,
  and the failed card explains the issue in English and Russian and links to Engine settings
  ([#163](https://github.com/MrStnr21/stockpot/issues/163)).
- A deeper level whose last job failed now explains why in English and Russian, offers **Try again**,
  and links to Engine settings when no engine is configured. Before, it showed **Research now**
  again with no explanation ([#167](https://github.com/MrStnr21/stockpot/issues/167)).
- A deeper level whose engines all rejected their keys now says so in English and Russian and links
  to Engine settings. Before, its job ended as done and the level offered **Research now** again with
  no explanation ([#168](https://github.com/MrStnr21/stockpot/issues/168)).
- The first run no longer says that Gemini's free tier is enough to start. It now says that cards use
  Google Search, for which Google may require billing
  ([#240](https://github.com/MrStnr21/stockpot/issues/240)).
- A rejected key is now reported where it was hidden or misnamed: a draft whose rewrite met it says
  so and what to fix instead of looking unchanged; it is no longer replaced by a backup engine's
  timeout, which retried the rejected engine; the agent command is shown as not signed in, not as
  having a rejected key, in Engine settings and on a card level; and a level's failure shows the time
  of its latest failed run ([#170](https://github.com/MrStnr21/stockpot/issues/170)).
- A draft that nothing is set to rewrite, such as one whose rewrite failed, now offers
  **Rewrite now**, and its banner links to Engine settings when an engine rejected its key. Before,
  a first card's draft waited for the next night and a deeper level's draft stayed for good
  ([#172](https://github.com/MrStnr21/stockpot/issues/172)).
- A deeper level asked for, or due to be rewritten, when no category is left now says so in English
  and Russian and can be asked for again once there is one. Before, its job ended as done and the
  card offered the same button with no explanation
  ([#174](https://github.com/MrStnr21/stockpot/issues/174)).
- **Delete everything** now flushes the removal of backups and other copies to disk before it counts
  as finished, so a power cut right after it cannot bring them back unreported. When a cleanup step
  fails, the next start of a still empty instance tries again
  ([#149](https://github.com/MrStnr21/stockpot/issues/149)).
- A deeper card of a private note is asked to skip the basics its reader already knows. The prompt no
  longer refers to an earlier card that privacy keeps from the engine
  ([#36](https://github.com/MrStnr21/stockpot/issues/36)).
- The release workflow now refuses a tag that differs from the app version shown in **About**,
  including its prerelease suffix ([#229](https://github.com/MrStnr21/stockpot/issues/229)).
