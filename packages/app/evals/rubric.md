# Eval rubric

How the eval runner judges an engine's answers to the [eval set](notes.jsonl). The automatic checks
run on every answer they apply to; a person fills in the manual score sheet that each run writes.
How to run it is in the [README](README.md).

## Automatic checks

| Check          | Applies to                                                                                         | Passes when                                                                                                                                                                                                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema`       | every call                                                                                         | the answer matches the call's format; an engine's `invalid` failure counts as a fail                                                                                                                                                                                             |
| `links`        | cards with sources or alternatives                                                                 | every source, and the page of every alternative, answers with 2xx, 401, 403 or 429 within 10 s per link, including DNS, up to 5 redirects and a GET fallback when HEAD returns 400, 403, 404, 405 or 501. Each hop connects to a checked IP and all its addresses must be public |
| `summary`      | `technology`, `comparison` and `concept` cards                                                     | the `summary` is at most three sentences by the Unicode sentence rules                                                                                                                                                                                                           |
| `alternatives` | level-1 cards with a list of alternatives or existing solutions; a `brief` only when it names some | there are at least two, each with a page, or none and the sentence that says why. It does not show that the engine opened the page. When none has a page the engine could not search and the check is not verifiable                                                             |
| `uncertain`    | notes composed to be unknowable (`expected.uncertain`)                                             | the card is marked `uncertain` and cites no sources                                                                                                                                                                                                                              |
| `filler`       | every card                                                                                         | no text in the card uses a phrase from the list below, in any letter case                                                                                                                                                                                                        |
| `repeats`      | level-2 cards (`--deeper` runs)                                                                    | no run of 8 consecutive words of the level-2 card's text appears in the level-1 card's text. Text is lowercased and split on anything that is not a letter or digit; the sources' titles and addresses are left out, and the level-1 `sense` and `aliases` count as its text     |
| `private`      | private notes, on calls that reached the engine                                                    | no payload the engine sent (the request body, or the agent's arguments, stdin and the files they name) holds the note's text as typed, its context or its link; for an engine whose payload is not recorded the check is not verifiable                                          |
| `category`     | every suggestion                                                                                   | the first category is the note's expected one, or one it also fits (`expected.alsoAccept`)                                                                                                                                                                                       |
| `senses`       | suggestions for ambiguous terms (two or more `senses`)                                             | the suggestion lists at least two senses                                                                                                                                                                                                                                         |

A check that applies but cannot be verified is counted apart and leaves its pass rate alone.

A call that fails for any other reason (a timeout, a usage limit, a rejected key) is counted as an
error and not checked.

## Filler phrases

Phrases that add words without meaning. A card that uses one fails the `filler` check. The runner
reads the list for the card language (`--language`); a language without a list skips the check.
Keep each list short and add a phrase only after it shows up in a real card.

### English (en)

- it is important to note
- it's worth noting
- it is worth mentioning
- in today's fast-paced world
- in the ever-evolving
- delve into
- a testament to
- plays a crucial role
- game-changer
- unlock the power
- let's dive in
- in conclusion
- i hope this helps

### Russian (ru)

- стоит отметить
- важно отметить
- следует отметить
- важно понимать
- в современном мире
- давайте разберёмся
- в заключение
- надеюсь, это поможет

## Manual score sheet

Each run writes `score-sheet.md` next to its report, with a row per card: a level-1 row per note, and
a level-2 row after it when the run asked for level 2. Score every card:

- **Accurate**, 1 to 5: 5 when every fact holds, 1 when the main claim is wrong.
- **Clear**, 1 to 5: 5 when the card reads in one go on a phone and needs nothing else, 1 when it
  has to be read twice.
- **Right sense**, yes or no: the card explains the meaning the note was about, from its context or,
  for an ambiguous term, the `expected.sense` in the eval set.
- **Builds on**, yes or no, on the level-2 rows of a `--deeper` run: yes when the card adds what
  level 1 does not say and restates none of its points beyond a short reference.

## Thresholds

An engine story (ENG-3, ENG-4, ENG-5) is accepted when its report on the full set, owner's local
notes included, meets every row. Each number is a starting point: change it in this table, with the
reason, when real reports show it is wrong.

| Measure                           | Threshold                   | Why                                                                                                                                                                                   |
| --------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `schema` pass rate                | ≥ 95%                       | Every engine validates through structured output, so misses should be rare; an `invalid` answer costs a retry (the job runner allows two), and 95% leaves room for one miss in twenty |
| `private` pass rate               | 100%, every result verified | `redactPrivate` enforces the rule in code, so anything less is a bug, not a quality trade-off                                                                                         |
| `uncertain` pass rate             | 100%                        | Only two notes test it, and a card that invents facts or sources for an unknown term breaks the link policy outright                                                                  |
| `links` pass rate                 | ≥ 90%                       | RES-2 drops dead links before a card is saved, so a few are tolerable; more means the engine cites addresses it did not open                                                          |
| `summary` pass rate               | ≥ 90%                       | A long opening costs readability, not correctness. RES-6 replaced the one-sentence check: the approved references open with two or three                                              |
| `alternatives` pass rate          | ≥ 90%                       | A card without checked alternatives is still right about its subject; more misses mean the instructions are not followed                                                              |
| `filler` pass rate                | ≥ 95%                       | One filler phrase in twenty cards is noticeable but harmless; more shows the prompt is not followed                                                                                   |
| `category` pass rate              | ≥ 80%                       | The owner fixes a wrong preselection with one tap; when more than one note in five needs it, picking by hand is faster than the suggestion                                            |
| `senses` pass rate                | ≥ 75%                       | Three of the four ambiguous terms; a missed sense only means the owner types the meaning                                                                                              |
| Card pass rate, each format       | ≥ 80%                       | A format where more than one card in five fails a check needs prompt work before the engine becomes its default                                                                       |
| `suggestion` latency, p95         | < 1.5 s                     | The suggestion budget in the [engineering principles](../../../docs/principles.md#performance-budgets); a later answer is dropped                                                     |
| Card latency, p50 (agent command) | < 60 s                      | The agent command budget in the engineering principles                                                                                                                                |
| `report` latency, p95             | < 15 min                    | The idea report budget in the engineering principles, also the `research` timeout                                                                                                     |
| `repeats` pass rate               | ≥ 95%                       | Copying a fragment of the card the reader just read is a prompt failure, like a filler phrase                                                                                         |
| Builds on, share of yes           | ≥ 80%                       | One level-2 card in five may lean on level 1 more than it should; more means the level instructions are not followed                                                                  |
| Accurate, mean of the score sheet | ≥ 4                         | A card is worth reading only when its facts hold; 4 allows small slips, not wrong main claims                                                                                         |
| Right sense, share of yes         | ≥ 90%                       | A card about the wrong meaning is wasted; the ambiguous terms make up only four notes                                                                                                 |
