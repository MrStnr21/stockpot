# Changelog

All notable changes to stockpot are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Prereleases use the notes in `[Unreleased]`. Stable releases use a dated version section.

There is no release yet. `[Unreleased]` describes what the first one contains, so it lists what
stockpot does rather than how it changed on the way. The
[roadmap](ROADMAP.md#before-v010) says what is left to confirm before v0.1.0.

## [Unreleased]

The first version of stockpot: a self-hosted inbox for the terms, words and ideas you meet during the
day. A language model of your choice researches them overnight, and in the morning you read a short
digest of cards.

### Added

#### Capture

- A web app for phone and desktop that you can add to the Home Screen. A note takes a word, term or
  idea, where you saw it and a link.
- Category suggestions while you type, a choice of meanings when a term has several, and a hint when
  you have saved the term before. Suggestions can run on a faster command of their own
  (`STOCKPOT_SUGGEST_COMMAND`), apart from the engine that writes your cards.
- **Private** notes: only the term goes to the engine, together with the category's own settings.
- A Mac Quick Action that saves the text selected in an app that supports macOS Services, from a hotkey
  or the Services menu ([guide](https://mrstnr21.github.io/stockpot/install/mac-quick-action/)).
- An iPhone Shortcut for the share sheet, Siri and the Action button, installed from an iCloud link and
  paired with the address stockpot is open at
  ([guide](https://mrstnr21.github.io/stockpot/install/shortcut/)).

#### Research

- A nightly run through everything new, and **Research now** for one note or several.
- A card format for each kind of note: words, technologies, comparisons, concepts, reports on ideas
  you might build, and short briefs for the rest. You can add categories and give each one extra
  instructions and an engine of its own.
- One card to read from top to bottom. Technology, comparison and concept cards explain how the thing
  works, with an example, trade-offs, current alternatives where there are any, and how to decide.
  Cards for words can go further: **Deeper** adds **Nuance** and then **Practice** below.
- Sources on the card when the engine can search. stockpot drops links that do not open, except
  Gemini's search links, which it keeps unchecked. An alternative without a page behind it is marked
  **Not checked**.
- Three kinds of engine: Gemini, any OpenAI-compatible endpoint with strict JSON Schema output, and a
  command-line agent you already use. When one reaches its limit, another can write a draft that is
  rewritten later ([guide](https://mrstnr21.github.io/stockpot/engines/)).

#### Reading

- **Today**, a morning digest with a daily limit. New notes come first, and unread cards carry over to
  the next morning.
- **Keep** and **Got it** on every card. On an opened card, **Delete** is under **More** and asks first.
- **Share** and **Copy as Markdown** for an opened card. The text holds the title, the answer and its
  sources, and leaves out your context and the address of your server.
- One sidebar with search, filters, Today, **Base** for the cards you keep, and your recent notes. On
  a phone it opens from a menu. Search covers notes and cards, and you can select several notes to
  research, move or archive.
- Settings in a dialog over the page you were reading, so closing it brings you back to your place.
- Optional push notifications for the morning digest and for a card you asked for with **Research
  now**. They need HTTPS and, on an iPhone, the app on the Home Screen.
- The last copies of Today and Notes stay readable when the server is out of reach.
- An interface in English and Russian, in light and dark, and a separate setting for the language of
  the cards.

#### Running it

- One process and one SQLite database, in Docker on amd64 and arm64
  ([guide](https://mrstnr21.github.io/stockpot/install/docker/)) or as a background service on a Mac
  ([guide](https://mrstnr21.github.io/stockpot/install/macos/)), with private HTTPS through
  [Tailscale](https://mrstnr21.github.io/stockpot/install/tailscale/).
- One owner with a password, and a separate token for each device that you can revoke alone. Sign-in
  backoff, rate limits, a Content Security Policy and safe link checks protect an exposed instance
  ([checklist](https://mrstnr21.github.io/stockpot/security/)).
- Daily database backups with restore instructions, a JSON export and **Delete everything**.
- Health checks, structured logs and optional Prometheus metrics.
- A [documentation site](https://mrstnr21.github.io/stockpot/) with `llms.txt`, and four Agent Skills
  that guide an operator through installing, configuring, running and troubleshooting stockpot.

### Known limitations

- **Cards can be wrong.** They are written by a language model. A link does not prove that the
  page backs the claim, so open the sources before you rely on a card.
- **You bring the engine.** There is no hosted version. Gemini cards search the web, which Google does
  not list on the free tier for the default models, so plan on a paid key. An OpenAI-compatible engine
  has no web sources.
- **Suggestions depend on a fast engine.** With a slow one, such as a command-line agent, you often
  pick the category yourself.
- **Saving needs the server.** You can read offline, but not capture.
- **One person per instance,** with no sharing, and no native iOS app.
