# Roadmap

Where stockpot is and where it is headed. The
[tracking issue](https://github.com/MrStnr21/stockpot/issues/76) puts the stories in order and the
[project board](https://github.com/users/MrStnr21/projects/2) shows what is in progress. There are no
target dates.

**There is no release yet.** The features planned for v0.1 are on `main`, and you can
[install them from source](README.md#get-started). What remains is mostly confirming that they are
good enough, then publishing. The [changelog](CHANGELOG.md) lists what the first release contains.

## Built

Capture, research, Today, Base, search, notifications, settings, the Docker image, the Mac service, the
documentation site and the operator skills all work on `main`. A milestone marked **built** still has
an acceptance check open; those are listed under [Before v0.1.0](#before-v010).

| Milestone                                                                | State       | What it covers                                                         |
| ------------------------------------------------------------------------ | ----------- | ---------------------------------------------------------------------- |
| [M0 Foundation](https://github.com/MrStnr21/stockpot/milestone/1)        | Done        | The repository, checks, CI and guidelines                              |
| [M1 Design](https://github.com/MrStnr21/stockpot/milestone/2)            | Done        | The [design canvas](docs/design-canvas/README.md)                      |
| [M2 Engines & formats](https://github.com/MrStnr21/stockpot/milestone/3) | Built       | Gemini, OpenAI-compatible and agent command engines; card formats      |
| [M3 Server core](https://github.com/MrStnr21/stockpot/milestone/4)       | Done        | Database, jobs, sign-in, device tokens, health checks                  |
| [M4 Capture](https://github.com/MrStnr21/stockpot/milestone/5)           | Built       | Notes, category suggestions, history, the iPhone Shortcut              |
| [M5 Research](https://github.com/MrStnr21/stockpot/milestone/6)          | Built       | Cards overnight or on demand, link checks, idea reports                |
| [M6 Web app](https://github.com/MrStnr21/stockpot/milestone/7)           | Built       | The app on the phone and the desktop, Base, search, push notifications |
| [M7 Digest](https://github.com/MrStnr21/stockpot/milestone/8)            | Done        | The nightly queue, Today, the morning push, carry-over, the archive    |
| [M8 Run on the Mac](https://github.com/MrStnr21/stockpot/milestone/9)    | Built       | The background service, updates, HTTPS over Tailscale, daily backups   |
| [M9 Release](https://github.com/MrStnr21/stockpot/milestone/10)          | Built       | The Docker image, the documentation site, the release workflow         |
| [M10 Integrations](https://github.com/MrStnr21/stockpot/milestone/11)    | Built       | The Mac Quick Action, which landed early and ships with v0.1           |
| [M11 iOS app](https://github.com/MrStnr21/stockpot/milestone/12)         | Not started | See [Later](#later)                                                    |

## Before v0.1.0

- **Two weeks of real mornings** ([#57](https://github.com/MrStnr21/stockpot/issues/57)). The owner
  uses stockpot nearly every day, but has not yet shown the bar of opening the digest on at least 4 of
  7 mornings, two weeks running, with no manual server fixes, since the last corrections.
- **Card quality** ([#203](https://github.com/MrStnr21/stockpot/issues/203),
  [#37](https://github.com/MrStnr21/stockpot/issues/37)). In the last
  [evaluation run](packages/app/evals/references/README.md#the-result-of-res-6), 8 of 10 cards passed
  the rubric and some bars were missed. The owner decides whether that is enough.
- **The card on a phone** ([#204](https://github.com/MrStnr21/stockpot/issues/204)). The owner accepted
  the desktop layout; the phone is still to be confirmed.
- **Engine measurements** ([#16](https://github.com/MrStnr21/stockpot/issues/16),
  [#17](https://github.com/MrStnr21/stockpot/issues/17),
  [#18](https://github.com/MrStnr21/stockpot/issues/18),
  [#20](https://github.com/MrStnr21/stockpot/issues/20),
  [#35](https://github.com/MrStnr21/stockpot/issues/35)). Full evaluation reports, limits and speed for
  each engine, and a check that **Research now** notifies once per finished note.
  [What is measured so far](docs/engines.md#measured) is a small sample.
- **Capture outside the app** ([#32](https://github.com/MrStnr21/stockpot/issues/32),
  [#68](https://github.com/MrStnr21/stockpot/issues/68)). The iPhone Shortcut needs a signed public
  install link and a confirmed save from a Safari selection in at most three taps; the Mac Quick
  Action needs its hotkey confirmed.
- **The release itself** ([#59](https://github.com/MrStnr21/stockpot/issues/59),
  [#64](https://github.com/MrStnr21/stockpot/issues/64)). A release candidate has to prove that the
  published image runs. Then come a clean secret scan of the whole history and v0.1.0, whose own
  image has to pull and run.

## Next

A calmer interface, each step starting with a layout or palette that the owner approves:

- one sidebar for navigation and recent notes
  ([#218](https://github.com/MrStnr21/stockpot/issues/218));
- settings in a dialog instead of separate pages
  ([#219](https://github.com/MrStnr21/stockpot/issues/219));
- a neutral colour palette ([#220](https://github.com/MrStnr21/stockpot/issues/220)).

## Later

- **[M11 iOS app](https://github.com/MrStnr21/stockpot/milestone/12):** a native capture client
  with the share sheet, Siri, widgets and an offline queue, in its own repository.

## Not planned

The Telegram bot, the MCP server, the Notion export and the weekly summary were dropped to keep
stockpot small. [Out of scope for v0.1](docs/principles.md#out-of-scope-for-v01) lists what else it does
not try to be.

Ideas and requests are welcome as issues; see [SUPPORT.md](SUPPORT.md).
