# Reference cards

Ten target answers to the notes in [`notes.jsonl`](notes.jsonl), two per format. The owner approved them as
the target on 2026-12-24, with two additions that are now worked in: current alternatives and expanded
abbreviations ([what was decided](README.md#what-the-owner-decided)). They were written outside
stockpot from pages opened on 2026-12-24, before the baseline answers were read. The two idea reports
were then revised once: the baseline had found closer competitors, which were checked on their own pages
and added.

Every card ends with **Must hold**: the points a generated card has to get across to match the
reference. The wording, order and headings are free. Text marked _Judgement_ is a recommendation, not
a sourced fact. Alternatives were checked on 2026-12-24 for a recent release or a maintained page; a generated
card has to check again on the day it is written. The Rust sample was compiled to get its error, and the SQLite and idempotency examples were run.

- Technology: [Rust](#rust), [SQLite WAL](#sqlite-wal)
- AI: [Mixture of experts](#mixture-of-experts), [RAG](#rag)
- Comparison: [PostgreSQL or SQLite](#postgresql-or-sqlite), [Local LLM runners](#local-llm-runners)
- Concept: [Goodhart's law](#goodharts-law), [Idempotency](#idempotency)
- Idea: [English flashcards app](#english-flashcards-app), [Grocery price tracker](#grocery-price-tracker)

## Rust

> Note: "Rust". Seen: "why teams pick it for new services".

**In short.** Rust is a compiled systems language that gives C and C++ class control over memory without
a garbage collector, and rejects most memory and data-race bugs at compile time. Teams pick it when
they need predictable latency or a small footprint and cannot afford memory bugs.

**What sets it apart.** Most languages buy memory safety with a garbage collector or leave it to the
programmer. Rust moves the work into the compiler.

**How it works.** Every value has one owner and is freed when the owner goes out of scope [1]. Code may
borrow a value either through one mutable reference or through any number of read-only ones, never both
at once [2]. A reference may also never
outlive its value. Together these rules remove use-after-free and data races: no code can reach a freed
value, and two threads cannot change the same value unprotected.

**Example.** This does not compile, because the thread now owns the list:

```rust
use std::thread;

fn main() {
    let list = vec![1, 2, 3];
    let worker = thread::spawn(move || println!("{list:?}"));
    println!("{}", list.len()); // error[E0382]: borrow of moved value: `list`
    worker.join().unwrap();
}
```

Most languages let two threads touch the same list and leave the rest to you. Here you must decide
first: share it with `Arc`, copy it, or wait for the thread.

**Where it paid off**

- Discord moved a hot cache service from Go. In that 2020 version, Go's collector scanned the large cache at least every two
  minutes and caused latency spikes; the Rust version had none, and after tuning beat Go on latency, CPU
  and memory [3].
- Android reports about 0.2 memory-safety vulnerabilities per million lines of Rust, against roughly
  1,000 for its C and C++, and about four times fewer rollbacks for medium and large changes [4]. This is
  one company's own data.

**What it costs**

- Slow compilation tops the productivity complaints in the project's own survey; debugging support and
  async code come up as well [5].
- Ownership has to be learned, and designs with shared mutable graphs need rethinking.
- The guarantee has edges: a mistake in an `unsafe` block can break it [7], and leaking memory is still
  possible [6].
  Logic bugs are untouched.

**Current alternatives**

| Instead of Rust | Better at                                                                         | Worse at                                                              |
| --------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Go 1.27         | Quick to learn and to build; its collector works mostly alongside the program [8] | Data races are found by a test tool, and only on code that runs [9]   |
| Java 25         | Huge library choice; the Z Garbage Collector pauses for under a millisecond [10]  | Needs memory and CPU to spare for that collector [10]                 |
| C++23           | Decades of existing code and libraries                                            | Memory safety rests on guidelines and tools, not on the language [11] |

Rows without a source are _judgement_.

**When to choose it.** _Judgement:_ a proxy, a database engine, a command-line tool, an embedded target,
or a service where collector pauses are a measured problem. For an ordinary web backend that mostly
waits for a database, Go or Java usually ships sooner.

**Sources**

1. [What is ownership?](https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html), The Rust Book
2. [References and borrowing](https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html), The Rust Book
3. [Why Discord is switching from Go to Rust](https://discord.com/blog/why-discord-is-switching-from-go-to-rust), 2020
4. [Rust in Android: move fast and fix things](https://blog.google/security/rust-in-android-move-fast-fix-things/), Google, 2025
5. [2024 State of Rust survey](https://blog.rust-lang.org/2025/02/13/2024-State-Of-Rust-Survey-results/), Rust project
6. [Reference cycles can leak memory](https://doc.rust-lang.org/book/ch15-06-reference-cycles.html), The Rust Book
7. [Unsafe Rust](https://doc.rust-lang.org/book/ch20-01-unsafe-rust.html), The Rust Book
8. [A guide to the Go garbage collector](https://go.dev/doc/gc-guide) and [release history](https://go.dev/doc/devel/release), Go
9. [Data race detector](https://go.dev/doc/articles/race_detector), Go
10. [JEP 439: Generational ZGC](https://openjdk.org/jeps/439), OpenJDK, and the [Java support roadmap](https://www.oracle.com/java/technologies/java-se-support-roadmap.html)
11. [C++ Core Guidelines](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines) and [the current standard](https://isocpp.org/std/the-standard)

**Must hold:** safety without a garbage collector · ownership and borrowing explained, not just named ·
a concrete example · a reason teams give, with evidence · at least two real costs · two to four current alternatives, each with a plus and a minus · when not to pick it.

## SQLite WAL

> Note: "SQLite WAL". Seen: "why a server sets journal_mode to WAL". Link: sqlite.org/wal.html.

**In short.** WAL stands for write-ahead log: a SQLite mode in which a commit is appended to a separate `-wal`
file instead of changing the database file in place. A server turns it on so that a write no longer
blocks page loads, and page loads no longer block a write.

**What changes.** In the default rollback-journal mode, a writer needs the file to itself to commit. In
WAL mode each reader remembers where the log ended when it started and keeps seeing that snapshot, while
the writer appends past it. Appending also needs far fewer
forced disk writes (`fsync`) [1].

**How it works**

1. A commit appends the changed pages to `app.db-wal`.
2. A reader looks for a page in the log first, through a shared-memory index (`app.db-shm`), then in
   the database file.
3. A _checkpoint_ copies the pages back into the database file, by default once the log reaches about
   1,000 pages [1].

**Example.** Two connections with no busy timeout; B has an open read transaction on a table with one row
while A inserts another:

| Mode     | A's insert           | B, still in its transaction | B, afterwards |
| -------- | -------------------- | --------------------------- | ------------- |
| `DELETE` | `database is locked` | 1 row                       | 1 row         |
| `WAL`    | succeeds             | 1 row                       | 2 rows        |

`PRAGMA journal_mode=WAL` is stored in the file, so it is set once. A busy timeout and `synchronous`
are set on each connection.

**Trade-offs**

- **Still one writer at a time.** A second writer waits or gets `SQLITE_BUSY`. WAL helps readers next to
  a writer, not many writers.
- **One machine only.** The index is shared memory, so WAL does not work on a network filesystem [1].
- **Copy the log too.** The `-wal` file is part of the database; copying only `app.db` can lose committed
  transactions or corrupt the copy [1]. Use the backup API [2].
- **Long reads grow the log**, because a checkpoint cannot reset the log past an active reader.
- **`synchronous=NORMAL` is a choice.** It is safe from corruption, but the last commits may roll back
  after a power loss [3].
- **Check the version.** A rare corruption bug in WAL mode, with two connections writing or
  checkpointing at the same instant, was fixed in 3.51.3 and backported to 3.50.7 and 3.44.6 [1].

**Current alternatives**

| Instead of WAL                     | Better at                                                                                           | Worse at                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Rollback journal, SQLite's default | No extra files beside the database at rest; perhaps 1–2% faster when almost all work is reading [1] | A commit and the readers block each other                          |
| Turso, a SQLite-compatible engine  | Several writers at once with `BEGIN CONCURRENT` [4]                                                 | Young; tracks SQLite 3.50.4 rather than the newest release [4]     |
| PostgreSQL                         | Many writers, and clients on other machines                                                         | A server to run; see [PostgreSQL or SQLite](#postgresql-or-sqlite) |

**When to use it.** _Judgement:_ by default for a web server on a local disk. Never for a database on a
network share.

**Sources**

1. [Write-ahead logging](https://sqlite.org/wal.html), SQLite
2. [Online backup API](https://sqlite.org/backup.html), SQLite
3. [`PRAGMA synchronous`](https://sqlite.org/pragma.html#pragma_synchronous), SQLite
4. [Turso README](https://github.com/tursodatabase/turso)

**Must hold:** readers and the writer stop blocking each other · one writer remains · log, then
checkpoint · same host only · the `-wal` file matters for backups · spells out WAL ·
the default mode and one real step up as alternatives · answers "why a server sets it".

## Mixture of experts

> Note: "mixture of experts", filed under AI. No context.

**In short.** A mixture of experts (MoE) is a neural-network layer that holds many parallel sub-networks
and sends each token through only a few of them. A model can then hold far more parameters than it
computes with per token.

**What sets it apart.** In a dense model every parameter works on every token, so size and computation
grow together. MoE separates them:

| Model           | Kind  | Parameters held | Used per token | Memory at 4 bits [1] |
| --------------- | ----- | --------------- | -------------- | -------------------- |
| Gemma 4 26B A4B | MoE   | 25.2 B          | 3.8 B (15%)    | 14.4 GB              |
| Gemma 4 31B     | Dense | 30.7 B          | 30.7 B         | 17.5 GB              |

Both are current models from one family [1][2]; the share is computed. "A4B" in a name means about 4 B
_active_ parameters.

**How it works.** In a transformer, the feed-forward block is replaced with several experts and a small
_router_. The router scores the experts for each token, the best few run, and their outputs are
combined. In Gemma 4 26B A4B, 8 of 128 experts run for a token, plus one shared expert [2]. The
router is trained with the rest of the network, and training has to push it to spread the load, or a few experts receive almost everything [3].

**A common misreading.** Experts are not a "maths expert" and a "law expert". Researchers who looked
found specialization in kinds of tokens, such as punctuation or proper nouns, mostly in encoders and less in
decoders, and no expert per language [3]. Nor is MoE several chatbots voting: it is one model.

**Example.** Your laptop has 16 GB of memory. The name "26B A4B" suggests a small model, and it does run
almost as fast as a 4 B one [2]. But all 25.2 B parameters have to be loaded: 14.4 GB at 4 bits, before the
context and the system. It does not fit comfortably. The dense Gemma 4 12B needs 6.7 GB [1] and does.

**Trade-offs**

- **For:** more capacity for the same training or inference computation. Switch Transformer reported up to
  7 times faster pre-training than a dense T5 with the same resources [4].
- **Against:** all experts have to be in memory; routing between machines costs communication; training
  can be unstable and fine-tuning harder [3][4].

**Current alternatives**

| Instead of MoE                           | Better at                                                                                         | Worse at                                     |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Dense model of similar size, Gemma 4 31B | Simpler to fine-tune and to serve [3]                                                             | Slower: every parameter runs for every token |
| Smaller dense model, Gemma 4 12B         | Fits in about half the memory [1]; usually the better choice with few users and little memory [3] | Less capacity for knowledge and hard tasks   |

**When it matters to you.** _Judgement:_ when you read a model card or size hardware. Use the active
parameters to guess speed and the total to guess memory.

**Sources**

1. [Gemma 4 overview, with memory needs](https://gemma.ai/models/gemma-4/), Google, 2026
2. [Gemma 4 model card](https://gemma.ai/models/gemma-4/model-card/), Google, 2026
3. [Mixture of Experts explained](https://huggingface.co/blog/moe), Hugging Face
4. [Switch Transformers](https://arxiv.org/abs/2101.03961), 2021; the layer itself comes from
   [Shazeer et al.](https://arxiv.org/abs/1701.06538), 2017

**Must hold:** only a few experts run per token · router · total against active parameters, with a
current model · memory is not saved · dense models as the alternative · experts are not topic specialists · explains the idea before comparing it.

## RAG

> Note: "RAG", filed under AI. Seen: "for answering questions over our own documents".

**In short.** Retrieval-augmented generation (RAG) finds passages relevant to a question and puts them in
the model's prompt, so that it answers from your documents instead of from memory. The term comes from a
2020 paper that paired a text generator with a searchable index of Wikipedia [1].

**How it works**

1. **Prepare:** split documents into passages and index them, usually as embeddings (vectors that place
   similar meanings close together), often with a keyword index beside them.
2. **Retrieve:** find the best passages for the question; optionally re-rank them.
3. **Generate:** ask the model to answer from those passages and cite them.

**Example.** "How many days do I have to return a laptop?" Retrieval brings back the electronics section
of `returns.md`, which says 14 days. The model answers "14 days" and links the section. When the policy
changes you re-index one file; nothing is retrained. If retrieval brings back only the general "30 days"
passage, the answer is confident, cited and wrong. Most of the work is in step 2.

**Current alternatives**

| Instead of RAG           | Better at                                                    | Worse at                                                               |
| ------------------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Everything in the prompt | Nothing to build; current models accept very long inputs [6] | You pay for it on each question; facts in the middle can be missed [2] |
| Fine-tuning              | Teaching a domain, a style or a skill [7]                    | Changing facts need new training; no source to show                    |
| Plain document search    | Cheap, and nothing is made up                                | People have to read the document themselves                            |

Rows without a source are _judgement_. _Agentic retrieval_ is not a fourth option but a newer form of RAG: a
model splits a hard question into several searches [8]. It costs more model calls.

**Trade-offs and traps**

- **Passage size:** too small loses the context, too large buries the answer.
- **Embeddings miss exact strings.** Keyword search looks for literal matches, embeddings for meaning [3];
  product codes and error numbers need the first, so many systems combine both.
- **Permissions:** filter by what this user may read before the text reaches the model [4].
- **Injected instructions:** a retrieved document can tell the model what to do. The OWASP security project calls this
  _indirect prompt injection_ and says RAG does not fully prevent injection [5].

**Where to start.** _Judgement:_ collect 30 real questions with the passage that answers each. Measure how
often that passage is among the top five results before you tune prompts or buy a vector database.

**Sources**

1. [Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks](https://arxiv.org/abs/2005.11401), 2020
2. [Lost in the Middle](https://arxiv.org/abs/2307.03172), 2023
3. [Retrieve and re-rank](https://www.sbert.net/examples/sentence_transformer/applications/retrieve_rerank/README.html), Sentence Transformers
4. [Secure multitenant RAG](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/secure-multitenant-rag), Microsoft
5. [LLM01: prompt injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/), OWASP
6. [Long context](https://ai.google.dev/gemini-api/docs/long-context), Google
7. [When to fine-tune](https://learn.microsoft.com/en-us/azure/ai-foundry/concepts/fine-tuning-overview), Microsoft
8. [Agentic retrieval](https://learn.microsoft.com/en-us/azure/search/agentic-retrieval-overview), Microsoft

**Must hold:** retrieve, then generate · why not only the model's memory · against long context and
fine-tuning · retrieval is the usual point of failure · permissions or injection · a worked question.

## PostgreSQL or SQLite

> Note: "PostgreSQL or SQLite". Seen: "for a small self-hosted web app".

**In short.** For a small self-hosted app on one machine, start with SQLite. Choose PostgreSQL when
several machines or many simultaneous writers need the same database, or when you need one of its
features. _This is a judgement; the facts behind it are below._

**The real difference.** SQLite is a library: your process reads and writes one file. PostgreSQL is a
server: clients connect to it, and it starts a process for each connection [1]. Most other differences
follow from that.

| Question                | SQLite                                                          | PostgreSQL                                                               |
| ----------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| What do you run?        | Nothing extra                                                   | A server to configure, secure, watch and upgrade                         |
| Simultaneous writes     | One writer at a time per file; others queue, usually for ms [2] | Many; readers and writers do not block each other [3]                    |
| App on several machines | No: keep the file on a local disk                               | Yes                                                                      |
| Backup                  | Backup API or `VACUUM INTO`; not a bare copy of a live file [4] | `pg_dump` takes a consistent snapshot while running [5]                  |
| Upgrades                | Update the library                                              | Minor: replace the binaries. Major: dump and restore or `pg_upgrade` [6] |
| Beyond plain SQL        | JSON and full-text search                                       | Roles, replication, extensions such as PostGIS [7]                       |

**How far SQLite goes.** Its authors call it fine for any site under 100,000 hits a day, and call that
figure conservative [2]. For a household or team tool, the limit you meet first is usually a second
machine, not traffic.

**Example.** A recipe app for a family: one container, a few writes a minute. With SQLite the whole
installation is one container and one file to back up. With PostgreSQL it is two containers, a password,
a health check and a data migration (`pg_upgrade` or dump and restore) every major version, for concurrency nobody uses. Now let 40
warehouse scanners write all day through three app servers, and PostgreSQL is the only one of the two
that fits.

**Other current options**, only when they fit better than both:

- **Turso:** compatible with SQLite and still in-process, but lets several writers work at once [8]. Younger,
  with a smaller track record.
- **MariaDB:** a server like PostgreSQL. Take it when the app you host expects MySQL or MariaDB [9]; for your own
  small app it adds the same upkeep.

**What would change the answer**

- Two or more app servers, or a job on another host that needs the data: PostgreSQL.
- Long write transactions that cannot queue: PostgreSQL.
- You already run PostgreSQL with backups: the extra cost is close to zero, so use it.
- Moving later is possible but not free: SQL dialects and column types differ. Keep queries simple if you
  expect to move.

**Sources**

1. [Architectural fundamentals](https://www.postgresql.org/docs/current/tutorial-arch.html), PostgreSQL
2. [Appropriate uses for SQLite](https://sqlite.org/whentouse.html), SQLite
3. [Introduction to MVCC](https://www.postgresql.org/docs/current/mvcc-intro.html), PostgreSQL
4. [How to corrupt an SQLite database](https://sqlite.org/howtocorrupt.html), SQLite
5. [SQL dump](https://www.postgresql.org/docs/current/backup-dump.html), PostgreSQL
6. [Upgrading a cluster](https://www.postgresql.org/docs/current/upgrading.html), PostgreSQL
7. [About PostgreSQL](https://www.postgresql.org/about/)
8. [Turso README](https://github.com/tursodatabase/turso)
9. [About MariaDB](https://mariadb.org/about/)

**Must hold:** a recommendation for this situation, first · library against server · one writer against
many · operations cost · what would change the answer · both options treated evenly · at most two other current options, in a line each.

## Local LLM runners

> Note: "local LLM runners". Seen: "want to run a model on my laptop".

**In short.** A runner loads an open-weights large language model (LLM) and answers prompts on your own machine. On a laptop:
take **LM Studio** if you want a window to chat in, **Ollama** if you want a command and a local API for
your own scripts, **llama.cpp** if you want full control. _Judgement;_ facts as of December 2026.

**They overlap more than they compete.** llama.cpp is an engine; Ollama names it as its backend [1], and
LM Studio runs it too, or MLX on Apple silicon [2]. _Judgement:_ with the same model file
and settings, expect similar speed; the difference is the experience around the engine.

| Runner    | What it is                           | Good on a laptop because                                | Watch out                                                                                   |
| --------- | ------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| LM Studio | Desktop app with a model browser     | nothing to configure; works offline once downloaded [3] | closed source, though free at work too [4]; no Intel Macs [5]                               |
| Ollama    | Background service and CLI, MIT      | one command per model; API on port 11434                | short default context: 4k tokens under 24 GiB of video memory [6]; also offers cloud models |
| llama.cpp | Engine, CLI and server in C/C++, MIT | every option is exposed; many ways to install [9]       | you choose the files and the flags                                                          |
| MLX LM    | Python package for Apple silicon     | built for Macs; can also fine-tune [7]                  | made for Apple silicon only                                                                 |

Ollama, llama.cpp and MLX LM had releases between October and December 2026. LM Studio is still offered and
documented, but its changelog now mostly covers a newer app from the same company, Bionic [10]. vLLM is current too, but it is built to
serve many users at once [8], so it suits a shared server rather than a laptop.

**What decides whether it works: memory.** Weights take about _parameters × bits ÷ 8_. An 8-billion
model quantized to 4 bits needs roughly 4 GB, the same model at 16 bits 16 GB, plus room for the context
and the system. LM Studio recommends at least 16 GB of RAM [5].

**Example.** A laptop with 16 GB of memory, and you want to summarize private notes from a script:

1. Install Ollama and run a model of about 8 B parameters at 4 bits.
2. Raise the context length: with the 4k default, a long note does not fit.
3. Check `ollama ps`: `100% GPU` is what you want; a CPU/GPU split means the model does not fit in GPU
   memory and will be slower.
4. Point an existing OpenAI client at `http://localhost:11434/v1`.

**Trade-offs of running locally.** Prompts stay on the machine and there is no price per token. In return
you get a smaller model than the hosted ones, a warm laptop and a shorter battery life. If you try local
models for privacy, turn off the cloud features in Ollama.

**Sources**

1. [Ollama README](https://github.com/ollama/ollama)
2. [LM Studio docs](https://lmstudio.ai/docs/app)
3. [Offline operation](https://lmstudio.ai/docs/app/offline), LM Studio
4. [Free for use at work](https://lmstudio.ai/blog/free-for-work), LM Studio, 2025
5. [System requirements](https://lmstudio.ai/docs/app/system-requirements), LM Studio
6. [Context length](https://docs.ollama.com/context-length) and [FAQ](https://docs.ollama.com/faq), Ollama
7. [MLX LM README](https://github.com/ml-explore/mlx-lm)
8. [vLLM docs](https://docs.vllm.ai/en/latest/)
9. [llama.cpp README](https://github.com/ggml-org/llama.cpp)
10. [Changelog](https://lmstudio.ai/changelog), LM Studio

**Must hold:** compares the runners with each other, not one with the rest · a pick per need · they share
engines · each is current · memory sizing with a number · one runner that does not fit a laptop · steps to a first result.

## Goodhart's law

> Note: "Goodhart's law". No context.

**In short.** "When a measure becomes a target, it ceases to be a good measure." Once people are rewarded
for a number, they find ways to move the number that do not move the thing it stood for.

**Where it comes from.** Charles Goodhart, an adviser to the Bank of England, wrote about monetary policy:
"Any observed statistical regularity will tend to collapse once pressure is placed upon it for control
purposes" [1]. The short version above comes from Marilyn Strathern's 1997 paper on auditing universities
[2][3].

**How it works.** A measure is a _proxy_: tickets closed stand for problems solved. The link holds while
nobody leans on it. Pressure on the proxy pays for every way of raising it, and the cheapest is often
not the real work. The harder the push, the wider the gap. One review separates at least
four mechanisms [1]. Cheating is not required: pick only the top scorers and you also pick the lucky ones.

**Examples**

- **Banking.** Wells Fargo staff opened deposit and credit card accounts that customers had not authorized;
  its regulator fined the bank $35 million in 2016 for these sales practices [4]. Accounts per customer
  had stopped measuring customer interest.
- **Software.** Reward test coverage and you get tests that run the code and assert nothing. The guide from DevOps Research and
  Assessment (DORA) warns that a goal such as "Every application must deploy multiple times per day by year's end" invites teams to game the metric [5].
- **AI.** Models tuned hard against a learned reward score keep gaining on the score while real quality
  falls; researchers have measured the curve [6].

**How to use it.** Before you make a number a goal, ask: _what is the cheapest way to raise this without
doing the work?_ If the answer is easy:

- pair it with a number that would suffer, such as speed with failure rate;
- check a sample by hand;
- keep some measures for learning only, with no reward attached;
- plan to retire the target.

**Where it stops.** It does not say that measuring is useless or that every target fails. A measure close to
the goal and costly to fake, such as money received, holds up better than a distant one. It differs
from the **cobra effect**, where an incentive makes the original problem worse: under Goodhart's law the
measure stops telling you the truth.

**Alternatives.** None: it is an observation about measures, not a method you could swap for another.

**Sources**

1. [Categorizing Variants of Goodhart's Law](https://arxiv.org/abs/1803.04585), Manheim and Garrabrant, 2018
2. [Strathern, "Improving ratings"](https://ideas.repec.org/a/cup/eurrev/v5y1997i03p305-321_00.html), European Review, 1997 (abstract)
3. [The quotation with its page number](https://reagle.org/joseph/pelican/2014/measure-manage-manipulate.html), Joseph Reagle, 2014
4. [Office of the Comptroller of the Currency, news release 2016-106](https://www.occ.gov/news-issuances/news-releases/2016/nr-occ-2016-106.html)
5. [DORA metrics guide](https://dora.dev/guides/dora-metrics/)
6. [Scaling Laws for Reward Model Overoptimization](https://arxiv.org/abs/2210.10760), 2022

**Must hold:** the proxy and why it breaks under pressure · correct attribution of the two wordings · a
real, checkable case · an example from the reader's own work · what to do about it · where it does not apply ·
no invented alternatives.

## Idempotency

> Note: "idempotency". Seen: "a payment API asks for an idempotency key".

**In short.** An operation is idempotent when doing it several times has the same intended effect as doing
it once [1]. A payment API asks for a key so that a request you repeat after a timeout does not charge
the customer twice.

**The problem it solves.** You send "charge €5" and the connection drops. Did the charge happen? You cannot
tell. If you retry, you may charge twice; if you do not, perhaps not at all. When the operation is
idempotent, you retry and stop worrying.

**Some operations have it by nature.** "Set the address to X" and "delete order 7" do; "add €5" and "create
an order" do not. HTTP defines `PUT`, `DELETE` and the safe methods such as `GET` as idempotent, and
`POST` not [1]. The _effect_ is the same, not necessarily the answer: a second `DELETE` may return 404.

**How the key works.** The client makes one random key per _intention_ and sends it with every retry. The
server keeps the key with the result:

```ts
const pay = db.transaction((key: string, amount: number) => {
	const body = JSON.stringify({ amount })
	const seen = db.query('SELECT body, response FROM requests WHERE key = ?').get(key)
	if (seen) return seen.body === body ? seen.response : 422 // same key, other request

	const { lastInsertRowid } = db.run('INSERT INTO payments (amount) VALUES (?)', [amount])
	const response = JSON.stringify({ id: Number(lastInsertRowid), amount })
	db.run('INSERT INTO requests VALUES (?, ?, ?)', [key, body, response])
	return response
})

pay('k1', 500) // {"id":1,"amount":500}
pay('k1', 500) // {"id":1,"amount":500}, and still one row in payments
pay('k1', 900) // 422
```

The payment and the key are saved in **one transaction**. Saved apart, a crash between them brings the
double charge back; Amazon's guidance makes the same point [2].

**Details that bite**

- **When to make the key:** when the user presses Pay, before the first attempt. A new key per retry protects
  nothing.
- **Not a hash of the request:** two equal orders can both be meant [2].
- **How long it lives:** Stripe may remove a key once it is at least 24 hours old, and then treats it as
  new [3].
- **Overlapping retries:** the draft HTTP standard for the `Idempotency-Key` header suggests 409 while the
  first request is still running and 422 for a reused key with another body [4]. It is a draft, so read
  your provider's rules.

**Where else you meet it.** Message queues that deliver at least once, webhooks, scheduled jobs that may
run twice, database migrations, infrastructure tools that apply a desired state.

**What it costs.** Storage for the keys, a rule for expiry, and care with effects outside your database: an
email or another company's API cannot join your transaction, so pass the key on to it if it accepts one.

**Current alternatives to a key**

| Instead of a key                                | Better at                                            | Worse at                                            |
| ----------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------- |
| `PUT` to an address with an id the client chose | Nothing extra to store; idempotent by definition [1] | Fits "create or replace", not "add €5"              |
| `If-Match` with the version you last read [5]   | Also stops you overwriting someone else's change     | Needs a version on every resource; no help creating |
| Ask first, retry if it is not there             | Works with an API that offers neither                | A slow first request can still land after you asked |

**Sources**

1. [RFC 9110, section 9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2), IETF
2. [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/), Amazon
3. [Idempotent requests](https://docs.stripe.com/api/idempotent_requests), Stripe
4. [The Idempotency-Key HTTP header field](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/), IETF draft 09, November 2026
5. [RFC 9110, section 13.1.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1), IETF

**Must hold:** same effect, not same response · the lost-response story · how a key works on the server ·
key and effect saved together · one key per intention · where else it applies ·
other ways to retry safely, with a limit each.

## English flashcards app

> Note, in Russian: "an app for learning English with cards".

**In short.** An app that teaches English vocabulary with flashcards; the note is in Russian, so this report
assumes a Russian speaker. The method is proven and the market is full: even cards made from the sentences you read already exist. _Recommendation:_ use the closest apps for two
weeks, and build only if you can name what they get wrong.

**Why cards work.** Being tested gave much better recall after two days and a week than rereading did [1],
and a review of 317 experiments supports spreading the repetitions out [2]. An app has to do both: ask,
and space the questions.

**What exists**

| Product   | Better at                                                                                                     | Worse at                                                                           |
| --------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| ReWord    | Closest match for a Russian speaker: ready word lists, own words, offline; 13,000 ratings [3]                 | Its word lists come without your own context                                       |
| EveryWord | Builds a card from a typed word or a photo, with audio and example sentences [4]                              | The example sentence is generated; a scan keeps a picture of the context           |
| Readlang  | Click a word on almost any web page; it becomes a flashcard, and words export to Anki with their sentence [5] | Starts from text on a screen, video transcripts included; free plan limits phrases |
| Anki      | Mature spacing with the FSRS scheduler, shared decks, release 26.11 [6]                                       | Making a good card is manual work                                                  |

FSRS is the Free Spaced Repetition Scheduler, an algorithm that predicts when you are about to forget a card.
The last column is _judgement_. Quizlet is missing because its pages could not be opened.

**What is left.** No clear gap turned up. Readlang makes cards from your own sentences on the web and has videos with
synced transcripts; EveryWord scans paper pages. _An untested guess:_ speech with no transcript, such as a conversation
or a live talk. Other apps may cover that too, so search for them before relying on it.

**Example.** The learner hears "She was reluctant to sign the lease" in a conversation and says the sentence into the
phone. The card asks: "She was \_\_\_ to sign the lease (не хотела, сомневалась)". The answer is _reluctant_, with a
note: "reluctant **to do** something, not _reluctant for_". The sentence is one the learner remembers; a generated one
would be new to them.

**Ways to build it**

| Approach                                  | Main trade-off                                                                                            |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **A. Card maker that exports to Anki**    | Smallest: no scheduler, sync or mobile app. But users must already accept Anki.                           |
| **B. Web app, data on the device**        | No server and private; `ts-fsrs` gives the scheduler (MIT) [7]. But sync and backup become the hard part. |
| **C. Web app with accounts and a server** | Works across devices. But hosting, passwords and other people's data from day one.                        |

_Recommendation:_ A, then C if people keep using it. B only if a single device is enough.

**Content you can use.** Wiktionary data comes as JSON from Wiktextract, with meanings, pronunciations and
translations; the text is under CC BY-SA, a licence that asks for credit and the
same terms on what you adapt [8]. Tatoeba offers example sentences under CC BY 2.0, while each
audio file has its own licence [9]. Both ask for credit.

**What could make it fail**

- **People stop reviewing.** This is the main risk, and no scheduler fixes it.
- **Bad cards.** A word without its sentence teaches a translation, not a use.
- **Nothing new.** ReWord, EveryWord and Readlang cover the note as written.
- **iPhone storage.** Safari deletes a site's local data after seven days of use without a visit; an app
  added to the Home Screen has its own counter [10]. Approach B needs an export from day one.
- **Generated examples** can be wrong or unnatural; show where each sentence came from.

**First steps**

1. Use ReWord and Readlang daily for two weeks, and try EveryWord for words from paper. Write down each moment
   they fail you.
2. If the failures point to one gap, test it by hand: save 5 such words a day with their sentence into Anki and
   time each card. If they point to none, stop here.
3. Write a script for that one step and give it to five learners. Continue if at least three still
   review in week three.
4. Only then choose between B and C.

The numbers in these steps are proposed thresholds, not findings.

**Still open.** What Quizlet offers today; whether any app covers untranscribed speech; how many everyday words have
freely licensed audio.

**Sources**

1. [Test-enhanced learning](https://pubmed.ncbi.nlm.nih.gov/16507066/), Roediger and Karpicke, 2006
2. [Distributed practice in verbal recall tasks](https://pubmed.ncbi.nlm.nih.gov/16719566/), Cepeda et al., 2006
3. [ReWord](https://apps.apple.com/ru/app/id1324697387), App Store, in Russian
4. [EveryWord](https://everyword.study/)
5. [Readlang](https://readlang.com/), its [features](https://readlang.com/features) and [Anki export](https://forum.readlang.com/t/exporting-flashcards-to-anki/40)
6. Anki manual: [background](https://docs.ankiweb.net/manual/background), [getting started](https://docs.ankiweb.net/manual/getting-started), [releases](https://github.com/ankitects/anki/releases)
7. [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)
8. [Wiktextract](https://github.com/tatuylonen/wiktextract) and [Wiktionary's licence](https://en.wiktionary.org/wiki/Wiktionary:Copyrights)
9. [Tatoeba downloads](https://tatoeba.org/en/downloads)
10. [Seven-day cap on script-writable storage](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/), WebKit

**Must hold:** says the market is full and names the closest rivals for a Russian speaker · evidence that the method works · real products
with a difference each · a recommended approach · data licences · a cheap test with a stop rule ·
open questions named.

## Grocery price tracker

> Note: "a self-hosted tracker of grocery prices from receipts".

**In short.** You photograph receipts, a server at home reads the lines, and you see what each product cost
over time and per shop. Reading the receipt is the visible problem; knowing that `MLK 1.5% 1L` and `Milk semi-skimmed 1 l` are the same product is the hard one. _Recommendation:_ self-hosted projects for exactly this exist, so run one on
your own receipts first and build only what it gets wrong.

**What exists**

| Project      | Better at                                                                                                        | Worse at                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| My Groceries | Closest match: reads receipts with a vision model on your machine, remembers matched lines, unit prices; MIT [1] | New and little used; slow without a GPU          |
| Shop         | Text recognition on your server, checked against the printed total; price per kg, litre or piece [2]             | Built for Dutch receipts; non-commercial licence |
| Receipt Box  | Purchase history and normalized prices per item; MIT [3]                                                         | You enter or import the lines                    |
| Grocy        | Mature household manager with price tracking and a REST API; MIT [4]                                             | Much broader; you enter the purchases            |

All four changed in December 2026. Two near misses: Receipt Wrangler splits expenses rather than tracking prices [5],
and Open Prices is a public database, not your own history [6].

The last column is _judgement_ from the projects' own pages; none of them was installed.

**The core: what must be stored.** Shelf prices mislead, unit prices do not. With
invented numbers:

| Receipt | Line        | Price | Size  | Per litre |
| ------- | ----------- | ----- | ----- | --------- |
| 3 March | `MLK 1L`    | €1.19 | 1 l   | €1.19     |
| 9 March | `MILK 1.5L` | €1.65 | 1.5 l | €1.10     |

The second carton costs 39% more and is 8% cheaper per litre. So keep the raw line, the matched product, the
size and the price as separate fields.

**Ways to read a receipt**

| Approach                                                                      | For                                  | Against                                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------- |
| **A. Optical character recognition (OCR) with Tesseract, and rules per shop** | Local and free                       | Wants about 300 dpi and straight images, and is weak on tables [7]; every shop layout needs rules |
| **B. A model that reads images**                                              | Handles new layouts; can return JSON | Can invent a line; a hosted one sees your shopping; a local one needs hardware                    |
| **C. Digital receipts from the shop**                                         | No image reading at all              | Depends on each shop                                                                              |

_Recommendation:_ B, plus a check that the lines minus the discounts add up to the printed total. A sum that
fails means a mistake; a sum that fits proves nothing, because models have been seen changing a price or
inventing a tax line to make it fit [8]. So keep the photo beside the lines until a person confirms them.

**Matching products.** Keep a table of `shop + raw text → product` that you confirm once per new text. After a
few weeks most lines should match without asking. Do not start with automatic fuzzy matching: a wrong
match quietly ruins the history.

**What could make it fail**

- Correcting lines takes longer than the savings are worth.
- Discounts, deposits, weighed goods and returns break the simple "line = price" rule.
- Receipts show habits, a loyalty number and part of a card number. Keep them at home and delete the
  images once the lines are confirmed.

**First steps**

1. Run My Groceries, or Shop if your receipts are Dutch, on your own receipts for two weeks.
2. Meanwhile collect 30 receipts from your two usual shops and type 10 in by hand as the correct answer.
3. Count the lines each tool gets right: text, quantity and price. If nine in ten are right, stop here and
   use it.
4. Otherwise build the one part that failed and send the confirmed lines to an existing project, such as
   Grocy through its API.

Public sets such as CORD (Indonesian receipts, labelled by line, CC BY 4.0) help to test the parser, but
not your shops [9]. The threshold is a proposal.

**Effort.** _Judgement, unmeasured:_ the parser and the correction screen dominate; the charts are small.

**Still open.** Which of your shops offer digital receipts; whether a local model is accurate enough; how
Grocy behaves with several prices for one product on one day.

**Sources**

1. [My Groceries](https://github.com/GTonicHeals/My-Groceries)
2. [Shop](https://github.com/sunday-studio/shop)
3. [Receipt Box](https://github.com/davidski/receipt-box)
4. [Grocy](https://grocy.info/) and its [README](https://github.com/grocy/grocy)
5. [Receipt Wrangler](https://receiptwrangler.io/)
6. [Open Prices API](https://github.com/openfoodfacts/open-prices/blob/main/API.md)
7. [Improving the quality of the output](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html), Tesseract
8. [ReceiptBench](https://arxiv.org/html/2605.22413), 2026
9. [CORD](https://github.com/clovaai/cord)

**Must hold:** product matching named as the hard part · unit price · the closest self-hosted projects with a
difference each · a check on what was read, and its limit · privacy · build on something before building everything ·
a test with real receipts and a stop rule.
