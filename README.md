<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme-mark-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset=".github/readme-mark-light.svg">
    <img src=".github/readme-mark-light.svg" alt="stockpot logo: a folded note tilted in an inbox tray" width="128" height="128">
  </picture>
</p>

<h1 align="center">stockpot</h1>

<p align="center">
  <strong>Toss in the scraps of your day. Wake up to broth.</strong>
</p>

<p align="center">
  <a href="https://github.com/MrStnr21/stockpot/actions/workflows/ci.yml"><img src="https://github.com/MrStnr21/stockpot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-1c5f5e" alt="License: AGPL-3.0-or-later"></a>
</p>

<p align="center">
  <a href="#get-started"><strong>Get started</strong></a>
  ·
  <a href="https://mrstnr21.github.io/stockpot/"><strong>Documentation</strong></a>
  ·
  <a href="ROADMAP.md"><strong>Roadmap</strong></a>
</p>

stockpot is a self-hosted inbox for the unfamiliar terms, words and ideas you run into during the
day. Drop them in from your phone or your desktop; overnight, a language model of your choice
researches each one, and in the morning you get a short digest of cards to read.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme-today-dark.png">
    <img src=".github/readme-today-light.png" alt="Today on a desktop: the sidebar with recent notes, and the morning digest with cards for idempotency and Rust" width="608">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme-card-dark.png">
    <img src=".github/readme-card-light.png" alt="A card on a phone: idempotency in short, then how it works" width="176">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme-settings-dark.png">
    <img src=".github/readme-settings-light.png" alt="Settings on a desktop: a dialog over the open card, with the digest time and the number of cards" width="608">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme-menu-dark.png">
    <img src=".github/readme-menu-light.png" alt="The menu on a phone: search, New note, Today, Base, recent notes and Settings" width="176">
  </picture>
</p>

<p align="center">
  <sub>Today, a card, Settings and the phone menu, on a test instance. The cards are unedited answers from the project's
  <a href="packages/app/evals/references/generated.md">evaluation run</a>.</sub>
</p>

> [!NOTE]
> stockpot works and is in daily use, but there is no release yet. You install it from source, and
> things can still change between updates. The first release is tracked in
> [#76](https://github.com/MrStnr21/stockpot/issues/76), and the [roadmap](ROADMAP.md#before-v010) says
> what is left.

## Why stockpot

You hear a term in a meeting, meet a word in an article or get an idea on a walk. Looking it up there
and then breaks your focus, and a note to look it up later mostly stays a note.

- **Capture now, understand later.** Save the scrap in a few seconds and go back to what you were
  doing. The research happens without you.
- **An answer, not a pile of links.** Each note becomes a structured card you can read from top to
  bottom, with sources when the engine can search the web.
- **A habit with an end.** The morning digest has a daily limit. Read it, act on each card, and you
  are done.
- **Your server, your choice of model.** Notes and cards live in one SQLite file on your machine, and
  you decide which engine does the research.

## What you get

**Capture**

- A web app for phone and desktop that you can add to the Home Screen
- Suggested categories as you type, and a choice of meanings when a term has several
- Where you saw it, or a link, kept with the note; a term you have already saved is recognized
- A [Quick Action on a Mac](docs/install/mac-quick-action.md) that saves the text selected in any app

**Research**

- A nightly run through everything new, or **Research now** when you cannot wait
- A format for each kind of note: words, technologies, comparisons, concepts and reports on ideas you
  might build
- Explanations with worked examples, trade-offs and current alternatives where they apply
- Your own categories, each with extra instructions for the engine

**Reading**

- **Today**, the morning digest, with an optional push notification
- **Keep**, **Got it** and **Delete** for every card, and further levels for words you are learning
- **Share** or **Copy as Markdown** for a card's answer and sources, without your private context
- **Base** for the cards you keep, and search across notes and cards
- The last copies of Today and Notes stay readable when the server is out of reach

**Running it**

- One process and one SQLite database, in Docker or as a background service on a Mac
- Daily database backups, a JSON export and **Delete everything**
- Health checks, structured logs and optional Prometheus metrics
- An interface in English and Russian, and a separate setting for the language of the cards

### Choose an engine

Research runs through an engine that you set up. You can use one or several, and pick one for each
category:

| Engine                                                            | How it answers                                                                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [Gemini](docs/engines.md#the-gemini-engine)                       | With your API key; searches the web and cites the pages it opened                                                 |
| [OpenAI-compatible](docs/engines.md#the-openai-compatible-engine) | A local or hosted chat completions endpoint that supports strict JSON Schema output; text only, so no web sources |
| [Agent command](docs/engines.md#the-agent-command)                | A command-line agent you already use; whether it searches is up to the agent                                      |

### What leaves your server

Notes, cards and settings are stored on your server, but self-hosted does not mean that nothing
leaves it. The engine you choose receives what it needs to answer: the note, its context and link,
and the category's name and instructions. It can be asked for category suggestions while you type,
before you save. Mark a note **Private**, and its term is the only part of the note that is sent; the
category and other task settings still go with it.

To keep prompts on your own machine, set up only a local model. With a remote engine configured as
well, suggestions and fallbacks can still go to it, even when a category uses the local one.
[Privacy](docs/privacy.md) lists everything stored and sent.

## Is it for you?

stockpot is a good fit if you collect more unfamiliar terms than you look up and are comfortable
running a small server. Before you start, know this:

- **There is no hosted version.** You run your own instance and need an engine to get cards.
- **It is for one person.** An instance has one owner, with no other accounts and no sharing.
- **Saving needs the server.** You can read offline, but not capture.
- **It is a web app.** There is no native iOS app. A Shortcut for the iPhone share sheet and Siri is
  [documented](docs/install/shortcut.md), but its install link is not published yet.
- **Your phone needs HTTPS.** Notifications and offline reading work only over it;
  [Tailscale](docs/install/tailscale.md) is the documented way to get it privately.

## Get started

**With Docker.** You need Git, Docker Engine 28 or later and the Compose plugin. Build it from source:

```sh
git clone https://github.com/MrStnr21/stockpot.git
cd stockpot
docker compose -p stockpot up --build --wait --wait-timeout 120
docker compose -p stockpot logs stockpot    # shows the setup code
```

**On a Mac.** You need Git and [Bun](https://bun.sh). The installer adds a background service that
starts when you log in. Name `main`, because there is no release tag to install yet:

```sh
git clone https://github.com/MrStnr21/stockpot.git
sh stockpot/deploy/macos/install.sh main
grep 'setup code' ~/Library/Logs/stockpot/stockpot.log | tail -n 1
```

Then, either way:

1. Open <http://localhost:4321/setup>, enter the setup code and choose a password.
2. Set up an engine, or skip it and do it later in **Settings**.
3. Save your first note. Choose **Research now** to see a card straight away, or wait for the morning.
4. To use it from your phone, [serve it over HTTPS](docs/install/tailscale.md).

The full guides for [Docker](docs/install/docker.md) and [macOS](docs/install/macos.md) cover
configuration, updates and backups.

## Documentation

Read it on the [documentation site](https://mrstnr21.github.io/stockpot/), or here in the repository.

| Topic              | Guides                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| Install            | [Docker](docs/install/docker.md) · [macOS](docs/install/macos.md) · [HTTPS with Tailscale](docs/install/tailscale.md) |
| Capture            | [Mac Quick Action](docs/install/mac-quick-action.md) · [iPhone Shortcut](docs/install/shortcut.md)                    |
| Run                | [Configuration](docs/configure.md) · [Engines](docs/engines.md) · [Back up and restore](docs/install/restore.md)      |
| Privacy and safety | [Privacy](docs/privacy.md) · [Security checklist](docs/security.md) · [Report a vulnerability](SECURITY.md)           |
| Help               | [Frequently asked questions](docs/faq.md) · [Support](SUPPORT.md)                                                     |

## Operator skills

These four skills follow the [Agent Skills](https://agentskills.io/specification) format.

- `stockpot-deploy` guides you through installing stockpot with Docker or as a macOS LaunchAgent.
- `stockpot-configure` guides you through settings changes and HTTPS setup.
- `stockpot-operate` covers backups, updates, restores and service maintenance.
- `stockpot-troubleshoot` diagnoses problems with health checks and filtered logs.

Copy the folders into the skills folder of a tool that supports the format. Many tools read
`~/.agents/skills/` for every project; others use a folder of their own, so check your tool's
documentation.

```sh
git clone https://github.com/MrStnr21/stockpot.git
mkdir -p ~/.agents/skills
cp -R stockpot/skills/stockpot-* ~/.agents/skills/
```

To update the skills, copy the folders again from a newer checkout. A tool using them runs only the
read-only checks listed in each skill. It gives you the guide commands to run in your own terminal,
and asks for confirmation before handing over steps that delete data, restore a backup, go back a
version or widen access. Keep settings, keys and the setup code to yourself.

## Development

stockpot is a [Bun](https://bun.sh) workspace: an [Astro](https://astro.build) server with
[Svelte](https://svelte.dev) components and [Tailwind CSS](https://tailwindcss.com), in
`packages/app`, and shared UI primitives in `packages/ui`.

```sh
bun install
bun run dev     # http://localhost:4321
bun run build
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the full check list and how branches, commits and
pull requests are written. The rules the code follows are in [docs/](docs/): the
[engineering principles](docs/principles.md), the [architecture](docs/architecture.md) and the
[contributor guidelines](docs/guidelines/README.md). What comes next is in the
[roadmap](ROADMAP.md).

## License

stockpot is free software, licensed under the GNU Affero General Public License, version 3 or any
later version (AGPL-3.0-or-later): see [LICENSE](LICENSE). If you run a modified version for others
over a network, offer them its source. Third-party packages keep their own licences, listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
