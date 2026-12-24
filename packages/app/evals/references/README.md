# Reference research cards

**Status: approved as the target on 2026-12-24, with two additions.** The prompts, schemas and pipeline are
unchanged. [RES-6 (#203)](https://github.com/MrStnr21/stockpot/issues/203) improves them until generated cards
reach this target.

| File                         | What it holds                                                         |
| ---------------------------- | --------------------------------------------------------------------- |
| [`cards.md`](cards.md)       | Ten reference cards, two per format, each with sources and must-holds |
| [`baseline.md`](baseline.md) | What stockpot answered to the same notes                              |
| [`notes.jsonl`](notes.jsonl) | The twelve notes: ten with a reference and two vocabulary controls    |

## What the owner decided

The owner compared the current answers with the references and approved the richer style of the references: one
coherent, substantial answer with examples and sources. Two rules were added:

1. **Expand abbreviations.** Spell one out where it first matters and helps the reader, such as WAL, RAG, MoE or
   FSRS. Leave obvious ones alone.
2. **Name current alternatives.** For a product, tool, technology or method, name about two to four that matter
   today and give the concrete pros and cons of each very briefly.
   - No historical or obsolete options.
   - Check that each is current, against primary sources, when the card is written.
   - Do not force alternatives on a pure concept. If there are no real ones, say so briefly.

Both add to the one answer. They do not call for extra tabs or for repeating a comparison the card already makes.

The approval covered the cards as they stood; this is how the additions were then worked in:

| Card                                                      | Alternatives now named                                    | Now spelled out          |
| --------------------------------------------------------- | --------------------------------------------------------- | ------------------------ |
| [Rust](cards.md#rust)                                     | Go, Java, C++                                             | ZGC                      |
| [SQLite WAL](cards.md#sqlite-wal)                         | Rollback journal, Turso, PostgreSQL                       | WAL; `fsync` explained   |
| [Mixture of experts](cards.md#mixture-of-experts)         | Dense model of similar size, smaller dense model          | MoE                      |
| [RAG](cards.md#rag)                                       | Everything in the prompt, fine-tuning, plain search       | RAG; OWASP explained     |
| [PostgreSQL or SQLite](cards.md#postgresql-or-sqlite)     | Each other; Turso and MariaDB in a line each              | none needed              |
| [Local LLM runners](cards.md#local-llm-runners)           | LM Studio, Ollama, llama.cpp, MLX LM; vLLM in a line      | LLM                      |
| [Goodhart's law](cards.md#goodharts-law)                  | None, and the card says so                                | DORA, the bank regulator |
| [Idempotency](cards.md#idempotency)                       | `PUT` with a chosen id, `If-Match`, asking before a retry | none needed              |
| [English flashcards app](cards.md#english-flashcards-app) | ReWord, EveryWord, Readlang, Anki                         | FSRS, CC BY-SA           |
| [Grocery price tracker](cards.md#grocery-price-tracker)   | My Groceries, Shop, Receipt Box, Grocy                    | OCR                      |

Two cards changed in substance after the approval. Mixture of experts moved from 2024 models to current ones. The
flashcards report no longer suggests keeping the learner's own sentence as the gap, because Readlang already does that;
it now suggests words met off the screen. The cards are now 390–513 words, and the two idea
reports 693 and 658.

**Still open:** which engine and model wrote the cards that read as weak. The baseline ran on a strong model; if those
came from a smaller one, part of the problem is the model.

## What RES-6 has to deliver

- One coherent answer per note, which explains before it compares, with a worked example and sources that its key
  claims can be traced to.
- The two rules above, for every format except `vocabulary`.
- Alternatives checked at query time: the engine opens a primary source for each, such as a release page or the
  official documentation. It leaves out one it cannot confirm, and says when it found none. An engine
  that cannot search, such as the OpenAI-compatible one, says that the alternatives were not checked.
- No new tab, second card or manual depth choice to reach this content.
- The same twelve notes scored with the rubric below, before and after, on one engine and model, with latency.
- Vocabulary cards unchanged in behaviour.

## Rubric

For each card, a person scores the nine rows 0, 1 or 2 against its reference. This adds to the
[eval rubric](../rubric.md), which still applies, with one open point: its `oneSentence` check covers the
`summary` field, and most references open with two or three sentences. If RES-6 adopts that, it changes the check in
the same pull request.

| Criterion         | 0                                                                       | 1                                                                | 2                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Accuracy**      | A main claim is wrong                                                   | A detail is wrong or overstated                                  | Every checked claim holds, and judgement reads as judgement                                                             |
| **Depth**         | Says what it is, not how it works                                       | Names the mechanism without explaining it                        | The reader could explain the mechanism to a colleague                                                                   |
| **Applicability** | No help in deciding whether to use it                                   | General advice                                                   | Says when to use it and when not, for the context in the note                                                           |
| **Trade-offs**    | None, or only benefits                                                  | Costs named in passing                                           | At least two concrete costs, with when each one bites                                                                   |
| **Alternatives**  | None named where real ones exist, or an obsolete one offered as current | Named without concrete pros and cons, or not shown to be current | About two to four current ones, each with a brief pro and con; or, for a pure concept, a short note that there are none |
| **Example**       | None                                                                    | Generic or only an analogy                                       | One worked example, with real code, numbers or events                                                                   |
| **Sources**       | None, dead or unrelated                                                 | Secondary, or not tied to claims                                 | Primary where they exist, and the key claims can be traced to one                                                       |
| **Plain terms**   | Key abbreviations never explained                                       | Explained late or only some of them, or obvious ones padded out  | Each helpful one spelled out where it first matters, and obvious ones left alone                                        |
| **No repetition** | The same point several times                                            | Some padding                                                     | Every sentence adds something                                                                                           |

**Pass rule.** Accuracy is 2, no row is 0, the total is at least 14 of 18, and at most one of the
card's must-holds is missing. A must-hold counts by meaning, not wording. A format passes when all its
notes pass. The numbers are starting points, not
measurements: with seven rows the bar was 11 of 14, and it was scaled to nine.

**Vocabulary is a control.** `though` and `bite-the-bullet` have no reference. After a change they must
still pass every automatic check, and the owner should not prefer the old card.

**Latency.** The [existing thresholds](../rubric.md#thresholds) stay. Report the time before and after for the
same notes, engine and model; a longer first card will take longer, so its cost has to be shown.

## Baseline

### What was measured

Two runs of the eval runner on 2026-12-23 (UTC), at commit `8e693f2` with prompt version 3 and English cards.
The engine was the agent command: a subscription login, web search and page fetching only, one large
model at medium effort for every tier. No API key, instance database or private note was involved. All 36 calls
answered. The model's name is with the owner, not in this file.

| Format, level 1        | Cards | Time           | Words      | Failed automatic checks |
| ---------------------- | ----- | -------------- | ---------- | ----------------------- |
| `technology`           | 3     | 14.3–20.8 s    | 143–155    | none                    |
| `comparison`           | 6     | 16.3–27.7 s    | 133–215    | `oneSentence` in 4 of 6 |
| `concept`              | 3     | 15.1–16.6 s    | 211–255    | none                    |
| `report`               | 2     | 69.8 s, 95.9 s | 913, 1,075 | none                    |
| `vocabulary` (control) | 2     | 6.4 s, 7.9 s   | 122, 149   | none                    |
| Level 2, four notes    | 4     | 20.6–34.0 s    | 422–508    | none                    |

`schema`, `links` and `filler` passed on every card they apply to, `repeats` on all four level-2 cards and
`category` on all 16 suggestions. Suggestions took 2.9–4.0 s. The runs allowed 60 s; the product's 3 s limit would
have dropped 14 of the 16. Words leave out the sense, aliases and sources.

### What was not measured

- **Quality is not scored.** Approving the target gave no scores to either side. The gaps below are
  one reader's comparison with the references, by the same author as the references.
- **Your engine.** No run used Gemini or an OpenAI-compatible engine, and the engine behind the cards
  that prompted this work is not known here. Results on another model will differ.
- **Variation.** Eight notes ran once and four ran twice, too few for percentiles or for rates.
- **Facts in the baseline.** They were not checked one by one, except the competitors that were added to
  the idea references.
- **Russian cards, private notes, `brief`, level 3 and the app's screens** were not run.

### The gaps

**In short:** with a strong model, the answers are mostly sound but thin. The first card leaves out how the
thing works and a worked example; much of the missing depth exists, but only in a second card the reader has to
ask for.

| Notes                      | What the first card lacks against the reference                                                                                                                                                                                                                  | Where it comes from                                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Rust, SQLite WAL           | The mechanism: ownership appears only inside an analogy, and the log and its checkpoint get half a sentence and an analogy. No code or worked example. Costs are listed in one to three short sentences                                                          | `technology` level 1 has a one-sentence summary, an analogy and 500 characters of relevance, and no field for the rest                  |
| Mixture of experts, RAG    | An explanation before the comparison. RAG never lists its steps, gives no example and omits permissions and injected instructions. Mixture of experts leaves the misreading about topic experts to level 2 in the card shown; the second run's first card had it | The AI category always uses `comparison`: 280 characters for the idea, then a table                                                     |
| PostgreSQL or SQLite       | A worked situation. What would change the answer gets one clause                                                                                                                                                                                                 | `comparison` sets one subject against alternatives; a two-way choice has no subject                                                     |
| Local LLM runners          | A comparison of the runners: the table sets them, as a group, against cloud chatbots, hosted APIs and vLLM. LM Studio, Ollama and llama.cpp get one sentence between them. It quotes 16 GB of RAM but no way to size a model                                     | The same: a field of products has no single subject                                                                                     |
| Goodhart's law             | A real case and what to do about it. Its two sources are an encyclopedia and a marketing site                                                                                                                                                                    | `concept` level 1 asks for "one concrete example", not a real case; it has no field for what to do and does not ask for primary sources |
| Idempotency                | The server's side: saving the key together with the effect, a reused key, overlapping retries. Otherwise the closest to its reference                                                                                                                            | No field for how it works, which waits for level 2                                                                                      |
| Flashcards, grocery prices | A recommended approach, which waits for level 2, and a link from each claim to its source. About 1.3 and 1.6 times as long as the references                                                                                                                     | `report` level 1 has no recommendation; sources are one list of up to 10 with nothing pointing into it                                  |

**Against the two added rules**, which did not exist when the baseline ran:

- The Rust, SQLite WAL and idempotency cards compare no alternatives; the `technology` and `concept` formats have
  no field for them.
- The `report` format has one free note per existing product, with no place for a pro and a con.
- The comparison cards do name alternatives, but nothing in the format asks for a check that they are current.
- The idea reports use FSRS and OCR without spelling them out.

**Where the baseline was better.** On both ideas it found closer competitors than the first draft of the
reference, which was then corrected. Its level-2 cards on Rust, Goodhart's law and mixture of experts explain more
than the references do. The improvement should keep this research and bring the explanation forward.

### Running it again

Set up an engine as the [eval README](../README.md#engines-and-keys) says, then from the repository root:

```sh
# All twelve notes, level 1: 24 calls
bun run eval -- --engine agent-command --notes packages/app/evals/references/notes.jsonl \
  --suggest-timeout 60000 --out <folder>
```

For level 2, copy the lines `rust`, `mixture-of-experts`, `goodharts-law` and `postgres-or-sqlite` into a file
outside the repository and add `--deeper` (12 calls). Compare a change only with a baseline from the same
engine, model and effort, so make a new one first if yours differ.

## How the references were made

- No note is private. Eight come from the [public eval set](../notes.jsonl); `rust`, `rag`,
  `postgres-or-sqlite` and `idempotency` were composed for this one. `mixture-of-experts` expects `comparison` here,
  because that is the format the built-in AI category gives it.
- Each reference was written from pages opened on 2026-12-24, and its links pass the eval's own link check. Of
  the research papers, only the abstract was read, except for ReceiptBench and Manheim and Garrabrant.
- The Rust sample was compiled, and the SQLite and idempotency examples were run.
- Competitors were read about, not installed. Prices, licences, versions and limits age, so check them again before
  relying on them.
- The alternatives were checked on 2026-12-24 through release pages, repositories and official documentation. That one
  is better or worse than another is often _judgement_, and marked so.
