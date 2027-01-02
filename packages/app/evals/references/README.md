# Reference research cards

**Status: approved as the target on 2026-12-24, with two additions.**
[RES-6 (#203)](https://github.com/MrStnr21/stockpot/issues/203) changed the prompts, schemas and pipeline to reach
it; [its result](#the-result-of-res-6) is below. The baseline and its gaps describe stockpot before that change.

| File                           | What it holds                                                         |
| ------------------------------ | --------------------------------------------------------------------- |
| [`cards.md`](cards.md)         | Ten reference cards, two per format, each with sources and must-holds |
| [`baseline.md`](baseline.md)   | What stockpot answered to the same notes                              |
| [`generated.md`](generated.md) | What it answers after RES-6, on the same engine, model and effort     |
| [`notes.jsonl`](notes.jsonl)   | The twelve notes: ten with a reference and two vocabulary controls    |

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
flashcards report no longer names a gap to build for: Readlang already keeps the learner's own sentence, so the report now
says that it found no clear gap. The cards are now 390–513 words, and the two idea
reports 720 and 658.

**Part of the problem was the model.** The baseline ran on a strong model. On the Codex setup of
[the agent command eval](../../../../docs/engines.md#the-agent-command-eval) the old first cards were thinner still, at 85–127
words; see [the second engine](#a-second-engine).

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
[eval rubric](../rubric.md), which still applies. Most references open with two or three sentences, so RES-6 replaced
its one-sentence check of the `summary` with one that allows three.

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

## The result of RES-6

Three full runs of the twelve notes on 2026-12-24 (UTC), level 1, with prompt version 4, English cards and the same
command, model, effort and tools as the baseline. Calls ran one at a time. What the judge found in runs 1 and 2 led to a few more
sentences in the instructions each time; run 3 is the only one on the final wording and the one in [`generated.md`](generated.md).

| Measure                                                                        | Before         | Run 1           | Run 2            | Run 3, final wording |
| ------------------------------------------------------------------------------ | -------------- | --------------- | ---------------- | -------------------- |
| Cards that pass the rubric, of ten                                             | 0              | 8               | 8                | 8                    |
| Rubric total, mean of 18                                                       | 10.0           | 17.2            | 16.9             | 17.1                 |
| Cards with a wrong detail                                                      | 2              | 2               | 2                | 2                    |
| `technology`, `comparison`, `concept`                                          | 15.1–27.7 s    | 43.7–75.5 s     | 47.2–63.2 s      | 50.8–82.0 s          |
| The same, p50                                                                  | 18.3 s         | 52.9 s          | 53.7 s           | 59.7 s               |
| All cards, p50 (budget: under 60 s)                                            | 16.3 s         | 52.2 s          | 53.5 s           | 54.3 s               |
| `report` (budget: 15 min)                                                      | 69.8 s, 95.9 s | 93.4 s, 101.8 s | 102.6 s, 133.6 s | 106.1 s, 114.7 s     |
| `vocabulary` (control)                                                         | 6.4 s, 7.9 s   | 6.3 s, 7.0 s    | 6.4 s, 6.8 s     | 6.3 s, 6.6 s         |
| Words, cards                                                                   | 143–255        | 571–722         | 602–716          | 585–768              |
| Words, reports                                                                 | 913, 1,075     | 1,068, 1,122    | 1,100, 1,101     | 1,072, 1,149         |
| Alternatives whose page the engine opened, by the log of the measuring wrapper | not recorded   | 30 of 30        | 30 of 30         | 29 of 29             |
| Engine calls per card                                                          | 1              | 1               | 1                | 1                    |

**Run 3 does not meet every bar.** Nothing below was rescored or run again to look better, and the owner decides whether it is enough:

| Bar                          | Asked         | Run 3                                                                                     |
| ---------------------------- | ------------- | ----------------------------------------------------------------------------------------- |
| Rubric pass rule             | every card    | 8 of 10; `sqlite-wal` and `mixture-of-experts` fail                                       |
| `links` pass rate            | ≥ 90%         | 80%: `flashcards-app` and `rag` each cite one page that did not answer                    |
| Card pass rate, `comparison` | ≥ 80%         | 75%, because of `rag`                                                                     |
| Card pass rate, `report`     | ≥ 80%         | 50%, because of `flashcards-app`                                                          |
| Length of a card             | 400–550 words | 585–768; every card is over                                                               |
| Length of a report           | 650–900 words | 1,072 and 1,149                                                                           |
| Card latency, p50            | under 60 s    | 54.3 s with the two word cards, 59.7 s without; 4 of 8 took over 60 s, the slowest 82.0 s |

One card written through the app took 111 s from the button to the page, while other work ran on the machine. The price of a complete first
card is more than three times the wait. In exchange the reader no longer has to ask for a level 2, which took another 20.6–34.0 s in the baseline. The
number of engine calls and the effort did not change.

**The two links.** The Google help page answered `HEAD` with 404 and `GET` with 200. The link check now confirms a 404 with `GET`, as it already
did for four other statuses, so it keeps such a page. The Uber page answers 406 to both and still counts as dead. The app drops
a dead source when it saves a card, and the claim it backed stays in the text without it.

**How it was scored.** Three judges, each a fresh agent without the earlier scores, used the rubric above and opened cited pages to
check figures and quotations. The first got each before card and its after card in random order, without being told which was which; the
length still gives them away. The other two scored one run each. The owner has not scored any.

**What the judge of run 3 gave:**

| Note                    | Accuracy | Alternatives | Sources | Plain terms | No repetition | Other four rows | Total | Result |
| ----------------------- | -------- | ------------ | ------- | ----------- | ------------- | --------------- | ----- | ------ |
| `rust`                  | 2        | 2            | 2       | 2           | 2             | 8               | 18    | pass   |
| `sqlite-wal`            | 1        | 1            | 2       | 2           | 2             | 8               | 16    | fail   |
| `mixture-of-experts`    | 1        | 1            | 2       | 2           | 1             | 8               | 15    | fail   |
| `rag`                   | 2        | 2            | 2       | 2           | 2             | 8               | 18    | pass   |
| `postgres-or-sqlite`    | 2        | 2            | 2       | 2           | 2             | 8               | 18    | pass   |
| `local-llm-runners`     | 2        | 2            | 2       | 2           | 2             | 8               | 18    | pass   |
| `goodharts-law`         | 2        | 2            | 1       | 2           | 2             | 8               | 17    | pass   |
| `idempotency`           | 2        | 2            | 2       | 2           | 2             | 8               | 18    | pass   |
| `flashcards-app`        | 2        | 2            | 2       | 1           | 1             | 8               | 16    | pass   |
| `grocery-price-tracker` | 2        | 2            | 2       | 2           | 1             | 8               | 17    | pass   |

- `sqlite-wal` calls the rollback journal faster for transactions above 100 MB. That is an outdated claim: its source has the sentence struck
  out, which the text a model reads does not show. It is also the advantage given for that alternative.
- `mixture-of-experts` gives the wrong size for one model: 35 billion parameters without its extra embeddings, about 57 billion with them, so
  its memory estimate is too low. Its model router is not a real alternative to the architecture.
- `flashcards-app` never spells out FSRS.

In runs 1 and 2 two cards failed on accuracy as well: a figure from 2015 given as current, a partial price list, a feature that a product
was wrongly said to lack, and a figure for another quantity. More instructions moved the errors but did not lower their number.
Checking each claim against its page would need another engine call.

**Must-holds.** The idempotency card explains that the key has to be claimed in one step, but in no run says that the key and the
effect are saved together. No card misses more than one.

**Vocabulary.** Its instructions and schema are unchanged, which a spec pins, and both controls pass every automatic check. The
blind judge found `bite-the-bullet` equal and preferred the old `though`; as the prompt is the same, that is
variation between runs.

### Idea reports, prompt version 5

On 2026-12-31 the first idea report got a length for each field and a rule to spell out the names of algorithms and
licences. No other format's instructions or schema changed. Three idea notes, the two here and `digest-app` from the
[public set](../notes.jsonl), ran twice on each side with the same command, model and effort. One judge scored all
twelve reports without knowing which side they came from; the owner scored none.

| Measure, six reports each             | Version 4    | Version 5    |
| ------------------------------------- | ------------ | ------------ |
| Plain terms at 2                      | 2            | 4            |
| Accuracy at 2, and the pass rule met  | 3            | 4            |
| Rubric total, mean of 18              | 16.8         | 17.3         |
| Automatic checks                      | all pass     | all pass     |
| Words                                 | 1,052–1,169  | 928–1,044    |
| Time from the start of the job to end | 92.6–130.5 s | 96.5–113.2 s |

The sample is small, so the gain in accuracy may be chance. Reports are still over 900 words, and two of six still had
a wrong detail. `digest-app` has no reference, so it was scored without must-holds.

### First cards, prompt version 6

On 2027-01-02 the first `technology`, `comparison` and `concept` cards got one more paragraph: a short form that is a
name, such as that of a service or an algorithm, has to be spelled out or replaced by plain words as well. Cards
already spelled out terms such as WAL and RAG, but left DORA, SQS and GiB as they were, mostly in list items
and the names of options. No schema and no other format changed.

Twelve public notes ran twice on each side, old and new wording in turn, with the same command, model, effort and tools:
the eight here that are not ideas or words, and `kafka`, `webtransport`, `rolldown` and `chestertons-fence` from the
[public set](../notes.jsonl), which were not used to write the wording. Two judges, fresh agents for each run, scored the
unlabelled pairs; the owner scored none. The four extra notes have no reference, so they were scored without must-holds.

| Measure, 24 cards each                        | Version 5 | Version 6 |
| --------------------------------------------- | --------- | --------- |
| Plain terms at 2                              | 12        | 19        |
| Short forms that should have been spelled out | 24        | 4         |
| Plain terms on the four extra notes, of 16    | 10        | 13        |
| Accuracy at 2, and the pass rule met          | 18        | 21        |
| Alternatives at 2, every page opened          | 24        | 24        |
| No repetition, total of 48                    | 38        | 37        |
| Cards with a failed automatic check           | 0         | 1         |
| Mean words                                    | 658       | 657       |
| Engine time, p50 (budget: under 60 s)         | 57.8 s    | 61.9 s    |
| Cards over 60 s                               | 10        | 16        |

**It misses the latency budget.** A card took 5.3 s longer on average and was the slower one in 16 of 24 pairs, with more
output and often one more round of fetching. Twelve notes are few: resampled by note, the 95% interval runs from about
−0.2 to 11 s. The first run missed the limit set beforehand, and the second was added to rule out chance. Together they
missed it too, and the one failed link check broke a second condition, so the rule rejected the wording. The owner then
accepted this cost for this gain on 2027-01-02. The budget itself is unchanged.

**A shorter wording was dropped.** Run once on the twelve notes, it had a p50 of 53.9 s, but
left seven short forms unexplained by its author's count, over the limit of four set beforehand. No judge scored it.

**What is still missed.** Three of the 24 cards have a wrong or overstated detail (18 to 21 may be chance), and four short
forms were left: SQS, TRL, UDP and TCP. The judges called two additions clutter, such as "QUIC (a name, not an abbreviation)".
Cards are still longer than 550 words. The failed check is a page at Uber that answered 406. Idea reports, `brief`, Russian
cards and other engines were not measured, and the vocabulary controls were not run again, because their prompt did not change.

### A second engine

The first version of the new prompts was measured on the Codex setup from
[docs/engines.md](../../../../docs/engines.md#the-agent-command-eval), the twelve notes before and after at the same model and effort
(medium for cards, high for reports).

| Measure                               | Before                   | After                   |
| ------------------------------------- | ------------------------ | ----------------------- |
| `technology`, `comparison`, `concept` | 8.4–24.3 s, p50 12.9 s   | 38.1–51.9 s, p50 44.4 s |
| `report`                              | 56.6 s, 64.8 s (invalid) | 84.3 s, 84.2 s          |
| `vocabulary`                          | 8.4 s, 9.3 s             | 8.4 s, 8.4 s            |
| Words, cards / reports                | 85–127 / 532             | 458–586 / 850, 851      |
| Failed automatic checks               | `links` 1, `schema` 1    | none                    |
| Input tokens, all 24 calls            | 1.11 M                   | 1.73 M                  |
| Web calls, all 24 calls               | 44                       | 113                     |

These cards were not scored by a judge. Reading them showed that the idempotency card claimed to have no alternatives, which the
final wording corrects. **The final wording was not measured on this engine**: its usage limit ran out first. The invalid report
had a page title over 200 characters; the limit is now 300 and the model is told to shorten it.

### What the app cannot see

The agent command does not tell stockpot which pages it opened. The counts above come from a wrapper made for the measurement.
In the app a link next to an alternative is the agent's word, and the card says so. A page that answers the link check exists; that does not show that anyone read it.

### What was not measured

- **Gemini and an OpenAI-compatible engine.** Specs cover how each gets the new format; no real call was made.
- **Changes after run 3.** The description of a report's `noExisting` field no longer asks an engine that cannot search what it searched for.
  The field was empty in every measured report. No other text that an agent receives changed.
- **Russian cards, `brief`, level 2 after a new first card, and private notes.**
- **Variation.** Three runs on one engine, each with a slightly different wording, are too few for rates.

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
