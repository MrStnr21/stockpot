# Baseline answers

What stockpot answers today to the notes in [`notes.jsonl`](notes.jsonl), as recorded by the eval runner on
2026-12-23 (UTC) at commit `8e693f2`, prompt version 3. How it was run, what it does and does not show, and the gaps
are in the [README](README.md#baseline). The answers are unedited, except that `[vendor]` replaces a
model vendor's name in three places and one source's title and link are withheld in `rag`. They are raw output, not checked facts: do not cite them.

Level 1 is what a reader gets first. Level 2 is shown for the four notes it was run for; a reader gets
it only by asking for a deeper card.

## rust

`technology`, level 1, 20.8 s. Passed every automatic check that applies.

- **Sense:** Systems programming language
- **Aliases:**
  - Rust language
  - rust-lang
  - Rustlang
- **Summary:** Rust is a compiled, general-purpose programming language that aims for C/C++-like speed while its compiler rejects most memory bugs and data races before the code runs, with no garbage collector.
- **Analogy:** Think of TypeScript's strict mode extended to memory: the compiler checks not only types but also who owns each value and who may change it. You argue with the compiler up front instead of chasing crashes and race conditions later. Cargo, its build tool and package manager, plays the role npm does for Node.
- **Relevance:** Teams pick it for new services to get steady latency, low memory use and fewer production crashes. Discord moved one service from Go to Rust in 2020 and got rid of latency spikes caused by garbage collection; Go's collector has improved since. The price is a steep learning curve and strict compiler. If your service mostly waits on a database, a language your team already knows may be the better choice.
- **Sources:**
  - Rust Programming Language: <https://www.rust-lang.org/>
  - The Rust Programming Language: <https://doc.rust-lang.org/book/>
  - Why Discord is switching from Go to Rust: <https://discord.com/blog/why-discord-is-switching-from-go-to-rust>
  - Rust (programming language): <https://en.wikipedia.org/wiki/Rust_(programming_language)>
- **Uncertain:** no

### rust, level 2

From the second run, built on that run's own level-1 card; 20.6 s. Passed every automatic check that applies.

- **How it works:** The borrow checker works by tracking ownership. Every value has exactly one owner, and when the owner goes out of scope the compiler inserts the code that frees it. Assigning a String to another variable, or passing it to a function, moves it: the old name becomes unusable, so nothing is freed twice. Cleanup points are set by scope rather than found by a collector, which is why there are no GC pauses.

  To use a value without taking it over, you borrow it. At any moment you may have many read-only references (&T) or one mutable reference (&mut T), never both, and no reference may outlive its data. These checks happen at compile time and add no runtime cost. When one owner is not enough, you opt into costs explicitly: Arc counts references across threads, Mutex locks, and clone() makes a real copy.

  Thread safety extends the same idea through two marker traits. Send means a value can move to another thread; Sync means it can be shared between threads. The compiler derives them from a type's parts. Rc, the cheaper non-atomic counter, is not Send, so handing one to a thread is a compile error, not a rare production bug.

  In a network service, async functions compile to futures, which do nothing until a runtime polls them. The standard library ships no such runtime, so teams add one, commonly Tokio. It runs many tasks over a few threads and switches between them at .await points, so a waiting request does not hold a thread.

- **Trade-offs:**
  - Shared or cyclic data, such as graphs or parent links, fits single ownership poorly. Expect Rc/Arc, Weak references, indices into a list, or a redesign.
  - The guarantees have edges. Deadlocks, logic bugs and memory leaks (for example, Rc cycles) still compile, and unsafe blocks rely on the author to uphold the rules.
  - Slow feedback is a real cost: in the Rust project's 2025 survey of over 3,700 responses, rebuilding after a small change was the biggest build complaint. Experience varies widely by project.
  - Async adds its own rules. Blocking or CPU-heavy work inside a task stalls others on that thread, and tasks spawned on Tokio's multi-threaded runtime must be Send.
  - Tokio is aimed at I/O-bound work. For parallel computation its docs point to Rayon, and for a single request they suggest a simpler blocking library.
  - Choose Go, or the language your team knows, when delivery speed and hiring matter more than tail latency or memory. Rust pays off most in hot, long-lived or highly concurrent components.
- **Sources:**
  - What is Ownership? - The Rust Programming Language: <https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html>
  - References and Borrowing - The Rust Programming Language: <https://doc.rust-lang.org/book/ch04-02-references-and-borrowing.html>
  - Extensible Concurrency with Send and Sync - The Rust Programming Language: <https://doc.rust-lang.org/book/ch16-04-extensible-concurrency-sync-and-send.html>
  - Tutorial | Tokio: <https://tokio.rs/tokio/tutorial>
  - Rust compiler performance survey 2025 results: <https://blog.rust-lang.org/2025/09/10/rust-compiler-performance-survey-2025-results>
- **Uncertain:** no

## sqlite-wal

`technology`, level 1, 19.4 s. Passed every automatic check that applies.

- **Sense:** SQLite's write-ahead logging journal mode
- **Aliases:**
  - Write-Ahead Logging
  - WAL mode
  - journal_mode=WAL
  - write-ahead log
- **Summary:** A SQLite mode that appends changes to a separate "-wal" file and later copies them into the main database, so reads and a write can happen at the same time.
- **Analogy:** Like working on a Git branch: new commits pile up separately while everyone else keeps reading a stable main, and a periodic merge (SQLite calls it a checkpoint) brings them in. Unlike Git, only one writer can work at a time, and readers do see committed changes before the merge.
- **Relevance:** A server handles overlapping requests, and WAL stops readers and the writer from blocking each other; it is usually faster too. The setting persists in the database file. Limits: still one writer at a time, and no network filesystems. Keep the -wal file with the database when copying it. Use SQLite 3.51.3+ (or 3.50.7 / 3.44.6), which fixes a rare WAL corruption bug.
- **Sources:**
  - Write-Ahead Logging: <https://sqlite.org/wal.html>
  - Using WAL mode with multiple processes: <https://sqlite.org/forum/forumpost/c46e24c7c7?t=c>
- **Uncertain:** no

## mixture-of-experts

`comparison`, level 1, 20.0 s. Failed check: `oneSentence`.

- **Sense:** Neural network architecture used in large language models
- **Aliases:**
  - MoE
  - Mixture-of-Experts
  - Sparse mixture of experts
  - SMoE
- **Summary:** A neural network design that holds many sub-networks (“experts”) and uses a small router to run only a few per token. Mixtral 8x7B, for example, stores 47B parameters but uses about 13B for each token.
- **Alternatives:**
  - _name:_ Dense model (all parameters run for every token); _pros:_ Less compute per token than a dense model of the same total size, so it runs faster. It can also reach similar quality with less pretraining compute.; _cons:_ All experts must sit in memory, even the idle ones. Training needs load balancing so the router does not overuse a few experts, and fine-tuning has historically been harder.
  - _name:_ Ensemble of separate models; _pros:_ The router picks a few experts inside one model, so you avoid running several full models and combining their answers.; _cons:_ Experts are trained together and depend on the router and shared layers, so you usually cannot add, remove or use one as a standalone model.
- **Works with:**
  - Transformer models
  - Hugging Face Transformers
  - Megablocks
  - Fairseq
  - Mixtral 8x7B
  - Switch Transformers
- **Sources:**
  - Outrageously Large Neural Networks: The Sparsely-Gated Mixture-of-Experts Layer: <https://arxiv.org/abs/1701.06538>
  - Mixtral of Experts: <https://arxiv.org/abs/2401.04088>
  - Mixture of Experts Explained: <https://huggingface.co/blog/moe>
- **Uncertain:** no

### mixture-of-experts, level 2

From the second run, built on that run's own level-1 card; 34.0 s. Passed every automatic check that applies.

- **How it works:** In a transformer, the experts usually replace the feed-forward block of a layer; attention stays shared. For each token, the router multiplies the token's hidden vector by a small learned matrix to get one score per expert. It keeps the top k scores, turns them into weights, and outputs the weighted sum of those experts' results. The choice is made afresh at every MoE layer. Mixtral has 8 experts per layer and picks 2.

  Left alone, routing collapses: a few favoured experts get more tokens, train faster and are picked even more. The classic fix is an auxiliary loss that rewards even use, sometimes with noise added to the scores. DeepSeek-V3 relies mainly on another method: a per-expert bias, nudged down when an expert is overloaded and up when it is underused. The bias affects only which experts are picked, not how their outputs are weighted.

  Some implementations also cap how many tokens an expert accepts per batch. Overflow tokens skip the expert through the residual connection or are dropped.

  Designs differ mainly in expert size and count. DeepSeekMoE split experts into many smaller ones and added shared experts that always run, to hold common knowledge and reduce duplication. DeepSeek-V3 has 256 routed experts plus 1 shared per MoE layer and uses 8 routed ones per token: 671B parameters in total, about 37B active.

  What experts learn is rarely a tidy subject. Mixtral's authors found no obvious pattern by topic; routing followed syntax more closely, such as code indentation.

  Large models spread experts across GPUs (expert parallelism), so tokens travel to the GPU holding their expert and back. Popular experts become hot spots; DeepSeek-V3's serving setup runs extra copies of the busiest ones.

- **Trade-offs:**
  - Memory follows total parameters, not active ones. Mixtral needs room for all 47B even though each token uses about 13B. With limited VRAM and low traffic, a dense model is usually the better choice.
  - The compute saving is not a matching speed-up. Routing and loading several experts add overhead, and hardware is used best with large batches. MoE pays off most in high-throughput serving on many machines.
  - Across several GPUs, network bandwidth can become the bottleneck, and one overloaded expert can hold up the rest. Serving needs load balancing that a dense model does not.
  - Balancing is a compromise: too weak and some experts go unused; too strong and it can override the router's best choice. A higher per-expert token cap drops fewer tokens but costs more memory and communication.
  - More experts bring diminishing returns. Hugging Face's review of earlier work puts the slowdown especially beyond 256 or 512 experts; newer designs may differ.
  - Fine-tuning can overfit more easily than with a dense model, and settings may need to change, for example smaller batches and higher learning rates. Much of this evidence comes from older models; instruction tuning has worked well.
- **Sources:**
  - Mixtral of Experts: <https://arxiv.org/html/2401.04088>
  - DeepSeek-V3 Technical Report: <https://arxiv.org/html/2412.19437>
  - DeepSeekMoE: Towards Ultimate Expert Specialization in Mixture-of-Experts Language Models: <https://arxiv.org/abs/2401.06066>
  - Mixture of Experts Explained: <https://huggingface.co/blog/moe>
- **Uncertain:** no

## rag

`comparison`, level 1, 16.3 s. Passed every automatic check that applies.

- **Sense:** Retrieval-augmented generation: answering from documents a system looks up first
- **Aliases:**
  - Retrieval-augmented generation
  - Retrieval augmented generation
- **Summary:** RAG is a technique where a system first searches your documents for passages relevant to a question, then gives them to a language model to write the answer, so it can use facts it was never trained on.
- **Alternatives:**
  - _name:_ Whole documents in the prompt (long context); _pros:_ Handles collections too big for the prompt, and sends only the relevant passages instead of paying to process everything on each question.; _cons:_ More to build, and search can miss the right passage. [vendor]'s 2024 advice: under about 200,000 tokens (roughly 500 pages), you can just include everything.
  - _name:_ Fine-tuning; _pros:_ Update a document and re-index it, with no retraining. Answers can point to their source passages. Fine-tuning is a weak way to add facts.; _cons:_ Does not durably change the model's tone, format or habits, which is what fine-tuning is good at. The two can be combined.
  - _name:_ Plain document search; _pros:_ Writes a direct answer, and can combine several passages, instead of leaving you a list of files to read.; _cons:_ The model can still misread a passage or make something up, so important answers need checking against the source.
- **Works with:**
  - Large language models
  - Vector databases
  - Embedding models
  - Keyword search (BM25)
  - PDFs, web pages and wikis, once turned into text
- **Sources:**
  - Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks: <https://arxiv.org/abs/2005.11401>
  - [a model vendor's article on contextual retrieval]
  - Seven Failure Points When Engineering a Retrieval Augmented Generation System: <https://arxiv.org/pdf/2401.05856>
- **Uncertain:** no

## postgres-or-sqlite

`comparison`, level 1, 18.3 s. Failed check: `oneSentence`.

- **Sense:** Choosing a database for a small self-hosted web app: SQLite (the subject below) or PostgreSQL
- **Aliases:**
  - Postgres vs SQLite
  - SQLite vs PostgreSQL
  - Postgres or SQLite
- **Summary:** A choice between SQLite, a database in one file inside your app, and PostgreSQL, a separate database server. For a small app on one machine, start with SQLite; pick PostgreSQL if you expect many simultaneous writes or several app servers.
- **Alternatives:**
  - _name:_ PostgreSQL; _pros:_ SQLite has no server to install, secure or update, and the data is one file. Its makers say sites under 100K hits/day should work fine, and call that estimate conservative.; _cons:_ SQLite allows one writer at a time; others queue. PostgreSQL handles far more concurrent writes and adds user permissions, replication, richer data types and extensions such as PostGIS.
  - _name:_ MariaDB / MySQL; _pros:_ As with PostgreSQL, SQLite saves you from running a separate database server.; _cons:_ SQLite is a poor fit when several machines must share the database. Some self-hosted apps, such as WordPress, also expect MariaDB or MySQL, so check the app's own docs.
- **Works with:**
  - SQL
  - Linux, macOS and Windows
  - Docker
  - Python
  - Node.js
  - n8n (supports both)
  - PostGIS (PostgreSQL only)
- **Sources:**
  - Appropriate Uses For SQLite: <https://www.sqlite.org/whentouse.html>
  - PostgreSQL: About: <https://www.postgresql.org/about/>
  - Write-Ahead Logging: <https://www.sqlite.org/wal.html>
- **Uncertain:** no

### postgres-or-sqlite, level 2

From the second run, built on that run's own level-1 card; 28.4 s. Passed every automatic check that applies.

- **How it works:** The practical difference comes from how each one handles a write while others are reading.

  SQLite runs inside your app's process, so a query is a function call plus file access. In write-ahead logging (WAL) mode, which you switch on, changes are appended to a side file instead of overwriting the database. Each reader notes where the log ended when it began and ignores anything later, so readers and the writer don't block each other. There is one log, so there is one writer at a time. Once the log reaches about 1,000 pages (roughly 4 MB), a checkpoint copies it back into the main file. Processes coordinate through shared memory, so they must all be on the same machine.

  PostgreSQL starts a separate backend process for each connection, and the processes cooperate through shared memory. It keeps several versions of a row (multiversion concurrency control, MVCC). An update leaves the old version in place, and each statement sees a consistent snapshot. Reads and writes don't block each other, and writers working on different rows can proceed together. Two writers changing the same row still have to take turns. Old row versions pile up, so a background job called autovacuum, on by default, marks their space for reuse.

  For a small app, this means SQLite's write limit is about how long each transaction holds the single write slot, not how many users you have. Keep write transactions short, and don't make network calls inside one. Setting a busy timeout makes a blocked writer wait briefly instead of failing at once.

- **Trade-offs:**
  - SQLite's WAL mode does not work over a network filesystem. If the app's data sits on a network share, or several machines need the database, choose PostgreSQL.
  - In SQLite, a constant stream of overlapping reads can stop checkpoints from finishing, so the log file keeps growing. Close read transactions promptly.
  - SQLite is loose by default: text can land in an INTEGER column, and foreign keys usually go unenforced until you turn them on per connection. STRICT tables (3.37.0+) enforce types. Loose data can make a later move to PostgreSQL harder.
  - Changing a column's type or adding a UNIQUE constraint in SQLite means rebuilding the table. Check that your migration tool handles this.
  - PostgreSQL needs more upkeep. Minor updates just replace the program files, but major versions need a data migration by dump and restore, pg_upgrade or logical replication.
  - Use SQLite 3.51.3 or later, or the patched 3.50.7 or 3.44.6. Earlier WAL versions have a rare bug that can corrupt the database when two connections write or checkpoint at the same instant.
- **Sources:**
  - Write-Ahead Logging: <https://www.sqlite.org/wal.html>
  - PostgreSQL: Documentation: 19: 13.1. Introduction: <https://www.postgresql.org/docs/current/mvcc-intro.html>
  - PostgreSQL: Documentation: 19: 24.1. Routine Vacuuming: <https://www.postgresql.org/docs/current/routine-vacuuming.html>
  - 18.6. Upgrading a PostgreSQL Cluster: <https://www.postgresql.org/docs/current/upgrading.html>
  - ALTER TABLE: <https://www.sqlite.org/lang_altertable.html>
- **Uncertain:** no

## local-llm-runners

`comparison`, level 1, 27.7 s. Failed check: `oneSentence`.

- **Sense:** Apps and tools that run AI language models on your own computer
- **Aliases:**
  - local LLM apps
  - local inference tools
  - on-device LLM runners
  - local AI runners
- **Summary:** Programs that load a downloaded language model and run it on your own laptop instead of in the cloud. To start, try LM Studio for a desktop app, Ollama for simple commands and an API, or llama.cpp for the most control.
- **Alternatives:**
  - _name:_ Cloud chatbots (ChatGPT, [vendor], Gemini); _pros:_ With a local model, prompts stay on your machine, it works offline once the model is downloaded, and there is no per-message fee.; _cons:_ Laptop-sized models are usually less capable. You also supply the memory, disk space and battery: LM Studio recommends 16 GB+ RAM, though 8 GB Macs may run small models.
  - _name:_ Hosted model APIs; _pros:_ No API key, usage bill or provider rate limit. Ollama, LM Studio and llama.cpp can each run a local server that your own code calls.; _cons:_ Speed and model size are capped by your laptop, while an API gives you large models with no hardware to manage.
  - _name:_ vLLM (serving engine); _pros:_ Runners are easier to set up for one person on an ordinary laptop, and can use the CPU when the GPU lacks memory.; _cons:_ vLLM is built for high throughput, batching many requests at once, so it suits a shared GPU server better.
- **Works with:**
  - macOS (LM Studio: Apple Silicon only)
  - Windows
  - Linux
  - GGUF model files
  - MLX models (LM Studio on Apple Silicon)
  - Hugging Face models
  - OpenAI-compatible apps
- **Sources:**
  - System Requirements – LM Studio app: <https://lmstudio.ai/docs/app/system-requirements>
  - Local FAQ: <https://docs.ollama.com/faq>
  - GitHub - ggml-org/llama.cpp: LLM inference in C/C++: <https://github.com/ggml-org/llama.cpp>
- **Uncertain:** no

## goodharts-law

`concept`, level 1, 15.7 s. Passed every automatic check that applies.

- **Sense:** When a measure becomes a target, it stops being a good measure
- **Aliases:**
  - Goodhart law
  - Goodharts law
  - Goodhart's Law
- **Explanation:** Goodhart's law says that once you turn a measurement into a target, it stops being a reliable measurement. A number is usually a stand-in for something harder to measure, such as quality or learning. When rewards depend on the number, people find ways to raise it without improving the real thing. The idea comes from economist Charles Goodhart, writing about UK monetary policy in 1975; the popular wording, "When a measure becomes a target, it ceases to be a good measure", comes from anthropologist Marilyn Strathern in 1997.
- **Analogy:** It is like judging a thermostat's room by its sensor, then holding a lighter to the sensor. The reading goes up, but the room is still cold.
- **Example:** Imagine a support team whose managers notice that good agents close more tickets, so they pay a bonus per closed ticket. Agents start closing tickets before the problem is solved, and customers have to open new ones. Closed tickets go up while customers are worse off, so the number no longer shows who is doing good work.
- **Seen in:**
  - Company KPIs, sales quotas and bonus schemes
  - Schools and universities: test scores, audits and rankings
  - Economic policy, where the idea began
  - Software teams: lines of code, test coverage, story points
  - AI training, when a system games its scoring rule
- **Sources:**
  - Goodhart's law: <https://Www.wikipedia.org/wiki/Goodhart%27s_law>
  - Goodhart's Law: When a Measure Becomes a Target: <https://resources.rework.com/libraries/laws-and-effects/goodharts-law>
- **Uncertain:** no

### goodharts-law, level 2

From the second run, built on that run's own level-1 card; 20.8 s. Passed every automatic check that applies.

- **How it works:** A measure works because it normally moves together with the goal. That link is only a pattern, and it held under the conditions where you observed it. Putting pressure on the measure changes those conditions. Manheim and Garrabrant describe four ways the link then breaks:

  1. Noise (regressional): a score is part real quality, part luck or error. Pick the very highest scores and you also pick the luckiest, so the winners are usually less good than they look.

2. Extremes (extremal): a pattern that holds in the normal range can fail far outside it. Somewhat longer reports may be more thorough; 300-page ones may not be.
3. Wrong lever (causal): the measure and the goal move together, but one does not cause the other. Homes with many books may have children who read well, yet posting out books may not raise reading scores by itself.
4. Gaming (adversarial): people with their own aims learn the rule and exploit it.

Only the fourth needs anyone to game the system. The first three can happen with honest people, or with software. Several often occur at once.

Pressure matters as much as the choice of measure. In an AI experiment by Gao and colleagues, a system was trained to please a learned stand-in for a trusted "gold" score. At first the gold score rose too. With more optimisation it fell. So a flawed target can help for a while, then do harm.

Economists describe a related effect. Holmström and Milgrom showed that when a job has several parts, strong rewards for the easily measured part draw effort away from the parts that are hard to measure.

To use the idea, ask: what is this number standing in for? How could it rise while the real goal does not? How hard are we pushing on it? Then match the fix to the cause: re-test top scorers for noise, cap the target for extremes, run a trial for a wrong lever, and add audits or a paired measure for gaming.

- **Trade-offs:**
  - It is a warning, not a formula. It does not say when a measure will fail or by how much, so you still need to check it against the real goal from time to time.
  - It is not a reason to stop measuring. Without numbers, decisions rest on judgement, which can be biased and is harder to compare or challenge.
  - Adding paired measures blocks simple tricks, but costs time and attention, and a set of measures can be gamed too.
  - Weaker rewards reduce distortion but also reduce the push to improve. When important work is hard to measure, low or no incentives, such as a fixed salary, may be the better choice.
  - Keeping a measure secret or changing it often makes gaming harder, but people may find it unfair, and you lose comparisons over time.
  - Targets are safer when the number is very close to the goal itself, hard to fake and only gently rewarded. The wider the gap and the higher the stakes, the more you need audits or human review.
- **Sources:**
  - Categorizing Variants of Goodhart's Law: <https://arxiv.org/abs/1803.04585>
  - Scaling Laws for Reward Model Overoptimization: <https://proceedings.mlr.press/v202/gao23h.html>
  - Ideas Made to Matter: <https://mitsloan.mit.edu/ideas-made-to-matter/nobel-prize-lecture-lessons-managing-employee-incentives>
  - 1991 holmstrom: <https://gwern.net/doc/economics/1991-holmstrom.pdf>
- **Uncertain:** no

## idempotency

`concept`, level 1, 15.1 s. Passed every automatic check that applies.

- **Sense:** Repeating an operation has the same effect as doing it once
- **Aliases:**
  - idempotence
  - idempotent
  - idempotent request
- **Explanation:** An operation is idempotent if doing it several times leaves things in the same state as doing it once. This matters when a network fails: you may not know whether your request arrived, so you want to be able to send it again safely. Charging a card is not naturally idempotent, so a payment API asks for an idempotency key: a unique ID you create for each intended payment. If you retry with the same key, the server recognises the request and does not charge again.
- **Analogy:** Pressing a lift's call button five times still brings one lift: that is idempotent. Ordering a coffee five times gets you five coffees, unless each order carries a ticket number and the barista ignores repeats of the same ticket.
- **Example:** Your shop sends "charge $50" with the key 7f3a-order-1042, and the connection drops before a reply arrives. You resend the same request with the same key. If the first charge went through, the server recognises the key and the customer pays $50, not $100. A new key would mean a new payment, so create the key once per payment, not once per attempt. Keys can expire: Stripe's API v1 may remove them once they are at least 24 hours old.
- **Seen in:**
  - Payment APIs such as Stripe, Adyen and Amazon Pay
  - HTTP methods: GET, PUT and DELETE are idempotent; POST is not guaranteed to be
  - Retry logic after timeouts and dropped connections
  - Message queues and webhooks, where the same event may arrive twice
  - Setup scripts that should be safe to run again
- **Sources:**
  - Idempotent requests: <https://docs.stripe.com/api/idempotent_requests>
  - Idempotent - Glossary | MDN: <https://developer.mozilla.org/en-US/docs/Glossary/Idempotent>
- **Uncertain:** no

## flashcards-app

`report`, level 1, 69.8 s. Passed every automatic check that applies.

- **Sense:** Mobile or web app for learning English vocabulary with flashcards
- **Aliases:**
  - English flashcard app
  - English vocabulary flashcards
  - Spaced repetition (SRS) app for English
  - карточки для изучения английских слов
- **Summary:** An app that teaches English words and phrases through flashcards, scheduling each review by spaced repetition. The note names no audience; since it is written in Russian, this report assumes Russian speakers. The method is sound, but the market is crowded, so the idea needs a narrow niche or a clearly better way to learn.
- **Existing:**
  - _name:_ ReWord; _note:_ Closest rival: swipe cards for Russian speakers, NGSL and Oxford 3000/5000 lists, custom words, offline mode. About 13,000 ratings averaging 4.8 on the Russian App Store. Free tier has a daily word limit. A 2020 review asked for finer answer grades.
  - _name:_ Angry Words (Английские слова); _note:_ About 6,000 ready cards with images, transcription and examples, plus typing and word-building exercises. Rated 4.9 from only 299 ratings on the US store, where a year is listed at $29.99–44.99.
  - _name:_ Anki; _note:_ Powerful, customisable, open-source core; supports the FSRS scheduler. Free on desktop and Android, about $25 once on iOS. General-purpose, so learners must find or make their own English decks. Stewardship is moving to AnkiHub.
  - _name:_ Quizlet; _note:_ General study-set app with simple flashcards. Third-party reviews say spaced repetition is paid and weaker than Anki's. Reported yearly prices conflict, at roughly $36–45.
  - _name:_ Memrise; _note:_ Gamified vocabulary built around native-speaker video, audio and spaced repetition. It competes on engagement more than on card control. Published prices conflict between sources.
  - _name:_ EveryWord; _note:_ AI card maker: type a word or scan a photo to get a translation, IPA, audio and examples. Covers 80+ languages, imports Anki decks and has a free plan. It shows that AI card creation alone is no longer distinctive.
  - _name:_ Lingualeo and Skyeng; _note:_ Broader Russian-market English services that include word training. Skyeng's dictionary saves words through a browser extension. Some Habr users found Lingualeo's word drills and adding their own words inconvenient.
- **Approaches:**
  - _name:_ Curated decks for one niche (exam, job or level); _tradeoff:_ Easiest to tell apart from general apps, and one review found large effects more often for ready-made cards (44%) than self-made ones (20%). Costs editorial work on translations and examples, and limits the audience.
  - _name:_ Cards from the learner's own reading, video or photos; _tradeoff:_ Words arrive with context the learner cares about, and AI can draft the card. AI output needs checking and has a running cost, and EveryWord and similar tools already do much of this.
  - _name:_ Offline-first mobile app with bundled word lists; _tradeoff:_ Fast, private and cheap to run, with no server at first. Sync across devices, content updates and analytics are harder to add later, and ReWord already covers this ground.
  - _name:_ Web app or Telegram bot first; _tradeoff:_ Quickest way to test demand and avoids app-store review and store billing. Reminders, offline use and swipe feel are likely to be weaker than in a native app. This is my judgement, not a sourced finding.
  - _name:_ Ready-made FSRS scheduler instead of your own algorithm; _tradeoff:_ ts-fsrs is MIT-licensed and saves months of work. FSRS-6 predicted recall better than SM-2 for 99.6% of Anki users, but the author says the comparison is not fully fair and may not carry over to pre-made decks. Version 6 needs Node.js 24+.
- **Risks:**
  - Crowded market: ReWord, Anki, Quizlet and new AI card makers already cover the basics. Apple's guideline 4.3(b) bars apps indistinguishable from what is widely available, and flashcard developers report spam rejections.
  - Payments in Russia: Google Play has not taken Russian cards since March 2022. Apple reportedly stopped processing payments there on 1 April 2026, apart from existing account balances.
  - RuStore reportedly ended billing through its payment SDKs for self-employed developers and individuals on 1 February 2026. Charging there would need a sole proprietorship or company, or a payment method outside its SDKs.
  - Learners quit: Business of Apps puts day-30 retention for education apps at about 2%. Cards alone also have limits: one review of 32 studies found negligible effects for A1 beginners and larger effects more often on paper.
  - Content licensing: NGSL is CC BY-SA 4.0, so adapted lists carry share-alike terms. Tatoeba sentences need attribution, and its audio varies by speaker, including non-commercial or no licence.
- **First steps:**
  - Pick one audience and one promise, such as IT workers at B1 or a specific exam. Interview 10–15 of them about what they use now and why they stopped.
  - Use ReWord, Anki and EveryWord daily for a week. Note where each fails your audience, and read their recent negative reviews.
  - Build one deck of 200–300 words from NGSL (2,809 words, about 92% coverage of general English by its authors' count). Add checked translations, examples and audio, and record the licence of every item.
  - Make a small prototype with ts-fsrs: show the card, recall, grade, schedule the next review. Include typing or recall from Russian to English, not only recognition.
  - Test with 20–50 people for 30 days. Track day-7 and day-30 return and delayed recall, and settle the country, legal form and payment route before building subscriptions.
- **Gaps:**
  - Who the app is for, on which platform, and whether it is a business or a personal project; the note does not say.
  - How many people pay for English flashcard apps, and what ReWord or its rivals earn; no figures were found.
  - Day-30 retention for language flashcard apps specifically; only a general education figure turned up, seen in search results because the page would not open.
  - RuStore's current commission, and official confirmation of the 2026 payment changes at RuStore and Apple; I found them only in secondary sources.
  - Whether an open English–Russian dictionary with audio can be used commercially; the Wiktionary and Kaikki terms were not confirmed.
  - Current official prices for Quizlet and Memrise; third-party sources disagree.
- **Sources:**
  - Английский язык. Учить слова (ReWord), App Store: <https://apps.apple.com/ru/app/%D0%B0%D0%BD%D0%B3%D0%BB%D0%B8%D0%B9%D1%81%D0%BA%D0%B8%D0%B9-%D1%8F%D0%B7%D1%8B%D0%BA-%D1%81-reword/id1324697387>
  - Word cards research synthesis (Lei and Reynolds, 2022, Frontiers in Psychology): <https://pmc.ncbi.nlm.nih.gov/articles/PMC9485613>
  - Benchmark of Spaced Repetition Algorithms: <https://expertium.github.io/Benchmark.html>
  - open-spaced-repetition/ts-fsrs: <https://github.com/open-spaced-repetition/ts-fsrs>
  - New General Service List 1.2: <https://www.newgeneralservicelist.com/new-general-service-list>
  - App Review Guidelines English UK: <https://developer.apple.com/support/downloads/terms/app-review-guidelines/App-Review-Guidelines-English-UK.pdf>
  - Оплата App Store с телефона в России: что случилось и почему отключили / Skillbox Media: <https://skillbox.ru/media/code/s-1-aprelya-v-rossii-otklyuchat-oplatu-v-app-store-cherez-mobilnyy-schet/>
  - RuStore отменяет монетизацию самозанятым: что делать разработчикам?: <https://xn--80aapgyievp4gwb.xn--p1ai/blog/rustore-otmenyaet-monetizaciyu-samozanyatym>
  - EveryWord: AI Flashcard Maker: <https://everyword.study/>
  - Tatoeba (Wikipedia): <https://en.wikipedia.org/wiki/Tatoeba>
- **Uncertain:** no

## grocery-price-tracker

`report`, level 1, 95.9 s. Passed every automatic check that applies.

- **Sense:** Self-hosted app that turns grocery receipts into a personal per-item price history
- **Aliases:**
  - Self-hosted grocery receipt tracker
  - Digital grocery price book
  - Personal grocery inflation tracker
  - Receipt-based price history
- **Summary:** An app you run on your own server that reads grocery receipts, links each line to a product, and charts what you paid per kg, litre or piece by store and date. It suits privacy-minded households who want to know whether a deal is real and where their basket is cheaper. Several small projects already do this, so the opening is reliable extraction and matching for your own stores, not the concept.
- **Existing:**
  - _name:_ My Groceries (GTonicHeals); _note:_ Closest match. Self-hosted, MIT. Reads receipts with a local vision model (qwen2.5vl:7b via Ollama), remembers matched lines per chain and gives deal verdicts from your own history. A v1 with 0 stars; expects an NVIDIA GPU and publishes no accuracy figures.
  - _name:_ Shop (sunday-studio); _note:_ Self-hosted, for Dutch receipts. Local PaddleOCR, checks lines against the printed total and flags mismatches, tracks price per kg, litre or piece. The iPhone app must be built from source, and the licence is noncommercial.
  - _name:_ Receipt Box (davidski); _note:_ Self-hosted, MIT, Nuxt and PostgreSQL. Strong on normalized price comparison and per-item graphs, but its page describes only manual entry and CSV/XLSX import, not receipt OCR. A possible base to extend.
  - _name:_ grocery-tracker (binDebug3); _note:_ Self-hosted via Docker: receipt OCR, line review, spending history and unit-price checks. Comparing the current unit price with the last one paid is still on its roadmap. No licence was visible on its page.
  - _name:_ grocery-price-tracker (larryf1973); _note:_ MIT static web app for Canadian receipts. Uses [vendor] vision by default with Tesseract.js as offline fallback, learns abbreviation mappings and computes a personal inflation index. Very new: 3 commits.
  - _name:_ Grocy + Pantry Raider; _note:_ Grocy is a self-hosted household manager with price history. Pantry Raider, a noncommercial-licensed beta add-on, reads receipts and writes reviewed prices into Grocy. Broader than a price tracker: it means running a pantry system.
  - _name:_ Receipt Wrangler; _note:_ The most established self-hosted receipt manager found (about 314 stars). Third-party listings describe line-item extraction, categories and bill splitting. I found no evidence of per-product price history.
  - _name:_ Open Prices (Open Food Facts); _note:_ Public crowdsourced price database with an API; code is AGPL-3.0 and data is OdBL. Extracts receipt items with Gemini. It is a shared dataset, not a private tracker, but useful as a data source.
- **Approaches:**
  - _name:_ Local OCR plus parsing rules; _tradeoff:_ Private and light: PaddleOCR's authors say its sub-100M-parameter models rival far larger vision models. A UCLA thesis also found OCR stronger than Qwen3-VL at full-page receipt transcription. The cost is store-specific parsing; Shop, which works this way, targets Dutch receipts and asks for about 4 GB of memory.
  - _name:_ Local vision model with a JSON schema; _tradeoff:_ Less layout code: Ollama accepts a JSON schema for vision models, and photos stay at home. It is slow without a GPU, and line items are weak: general open models scored about 0.46 to 0.49 F1 on ReceiptBench structure parsing. Fine-tuned 4B and 8B models reached about 0.62 to 0.65.
  - _name:_ Cloud vision model; _tradeoff:_ Quickest to build and needs no GPU, but receipts leave the house and you depend on a paid or limited API. It is not a cure for errors: the best proprietary model on ReceiptBench scored 0.58 F1 on structure parsing, and sometimes altered prices so the lines added up.
  - _name:_ Import digital receipts, skip OCR; _tradeoff:_ Cleanest data where it exists. iLidl returns names, quantities, prices and discounts, and a Bristol University guide says Tesco Clubcard downloads list items per trip. Coverage is patchy, though: iLidl is unofficial, alpha and UK-only, and its login needs a real browser.
  - _name:_ Extend an existing project; _tradeoff:_ Adding extraction to Receipt Box (MIT) or a receipt importer to Grocy saves you building storage, charts and screens. You inherit their data model and stack, and most of the receipt-specific projects are tiny, so expect to maintain your fork yourself.
- **Risks:**
  - Product matching is the hard part. A 2020 study linking 711 receipt lines from one chain reached only 0.79 accuracy, and accuracy fell as the catalogue grew. Wrong links silently corrupt price history.
  - Plausible but false data: vision models can change prices or invent a tax line to make sums work. A matching total therefore does not prove the lines are right, so keep the image and a review step.
  - Review fatigue: a 2026 invoice-matching study saw top-1 error rates of 5% to 26% and advised human checks. If each shop needs many corrections, people may stop scanning.
  - Crowded niche with little visible traction: most of the dedicated projects found have 0 to 2 stars, while commercial apps already offer price history and shrinkflation alerts. Fine for personal use, weak as a product.
  - Privacy and legal exposure: receipts can show names and loyalty IDs, and unofficial store clients may break without notice. Shop and My Groceries both bar commercial use or carry security caveats, so read licences and docs before reuse.
- **First steps:**
  - Run My Groceries, and Shop if your receipts are Dutch, on your own receipts for a couple of weeks. Build only if you can name what they get wrong.
  - Collect 30 to 50 receipts from the stores you use and type in the correct lines, discounts, weights and totals. Photograph them promptly, since thermal print fades. This is your test set.
  - Compare PaddleOCR, a local vision model and one cloud model on that set. Score line-level price and name accuracy, not just totals, and note the correction time per receipt.
  - Design the data model around raw line text, store, product, pack size, quantity, price paid and discount. Always keep the raw text and image so you can re-match later.
  - Build one thin path for one chain: upload, extract, check the total, review, save, chart the unit price. Remember each confirmed match per chain, and add fuzzy or embedding suggestions only for unknown lines.
- **Gaps:**
  - Which country and stores do you shop at? That decides receipt language, layout and whether digital receipts can be imported at all.
  - How accurate are current tools on real grocery receipts? I found no grocery-specific benchmark, and My Groceries publishes no accuracy figures.
  - How much demand is there? My searches surfaced no Reddit or Hacker News discussions, so interest is inferred only from the number of projects and apps.
  - Are the small projects actively maintained? I saw star and commit counts but mostly no dates for the latest activity.
  - Do chains other than Lidl and Tesco offer item-level exports? I found nothing on Kroger, and Tesco's own page would not open, so its item detail rests on a university guide.
  - Do store terms allow unofficial receipt clients? I did not check any retailer's terms of service.
- **Sources:**
  - GitHub - GTonicHeals/My-Groceries: Self-hosted grocery price tracker: is this deal really a good deal?: <https://github.com/GTonicHeals/My-Groceries>
  - GitHub - sunday-studio/shop: <https://github.com/sunday-studio/shop>
  - GitHub - davidski/receipt-box: Self-hosted grocery receipt tracker for searchable purchase history and normalized price comparisons: <https://github.com/davidski/receipt-box>
  - From Recognition to Reasoning: Benchmarking and Enhancing MLLMs on Real-World Receipt Document Understanding: <https://arxiv.org/html/2605.22413>
  - Understanding Scanned Receipts: <https://ar5iv.labs.arxiv.org/html/2005.01828>
  - Comparing OCR Pipelines and Vision–Language Models for Exact Transcription on Receipt Images: <https://escholarship.org/uc/item/28j4w273>
  - GitHub - larryf1973/grocery-price-tracker: Keep an eye on grocery prices and spending: <https://github.com/larryf1973/grocery-price-tracker>
  - Open Prices: AI & Machine Learning: <https://openfoodfacts.github.io/open-prices/topics/ai/>
  - Unofficial Lidl Plus API client (ilidl): <https://pypi.org/project/ilidl/>
  - MDPI paper on matching noisy invoice lines to a product catalogue: <https://www.mdpi.com/1911-8074/19/6/402/htm>
- **Uncertain:** no

## though

`vocabulary`, level 1, 7.9 s. Passed every automatic check that applies.

- **Sense:** "however", added after a statement to contrast it with what came before
- **Aliases:**
  - tho
- **Translation:** however; but (said at the end or in the middle of a sentence, mostly in conversation)
- **Part of speech:** adverb
- **Difficulty:** medium
- **Examples:**
  - _text:_ The flat is tiny. The view is amazing, though.; _translation:_ The flat is tiny, but the view is amazing.
  - _text:_ I can't come on Friday. Thanks for inviting me, though!; _translation:_ I can't come on Friday, but thank you for inviting me anyway.
- **Model sentences:**
  - It's expensive. It's worth it, though.
  - I haven't seen the film. I've read the book, though.
- **Mistake:** Don't start a sentence with "though" to mean "however": not "It rained. Though, we had fun" but "It rained. We had fun, though." At the start of a clause it means "although", with no comma right after it: "Though it rained, we had fun." Don't add "but" there.
- **Sources:** _empty_
- **Uncertain:** no

## bite-the-bullet

`vocabulary`, level 1, 6.4 s. Passed every automatic check that applies.

- **Sense:** finally doing something unpleasant you have been putting off
- **Aliases:** _empty_
- **Translation:** to make yourself do something difficult or unpleasant because it can't be avoided
- **Part of speech:** idiom
- **Difficulty:** medium
- **Examples:**
  - _text:_ My laptop kept crashing, so I finally bit the bullet and bought a new one.; _translation:_ I didn't want to spend the money, but I stopped delaying and bought a new laptop.
  - _text:_ I hate going to the dentist, but I'll just have to bite the bullet.; _translation:_ I don't want to go to the dentist, but I have no real choice, so I'll go.
- **Model sentences:**
  - I finally bit the bullet and told my boss I was leaving.
  - If prices keep rising, we'll have to bite the bullet and move somewhere cheaper.
- **Mistake:** Keep the wording fixed: "bite the bullet", not "bite a bullet" or "bite the bullets". The past tense is "bit", not "bited". Add the action with "and": "bit the bullet and paid". Don't confuse it with "dodge a bullet", which means to narrowly avoid something bad.
- **Sources:** _empty_
- **Uncertain:** no
