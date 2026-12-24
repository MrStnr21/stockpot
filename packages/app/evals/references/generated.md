# Generated answers after RES-6

What stockpot answers to the notes in [`notes.jsonl`](notes.jsonl) with prompt version 4, as recorded by the eval
runner on 2026-12-24, on the same engine, model and effort as the [baseline](baseline.md). How it was run and
scored is in the [README](README.md#the-result-of-res-6). The answers are unedited, except that `[vendor]` replaces
a model vendor's name and that vendor's links are withheld, as in the baseline. They are raw output, not checked facts: do not cite them. `sqlite-wal` and `mixture-of-experts` hold known errors, listed in the README.

## rust

`technology`, level 1, 67.2 s. Passed every automatic check that applies.

- **Sense:** Compiled programming language
- **Aliases:**
  - Rust language
  - rustlang
  - Rust programming language
- **Summary:** Rust is a compiled programming language that manages memory through rules checked at compile time, without a garbage collector (GC). Teams pick it for new services when they want speed close to C or C++, steady response times and far fewer memory bugs. The price is a harder language to learn.
- **How it works:** Every value has one owner, usually a variable. When the owner goes out of scope, Rust frees the memory at that point. No background collector has to search for unused data, and the ownership rules themselves add no cost while the program runs.

  Other code can borrow a value through a reference. A part of the compiler called the borrow checker makes sure no reference outlives its data, and that nobody changes data while others are reading it. Code that breaks these rules does not compile.

  The same idea covers threads. Types carry markers saying whether they may safely move between threads or be shared. If you hand a thread something unsafe, you get a compile error instead of an occasional failure in production.

- **Example:** Discord's Read States service tracks which messages each user has read, so it runs on every connect, send and read. The Go version kept tens of millions of entries in memory per server.

  1. Go forced a collection at least every two minutes, and each one scanned the whole cache. Latency spiked on that rhythm.
  2. Tuning the collector did not help. A smaller cache softened the spikes but sent more lookups to the database.
  3. The team rewrote the service in Rust, where an evicted entry is freed immediately.
  4. The spikes disappeared. After optimization, Rust beat the Go version on latency, CPU and memory.

  Discord published this in 2020, about the Go of that time.

- **Seen in:**
  - Cloudflare's Pingora proxy: in 2022 it served over 1 trillion requests a day with about 70% less CPU and 67% less memory than the service it replaced. Fewer new connections also contributed.
  - Android: in 2025 Google reported roughly 4 times fewer rollbacks for medium and large Rust changes than for C++ ones.
  - In your own work: a proxy, stream processor or large in-memory cache, where CPU cost or the slowest requests matter.
- **Trade-offs:**
  - Learning takes time: the Rust project's own 2026 write-up says basically every beginner struggles with ownership and borrowing. Experts rarely complain about it.
  - Safe does not mean bug-free. Deadlocks and logic errors still compile, and blocks marked unsafe allow operations the compiler cannot check for memory safety.
  - Libraries are uneven: the same write-up says support for some industries is still immature, and that developers struggle to tell which packages to trust.
  - Async code, common in network services, is an extra hurdle. Even experienced users told the project they were often unsure when to use it.
- **Alternatives:**
  - _name:_ Go; _pros:_ Built for fast builds and simple concurrency: hundreds of thousands of lightweight goroutines are practical in one program.; _cons:_ Has a garbage collector, though pauses are now often under a millisecond; its race detector only finds data races in code that actually runs.; _source:_ <https://go.dev/doc/faq>
  - _name:_ Java; _pros:_ Virtual threads let plain blocking code handle many waiting requests at once, with no async style needed.; _cons:_ Virtual threads raise throughput, not speed per request, and garbage collection still adds runtime overhead.; _source:_ <https://docs.oracle.com/en/java/javase/25/core/virtual-threads.html>
  - _name:_ C++; _pros:_ Similar low-level control, and the natural fit when the service must extend a large existing C++ codebase.; _cons:_ Safety leans on guidelines, reviews and analysis tools, and many of the guideline rules cannot be checked mechanically.; _source:_ <https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines>
- **How to use it:** My advice: choose Rust for a new service when you can name the cost it removes, such as latency spikes, a large compute bill or memory bugs in exposed code. For an ordinary web backend that mostly waits on a database, stay with the language your team knows, because Rust's speed will rarely show. Existing Rust experience, or a long-lived service at large scale, shifts the balance towards it. First, measure where your current service spends its time. Then build one small, self-contained service in Rust, and compare both the performance and the time it took to write.
- **Sources:**
  - What Is Ownership? - The Rust Programming Language: <https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html> (Ownership rules, compile-time checks, no runtime cost)
  - Shared-State Concurrency - The Rust Programming Language: <https://doc.rust-lang.org/book/ch16-03-shared-state.html> (Thread-safety compile errors; deadlocks remain possible)
  - Unsafe Rust - The Rust Programming Language: <https://doc.rust-lang.org/book/ch20-01-unsafe-rust.html> (What unsafe blocks allow)
  - Why Discord is switching from Go to Rust: <https://discord.com/blog/why-discord-is-switching-from-go-to-rust> (The Read States example)
  - How we built Pingora, the proxy that connects Cloudflare to the Internet: <https://blog.cloudflare.com/how-we-built-pingora-the-proxy-that-connects-cloudflare-to-the-internet/> (Pingora traffic, CPU and memory figures)
  - Rust in Android: move fast and fix things: <https://blog.google/security/rust-in-android-move-fast-fix-things/> (Android rollback comparison and fewer memory bugs)
  - What we heard about Rust's challenges: <https://blog.rust-lang.org/2026/03/20/rust-challenges> (Learning curve, async and library problems)
  - Data Race Detector - Go: <https://go.dev/doc/articles/race_detector> (Go finds races only in code that runs)
  - Introduction to Garbage Collection Tuning - Java 25: <https://docs.oracle.com/en/java/javase/25/gctuning/introduction-garbage-collection-tuning.html> (Runtime overhead of Java garbage collection)
- **Uncertain:** no

## sqlite-wal

`technology`, level 1, 50.8 s. Passed every automatic check that applies.

- **Sense:** SQLite's write-ahead logging journal mode
- **Aliases:**
  - write-ahead logging
  - WAL mode
  - journal\_mode=WAL
  - SQLite write-ahead log
- **Summary:** SQLite WAL (write-ahead logging) is a mode in which SQLite adds changes to a separate log file instead of writing them straight into the database file. A server turns it on so that requests can keep reading while another request writes. It still allows only one writer at a time.
- **How it works:** A commit adds the changed pages, the fixed-size blocks SQLite stores data in, to the end of a file ending in -wal. A special commit record marks them as final. The main database file stays untouched for now.

  When a reader starts a transaction, it notes where the log ends at that moment. It uses the newest copy of each page up to that mark and takes the rest from the main file. Later commits land beyond the mark, so the reader keeps a stable snapshot. A small shared-memory file, ending in -shm, helps every connection find pages in the log quickly.

  The log cannot grow forever, so a checkpoint copies its pages back into the main file. By default, SQLite does this automatically when a commit leaves the log at 1000 pages or more.

- **Example:** A shop database holds 100 orders. Connection A begins a report and counts 100. While the report is open, connection B inserts an order, and its commit succeeds at once. A counts again and still gets 100, because its snapshot has not moved. A ends its transaction, counts once more and gets 101. In SQLite's default mode, B could not have finished its commit until A stopped reading.
- **Code:**

  ```text
  -- Once per database file; returns the mode now in effect
  PRAGMA journal_mode=WAL;

  -- Connection A
  BEGIN;
  SELECT count(*) FROM orders;  -- 100

  -- Connection B, while A is still open
  INSERT INTO orders(item) VALUES ('lamp');  -- commits

  -- Connection A
  SELECT count(*) FROM orders;  -- still 100
  COMMIT;
  SELECT count(*) FROM orders;  -- 101
  ```

- **Seen in:**
  - Ruby on Rails: its SQLite adapter sets journal\_mode to WAL by default.
  - Litestream, a backup tool for SQLite: it reads new pages from the log and packages them for copying off the machine.
  - Your own work: a small web app on one machine, where page loads read the database while a background job writes to it.
- **Trade-offs:**
  - Writes still queue. A connection that finds another one writing can get a "database is locked" error (SQLITE\_BUSY), so set a busy timeout.
  - Every process using the database must run on the same machine. WAL does not work over a network filesystem.
  - Readers that overlap without a gap stop the log from being reset, so it can grow without limit. Keep read transactions short.
  - SQLite versions 3.7.0 to 3.51.2 have a rare bug that can corrupt a WAL database when connections write or checkpoint at the same instant. Use 3.51.3 or later, or a patched 3.50.7 or 3.44.6.
- **Alternatives:**
  - _name:_ SQLite rollback journal (DELETE mode); _pros:_ The default: no lasting extra files, and likely faster for transactions above about 100 MB.; _cons:_ A writer must wait for active readers to finish before it can change the database file.; _source:_ <https://sqlite.org/lockingv3.html>
  - _name:_ PostgreSQL; _pros:_ A database server that applications on several machines can reach over the network, with many sessions writing at once.; _cons:_ You have to run and maintain a separate server process instead of opening a file.; _source:_ <https://www.postgresql.org/docs/current/tutorial-arch.html>
  - _name:_ Turso Database; _pros:_ Opens SQLite files in-process and offers BEGIN CONCURRENT for better write throughput.; _cons:_ Has not reached 1.0, and its SQLite compatibility is not yet complete.; _source:_ <https://github.com/tursodatabase/turso>
- **How to use it:** For a server on one machine that reads often and writes in short bursts, I would turn WAL on. Look elsewhere if several machines need the same database or if writes constantly queue. First check your SQLite version, then run the pragma once; the setting stays with the file. Next, choose the synchronous setting: FULL keeps commits through a power cut, while NORMAL is faster but may lose the latest ones without corrupting the database. Finally, check your backups: copying only the main file of a live database can miss commits still in the log.
- **Sources:**
  - Write-Ahead Logging (SQLite): <https://sqlite.org/wal.html> (Mechanism, checkpoints, limits, large transactions and the corruption bug)
  - Pragma statements supported by SQLite: <https://sqlite.org/pragma.html> (Default journal mode, the pragma's return value and synchronous settings)
  - Isolation In SQLite: <https://sqlite.org/isolation.html> (Readers keep an unchanging snapshot)
  - File Locking And Concurrency In SQLite Version 3: <https://sqlite.org/lockingv3.html> (Readers hold up writers in rollback journal mode)
  - ActiveRecord SQLite3Adapter, Rails 8.1 API: <https://api.rubyonrails.org/v8.1.3.1/classes/ActiveRecord/ConnectionAdapters/SQLite3Adapter.html> (Rails sets WAL by default)
  - How Litestream works: <https://litestream.io/how-it-works/> (Litestream copies pages from the log)
  - PostgreSQL: Architectural Fundamentals: <https://www.postgresql.org/docs/current/tutorial-arch.html> (Client/server design and network access)
  - Turso Database repository: <https://github.com/tursodatabase/turso> (Concurrent writes, compatibility and pre-1.0 status)
- **Uncertain:** no

## mixture-of-experts

`comparison`, level 1, 77.4 s. Passed every automatic check that applies.

- **Sense:** Neural network design used in large language models
- **Aliases:**
  - MoE
  - Sparse mixture of experts
  - SMoE
  - Mixture-of-experts model
- **Summary:** Mixture of experts (MoE) is a way to build a neural network so that only a small part of it works on each piece of input. An ordinary "dense" model uses all its parameters (its learned numbers) for every token, the word fragments a language model reads and writes. An MoE model can therefore be very large, yet do about as much calculation per token as a much smaller one.
- **How it works:** A language model is a stack of layers. In most of them, one step is a feed-forward network: a block that processes each token on its own. MoE replaces that single block with many parallel blocks, called experts.

  A small network called the router scores the experts for each token. Only the few best-scoring ones run, and their outputs are combined. The choice is made again at every MoE layer, so two neighbouring words can take different paths. Router and experts are trained together. Left alone, the router would keep picking a few favourites, so training usually adds a push to spread tokens evenly.

  This gives the model two sizes. Active parameters set the calculation per token. Total parameters set the memory, because any expert may be needed next. For a rough memory estimate, multiply total parameters by bytes per parameter: 2 at 16-bit, 0.5 at 4-bit. Then add room for overhead and the conversation itself.

- **Example:** Google's Gemma 4 family (April 2026) offers both designs at similar sizes. The MoE model, 26B A4B, has 25.2 billion parameters. Each MoE layer has 128 experts and runs 8 per token, plus one shared expert that always runs. So about 3.8 billion parameters are active. The dense sibling uses all 30.7 billion, roughly eight times as many.

  The memory gap is far smaller: at 4-bit, Google lists 14.4 GB for the MoE weights and 17.5 GB for the dense ones.

  Quality is close on some tests and not on others. On MMLU Pro, a broad knowledge test, the MoE model scores 82.6% against 85.2%. On Codeforces programming problems its rating is 1718 against 2150.

- **Seen in:**
  - Very large open models: DeepSeek-V4-Pro (2026) has 1.6 trillion parameters but activates 49 billion per token.
  - Local use: Qwen4-35B-A3B (December 2026) activates 3 billion of 35 billion parameters and can run through llama.cpp or on Apple Silicon Macs.
  - Your own work: reading model names. In "35B-A3B", the first number hints at memory and the "A" number at calculation per token.
- **Trade-offs:**
  - Memory is not saved. All experts normally have to be loaded, so a model with 4 billion active parameters does not fit where a 4-billion model would.
  - "Expert" misleads. These are not a lawyer and a coder: studies found they lean towards kinds of tokens or shallow patterns, not whole subjects or languages.
  - Parameter counts do not compare directly. A 35B MoE model should not be assumed to match a 35B dense one.
  - Fine-tuning, or further training on your own data, has historically been harder: a 2023 Hugging Face guide warns of overfitting, where a model memorises its examples.
- **Alternatives:**
  - _name:_ Dense model (such as Qwen3.8-27B); _pros:_ Puts every parameter it holds in memory to work on each token, which suits a single memory-limited GPU and fine-tuning.; _cons:_ Calculation per token grows with the full model size, so it generates more slowly than an MoE model of equal total size.; _source:_ <https://huggingface.co/Qwen/Qwen3.8-27B>
  - _name:_ Model routing (such as model router in Microsoft Foundry); _pros:_ Sends each whole request to one of many separate models, so easy prompts go to cheap ones and you host nothing.; _cons:_ Ties you to a hosted service that charges a routing fee on top of the chosen model's usage.; _source:_ <https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/model-router>
- **How to use it:** If you call a model through an API, ignore the design: compare quality, speed and price. It matters when you run the model yourself. My advice is to choose MoE when you have memory to spare and want speed, or serve many users at once. Choose dense when memory is the tight limit, or when you plan to fine-tune.

  First, work out the memory for the total parameters and drop whatever does not fit. Then run one MoE and one dense model on 20 or so of your own tasks, and compare answers and tokens per second. A clear quality gap on your tasks should outweigh the speed gain.

- **Sources:**
  - Mixture of Experts Explained (Hugging Face): <https://huggingface.co/blog/moe> (Router, load balancing, what experts learn, memory, fine-tuning, when dense fits better)
  - Gemma 4 model card: <https://gemma.ai/models/gemma-4/model-card/> (Parameter counts, expert counts and benchmark scores in the example)
  - Gemma 4 overview: <https://gemma.ai/models/gemma-4/> (Memory figures and the need to load all parameters)
  - Mixtral of Experts (paper): <https://arxiv.org/abs/2401.04088> (Router picks experts per token at every layer and combines their outputs)
  - Switch Transformers (paper): <https://arxiv.org/abs/2101.03961> (Many parameters at a constant computational cost)
  - DeepSeek-V4-Pro model card: <https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro> (1.6 trillion total and 49 billion active parameters)
  - Qwen4-35B-A3B model card: <https://huggingface.co/Qwen/Qwen4-35B-A3B> (35 billion total and 3 billion active parameters)
  - Qwen4 README: <https://raw.githubusercontent.com/QwenLM/Qwen4/main/README.md> (Release date and local running options)
  - Gemma 4 announcement (Google): <https://blog.google/innovation-and-ai/technology/developers-tools/gemma-4/> (MoE aimed at speed, dense at quality and fine-tuning)
- **Uncertain:** no

## rag

`comparison`, level 1, 59.7 s. Failed check: `links`.

- **Sense:** Answering questions from retrieved documents with a language model
- **Aliases:**
  - Retrieval-augmented generation
  - Retrieval augmented generation
  - Grounded generation
- **Summary:** Retrieval-augmented generation (RAG) is a method in which software first searches your documents for relevant passages, then gives them to a language model to write the answer from. For your own documents, this means the model can use files it was never trained on, and you update its knowledge by updating the files. The model itself stays unchanged.
- **How it works:** Preparation happens before anyone asks anything. Software splits each document into chunks, usually no more than a few hundred tokens (word pieces) each. An embedding model turns every chunk into a list of numbers that represents its meaning, and a searchable index stores them.

  When a question arrives, it is converted the same way, and the index returns the chunks closest in meaning. Many systems add keyword search, because embeddings can miss exact strings such as error codes. A second model, called a reranker, may then reorder the results so the best come first.

  Finally, the chosen chunks go into the prompt beside the question, and the language model writes an answer. If the system keeps track of where each chunk came from, it can cite the file. The model sees only what the search returned, so a missed passage usually means a wrong or incomplete answer.

- **Example:** [vendor]'s 2024 write-up uses this question over financial filings: "What was the revenue growth for ACME Corp in Q2 2023?"

  1. The right chunk says: "The company's revenue grew by 3% over the previous quarter." It names neither the company nor the quarter, so search may miss it.
  2. Before indexing, a model adds a short note: the chunk is from ACME's Q2 2023 filing, and the previous quarter's revenue was $314 million.
  3. Search can now match the question to the chunk, and the model can answer: 3%, or roughly $323 million.

  In [vendor]'s tests, adding such notes to both embedding and keyword search cut failed retrievals among the top 20 chunks from 5.7% to 2.9%. Reranking brought that to 1.9%.

- **Seen in:**
  - Uber's Genie answers engineers' questions in Slack and cites internal documents. In 2025 Uber reported 27% more acceptable answers (relative) after upgrading its basic RAG with agents.
  - LinkedIn's customer service team used RAG with a knowledge graph. Its 2024 paper reports a 28.6% lower median time to resolve an issue.
  - Likely in your work: staff asking about HR policies, contracts or product manuals, with a link to the source passage.
- **Trade-offs:**
  - RAG does not guarantee truth. The model can still misread a passage, or answer confidently when search found the wrong one.
  - Messy files hurt. Uber found that PDF loaders often broke tables and bullet points, which damaged both chunking and search.
  - Access rights need design. Without permission checks in the index, an answer can reveal a document the person asking may not open.
  - It needs ongoing care. A 2024 study of three RAG systems concluded that they can only be validated in operation.
- **Alternatives:**
  - _name:_ Long context (whole documents in the prompt); _pros:_ No index to build, and no search step that can miss a passage.; _cons:_ Capped by the context window, up to 1M tokens on most [vendor] models, and accuracy falls as the prompt grows.; _source:_ link withheld
  - _name:_ Agentic search (the model explores files with tools); _pros:_ Reads live files on demand, so there is no index to go stale, and it can follow leads over several steps.; _cons:_ Slower at question time than fetching from a prepared index.; _source:_ link withheld
  - _name:_ Fine-tuning (further training on your examples); _pros:_ Changes how the model behaves: tone, specialist wording and well-defined tasks such as classification.; _cons:_ Knowledge is frozen at training time, and Google advises about 100 labelled examples or more.; _source:_ <https://docs.cloud.google.com/vertex-ai/docs/generative-ai/models/tune-models?authuser=0>
- **How to use it:** Choose RAG when your collection is large, changes often, or needs answers with sources. Skip it for a small, stable set: in 2024 [vendor] suggested simply putting everything in the prompt below 200,000 tokens, about 500 pages.

  First, collect 30 to 50 real questions with their correct source passages (my rule of thumb). Then try a hosted service such as OpenAI's file search, which runs meaning and keyword search and returns file citations. Check whether the right passage was found before you judge the wording. Build your own pipeline only if access rights, file formats or poor results force you to.

- **Sources:**
  - Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks: <https://arxiv.org/abs/2005.11401> (The 2020 paper that introduced RAG: a language model combined with a searchable index)
  - [vendor] page, title and link withheld (Mechanism, ACME example, failure rates and the 200,000-token advice)
  - File search (OpenAI API docs): <https://developers.openai.com/api/docs/guides/tools-file-search> (Hosted RAG with meaning and keyword search and file citations)
  - Enhanced Agentic RAG (Uber): <https://www.uber.com/en-gb/blog/enhanced-agentic-rag/> (Genie, its 2025 results and the PDF problems)
  - RAG with Knowledge Graphs for Customer Service Question Answering: <https://arxiv.org/abs/2404.17723> (LinkedIn's 28.6% lower median resolution time)
  - Seven Failure Points When Engineering a RAG System: <https://arxiv.org/abs/2401.05856> (Validation is only possible in operation)
  - LLM08:2025 Vector and Embedding Weaknesses (OWASP): <https://genai.owasp.org/llmrisk/llm082025-vector-and-embedding-weaknesses/> (The access-rights risk)
  - RAG vs. fine-tuning (Red Hat): <https://www.redhat.com/en/topics/ai/rag-vs-fine-tuning.md> (Fine-tuning suits tone and terminology, but its knowledge goes out of date)
- **Uncertain:** no

## postgres-or-sqlite

`comparison`, level 1, 52.5 s. Passed every automatic check that applies.

- **Sense:** Choosing a database for a small self-hosted web app
- **Aliases:**
  - Postgres vs SQLite
  - SQLite vs PostgreSQL
  - SQLite or Postgres
- **Summary:** For a small web app on one server, start with SQLite; pick PostgreSQL if you already expect many simultaneous writes or more than one app server. Both are free databases you query with SQL. The big difference is that SQLite is a library inside your app that stores data in a file, while PostgreSQL is a separate server program your app connects to.
- **How it works:** Both keep data in tables and use transactions, so a group of changes succeeds or fails as a whole. What differs is who touches the files. With SQLite, your app calls functions that read and write the database file directly. With PostgreSQL, your app sends requests to a running server, which starts one process per connection.

  That shapes how they handle writes. SQLite allows one writer at a time for the whole database, so others must take turns. Its write-ahead log (WAL) mode puts changes in a side file first, so reading and writing can overlap. In PostgreSQL, two ordinary updates usually wait for each other only when they change the same row.

  Memory also decides the fit. PostgreSQL typically reserves 128 MB for its shared cache. On top, each sort or hash step in a query may use 4 MB by default. A rough worst case is 128 MB + 4 MB × steps per query × queries running at once, plus some for each connection. SQLite has no server to feed; its cache lives in your app's memory.

- **Example:** Take an invented booking app with 50 users, each making 200 requests a day. That is 10,000 requests, a tenth of the 100,000 daily hits SQLite's makers call a conservative estimate of what works fine.

  Say one request in ten writes, and each write takes 5 milliseconds. The database is then locked for writing about 5 seconds in the whole day, so clashes are rare and short. Result: SQLite is enough.

  The commands below set it up. The first setting is saved in the file; run the next two each time the app connects. The last line makes a consistent backup while the app runs.

- **Code:**

  ```text
  PRAGMA journal_mode = WAL;    -- once per database
  PRAGMA busy_timeout = 5000;   -- wait up to 5 s for a lock
  PRAGMA foreign_keys = ON;     -- enforce links between tables

  -- backup: the target file must not exist yet
  VACUUM INTO '/backups/app-2026-12-24.db';
  ```

- **Seen in:**
  - n8n, a self-hosted automation tool, stores workflows and credentials in SQLite by default and lets you switch to PostgreSQL.
  - Gitea, a self-hosted Git service, supports both. Its docs say SQLite needs no setup, but advise against it if you expect significant growth.
  - Your own work: an internal dashboard or booking tool for one team, running on one cheap server.
- **Trade-offs:**
  - "Lite" does not mean a toy: SQLite's own site handled 400,000 to 500,000 requests a day in 2015, though only 15–20% touched the database.
  - Keep the SQLite file on a local disk. WAL mode does not work over a network filesystem, and file locking there is often buggy.
  - Copying only the main SQLite file of a running app can lose recent data, because some of it may still sit in the WAL file.
  - Use SQLite 3.51.3 or later, or a patched older branch: earlier versions have a rare WAL bug that can corrupt data.
- **Alternatives:**
  - _name:_ SQLite; _pros:_ Nothing to install, configure or keep running beside your app.; _cons:_ Column types are only advisory unless you declare a table STRICT, so bad data can slip in.; _source:_ <https://www.sqlite.org/quirks.html>
  - _name:_ PostgreSQL; _pros:_ Has richer built-in types and many extensions, such as PostGIS for maps, and can run on a different machine from the app.; _cons:_ You maintain a server: regular minor updates, and a dump or pg\_upgrade for each move to a new major version.; _source:_ <https://www.postgresql.org/support/versioning/>
  - _name:_ MariaDB; _pros:_ Also a server, designed as a drop-in replacement for MySQL, so it suits apps built for MySQL, such as WordPress.; _cons:_ Brings server upkeep like PostgreSQL's; in my view, a new app gains little from it without a MySQL need.; _source:_ <https://mariadb.org/about/>
- **How to use it:** Choose SQLite if the app runs on one machine and writes are short. Choose PostgreSQL if several servers must share the data, many processes write at the same instant, or you need one of its extensions. If you are installing someone else's app, follow its documentation.

  First, estimate your daily requests and how many write. Then set up backups and test restoring one. Repeated "database is locked" errors, even with a timeout set, are a sign to shorten your write transactions or move. Moving later takes work, because the two SQL dialects differ, so go straight to PostgreSQL if you already know you will outgrow one server.

- **Sources:**
  - Appropriate Uses For SQLite: <https://www.sqlite.org/whentouse.html> (Traffic figures, one writer at a time, when to use a server database)
  - SQLite: Write-Ahead Logging: <https://www.sqlite.org/wal.html> (WAL behaviour, network filesystem limit, copying files, the 2026 bug fix)
  - PostgreSQL: Architectural Fundamentals: <https://www.postgresql.org/docs/current/tutorial-arch.html> (Client/server model and one process per connection)
  - PostgreSQL: Resource Consumption: <https://www.postgresql.org/docs/current/runtime-config-resource.html> (Memory defaults of 128 MB and 4 MB)
  - PostgreSQL: Explicit Locking: <https://www.postgresql.org/docs/current/explicit-locking.html> (Row locks block only writers and lockers of the same row)
  - SQLite: VACUUM: <https://www.sqlite.org/lang_vacuum.html> (Consistent backup of a live database with VACUUM INTO)
  - PostgreSQL: About: <https://www.postgresql.org/about/> (Data types and extensions, including PostGIS)
  - n8n: Choose n8n's database: <https://docs.n8n.io/deploy/host-n8n/configure-n8n/choose-n8ns-database> (SQLite as default, PostgreSQL as an option)
  - Gitea: Database Preparation: <https://docs.gitea.com/installation/database-prep> (Support for both and the warning about growth)
- **Uncertain:** no

## local-llm-runners

`comparison`, level 1, 82.0 s. Passed every automatic check that applies.

- **Sense:** Apps that run AI language models on your own computer
- **Aliases:**
  - local LLM apps
  - local inference tools
  - local LLM runtimes
  - on-device LLM tools
- **Summary:** For a first model on a laptop, start with LM Studio if you want a chat window, or Ollama if you want to call the model from code. Both are local runners: programs that load a large language model (LLM) and run it on your own machine, so it can work offline. The runner matters less than your memory, which decides how good a model you can use.
- **How it works:** All runners do the same job. They download a file of weights, the numbers a model learned in training, and load it into memory. An engine then generates text piece by piece. The file is usually quantized: its numbers are stored with fewer bits, which shrinks it at some cost in accuracy.

  The engine is often shared. Ollama, LM Studio and Jan all use llama.cpp, and on Apple Silicon Macs they can also use Apple's MLX. So expect similar answers from the same model file with the same settings. What really differs is the layer on top: a window or a terminal, open or closed code, and how many settings you see.

  To check fit, multiply the billions of parameters by the bits per weight and divide by 8. That gives the rough size in GB. Then leave room for the system and for the context, the text the model keeps in view. If the model does not fit in graphics memory, part of it runs on the CPU, usually much slower.

- **Example:** Take a laptop with 16 GB of memory and Gemma 4 12B. The common 4-bit format, Q4\_K\_M, uses about 4.9 bits per weight. So 12 × 4.9 / 8 gives about 7.4 GB, and Ollama lists that download at 8.0 GB. It should fit, with about half the memory left for the system and context.

  The 8-bit version is 13 GB, which is too tight here. The 16-bit one is 24 GB and cannot fit. With 8 GB of memory, drop to the smaller E2B version, 4.6 GB at 4-bit.

  With Ollama installed, the first command below downloads the model and opens a chat. The second, run in another terminal, shows whether it sits on the graphics chip or has spilled to the CPU.

- **Code:**

  ```text
  ollama run gemma4:12b-it-q4_K_M
  ollama ps
  ```

- **Seen in:**
  - Private documents: LM Studio can chat with your files offline, which suits contracts or notes you may not upload.
  - Coding tools: Ollama can launch agents such as [vendor] Code, Codex CLI or OpenCode on top of its models.
  - Prototyping: a script calls the runner's local address instead of a paid online service, so test runs carry no per-request fee.
- **Trade-offs:**
  - Models that fit a laptop are generally weaker than the big hosted ones. Expect this most on long reasoning and large coding tasks.
  - Long texts cost extra memory. A model may advertise 256K tokens of context, yet your laptop may hold only a fraction of that.
  - A local app is not always local: Ollama and Jan can also connect to cloud models. Check which model is selected before pasting private text.
  - Older Macs are a poor fit: LM Studio does not support Intel Macs, and Jan 0.8.8 lists local models not running on them as a known issue.
- **Alternatives:**
  - _name:_ LM Studio; _pros:_ Finds, downloads and chats with models in one desktop window, with no terminal; free at home and at work since July 2025.; _cons:_ The app is proprietary, so you cannot inspect or modify it; 16 GB of memory is recommended.; _source:_ <https://lmstudio.ai/download>
  - _name:_ Ollama; _pros:_ One command gets a model running, and a local API lets your scripts and other apps use it.; _cons:_ Below 24 GiB of graphics memory it defaults to a 4K-token context, so long inputs need a changed setting.; _source:_ <https://github.com/ollama/ollama/releases>
  - _name:_ Jan; _pros:_ Offers a ChatGPT-style window like LM Studio, but is open source under Apache 2.0.; _cons:_ Its memory guide is demanding: about 16 GB for 7B models and 32 GB for 13B on a Mac.; _source:_ <https://github.com/janhq/jan/releases>
  - _name:_ llama.cpp; _pros:_ Gives you the engine directly, with new builds and fine-grained settings before the apps wrap them.; _cons:_ You work from the command line and choose model files and settings yourself, which is harder for a beginner.; _source:_ <https://github.com/ggml-org/llama.cpp>
- **How to use it:** First check your memory: graphics memory on a PC, total memory on an Apple Silicon Mac. Then install one runner and try a 4-bit model that takes up about half of it. Test it on five of your real tasks before trying others.

  Move to Jan if open code matters, or to llama.cpp once you need finer control. Skip vLLM for now: it is well known, but built for high-throughput serving, such as a team sharing a GPU server. If no model that fits handles your tasks well, use a hosted model instead.

- **Sources:**
  - llama.cpp quantization README: <https://github.com/ggml-org/llama.cpp/blob/master/tools/quantize/README.md> (Bits per weight, accuracy loss, and memory need equal to file size)
  - Gemma 4 tags in the Ollama library: <https://ollama.com/library/gemma4/tags> (Download sizes and context limits in the example)
  - Ollama docs: Context length: <https://docs.ollama.com/context-length> (Default context by graphics memory, and checking for CPU use)
  - Ollama docs: Quickstart: <https://docs.ollama.com/quickstart> (Run command, local API, coding agents and cloud models)
  - LM Studio docs: <https://lmstudio.ai/docs/app> (Engines, offline use and document chat)
  - LM Studio system requirements: <https://lmstudio.ai/docs/app/system-requirements> (Recommended memory and no Intel Mac support)
  - LM Studio is free for use at work: <https://lmstudio.ai/blog/free-for-work> (Free at home and at work since July 2025)
  - LM Studio app terms: <https://lmstudio.ai/app-terms> (Proprietary licence that bars modification)
  - Jan repository: <https://github.com/janhq/jan> (Apache 2.0 licence, engine, cloud links and memory guide)
  - vLLM documentation: <https://docs.vllm.ai/en/latest/> (vLLM's focus on serving throughput)
- **Uncertain:** no

## goodharts-law

`concept`, level 1, 77.6 s. Passed every automatic check that applies.

- **Sense:** Why measures fail once they become targets
- **Aliases:**
  - Goodhart's Law
  - Goodhart effect
  - Goodharting
- **Summary:** Goodhart's law says: "When a measure becomes a target, it ceases to be a good measure." Anthropologist Marilyn Strathern wrote that wording in 1997; the idea comes from economist Charles Goodhart, writing about UK monetary policy in 1975. The point is that a number can describe reality well until people are pushed to move it.
- **How it works:** You usually care about something hard to measure, such as customer loyalty. So you track a stand-in, called a proxy, such as products per customer. The proxy works because, in normal conditions, it moves together with the goal.

  Pressure changes that. Once pay or ranking depends on the proxy, any action that raises it is rewarded, whether or not it helps the goal. The cheapest actions are often the ones that skip the goal. Goodhart's own version says it more formally: "Any observed statistical regularity will tend to collapse once pressure is placed upon it for control purposes."

  Nobody has to cheat. If you pick the top scorers on an imperfect measure, you also pick those who were lucky or whom the measure flatters. Pushing a system to extremes can also take it where the old link no longer holds.

- **Example:** Wells Fargo wanted existing customers to buy more of its products.

  1. The measure: new accounts and cards per employee, which could signal satisfied customers.
  2. The target: staff had sales targets and earned bonuses for enrolling customers.
  3. The response: employees secretly opened accounts, moved customers' money to fund them and invented email addresses for online banking.
  4. The result: the bank's own analysis found about 1.5 million deposit accounts and 565,000 credit card applications that may not have been authorized. In September 2016 a US regulator, the Consumer Financial Protection Bureau, fined it $100 million.
     The count went up, but it no longer showed what customers wanted.

- **Seen in:**
  - University grading: Strathern noted that the more a 2.1 (upper second-class) degree becomes an expectation, the worse it separates one student from another.
  - AI training: OpenAI described in 2022 how optimizing a model too hard against a learned score of human preference eventually makes the true objective worse.
  - Your own team: if closed tickets become a goal, expect tickets to be split up or closed early.
- **Trade-offs:**
  - It is not a case against measuring. The trouble comes from the pressure put on a number, so the same metric can be safe on a dashboard and harmful in a bonus plan.
  - It is a tendency, not a precise law: it does not tell you when a metric will fail or by how much.
  - The name covers several different failures. A 2018 paper separates four, and gaming by people is only one, so stricter policing will not fix them all.
- **Alternatives:** _empty_
- **No alternatives:** It is an observation about what happens to measures under pressure, not a tool or method that anyone chooses.
- **How to use it:** Apply it whenever a number is about to decide pay, ranking or automatic optimization. First ask: what is the laziest way to raise this number without helping the goal? If the answer is easy and tempting, do not attach rewards to it yet.

  If you still need a target, my advice is to pair it with a measure that would suffer from gaming, such as reopened tickets beside closed ones. Regularly compare it with direct evidence, such as complaints or a sample checked by hand. When the number improves and the evidence does not, change the target. Worry less when the number is only used to learn, or is very close to the goal itself.

- **Sources:**
  - Strathern, 'Improving ratings': audit in the British University system (1997), full text: <https://archive.org/stream/ImprovingRatingsAuditInTheBritishUniversitySystem/%27Improving%20ratings%27-%20audit%20in%20the%20British%20University%20system_djvu.txt> (The best-known wording, the credit to Goodhart and the degree example)
  - Manheim and Garrabrant, Categorizing Variants of Goodhart's Law: <https://ar5iv.labs.arxiv.org/html/1803.04585> (Goodhart's 1975 wording and the four kinds of failure)
  - CFPB fines Wells Fargo $100 million (September 8, 2016): <https://www.consumerfinance.gov/archive/newsroom/consumer-financial-protection-bureau-fines-wells-fargo-100-million-widespread-illegal-practice-secretly-opening-unauthorized-accounts/> (Targets, account numbers, methods and fine in the example)
  - OpenAI, Measuring Goodhart's law: <https://openai.com/index/measuring-goodharts-law/> (Over-optimizing a proxy in AI training)
  - Goodhart's law, Wikipedia: <https://en.wikipedia.org/wiki/Goodhart%27s_law> (That Goodhart's 1975 paper was about UK monetary policy)
- **Uncertain:** no

## idempotency

`concept`, level 1, 54.3 s. Passed every automatic check that applies.

- **Sense:** Safe-to-repeat operations in APIs and distributed systems
- **Aliases:**
  - idempotence
  - idempotent operation
  - idempotent request
- **Summary:** Idempotency means that doing an operation several times leaves the same result as doing it once. A payment API asks for an idempotency key, a unique ID for one intended payment, so it can recognise a retry and avoid charging the customer again.
- **How it works:** The problem is a lost reply. If the connection drops, the client cannot tell whether the payment failed or only the answer did. Some operations are safe to repeat anyway: "set the status to paid" ends the same way each time. "Charge $50" does not, so it needs a key.

  The client creates a random key for each intended payment, saves it before sending, and uses it for every retry of that payment. A new payment gets a new key.

  The server records the key, ideally with a fingerprint (a short hash) of the request, and later the result. If the key is new, it does the work. If the key is finished, it returns the stored result. If the first attempt is still running, it refuses the second. Claiming the key must be one indivisible step, such as inserting it under a unique database constraint. With "check, then insert", two simultaneous requests can both find nothing and both charge.

- **Example:** An illustrative shop charges $50 for order 1001.

  1. It saves key 7f3a with the order and sends the request below.
  2. The server claims 7f3a, charges the card and stores "payment 88, succeeded".
  3. The reply is lost, and the shop times out.
  4. The shop sends the same request with 7f3a.
  5. The server finds the key and returns "payment 88, succeeded" without touching the card.
     Result: two requests, one $50 charge. Had the shop made a new key at step 4, the customer would have paid $100.

- **Code:**

  ```text
  POST /payments
  Idempotency-Key: 7f3a

  {"order": 1001, "amount": 5000, "currency": "usd"}
  ```

- **Seen in:**
  - Stripe's API v1 accepts keys on all POST requests, so a create or update can be retried after a connection error.
  - Receiving webhooks: Stripe may deliver an event more than once, and advises logging processed event IDs and skipping repeats.
  - Background jobs: Temporal, a workflow engine, recommends idempotent steps because a worker can crash after doing the work but before reporting it.
- **Trade-offs:**
  - Keys expire. Stripe's API v1 may remove them once they are 24 hours old; a later retry then counts as a new request.
  - It does not mean "same reply" or "it will succeed". Stripe's API v1 replays a stored 500 error too.
  - The key identifies the intent, not the content. Reusing it with a different amount should produce an error, not a second payment.
  - The server must store keys and handle crashes midway. An outside action, such as an email, needs its own protection.
- **Alternatives:**
  - _name:_ Conditional requests (If-Match); _pros:_ Also stops one person overwriting another's change: the server acts only if the version you read is still current.; _cons:_ Needs an existing resource with a version tag, so it fits edits better than new payments.; _source:_ <https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/If-Match>
  - _name:_ Deduplicating queue (Amazon SQS FIFO); _pros:_ The queue drops repeated sends for you and keeps messages in order.; _cons:_ Covers resends only within a 5-minute window, and does not protect a card charge made outside the queue.; _source:_ <https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html>
  - _name:_ Look up the outcome before retrying; _pros:_ Works without key support, if the service lets you find the earlier operation.; _cons:_ Slower and harder to automate; a request still in progress may not show up yet.; _source:_ <https://docs.stripe.com/error-low-level>
- **How to use it:** Send a key whenever a repeat would cost money or create a duplicate. Skip it for plain reads, and for writes that are already safe to repeat.

  First, store a random key, such as a version 4 UUID, beside the order before calling the API. Reuse it after timeouts and page reloads. Then read the provider's rules on expiry and errors. If the outcome is still unknown when the key may have expired, stop retrying and check the payment's status. Test it by sending the same request twice and confirming there is one charge.

- **Sources:**
  - Idempotent requests, Stripe API Reference: <https://docs.stripe.com/api/idempotent_requests> (Key purpose, stored results including 500s, 24-hour removal, parameter check)
  - Advanced error handling, Stripe: <https://docs.stripe.com/error-low-level> (Retrying with the same saved key, and checking unknown outcomes)
  - The Idempotency-Key HTTP Header Field, IETF draft: <https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/> (Definition, fingerprints, and errors for reused or in-progress keys)
  - RFC 9110: HTTP Semantics: <https://www.rfc-editor.org/rfc/rfc9110.html> (Idempotent methods and when automatic retries are safe)
  - INSERT, PostgreSQL documentation: <https://www.postgresql.org/docs/current/sql-insert.html> (Handling a key conflict under a unique constraint)
  - Receive Stripe events in your webhook endpoint: <https://docs.stripe.com/webhooks> (Duplicate events and logging event IDs)
  - Activity Definition, Temporal: <https://docs.temporal.io/activity-definition> (Idempotent steps and the worker crash case)
- **Uncertain:** no

## flashcards-app

`report`, level 1, 114.7 s. Failed check: `links`.

- **Sense:** Flashcard app for learning English vocabulary, assumed here to be for Russian speakers
- **Aliases:**
  - English flashcard app
  - Vocabulary cards app
  - Spaced repetition app for English
  - Карточки для изучения английского
  - Приложение для изучения английских слов
- **Summary:** The idea is an app that teaches English through cards: a word or phrase on one side, its meaning on the other, shown again just before you forget it. I assume Russian-speaking learners, because the note is in Russian. The method is well supported and the code is easy, but the market is crowded and ReWord already does almost exactly this. I would not build another general word app. Test one narrow deck for one group first, and write an app only if people keep coming back.
- **Background:** The learning method is sound. A 2022 meta-analysis of 48 experiments found that spacing out practice has a medium-to-large effect on second language learning. Longer gaps beat shorter ones on delayed tests. A separate 2022 review covered 32 studies of word cards: 24 showed a positive effect and 8 showed no change.

  The hard part is keeping people. A study of adults using the Mango Languages app counted 797 dropouts, and about 43% of them left within three months. Scheduling is largely solved: FSRS, a free algorithm that predicts when you will forget a card, has open code under the permissive MIT licence.

  Content needs more care. The New General Service List offers 2,809 common words that cover about 92% of most general English texts. Tatoeba offers example sentences, by default under a licence that requires credit. Good translations, audio and choice of meaning still take editing. I found no clear gap for a general word app. A narrow one may exist, such as phrases for one job or one exam, but that is my guess and needs testing.

- **Example:** Take a deck for job interviews; the numbers here are invented except where noted. The front shows a Russian prompt meaning "I was responsible for the launch". The learner says the English aloud, flips the card, hears the audio and taps "Good". The card returns after 3 days, then 10, then 30. If they forget, it returns the same day.

  Now the workload. Anki's manual says 20 new cards a day leads to roughly 200 reviews a day. At 6 seconds each, that is 20 minutes daily. With 5 new cards, the same ratio gives about 50 reviews, or 5 minutes. A small daily limit is therefore a core design choice, not a detail.

- **Existing:**
  - _name:_ ReWord; _pros:_ The closest match: ready English word sets for Russian speakers, your own words, spaced repetition and offline use.; _cons:_ The free version limits words per day; the developer lists the full version at $15.99 for one year.; _source:_ <https://apps.apple.com/ru/app/%D0%B0%D0%BD%D0%B3%D0%BB%D0%B8%D0%B9%D1%81%D0%BA%D0%B8%D0%B9-%D1%8F%D0%B7%D1%8B%D0%BA-%D1%81-reword/id1324697387>
  - _name:_ Anki; _pros:_ Free and open source on desktop and Android, with free sync, add-ons and full control over cards and timing.; _cons:_ You must find, import or make decks yourself, and the official iPhone app is a paid purchase.; _source:_ <https://apps.ankiweb.net/>
  - _name:_ Duolingo; _pros:_ Game-like lessons with rewards that also train listening, speaking and grammar; 649,000 ratings in the Russian App Store.; _cons:_ Built around set lessons, so it suits a learner with their own word list less well (my reading of its store page).; _source:_ <https://apps.apple.com/ru/app/duolingo/id570060128>
  - _name:_ Lingualeo; _pros:_ Learners translate unknown words inside texts and videos and save them to a personal dictionary for training.; _cons:_ Only the first 200 words are free, and recent RuStore reviews complain about login and sync faults.; _source:_ <https://www.rustore.ru/catalog/app/com.lingualeo.android>
- **Approaches:**
  - _name:_ A deck, not an app; _tradeoff:_ Write the cards in a spreadsheet and import them into Anki, which accepts text files, audio and HTML. This tests the content with almost no code. You do not control the experience, and learners must install Anki first.
  - _name:_ Telegram Mini App; _tradeoff:_ A web app that opens inside Telegram, with sign-in and reminders through a bot. Nothing to install, so it is quick to try. You depend on one platform, and digital goods must be sold in Telegram Stars, its own currency.
  - _name:_ Own web or mobile app on FSRS; _tradeoff:_ The ts-fsrs library handles scheduling, so you focus on cards and design. You own the product and the data. You also take on sync, offline use, store review, payments and support.
  - _name:_ Fork of AnkiDroid; _tradeoff:_ You start from a mature Android app. Its code is mainly under GPL-3.0, with an AGPL-3.0 back end, so a version you distribute must stay open source. The large codebase is also harder to simplify for beginners.
- **Recommendation:** Start with a deck of 100 to 200 phrases for one group you can reach, such as nurses or developers preparing for interviews. Your edge would be the choice of phrases, not the card mechanics. If the deck holds people, move it to a Telegram Mini App, then consider a store app. If you only want to learn English yourself, use ReWord or Anki and build nothing. As a coding exercise, a simple version is a fine project. I would change my mind about a general app if you already had a large audience or exclusive content.
- **Risks:**
  - Market: at launch, a general app competes with free or cheap products that have years of ratings. Without a niche, people have little reason to switch.
  - Retention: once the novelty fades, missed days pile up into a backlog of reviews and learners quit.
  - Content licence: when you publish, share-alike terms on the New General Service List and Wiktionary can reach material you adapt from them. Tatoeba audio has separate licences, some non-commercial.
  - Payments: Google Play says its billing is paused for users in Russia, so selling there needs another route from the first paid version.
  - Store review and privacy: Apple can reject apps it cannot tell apart from widely available ones. Accounts and learning history also bring personal data duties once you store them.
- **First steps:**
  - Use ReWord and Anki for a week each. Write down what fails for your chosen group. If nothing does, stop here.
  - Interview 8 to 10 people from that group. Go on only if at least 5 already try to learn such phrases and can show you how.
  - Make 100 cards with checked translations, audio and one example each. Record the source and licence of every item.
  - Give the deck to 20 people for four weeks. As my rule of thumb, go on if 8 or more still review in week four; stop or change the niche if fewer than 4 do.
  - Before coding, ask those who stayed to prepay a small sum. If at least 3 pay, build the smallest Mini App: cards, scheduling, reminders and a daily limit.
- **Gaps:**
  - Who exactly is the app for? The note does not state the country, level, age or whether it should earn money.
  - How many people pay for ReWord and similar apps, and how long do they stay? I found no public figures.
  - May the Oxford 3000 and 5000 word lists be reused in a new app? The publisher's page would not open.
  - What does Quizlet's free plan allow today? Its price and help pages would not open, so it is left out of the comparison.
  - Which payment route works best for buyers in Russia, and what do local data laws require? I did not research this.
- **Sources:**
  - The Effects of Spaced Practice on Second Language Learning: A Meta-Analysis (British Library record): <https://eld.bl.uk/catalog/100152978253_0x000001> (Effect of spacing, 48 experiments, longer versus shorter gaps)
  - Review of word card studies (PMC9485613): <https://pmc.ncbi.nlm.nih.gov/articles/PMC9485613> (32 word card studies: 24 positive, 8 no change)
  - Acceptance and engagement patterns of mobile-assisted language learning: A survival analysis: <https://www.cambridge.org/core/journals/studies-in-second-language-acquisition/article/acceptance-and-engagement-patterns-of-mobileassisted-language-learning-among-nonconventional-adult-l2-learners-a-survival-analysis/C1186B329F808A11DDF2C748E77FD1EE> (Dropout figures for Mango Languages users)
  - New General Service List: <https://www.newgeneralservicelist.com/new-general-service-list> (2,809 words, about 92% coverage, share-alike licence)
  - ts-fsrs repository: <https://github.com/open-spaced-repetition/ts-fsrs> (Ready scheduling library under the MIT licence)
  - Anki Manual: Deck Options: <https://docs.ankiweb.net/deck-options.html> (20 new cards a day means roughly 200 reviews a day)
  - Anki Manual: Importing text files: <https://docs.ankiweb.net/importing/text-files.html> (Import of text, audio and HTML into Anki)
  - Tatoeba: Terms of use: <https://tatoeba.org/en/terms_of_use> (Licences of example sentences and audio)
  - Telegram: Payments for digital goods with Stars: <https://core.telegram.org/bots/payments-stars> (Digital goods must be sold in Telegram Stars)
  - Google Play Console Help: billing in Russia: <https://support.google.com/googleplay/android-developer/answer/11950272?hl=en> (Google Play billing is paused for users in Russia)
  - Apple App Review Guidelines: <https://developer.apple.com/app-store/review/guidelines/> (Rule against apps indistinguishable from existing ones)
  - AnkiDroid repository: <https://github.com/ankidroid/Anki-Android> (GPL-3.0 and AGPL-3.0 licences for a fork)
- **Uncertain:** no

## grocery-price-tracker

`report`, level 1, 106.1 s. Passed every automatic check that applies.

- **Sense:** Self-hosted app that turns grocery receipts into a price history per product and store
- **Aliases:**
  - grocery price book
  - grocery receipt tracker
  - personal grocery price history
- **Summary:** The idea is an app on your own server that reads grocery receipts and shows what each product cost, where and when. It suits households that want this history without handing it to a shopping app. Several small open projects already do almost exactly this, so the basic idea is not new. The hard part is recognising the same product behind different receipt texts. I recommend trying an existing project on your own receipts first, then adding only what is missing for your stores.
- **Background:** Reading a receipt takes two steps: get the lines off the paper, then decide which product each line means. Neither is solved. In ReceiptBench, a 2026 test on 10,656 receipt images, Gemini-3-Pro scored 0.58 out of 1 on line items, against 0.74 overall. The set covers receipts in general and is 98% English, so your results may differ.

  The second step suffers from store shorthand. A small 2020 study used 65 receipts from one US chain. Its best text search found the right product for 79% of lines across all receipts. A line such as "CA REDEM VAL" (a bottle deposit) looks nothing like its catalogue name.

  The main data is your own receipts, so you need no outside licence to start. Open Prices, from Open Food Facts, offers shared price data under the Open Database License (ODbL). It asks users to credit the source and not to mix in data they cannot release as open data.

  I found no clear gap in the core idea. What seems open is narrower: good support for a particular country's stores, and photo reading that is both local and reliable.

- **Example:** All names and numbers here are invented. In March, store A prints "BTR UNSLT 250G 2.49". You link that text to the product "unsalted butter", 250 g. The app stores 9.96 per kg. In April, store B prints "UNSALTED BUTTER 2.19". The line gives no size, so the app asks, and you enter 200 g. That is 10.95 per kg.

  The second pack looks 0.30 cheaper but costs about 10% more per kg. Next time, both texts are recognised without asking, because the app remembers each link per store.

- **Existing:**
  - _name:_ Shopping Receipt Analysis (fork of Receipt Box); _pros:_ Closest match: reads photos and PDFs, waits for your approval, then learns each store's product names. MIT licence.; _cons:_ Reading needs an OpenAI-compatible service, the currency is fixed to EUR, and the newest commits I saw date from October 2026.; _source:_ <https://github.com/alimnaqvi/shopping-receipts-analysis>
  - _name:_ Shop (sunday-studio); _pros:_ Reads photos on your own machine and flags receipts that do not add up to the printed total.; _cons:_ Built for Dutch receipts, needs about 4 GB of spare memory, and its licence bars commercial use.; _source:_ <https://github.com/sunday-studio/shop>
  - _name:_ Receipt Radar; _pros:_ Reads the text inside digital receipt PDFs from Kaufland, REWE and EDEKA, so no photo reading is needed for them.; _cons:_ German receipts only, one user, and you must export each PDF by hand.; _source:_ <https://github.com/andrecedik/receipt-radar>
  - _name:_ Grocy with Pantry Raider; _pros:_ Grocy is a mature household stock system with a price chart per store; Pantry Raider adds prices from receipt photos.; _cons:_ You run a whole pantry system to get prices, and Pantry Raider is a beta with a non-commercial licence.; _source:_ <https://github.com/Syracuse3DPrintingOrg/PantryRaider>
- **Approaches:**
  - _name:_ Extend an existing project; _tradeoff:_ You get storage, charts and a review screen at once. In return you accept its technology, its licence and the risk that a single maintainer stops.
  - _name:_ Parse digital receipts only; _tradeoff:_ Text from a PDF avoids most reading errors and runs on a small server. Each store needs its own parser, which can break when the layout changes, and paper receipts are left out.
  - _name:_ Send photos to a cloud vision model; _tradeoff:_ One prompt can cover many layouts with little code. You pay per use, and your shopping data leaves the server.
  - _name:_ Read photos with a local model; _tradeoff:_ Receipts stay at home and there is no fee per scan. It needs stronger hardware, and you should expect more corrections by hand.
- **Recommendation:** Do not start from scratch. Run Shopping Receipt Analysis if a cloud model is acceptable, or one of the store-specific projects if you shop in its country. Then contribute what your stores need: a parser, a currency or a local reading option. I would build a new app only if none reads your receipts after a fair trial, or if you want the learning project. If your main stores offer digital receipts, start with those and treat photos as a later extra.
- **Risks:**
  - Wrong prices that look right: ReceiptBench saw models change line prices so the sum matched the total. A sum check alone will not catch this, so keep the image and a review step.
  - Upkeep: if checking a receipt takes minutes, people stop after a few weeks and the history has holes.
  - Privacy: receipts show habits, places and times. This bites when photos go to a cloud model, or when an app without a login is reachable from the internet.
  - Licence: non-commercial terms on some of these projects block a paid version. ODbL terms matter once you combine or publish shared price data.
  - Market: free projects already cover the core, so a paid product would need a clear extra, such as excellent support for one country.
- **First steps:**
  - Collect 20 recent receipts from your two or three main stores. Note which stores offer a digital version.
  - Type 10 products you buy often into a spreadsheet with date, store, price and size. Stop here if the comparison would not change where or when you buy.
  - Load the 20 receipts into the closest existing project. Count wrong prices, wrong products and minutes spent per receipt.
  - As my rule of thumb, go on if at least 90% of lines are right before correction and review takes under two minutes. Otherwise try digital receipts or another reader.
  - Use it for six weeks. Write code only for the problem that annoyed you most, and offer it to the project first.
- **Gaps:**
  - Which country, stores and currency do you need? The note does not say, and this decides which project fits.
  - How accurate are these projects on real grocery receipts? I read their pages but ran none of them, and found no independent test.
  - How much money does a household save with such a history? I found no figure I could confirm.
  - How many people use these projects? The three receipt trackers showed two GitHub stars at most or no count I could confirm, so long-term support is uncertain.
  - What do your stores' terms say about exporting digital receipts automatically? I did not check any store.
- **Sources:**
  - From Recognition to Reasoning: Benchmarking and Enhancing MLLMs on Real-World Receipt Document Understanding: <https://arxiv.org/html/2605.22413> (Line-item scores, dataset size and altered prices)
  - Understanding Scanned Receipts: <https://arxiv.org/html/2005.01828.pdf> (Matching receipt shorthand to products, 79% result)
  - alimnaqvi/shopping-receipts-analysis: <https://github.com/alimnaqvi/shopping-receipts-analysis> (Features and licence of the closest match)
  - Shopping Receipt Analysis: receipt uploads: <https://github.com/alimnaqvi/shopping-receipts-analysis/blob/main/docs/receipt-uploads.md> (Model provider, approval step, learned names, EUR only)
  - Shopping Receipt Analysis: commits: <https://github.com/alimnaqvi/shopping-receipts-analysis/commits/main> (Date of the newest commits)
  - sunday-studio/shop: <https://github.com/sunday-studio/shop> (Local reading, Dutch receipts, memory and licence)
  - andrecedik/receipt-radar: <https://github.com/andrecedik/receipt-radar> (PDF parsing, German stores and limits)
  - Syracuse3DPrintingOrg/PantryRaider: <https://github.com/Syracuse3DPrintingOrg/PantryRaider> (Receipt prices written to Grocy, beta status, licence)
  - Grocy changelog: <https://grocy.info/changelog> (Price chart per store and current maintenance)
  - Open Prices: data guide: <https://openfoodfacts.github.io/open-prices/guides/data/> (Open price data and its licence terms)
- **Uncertain:** no

## though

`vocabulary`, level 1, 6.6 s. Passed every automatic check that applies.

- **Sense:** "however" or "although": adds a contrast
- **Aliases:**
  - tho (informal texting)
- **Translation:** however, but (at the end or middle of a sentence); although (before a clause)
- **Part of speech:** adverb
- **Difficulty:** medium
- **Examples:**
  - _text:_ The hotel was tiny. The breakfast was great, though.; _translation:_ The hotel was tiny, but the breakfast was great. (adverb, like "however")
  - _text:_ Though it was raining, we walked home.; _translation:_ Although it was raining, we walked home. (conjunction, like "although")
  - _text:_ "I can't come on Friday." "You're free on Saturday, though, right?"; _translation:_ "I can't come on Friday." "But you're free on Saturday, right?"
- **Model sentences:**
  - It's expensive. It's worth it, though.
  - Even though I was tired, I finished the report.
- **Mistake:** Don't add "but" after a "though" clause: say "Though it was late, we stayed", not "Though it was late, but we stayed". Also, only "though" can end a sentence, not "although". Don't confuse it with "through", "thought" or "tough"; it rhymes with "go".
- **Sources:** _empty_
- **Uncertain:** no

## bite-the-bullet

`vocabulary`, level 1, 6.3 s. Passed every automatic check that applies.

- **Sense:** Finally do something unpleasant you have been putting off
- **Aliases:** _empty_
- **Translation:** to force yourself to do something hard or unpleasant because it can't be avoided
- **Part of speech:** idiom
- **Difficulty:** medium
- **Examples:**
  - _text:_ I hate going to the dentist, but I finally bit the bullet and made an appointment.; _translation:_ I dreaded the dentist and kept delaying, but I made myself book a visit.
  - _text:_ Our car keeps breaking down. We should just bite the bullet and buy a new one.; _translation:_ Buying a new car is expensive, but we should accept that and do it now.
- **Model sentences:**
  - I finally bit the bullet and told my boss I was leaving.
  - You'll have to bite the bullet and pay for the repairs.
- **Mistake:** Keep the wording fixed: "bite the bullet", not "bite a bullet" or "bite the bullets". The past tense is "bit", not "bited". Don't use it for pleasant choices, and don't confuse it with "dodge a bullet", which means to narrowly avoid something bad.
- **Sources:** _empty_
- **Uncertain:** no
