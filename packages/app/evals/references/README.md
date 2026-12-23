# Reference research cards

**Status: waiting for the owner.** Nothing here is approved, and the prompts, schemas and pipeline are
unchanged. The approved cards become the target for the research improvements in
[RES-6 (#203)](https://github.com/MrStnr21/stockpot/issues/203), which should not start before that.

| File                         | What it holds                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------- |
| [`cards.md`](cards.md)       | Ten candidate reference cards, two per format, each with sources and must-holds |
| [`baseline.md`](baseline.md) | What stockpot answered to the same notes                                        |
| [`notes.jsonl`](notes.jsonl) | The twelve notes: ten with a reference and two vocabulary controls              |

## Approval checklist

To compare, read [Rust](cards.md#rust) next to [what stockpot writes](baseline.md#rust). Then answer these
five; the first option in each is the recommended one.

1. **Length of the first card.** Today it is 133–255 words.
   - **A.** As drafted: 360–428 words, about two minutes (the idea reports: 657 and 665, down from 913 and 1,075).
   - **B.** Half of that: keep the mechanism, one example and the costs; leave the rest to a deeper card.
2. **The cards.** For each: _yes_, _no_, or _what to change_.
   - [ ] [Rust](cards.md#rust)
   - [ ] [SQLite WAL](cards.md#sqlite-wal)
   - [ ] [Mixture of experts](cards.md#mixture-of-experts)
   - [ ] [RAG](cards.md#rag)
   - [ ] [PostgreSQL or SQLite](cards.md#postgresql-or-sqlite)
   - [ ] [Local LLM runners](cards.md#local-llm-runners)
   - [ ] [Goodhart's law](cards.md#goodharts-law)
   - [ ] [Idempotency](cards.md#idempotency)
   - [ ] [English flashcards app](cards.md#english-flashcards-app)
   - [ ] [Grocery price tracker](cards.md#grocery-price-tracker)
3. **AI notes.** Every AI note gets the comparison format today.
   - **A.** Explain a term first, as in the two AI cards, and compare only when the note names a field or a choice.
   - **B.** Keep the comparison for all of them.
4. **Rubric.** Accept the [rubric and its pass rule](#rubric), or say what to change.
5. **Which engine and model wrote the cards you found weak?** The baseline ran on a strong model. If yours
   were written by a smaller one, part of the problem is the model, and prompts alone will not fix it.

A reply such as "1A, 2 all yes except RAG: shorter, 3A, 4 yes, 5 Gemini Flash" is enough.

## Rubric

For each card, a person scores the seven rows 0, 1 or 2 against its reference. This adds to the
[eval rubric](../rubric.md), which still applies, with one open point: its `oneSentence` check covers the
`summary` field, and most references open with two or three sentences. If RES-6 adopts that, it changes the check in
the same pull request.

| Criterion         | 0                                     | 1                                         | 2                                                                 |
| ----------------- | ------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------- |
| **Accuracy**      | A main claim is wrong                 | A detail is wrong or overstated           | Every checked claim holds, and judgement reads as judgement       |
| **Depth**         | Says what it is, not how it works     | Names the mechanism without explaining it | The reader could explain the mechanism to a colleague             |
| **Applicability** | No help in deciding whether to use it | General advice                            | Says when to use it and when not, for the context in the note     |
| **Trade-offs**    | None, or only benefits                | Costs named in passing                    | At least two concrete costs, with when each one bites             |
| **Example**       | None                                  | Generic or only an analogy                | One worked example, with real code, numbers or events             |
| **Sources**       | None, dead or unrelated               | Secondary, or not tied to claims          | Primary where they exist, and the key claims can be traced to one |
| **No repetition** | The same point several times          | Some padding                              | Every sentence adds something                                     |

**Proposed pass rule.** Accuracy is 2, no row is 0, the total is at least 11 of 14, and at most one of the
card's must-holds is missing. A must-hold counts by meaning, not wording. A format passes when all its
notes pass. The numbers are starting points, not measurements.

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

- **Quality is not scored.** The rubric is not approved, and the scores are the owner's to give. The gaps below are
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
| PostgreSQL or SQLite       | A worked situation. What would change the answer gets one clause. It adds MariaDB, which the note did not ask about                                                                                                                                              | `comparison` sets one subject against alternatives; a two-way choice has no subject                                                     |
| Local LLM runners          | A comparison of the runners: the table sets them, as a group, against cloud chatbots, hosted APIs and vLLM. LM Studio, Ollama and llama.cpp get one sentence between them. It quotes 16 GB of RAM but no way to size a model                                     | The same: a field of products has no single subject                                                                                     |
| Goodhart's law             | A real case and what to do about it. Its two sources are an encyclopedia and a marketing site                                                                                                                                                                    | `concept` level 1 asks for "one concrete example", not a real case; it has no field for what to do and does not ask for primary sources |
| Idempotency                | The server's side: saving the key together with the effect, a reused key, overlapping retries. Otherwise the closest to its reference                                                                                                                            | No field for how it works, which waits for level 2                                                                                      |
| Flashcards, grocery prices | A recommended approach, which waits for level 2, and a link from each claim to its source. About 1.4 and 1.6 times as long as the references                                                                                                                     | `report` level 1 has no recommendation; sources are one list of up to 10 with nothing pointing into it                                  |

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
- Competitors were read about, not installed. Prices, licences and limits age, so check them again before
  relying on them.
