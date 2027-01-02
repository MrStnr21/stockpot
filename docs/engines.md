# Engines

How stockpot talks to language models: the contract every engine implements, the card formats and
depth levels an engine must answer in, the suggestion schema, how a prompt is put together, which
links a card may carry, what leaves the instance for a private note, which engine runs which task,
and what the agent command, Gemini and the OpenAI-compatible engine do. The [architecture](architecture.md#the-engine-contract-boundary) explains where these pieces
live; this page records what they are. Paths are relative to `packages/app/`.

## The contract

[`src/server/engines/contract.ts`](../packages/app/src/server/engines/contract.ts) defines three
tasks:

| Task       | What it does                                                        | Default timeout |
| ---------- | ------------------------------------------------------------------- | --------------- |
| `suggest`  | Proposes one to three categories, and senses, while a note is typed | 3 s             |
| `explain`  | Writes a card in a category's format, at a depth level              | 3 min           |
| `research` | Writes a long report on an idea, searching widely                   | 15 min          |

The timeouts are starting values; [Measured](#measured) has the latencies seen so far. A suggestion
that misses its timeout is dropped, and capture is left with what history gives.

### Input

Every call carries:

- **`note`**: the term (the normalized text), the note as typed, its context ("where I saw it"),
  a saved link, and the private flag. A private note carries only the term (see
  [Privacy](#privacy));
- **`language`**: the card language from settings, as an ISO 639-1 code;
- **`output`**: the format to answer in: its id, its instructions, the Valibot schema that validates
  the answer and the JSON Schema derived from it (see [Formats](#formats)).

`suggest` adds the owner's categories to choose from (id, name, a hint). `explain` and `research`
add the category (its name and the owner's extra instructions), the depth level and the note's
cards at the lower levels, so a deeper card builds on them instead of repeating them.

The engine router also passes run options: the tier (`fast`, `standard` or `deep`, which settings
map to a model ID for each engine), the timeout and an abort signal.

### Output

An engine returns the validated answer with the id of the engine that wrote it, the model ID the
provider reported, the time the call took and, for a call grounded in Google Search, the Search
Suggestions to show with the answer (see [Search grounding terms](#search-grounding-terms)). It validates the answer with `parseOutput`, which
checks it against the format's Valibot schema: the Valibot schema is the source of truth, whatever
the provider was told. The provider returns JSON text, which each engine parses itself; a parse
failure is `invalid` too.

### Errors

A failure the router acts on is an `EngineError` of one of four kinds:

| Kind           | When                                                                    | What happens                                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rate_limited` | The provider's usage limit is reached; carries `resetsAt`               | The router falls back to the next engine. A card from it is marked a draft and queued to be redone by the primary engine after `resetsAt` (ENG-6); a suggestion is never a draft. |
| `auth`         | The key or login is rejected                                            | The router falls back to the next engine. Settings show the key as rejected, or the agent command as not signed in.                                                               |
| `timeout`      | No answer within the timeout; the engine stops the call or process      | The job runner retries on the same engine with backoff; after two retries the note is marked failed and can be restarted by hand.                                                 |
| `invalid`      | The answer is not JSON or does not match the schema; carries the issues | As `timeout`. The issues name each field, such as `summary: Invalid length`, and are logged with the run.                                                                         |

Anything else an engine throws is an ordinary error, which the job runner retries the same way.

When no configured engine is on the call's path, either because none is set up or because the saved
fallback order leaves them all out, the router throws `NoEngineError`. The job fails at once with a
warning that says no engine is configured. A failed note's card, or a failed deeper level, explains
the problem and links to Engine settings. Once an engine is set up, **Try again** queues the job again.
The next nightly run can also queue a failed note again.

## Formats

A format is the shape of a card. A category points to one format, and several categories may share
it; the owner edits a category's name, icon, colour, format and extra instructions, never the format
itself. The format ids live in [`src/lib/format-ids.ts`](../packages/app/src/lib/format-ids.ts), so
the categories feature can check a category's format without importing another feature. The research
feature maps each id to its schemas in
[`src/features/research/shared/formats/`](../packages/app/src/features/research/shared/formats/index.ts),
one module per format, and passes the chosen format's schema with each call, so engines never import
a feature.

| Format       | Task       | For                                                                        | Built-in category |
| ------------ | ---------- | -------------------------------------------------------------------------- | ----------------- |
| `vocabulary` | `explain`  | A word or phrase in a language the owner is learning                       | English           |
| `technology` | `explain`  | A technology or technical term                                             | Technology        |
| `comparison` | `explain`  | A product, model or method in a crowded field, or a choice between several | AI                |
| `concept`    | `explain`  | An idea from any field: a principle, a pattern, a law                      | Concept           |
| `report`     | `research` | An idea the owner might build                                              | Idea              |
| `brief`      | `explain`  | Anything else: a short explanation with links                              | Other             |

The app seeds the built-ins once, then treats them as ordinary categories and adds each category's
extra instructions to every prompt in it, including prompts for private notes.

Format ids are stored with each category, so renaming one needs a migration.

### Defining a format once

Each format is written once, in Valibot, with the field helpers in
[`src/lib/json-schema.ts`](../packages/app/src/lib/json-schema.ts). The same schema validates the
engine's answer, and `deriveJsonSchema` in that file uses
[`@valibot/to-json-schema`](https://valibot.dev/guides/json-schema/) to derive the JSON Schema
(draft-07) that the engine hands its provider through its structured-output option. The two cannot drift
apart, and a field's description travels in the JSON Schema, so it is the field-level prompt.

Every format fits what JSON Schema can express, under these rules:

- every object is strict (`additionalProperties: false`) and lists all its fields as required;
  "nothing" is `null` or an empty list, never a missing field, because strict structured-output
  modes accept only that shape;
- no transformations such as `trim`: they have no JSON Schema form, so text is cleaned up after
  validation;
- patterns carry no regex flags, which JSON Schema cannot hold;
- the derivation runs with `errorMode: 'throw'`, so a schema that JSON Schema cannot express fails
  in the specs rather than reaching an engine half-converted;
- a text field's description ends with its cap ("At most 280 characters."), because providers drop
  length keywords and the model reads descriptions.

The exact JSON Schema of each distinct format and depth level is pinned in
[`index.spec.ts.snap`](../packages/app/src/features/research/shared/formats/__snapshots__/index.spec.ts.snap)
and the suggestion's in
[`suggestion.spec.ts.snap`](../packages/app/src/server/engines/__snapshots__/suggestion.spec.ts.snap);
the specs also check that each format accepts a sample card and rejects broken ones. A change to a
format shows up there in review.

### Provider schemas

No provider accepts every draft-07 keyword, so each engine **must** adapt the derived JSON Schema to
its provider before sending it, and must still validate the answer with the Valibot schema on our
side. Whatever a provider drops or ignores, an answer that breaks the format fails with `invalid`.

- **OpenAI-compatible, strict mode** (ENG-5): strict mode rejects `minLength`, `maxLength`,
  `$schema`, and any `format` outside its allowed list, which excludes the `uri` our sources use. The
  engine strips those keywords everywhere in the schema, recursing into `properties`, `$defs`, `items`, `additionalProperties`, `anyOf`, `allOf` and `oneOf` (`strictSchema` in
  [`openai-strict-schema.ts`](../packages/app/src/server/engines/openai-strict-schema.ts)). The caps
  stay in the descriptions.
- **Gemini** (ENG-4): the schema goes in `responseJsonSchema`. The recorded responses show it taking
  the derived schema without `$schema`, `pattern`, `format: uri`, `anyOf` and nullable types
  included, on gemini-3.1-flash-lite and gemini-2.5-flash. Probes on 2026-11-19, not recorded, saw
  it take `$schema` too, and saw `responseSchema` reject the same schema with
  `400 INVALID_ARGUMENT` (unknown fields `$schema` and `additionalProperties`), so `responseSchema`
  is not used. The engine leaves out only `$schema`, which Gemini does not use (`geminiSchema` in
  [`gemini.ts`](../packages/app/src/server/engines/gemini.ts)). The Interactions API's
  `response_format` was not tried, because the engine uses `generateContent`. Google's
  structured-output guide says `minLength` and `maxLength` are ignored, so the caps stay in the
  descriptions. See [The Gemini engine](#the-gemini-engine).
- **Agent command** (ENG-3): the schema goes to the command unchanged, as its template says (see
  [The agent command](#the-agent-command)); what the agent enforces depends on the agent, so
  validation on our side is the only guarantee.

### Fields every card shares

A first-level card opens with the meaning it explains and closes with its sources and a flag:

| Field       | Type                 | Meaning                                                                                                                                                                                                                  |
| ----------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sense`     | text, up to 120      | The meaning explained, such as "YouTube streaming protocol"; recorded for repeats                                                                                                                                        |
| `aliases`   | 0–5 texts            | Other names, spellings and abbreviations in this meaning; recorded for repeats                                                                                                                                           |
| `sources`   | 0–5 `{ title, url }` | Pages the engine opened while writing (see [Links](#links)). On a first card of every format but `vocabulary` a source also says what it `supports`, the claim it backs, and there are up to 10 (`brief` 5, `report` 12) |
| `uncertain` | boolean              | The engine could not confirm the main facts                                                                                                                                                                              |

Deeper levels keep `sources` and `uncertain` and drop `sense` and `aliases`, which belong to the
note. Text fields are capped (the number is the maximum length) so that a card stays readable on a phone.

### Level 1 of each format

The first card is one full answer: it explains the thing, works through an example, weighs it against
what a reader could choose instead and ends in a decision, so nobody has to ask for a deeper card to
understand it. The owner approved that target as [reference cards](../packages/app/evals/references/README.md)
(ENG-8, RES-6). `technology`, `comparison` and `concept` share one shape, because a category fixes the
format while its notes vary: the AI category holds products and pure ideas alike. The formats differ
in their instructions.

| Format                                | Fields after `sense` and `aliases`                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vocabulary`                          | `translation` (into the card language); `partOfSpeech` (noun, verb, adjective, adverb, phrasal verb, idiom, phrase, other); `difficulty` (easy, medium, hard); `examples` (2–3 `{ text, translation }`); `modelSentences` (2–3 sentences to reuse); `mistake` (the typical learner's mistake, or `null`); `sources` (up to 3, usually empty)                                                                                           |
| `technology`, `comparison`, `concept` | `summary` (two or three sentences, answering the context); `howItWorks` (the mechanism, 2–3 short paragraphs); `example` (one worked through); `code` (up to 20 lines, or `null`); `seenIn` (1–3 uses); `tradeoffs` (2–4); `alternatives` (0–4 `{ name, pros, cons, source }`); `noAlternatives` (one sentence when the list is empty, or `null`); `howToUse` (when to choose it, when not and what to do first); `sources` (up to 10) |
| `report`                              | `summary` (what, for whom and the advice); `background` (evidence, the hard part, what is left open); `example`; `existing` (0–4 `{ name, pros, cons, source }`); `noExisting` (one sentence, or `null`); `approaches` (1–4, each with its trade-off); `recommendation`; `risks` (1–5); `firstSteps` (1–5, in order); `gaps` (0–6 open questions); `sources` (up to 12)                                                                |
| `brief`                               | `explanation` (one or two short paragraphs); `alternatives` and `noAlternatives`, usually empty; `sources`                                                                                                                                                                                                                                                                                                                             |

**Alternatives.** For a product, tool, technology or method the engine names two to four options that
people choose today. `pros` and `cons` belong to the option, not to the subject, and in a note that names
several options they are the rows. Before it names one, the engine opens a primary page for it, such as its
release page or documentation, to check that it is current, and gives that page as `source`; the
instructions carry today's date, which a model does not know. The card links the page next to the
option. What stockpot can vouch for depends on the engine. Gemini reports the pages it opened, and an option keeps its page only if it is one of them. The agent command reports none, so the card says that the agent named the pages and that stockpot cannot confirm it opened them. An option without a page reads **Not checked**: an engine that cannot search leaves every `source`
null, and the server clears one whose page does not open (see [Links](#links)). A pure concept names no
alternatives and says so in `noAlternatives`.

**Earlier cards.** Until prompt version 3 a first card was a one-line summary, an analogy and a few
short fields. An instance keeps those cards: a body that does not fit today's schema is read with the frozen schema
of its format in
[`earlier.ts`](../packages/app/src/features/research/shared/formats/earlier.ts) and drawn as it was. No
card is rewritten and no migration runs.

**A field name as a sentence.** An engine can close a word's `modelSentences` with the name of another
field, such as `translation`, which fits the schema. The card leaves such an item out when it is read;
the stored answer stays as it was.

The pronunciation link of a `vocabulary` card is not asked for: the app builds it from the term,
so it cannot be a made-up address.

### Depth levels

Only a word has further levels, Nuance and Practice. The first card of every other format is the whole
answer, so the app offers no Deeper for it, in the card, in Today or in capture (WEB-10). A card shows
all its levels on one page, one after the other (WEB-14).

**A word.** "Deeper", under More on its card, queues the next level for the nightly batch, where it runs ahead of
that night's research; Research now, or "Deeper now" in capture, runs it at once. A repeat after the card
was shown queues it the same way (DIG-5). Each level is a separate card; the engine gets the lower levels
with the call and must not repeat them. A new level makes a read note `ready` again, as it is unread
(RES-4). When a level's last job failed, its section explains why, offers **Try again**, and links to Engine
settings if no engine is configured. If the engines reject their keys, the job fails at once without
a retry, and the section says the engine rejected its key, or that the agent command is not signed in,
and links to Engine settings. If every category was deleted, the job fails at once as well, and the
section says to add one.

**Any other card.** A repeat gets a first card of its own. `POST /api/notes/:id/deeper` answers 409
`one_level` and queues nothing. Levels 2 and 3 written before WEB-10 stay in the database and
follow the first card on the same page, each under its own title, with every source listed once at the end.
Their schemas and instructions stay too, for three uses: reading those levels, finishing a job that was
queued before the upgrade, and rewriting a draft the backup engine left. The card says that such a job
is on its way, and shows nothing for one that failed, since nobody can ask for it again.

| Level | Purpose                                          | Fields                                                                                                                        |
| ----- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| 1     | The first card, a full answer                    | The format's own fields, above                                                                                                |
| 2     | Further into how it works and what it trades off | `howItWorks` (a few short paragraphs); `tradeoffs` (1–6); `sources` (up to 5); `uncertain`                                    |
| 3     | Hands-on, with sources                           | `steps` (1–8, a walkthrough under an hour); `example` (code or a worked example, or `null`); `sources` (up to 8); `uncertain` |

Levels 2 and 3 above were shared by every format except `vocabulary` and `report`. A word has levels
of its own:

| Level | Purpose  | Fields                                                                                                                     |
| ----- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| 2     | Nuance   | `nuance` (register and connotation); `synonyms` (0–5 `{ word, difference }`); `collocations` (0–8); `sources`; `uncertain` |
| 3     | Practice | `exercises` (3–6 `{ prompt, answer }`, easy to hard); `sources`; `uncertain`                                               |

A `report` moved from the landscape towards building the idea instead:

| Level | Purpose     | Fields                                                                                                                                                                                                         |
| ----- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2     | Feasibility | `recommendation` (the approach to take and why); `architecture` (how it would be built); `unknowns` (1–6 open questions); `effort` (a rough estimate and what dominates it); `sources` (up to 10); `uncertain` |
| 3     | Build plan  | `prototype` (the smallest version that tests the idea); `milestones` (1–6 `{ name, outcome }`); `tools` (0–8); `sources` (up to 10); `uncertain`                                                               |

## Suggestions

`suggest` answers in the shape that
[`src/server/engines/suggestion.ts`](../packages/app/src/server/engines/suggestion.ts) builds for the
owner's current categories, so a provider with structured output cannot name a category that does not
exist. It sits with the contract rather than with the card formats: it is not a card, and the capture
feature builds it.

| Field        | Type                      | Meaning                                                                                                             |
| ------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `categories` | 1–3 category ids          | The categories that fit, best first; the first is preselected                                                       |
| `senses`     | 0–4 `{ sense, category }` | The distinct common meanings of an ambiguous term, most likely first, each with its category; empty for one meaning |
| `language`   | two lowercase letters     | The ISO 639-1 code of the language the note is written in                                                           |

A suggestion never searches: it uses the fastest engine and answers from what the model knows.
Capture checks the owner's history first. A match with a current category supplies the suggestion
without an engine call. When capture needs the engine, the cache key combines the note the engine
receives, the card language and the ordered category ids, names and format hints. Requests with
the same key share one call. For a private note, only its normalized term is sent and used as
note content in the cache key. Capture waits up to 1.2 seconds. If the call is still running,
capture returns `pending: true` and lets the call continue so a later request with the same key
can use its answer.

## Prompts

An engine assembles its prompt from the call, in this order:

1. **Rules**, the same for every call: write for the owner in the card language; be concise and
   concrete; set `uncertain` rather than guess; follow the link policy; answer only with JSON that
   matches the schema.
2. **Task**: suggest, explain or research.
3. **Format**: the format's instructions, then the depth level's, then today's date for a first card that
   names current alternatives.
4. **Category**: the owner's extra instructions for the category, appended as written.
5. **Note**: the term, then the note as typed, its context and its link. A private note gives only
   the term.
6. **Earlier cards**, for level 2 and 3: the note's cards at the lower levels, as JSON. A
   private note's cards are not sent, so the section says only that the reader has read them and
   that they cover the basics.

The JSON Schema goes through the provider's structured-output option (a flag, a response schema or
a response format), not into the prompt text, and the answer is validated with the Valibot schema.
Each card records the engine, the model and a prompt version, so a card can be redone when the
prompt changes.

## Links

- A card links only to pages the engine opened or saw in search results during that call, never to an address from memory or one it built. The server enforces this for Gemini and the OpenAI-compatible engine; for the agent command it is only an instruction.
- Only `http` and `https` addresses; the schema rejects any other scheme.
- Before saving a card, the server checks its sources (RES-2). It keeps the first source for each
  URL and connects to a checked public IP address for each request and redirect, preserving the
  original hostname for HTTP and TLS. It asks with `HEAD`, and again with `GET` when that answers 400, 403, 404, 405 or 501. It reads no response body and gives each link 10 seconds for
  DNS and all requests. It keeps links that answer with 2xx, 401, 403 or 429 and drops dead or
  refused links. A card left without sources is flagged `uncertain`, except a word's card that cited
  none: an engine explains ordinary usage from what it knows of the language, and the first card asks for
  a dictionary page only for slang and new expressions, so there the engine's own flag stands. An answer
  whose every source was cleared because the engine never saw the page is flagged too. The page of each alternative is checked
  the same way; an alternative whose page does not open stays on the card as not checked. An answer shows that a page exists, not that the engine read it. The claim a dropped source backed stays in the text.
- Links the app can build itself, such as a word's pronunciation page, are not asked of the engine.
- Gemini's search sources are Google redirect URLs (`https://vertexaisearch.cloud.google.com/grounding-api-redirect/…`).
  A card keeps them as given and the server leaves them unchecked until the owner decides whether
  the link check may resolve them (see
  [Search grounding terms](#search-grounding-terms)).

## Privacy

A private note reaches an engine as its term alone: no text as typed, context, link or earlier
cards. `redactPrivate` in the contract applies this. The `Engine` methods take only a `Redacted`
input, which nothing but `redactPrivate` can make, so every path to an engine, fallback included,
goes through it. It rebuilds the input from the fields the contract defines, so nothing else a
caller puts on it reaches an engine, whether the note is private or not. The task's own settings
(the format, the category's name and extra instructions, the depth and the card language) are not
note data and are sent as for any note; a category's extra instructions apply to every note in it,
so they should not hold anything the owner would not send with each one.

A deeper card of a private note therefore cannot see the lower levels. The prompt asks it to skip the
basics they usually cover, but it may still repeat them; that is the price of the rule.

## Routing

The router (ENG-6) picks an engine and a tier for each task and category. The defaults are keyed by
format, so a category the owner creates inherits its format's row; settings override any row for a
single category, and set the fallback order.

| Task       | Format                                         | Default engine | Tier       | Falls back to     |
| ---------- | ---------------------------------------------- | -------------- | ---------- | ----------------- |
| `suggest`  | any                                            | Gemini         | `fast`     | OpenAI-compatible |
| `explain`  | `vocabulary`                                   | Gemini         | `fast`     | OpenAI-compatible |
| `explain`  | `technology`, `comparison`, `concept`, `brief` | Gemini         | `standard` | OpenAI-compatible |
| `research` | `report`                                       | Gemini         | `deep`     | none              |

- **By default.** An engine that is the only one configured takes every call, `research` included,
  whatever the routes and the fallback order say. With more than one configured, a call goes to
  Gemini first and then follows the fallback order, which starts as Gemini, OpenAI-compatible.
- **No vendor defaults for the agent command.** The agent command engine ships unconfigured
  ([D3](principles.md#decisions)) and is not in the starting fallback order. Next to another engine,
  it gets calls once the owner routes a category to it or saves an order that includes it. An owner
  usually routes `explain` and `research` to it (with the same tiers) and keeps Gemini for
  `suggest`, the fastest engine without search.
- **Suggestions can have a command of their own.** With `STOCKPOT_SUGGEST_COMMAND` set, every `suggest` goes to
  [that command](#a-command-for-suggestions) and never on to another engine. Cards and reports keep their routes.
- **Tiers, not model IDs.** A row names a tier; settings map each engine's tiers to model IDs, and
  the agent command's template receives the tier. Model IDs change often and live in settings; the
  only ones in code are Gemini's starting models for a new instance (see [The Gemini engine](#the-gemini-engine)).
- **Fallback** happens on `rate_limited` and `auth` only, to the next configured engine in the
  order. An engine that is not configured is skipped, the routed one included: the first configured
  engine on the path is then the primary. `research` has no fallback beyond that engine, because
  the OpenAI-compatible engine writes from text only and cannot search; the job waits for the reset.
  Once the primary engine rejected its key, a later engine's other failure, such as a timeout, is
  reported as that rejection, so the job fails at once instead of calling the rejected engine again
  on each retry.
- **Which engines run the idea loop.** Only Gemini runs the research loop of
  [The Gemini engine](#the-gemini-engine). The agent command and the OpenAI-compatible engines run
  a report as one call within the call's time limit, take effort from the `deep` tier alone (their
  model or template is the owner's, and no `reasoning_effort` is sent, because compatible servers
  reject unknown fields) and report no progress.
- **Remembered limits.** After `rate_limited`, the router keeps the reset in memory for that engine
  and tier (Gemini counts requests per model) and skips the engine without a call until then. A
  rejected key is not remembered, so a fixed key works on the next call.
- **Drafts.** A card from a fallback engine while the primary engine is limited comes back marked a
  draft, with `redoAt`, the primary engine's reset. The router never stores a card or queues a job:
  the research feature (RES-1) stores the draft and queues its redo with `runAt: redoAt`, when the
  call goes to the primary engine again. A card written after the primary engine rejected its key
  is not a draft: there is no reset to wait for. Drafts apply to cards only: a suggestion is not
  stored, so one from a fallback engine is simply shown.
  If the redo meets a rejected key, its job fails without a retry, the draft stays, and its banner
  says it was not rewritten and what to fix. A draft that nothing is set to rewrite, such as one
  whose rewrite failed, offers **Rewrite now**: level 1 through Research now, a further level through
  `POST /api/notes/:id/deeper` with `{ "now": true, "redo": 2 }` or `3`. Its banner links to Engine
  settings when the rewrite met a rejected key or found no engine. A deeper level's draft whose
  rewrite found no category says so instead.
- **One router per process.** [`src/instance.ts`](../packages/app/src/instance.ts) builds and shares
  the router so each engine and Gemini's usage counters exist once. Settings are read at every call.

### Progress

A report takes minutes, so a `research` call can tell where it is. The caller passes
`RunOptions.onProgress` (the router hands it on as it is), and the engine calls it with
`ResearchProgress`, four fields that hold counts only, never a question, a finding or a link:

- `step`: `planning`, `searching` or `writing`.
- `questions`: how many questions the plan holds; 0 while planning.
- `searched`: how many search steps have finished, answered or not.
- `pages`: how many distinct pages the searches have read so far.

The Gemini loop reports `planning` with all counts 0 when it starts, then `searching` with
`questions` set once the plan is made, then `searching` again after each finished step (`searched`
up by one, `pages` as it stands) and `writing` before the report request. A callback that throws
does not fail the research. The agent command and OpenAI-compatible engines report nothing. The
research job keeps the latest progress of each note in memory, once per process, and shows it
through `GET /api/notes/:id/research` while the job runs; it ignores a call that comes after the
job's signal aborted, and clears the note's entry however the run ends. A restart loses it, and the
job restarts anyway. The deeper job reports no progress.

## The Gemini engine

The Gemini engine
([`src/server/engines/gemini.ts`](../packages/app/src/server/engines/gemini.ts), ENG-4) calls
`generateContent` through Google's `@google/genai` SDK, on API version `v1beta`:

- **Settings only.** The key, the model for each tier and the limits are read from settings at
  every call. A new instance starts with `gemini-3.1-flash-lite` for `fast`, `gemini-3.5-flash-lite`
  for `standard` and `gemini-2.5-pro` for `deep` (see [Model names](#model-names)). A call fails with an
  ordinary error, and records its run, when the key or the tier's model is not set.
- **Suggestions** are one request with structured output, as little thinking as the model allows
  and no tools. The setting depends on the model's generation (`suggestionThinking` in
  [`gemini-thinking.ts`](../packages/app/src/server/engines/gemini-thinking.ts)): Gemini 3 and
  later get `thinkingLevel: MINIMAL` where [Google lists it](https://aistudio.google.com/docs/thinking?generate-content=true)
  and `LOW` on the others, such as 3.8 Flash and the Pro models, which reject `MINIMAL`; Gemini 2.5 Flash and Flash-Lite, which take `thinkingBudget`
  rather than `thinkingLevel`, get a budget of 0, which turns thinking off; Gemini 2.5 Pro, which
  cannot turn thinking off, and any model the engine does not recognize get no thinking setting. The
  `fast` tier also writes vocabulary cards, which search, and Google lists no free search for its
  default model (see [Model names](#model-names)).
- **Cards** (`explain`) are two requests to the tier's model. The first has Google Search and URL
  context and no schema, and writes down the facts the card needs as plain notes; the second writes the card as structured output from those facts. The engine drops a source the first did not
  search or open, and marks an alternative as not checked unless URL context opened its page
  (`withSeenPages`). Two requests, because the models a free key could search with refused structured output
  together with search (see [What the real calls showed](#what-the-real-calls-showed)).
- **Idea reports** (`research`) are a loop of up to seven requests
  ([`gemini-research.ts`](../packages/app/src/server/engines/gemini-research.ts)), because Deep
  Research is a preview agent with no structured output that may take longer than the research time
  limit. First a plan: one structured request that splits the research into 2 to 5 questions. Then
  one search request for each question, in order, with Google Search and URL context and no schema,
  which writes the facts as notes of at most 300 words (each cut to 4,000 characters). Last the
  report: one structured request with every question and its notes, a numbered list of the pages the
  searches read (without duplicates), and the only sources it may cite. Plan and report use
  `thinkingLevel: HIGH` on Gemini 3 and later (`researchThinking` in `gemini-thinking.ts`) and the
  model's own setting on Gemini 2.5, which thinks as much as it needs; a search step keeps the
  model's default so that it stays within its cap. Search and schema stay in separate requests on
  every model, because the combined mode is a preview that only Gemini 3 and later accept, and
  needs a paid key.
  - **Time.** The call's limit (15 minutes by default) is one deadline for all its requests. Within
    it the plan gets a tenth, a search step a fifth, and the report a reserve of a third; a search
    starts only if its whole cap still leaves that reserve, which is 1.5, 3 and 5 minutes of the 15.
  - **Cut short.** A search that reaches its cap, or whose answer is blocked, empty or cut off,
    leaves its question unanswered, and so does a question that never started for want of time. The
    report is then written from the rest. Its prompt lists the unanswered questions under "Not
    researched", so that the report names them in `gaps`, and the engine sets `uncertain: true` on
    it, so the card shows the "unsure" banner and its gaps: the clear message, with the partial
    result kept. When no search is answered there is nothing to write from, and the call fails with
    `timeout` ("The idea research found nothing before its time limit"), which the job runner
    retries. A rate limit, a rejected key, the caller's abort and the call's deadline fail it
    unchanged; the findings are not kept for a retry.
  - **Progress.** The loop tells `onProgress` where it is: planning, searching (the questions, the
    steps finished, the distinct pages read) and writing. A callback that throws does not fail the
    research.
- **One request at a time**, with one `engine_runs` row per call (a card's two requests and a
  report's seven share it): the reported model, the input tokens (the prompt and the tool prompts),
  the output tokens (the answer and the thinking) and the searches (the queries of the search steps
  that answered, summed; a step that was capped or blocked is billed by Google but has no usage to
  count, so the row can undercount). Gemini reports no cost, so the cost stays empty. A suggestion or a card holds the
  engine's line for its whole call, but a report takes it for each request, so that a quarter-hour
  of research does not hold every suggestion behind it: a suggestion waits at most one request.
- **Limits.** Settings give each tier a per-minute and a per-day request limit for its model, `null`
  (no limit) by default. Counters count each model's requests in the last minute and since midnight
  Pacific time, when Google resets daily quotas. A call that would pass a limit is refused before any
  request, as `rate_limited` until the window has room again (the next Pacific midnight for the daily
  limit), and records its run; a card counts as two requests and a report as seven (the plan, five
  searches and the report, however many questions the plan holds). A retired name that Google
  [routes to another model](https://aistudio.google.com/docs/deprecations#gemini-2.5-flash-models),
  `gemini-2.5-flash` to `gemini-3.5-flash-lite` or `gemini-2.5-pro` to `gemini-3.8-flash`, shares one
  count with that model, before and after a restart; the run still records the model Gemini reported. The counters live in memory, in the one
  server process, behind `UsageCounters` in
  [`gemini-usage.ts`](../packages/app/src/server/engines/gemini-usage.ts): they start from the engine's runs in `engine_runs`
  since the last Pacific midnight and in the last minute (a card counts two requests, a report
  seven, and a run refused as `rate_limited` before any answer none), so a restart keeps the day's count. A run counts against the model
  Gemini reported, so a tier set to an alias such as `gemini-flash-latest` is seeded under the model
  the alias pointed to. Google's own quota still applies.
- **Errors**
  ([`gemini-errors.ts`](../packages/app/src/server/engines/gemini-errors.ts)). 429 is
  `rate_limited` until the later of the `RetryInfo` delay and the next Pacific midnight when a
  `QuotaFailure` names a per-day quota, so a daily quota is not retried every minute, or a minute from
  now when the error names neither. The recorded free-tier 429, from gemini-3-flash-preview asked to
  search, names neither: its only detail is a help link, and it shows no quota of 0, so it cannot be
  told apart from a limit that passes. 401, 403, and 400 with the reason `API_KEY_INVALID` (how Gemini rejects a bad key) are
  `auth`. Any other failing status, such as 503 when a model is overloaded, is an ordinary error. A
  blocked prompt, an answer that stops early (the token limit, safety), an empty answer, and text that
  is not JSON or breaks the format are `invalid`. No answer within the timeout, which covers both
  requests of a card, is `timeout`. The SDK's own retries are off: the job runner retries.

### Model names

Checked on 2026-12-31 against Google's documentation; no call was made. Since 2026-12-01 Google
[routes the retired Gemini 2.5 names](https://aistudio.google.com/docs/deprecations#gemini-2.5-flash-models)
to newer models, at the newer models' rates, and bills Google Search per query rather than per prompt:

| Retired name       | Google routes it to     | In stockpot                                      |
| ------------------ | ----------------------- | ------------------------------------------------ |
| `gemini-2.5-flash` | `gemini-3.5-flash-lite` | `standard` now starts on `gemini-3.5-flash-lite` |
| `gemini-2.5-pro`   | `gemini-3.8-flash`      | `deep` still starts on `gemini-2.5-pro`          |

- **`standard`** writes cards, which send no thinking setting, so a card request is the same under
  either name. Only an instance that routes idea reports to `standard` sees a difference: under the
  new name their plan and report ask for `HIGH` thinking.
- **`deep`** writes idea reports. Under `gemini-2.5-pro` the engine sends no thinking setting, and
  [3.8 Flash's own default is `medium`](https://aistudio.google.com/docs/thinking?generate-content=true).
  Under `gemini-3.8-flash` it sends `HIGH` for the plan and the report, which uses more thinking
  tokens, billed as output. To choose that, set `deep` to `gemini-3.8-flash` in Engine settings.
- **`fast`** stays on `gemini-3.1-flash-lite`. Google lists its shutdown for 2027-05-07, and its named
  replacement, `gemini-3.5-flash-lite`, [costs more](https://aistudio.google.com/docs/pricing). `gemini-3.8-flash` can go there too, but it
  thinks at `LOW` for a suggestion, because it rejects `MINIMAL`; its latency is unmeasured.
- **Saved models do not change.** Saving any engine setting, a key included, stores all three model
  names, so an instance that already has a Gemini key keeps the names it has. To move a card tier off
  the retired name, set `standard` to `gemini-3.5-flash-lite` in Engine settings.
- **Prices.** Google's rates for 3.8 Flash, which also apply to the routed `gemini-2.5-pro`, double on
  2027-01-01. On Gemini 3 and later one search request can run, and bill, several queries.
- **Free keys.** Google lists tokens for 3.8 Flash and both Flash-Lite defaults as free of charge, but
  Google Search on them as not available on the free tier. Every card searches, so plan on a paid key
  for cards; suggestions do not search.

Google does not document which model a routed response reports, whether a new project may call the
retired names, or how a routed request treats `thinkingBudget`. The two new names have not been called
with stockpot's own requests either, except for the probes below.

### What the real calls showed

On 2026-11-19, with the owner's key on Google's free tier. What is marked _recorded_ has a fixture
in [`tests/recordings/gemini/`](../packages/app/tests/recordings/gemini/suggest.json), written by
[`tests/recordings/gemini.ts`](../packages/app/tests/recordings/gemini.ts), except
`quota-exceeded.json`, which an earlier probe wrote. Everything else was observed in probes on
2026-11-19, not recorded.

| Question                             | What the calls showed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `responseJsonSchema`                 | _Recorded:_ it took the derived schema without `$schema` on gemini-3.1-flash-lite (the suggestion, with `pattern`; `suggest.json`) and on gemini-2.5-flash (a technology card, with `pattern`, `format: uri`, `anyOf` and nullable types; `explain-card.json`). _Observed in probes, not recorded:_ it took the schema with `$schema` on gemini-3.5-flash-lite, and a card schema on gemini-3.5-flash.                                                                                                      |
| `responseSchema`                     | _Observed in probes, not recorded:_ 400 on gemini-3.5-flash-lite, with unknown fields `$schema` and `additionalProperties`.                                                                                                                                                                                                                                                                                                                                                                                 |
| Enforcing `pattern` and `format`     | Not tested; the Valibot schema checks them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Structured output with Google Search | _Observed in probes, not recorded:_ gemini-2.5-flash refused it with 400 "Tool use with a response mime type: 'application/json' is unsupported".                                                                                                                                                                                                                                                                                                                                                           |
| Structured output with URL context   | _Observed in probes, not recorded:_ it worked on gemini-3.1-flash-lite.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Search on the free tier              | _Recorded:_ gemini-2.5-flash searched with Google Search and URL context and returned its grounding (`explain-facts.json`); gemini-3-flash-preview, asked to search with structured output, answered 429 `RESOURCE_EXHAUSTED` whose only detail is a help link (`quota-exceeded.json`). _Observed in probes, not recorded:_ gemini-3.8-flash, gemini-3.5-flash and gemini-3.1-flash-lite answered the same 429 to a request with Google Search and structured output, and answered without the search tool. |
| API version                          | _Observed, not recorded:_ on `v1`, the SDK's default, Gemini answered a request with the search tool with 400 "Search as tool is not enabled for api version v1", so the engine asks for `v1beta`.                                                                                                                                                                                                                                                                                                          |
| A bad key                            | _Recorded:_ 400 with the reason `API_KEY_INVALID` (`bad-key.json`).                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| An overloaded model                  | _Recorded:_ 503 `UNAVAILABLE` from gemini-3.1-flash-lite (`unavailable.json`).                                                                                                                                                                                                                                                                                                                                                                                                                              |

On this free key, before Google retired the 2.5 names, Google Search worked only on Gemini 2.5, which refuses it together with
structured output: hence the two-request card. Search without structured output on Gemini 3 or
later was not tried, and neither was a paid key.

### Suggestion latency

Observed on 2026-11-19, not recorded: 20 suggestions on gemini-3.1-flash-lite with minimal
thinking, run one at a time by `tests/recordings/gemini.ts latency` with a 30 s timeout, on the
free tier. 16 answered, 3 timed out and 1 got 503 ("high demand"). Of the 16 answers, p50 was 3.1 s,
p95 19.0 s and the fastest 1.5 s; none came within 1.5 s and 7 within the 3 s suggestion timeout.
The budget (p95 under 1.5 s) is not met on the free tier; when a suggestion misses the timeout,
capture is left with what history gives.

### The first eval on a free key

On 2026-11-19 the eval (`bun run eval -- --engine gemini --limit 30 --language ru`) ran twice on
the owner's free key. Its reports stay local, in `packages/app/evals/local/reports/`. The second
run set fast `gemini-2.5-flash-lite`, standard and deep `gemini-2.5-flash`, and a 10 s suggestion
timeout. It stopped after 22 calls.

- **Gemini 2.5 Flash-Lite is closed to new keys.** Every call to it answered 404, saying the model
  is no longer available to new users. Every suggestion and every vocabulary card failed for that
  reason. On a new free key, then, the only model that searches is Gemini 2.5 Flash.
- **Cards on Gemini 2.5 Flash** passed `schema`, `oneSentence`, `filler` and `private` every time.
  Latency was 11–18 s at p50 per format, and the one idea report took 46 s.
- **The daily quota ran out after about 20 Gemini 2.5 Flash requests, counting the day's earlier
  probes.** That is about ten cards; the next reset is at midnight Pacific. A free key cannot carry
  a nightly batch.
- **Search redirect links fail the link check.** The `vertexaisearch.cloud.google.com/grounding-api-redirect/…`
  sources answered the check's requests with 403 or 404, so only 1 of 7 cards passed `links`. How
  stockpot treats these links is part of the open decision below.
- **The invented term got two sources.** The composed note made to be unknowable came back with
  sources instead of `uncertain`, failing the check that guards against invented facts.

This was before `gemini-2.5-flash` was routed to a model without free search (see
[Model names](#model-names)). A free key works for trying the engine, but not for running stockpot. A paid key (Gemini 3 search,
higher quotas), or another engine as the primary, is the way to run it.

### Search grounding terms

Google's [Gemini API terms](https://aistudio.google.com/docs/terms), read on 2026-11-19, set rules
for results grounded with Google Search. Those that affect stockpot:

- **Search Suggestions go with grounded results.** A grounded result may be shown only with its
  Search Suggestions or other links, and only to the end user who sent the prompt. The engine
  returns the suggestions' HTML as `searchSuggestions` on the result, from the facts request's
  `groundingMetadata.searchEntryPoint.renderedContent`. Showing it is the card interface's job, a
  later story; nothing renders it yet.
- **Storing is limited.** Grounded results may not be cached, syndicated, analysed or used for
  training. Their text may be stored for up to two years, and only to evaluate and improve how the
  app displays it, in an end user's chat history so that they can view it, or temporarily to
  resubmit it (next rule); otherwise grounded results and Search Suggestions may be kept only as
  long as the law requires.
- **Resubmitting grounded text.** The terms allow sending a grounded result's text back,
  temporarily and through a function call, in a later prompt for a refined result, on three
  conditions. The two-request card and the report loop rely on this clause:
  - _The interim result is used for nothing else._ The facts exist only in memory during the call:
    the engine passes them to the card request and returns the card alone. A report's findings of
    all its search steps stay in memory together until its last request, and are not kept for a
    retry. They are not stored, logged or written to `engine_runs`.
  - _An interim result the end user never sees is deleted once the final result exists._ The facts
    are never shown, and nothing keeps them after the call ends.
  - _The final result is shown with its Search Suggestions or other links_ (at most five Search
    Suggestions). The engine returns `searchSuggestions` with the card; storing them with the card
    and showing them next to it are left to later stories, the research feature and the card
    interface. A report has one per search step: the engine keeps the first step's, unmodified, so
    it stays within the five.
  - The clause names a function call; the engine puts the facts in the text of an ordinary second
    request instead. Whether that counts is part of the open decision below.
- **No modification, interstitials or redirection.** Grounded results and Search Suggestions may
  not be modified or have other content interspersed with them. Nothing may be placed between a
  link or Search Suggestion and its destination page, end users may not be redirected away from the
  destination page or kept from seeing it in full, and clicks on a Search Suggestion may not be
  tracked.
- **No collecting links.** Links and Search Suggestions may not be extracted or collected for
  another purpose, which includes collecting links by automated means, building an index from them
  and using them to pick pages to crawl or scrape.

**Open decision for the owner.** Two questions, and the engine returns `searchSuggestions` whatever
the answers:

- **Cards in Base.** A Gemini card is the final result of a resubmission, kept in Base for as long
  as the owner wants it. Does keeping it fit the purposes the terms allow storage for, must its
  Search Suggestions be stored and shown next to it for as long as it is kept, and does an ordinary
  second request count as the function call the clause names? If it does not fit, the options
  include: Gemini keeps search only for fallback drafts, which another engine redoes later; cards
  from Gemini keep their Search Suggestions next to them for as long as they are kept; or cards that
  need search route to the agent command.
- **Redirect URLs.** A card's search sources are Google's redirect URLs (see
  [Sources](#sources)). Resolving them to their final address before a card is saved, as RES-2's
  link check would, may count as collecting links by automated means. Until the owner decides, a
  card keeps each redirect URL as given.

### Sources

The facts request's sources are the pages URL context opened and Google's redirect URLs for the
search results (`https://vertexaisearch.cloud.google.com/grounding-api-redirect/…`), titled with the
site's domain. The card cites them as given; whether they may be resolved to their final address is
part of the open decision above.

## The OpenAI-compatible engine

The OpenAI-compatible engine
([`src/server/engines/openai-compatible.ts`](../packages/app/src/server/engines/openai-compatible.ts),
ENG-5) posts to `<base URL>/chat/completions` on any endpoint that speaks that API, hosted or local:

- **Settings only.** The base URL, the key and the model for each tier are read from settings at
  every call, so switching provider is a settings change. The key is optional, for a local model; a
  call fails with an ordinary error, and records its run, when the base URL or the tier's model is not set.
- **Redirects.** Set the base URL to the final address. The engine refuses every HTTP redirect so the key stays on the configured endpoint. For engine tests and suggestions, the server logs the redirect status and the remedy.
- **Text only.** It cannot search or open pages, so the prompt asks it to leave every list of
  sources empty and every alternative's `source` null, and it writes from what the call carries, such as
  the earlier cards. A model may still write an address from memory, so the engine clears those fields
  itself (`withoutPages` in
  [`seen-pages.ts`](../packages/app/src/server/engines/seen-pages.ts)): its cards name no page. The prompt also
  tells it never to say that it searched.
- **Strict schema.** The format's schema goes in `response_format` as `json_schema` with `strict`,
  adapted as [Provider schemas](#provider-schemas) says. The schema is not repeated in the prompt, so
  the endpoint has to support `json_schema`. Z.ai's [API reference](https://docs.z.ai/api-reference/llm/chat-completion),
  read on 2026-12-31, lists only `text` and `json_object`, and its model list leaves out GLM-4.7-Flash. No call
  has tested GLM-4.7-Flash with stockpot, so do not count on it before an eval passes.
- **One request at a time**, with one `engine_runs` row each, recording the reported model and the
  prompt and completion tokens.
- **Errors.** 429 is `rate_limited` until the latest of `retry-after` (seconds or an HTTP date),
  `x-ratelimit-reset-requests` and `x-ratelimit-reset-tokens` (durations such as `1m30s`), or a
  minute from now when none is given; 401 and 403 are `auth`; any other failing status is an ordinary
  error. A reply that is not a chat completion, a refusal, an answer cut off at the token limit or content that breaks the format is `invalid`, and no reply within the timeout is `timeout`.

## The agent command

The agent command engine
([`src/server/engines/agent-cli.ts`](../packages/app/src/server/engines/agent-cli.ts), ENG-3) runs a
command-line agent the owner already uses. No agent is named or assumed
([D3](principles.md#decisions)): the owner sets `STOCKPOT_AGENT_COMMAND` to a command template, and
the engine is configured only when it is set. It lives in the environment rather than in settings, so
the command cannot be changed over HTTP.

### The template

The template is split into words as a shell would, with single and double quotes and nothing else:
no variables, escapes, pipes or redirections. Anything more, such as picking a model for a tier or
translating the agent's messages, goes in a script that the template names. Placeholders are filled
in word by word, so a value never splits into more words or reaches a shell:

| Placeholder     | Becomes                                                                            |
| --------------- | ---------------------------------------------------------------------------------- |
| `{schema_file}` | The path of a file holding the call's JSON Schema                                  |
| `{schema}`      | The JSON Schema itself, as one argument                                            |
| `{tier}`        | `fast`, `standard` or `deep`; a script maps it to one of the agent's models        |
| `{prompt_file}` | The path of a file holding the [prompt](#prompts); without it, the prompt is stdin |

The schema is the derived draft-07 schema, as it is: stockpot validates the answer itself.

### Each run

- **A fresh empty working directory**, removed afterwards. The prompt and schema files sit next to
  it, not in it. The environment is the server's, so the agent finds its own login.
- **Search and fetch only.** The template must limit the agent to searching and fetching pages;
  stockpot cannot enforce what tools an agent has, and the empty directory is only a second line of
  defence.
- **One run at a time.** A call waits for the one before it; one aborted while it waits leaves
  without running.
- **Timeout and abort.** The timeout counts from the start of the run, not the wait. On the timeout
  or an abort, the engine sends SIGINT to the run's process group, then SIGTERM after 5 seconds and
  SIGKILL after 5 more, so a wrapper script and the agent it started stop together. Whenever the
  command exits, on its own or after a signal, anything left in its group is killed, so a child that
  holds stdout open cannot delay the answer and nothing outlives the run. A stopping server waits for
  these signals before it exits.
- **One `engine_runs` row** per run, with its outcome, its duration and the model and usage the
  agent reported.

### Output

On success the command exits with status 0 and prints one JSON document on stdout, either the
answer itself or a wrapper around it:

```json
{
  "structured_output": { "categories": ["technology"], "senses": [], "language": "en" },
  "model": "the-model-id",
  "usage": { "input_tokens": 1200, "output_tokens": 300, "searches": 2, "cost_usd": 0.004 }
}
```

`model` and each `usage` field are optional and recorded when present. Nothing else may go to
stdout: logs and progress belong on stderr, of which the engine keeps the last 8 KB. Stdout may hold at
most 1 MiB: past it the run is stopped like a timed-out one and fails with `invalid`, so a runaway
agent cannot fill the server's memory.

### Failures

stockpot does not read the agent's own wording. The command, or a script around it, reports a usage
limit or a login failure with an `error` object on stdout, with any exit status:

| The command                                                         | The engine reports                                                          |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| prints `{"error":{"kind":"rate_limited","resets_at":"<ISO 8601>"}}` | `rate_limited` until `resets_at`; an hour from now without a valid time     |
| prints `{"error":{"kind":"auth"}}`                                  | `auth`, shown as not signed in                                              |
| exits with another status and no `error` object                     | an ordinary error with the status and the end of stderr, retried by the job |
| exits with 0 and prints no JSON, or JSON that breaks the format     | `invalid`                                                                   |
| does not exit within the timeout                                    | `timeout`                                                                   |

A run stopped at its timeout keeps nothing it printed: the contract has one answer, at the end, and no
partial one. If the job keeps timing out, it makes three attempts in total, then the card says that the
engine timed out. Cards already saved stay as they are. Only Gemini's
[idea reports](#the-gemini-engine) can end early with part of the research.

### Example

A template that passes the tier and the schema file to a script, with the prompt on stdin:

```sh
STOCKPOT_AGENT_COMMAND='/usr/local/bin/stockpot-agent {tier} {schema_file}'
```

The script picks a model for the tier, runs your agent, and turns your agent's limit and login
messages into the `error` object. Replace `your-agent`, its flags, the model names and the two
messages with your agent's own:

```sh
#!/bin/sh
# stockpot-agent TIER SCHEMA_FILE: runs your agent for stockpot; the prompt arrives on stdin.
case "$1" in
  fast) model=your-fast-model ;;
  standard) model=your-standard-model ;;
  *) model=your-deep-model ;;
esac

errors=$(mktemp)
trap 'rm -f "$errors"' EXIT

your-agent --model "$model" --output-schema "$2" --allow-tools search,fetch 2>"$errors"
status=$?

if [ "$status" -ne 0 ]; then
  if grep -q 'usage limit reached' "$errors"; then
    # Say your agent prints "usage limit reached, resets at 2026-11-19T15:00:00Z".
    resets_at=$(grep -o '[0-9-]*T[0-9:]*Z' "$errors" | head -n 1)
    printf '{"error":{"kind":"rate_limited","resets_at":"%s"}}\n' "$resets_at"
  elif grep -q 'not logged in' "$errors"; then
    printf '{"error":{"kind":"auth"}}\n'
  fi
fi

cat "$errors" >&2
exit "$status"
```

### A command for suggestions

An agent that researches well may be too slow to suggest a category while you type. `STOCKPOT_SUGGEST_COMMAND` names a
second command for that one task:

```sh
STOCKPOT_SUGGEST_COMMAND='/usr/local/bin/stockpot-suggest {schema_file}'
```

It is unset by default, and then nothing changes. Its template, output and failures follow the same rules as the agent
command's, and `{tier}` is always `fast`. An unclosed quote stops the server at startup. What differs:

- **It answers suggestions only.** Cards and reports never reach it, and it is not in the app's settings.
- **It has its own queue**, so a suggestion does not wait for a card the agent command is writing.
- **Nothing takes over when it fails.** After a timeout, a usage limit or a login failure the sheet shows no engine
  suggestion, and the note still saves. Passing the note on would send it to a provider you did not choose for it.
- **It receives what you type**, before you save. If it calls another provider than your main engine, that provider
  sees those notes too; for a private note, only the term. Your history still answers first, without a call.
- **Its runs are recorded** as `suggest-command` in `engine_runs` and `/metrics`. The app's engine list and `/healthz`
  do not show it.

The 3 s limit on a suggestion applies. To stay within it, turn off the agent's tools, search and saved sessions, pick a
small model at its lowest effort, and ask for a short answer. [One setup's numbers](#a-suggest-command-through-the-app) are below.

## Measured

What the evals have measured so far. The samples are small and each ran on one setup, so these are
readings, not limits to rely on or a forecast for your instance. **Unmeasured** means that there is no
measurement to report.

**The card and report times in this table are historical.** ENG-7
([#20](https://github.com/MrStnr21/stockpot/issues/20)) took them before
[#216](https://github.com/MrStnr21/stockpot/pull/216) made the first card a full answer. For later
measurements, see [First cards since the richer format](#first-cards-since-the-richer-format) and
[The full public set](#the-full-public-set).

| Measure                          | Agent command, 2026-12-22                     | Gemini free tier, 2026-11-19                                   | GLM, OpenAI-compatible |
| -------------------------------- | --------------------------------------------- | -------------------------------------------------------------- | ---------------------- |
| Suggestion latency               | p50 6.4 s, p95 9.3 s (n = 8)                  | p50 3.1 s, p95 19.0 s ([n = 16](#suggestion-latency))          | Unmeasured             |
| `vocabulary` card, level 1 / 2   | 8.7 s / 11.1 s (n = 1 each)                   | Unmeasured: [every call failed](#the-first-eval-on-a-free-key) | Unmeasured             |
| `technology` card, level 1 / 2   | 12.6 s / 26.2 s (n = 1 each)                  | See the note below / unmeasured                                | Unmeasured             |
| `comparison` card, level 1 / 2   | 29.4 s / 37.9 s (n = 1 each)                  | See the note below / unmeasured                                | Unmeasured             |
| `concept` card, level 1 / 2      | 17.9 s / 24.2 s (n = 1 each)                  | See the note below / unmeasured                                | Unmeasured             |
| `brief` card, level 1            | 23.3 s (n = 1)                                | See the note below                                             | Unmeasured             |
| All cards, levels 1 and 2        | p50 23.3 s, slowest 37.9 s (n = 9)            | Unmeasured                                                     | Unmeasured             |
| `report`, level 1                | p50 1.7 min, slowest 2.2 min (n = 3)          | [46 s](#the-first-eval-on-a-free-key) (n = 1)                  | Unmeasured             |
| Usage per ten notes              | [Estimated below](#agent-usage-per-ten-notes) | Unmeasured                                                     | Unmeasured             |
| Limits shown in the console      | Not applicable                                | Unmeasured: the owner reads them in AI Studio                  | Unmeasured             |
| Concurrency the provider accepts | Not applicable: stockpot runs one at a time   | Unmeasured                                                     | Unmeasured             |

Percentiles are nearest-rank, as the eval computes them: with 8 suggestions, p95 is simply the
slowest one. The Gemini column repeats the sections it links to and was not measured again; for its
other card formats only a range was kept, 11–18 s at p50 per format on Gemini 2.5 Flash.

### The agent command eval

Two runs on 2026-12-22, 16:06–16:16 UTC, made 20 calls on commit `de6b14c`. The agent was Codex
CLI 0.172.0 on a subscription login with the model `gpt-6.2-sol`, at low reasoning effort for `fast`,
medium for `standard` and high for `deep`. Its script allowed web search only and gave the agent no
shell, plugins, MCP servers or memories; it also removed the string lengths and the `format`
keywords the agent rejects from the schema. All 20 calls answered: no timeouts, usage limits or
login errors.

| Check      | Passed   | Check         | Passed |
| ---------- | -------- | ------------- | ------ |
| `schema`   | 20 of 20 | `oneSentence` | 2 of 2 |
| `category` | 6 of 8   | `private`     | 3 of 3 |
| `filler`   | 12 of 12 | `senses`      | 1 of 1 |
| `links`    | 9 of 9   | `uncertain`   | 1 of 1 |
| `repeats`  | 4 of 4   |               |        |

- **`category` misses its threshold:** 75% against the 80% in the
  [rubric](../packages/app/evals/rubric.md#thresholds). "local LLM runners" got `technology` before
  `comparison`, and the invented "Ketterman–Ross scheduling" got `technology`, then `concept`,
  instead of `brief`.
- **Suggestions miss their budget and their timeout.** The runs allowed a suggestion 60 s in order
  to time it. The fastest took 4.7 s, so the product's 3 s timeout would have dropped all 8. Keep
  `suggest` on another engine; with the agent command alone, capture has only history. The
  [baseline of the reference cards](../packages/app/evals/references/README.md#what-was-measured), on another
  model a day later, took 2.9–4.0 s for 16 suggestions: faster, but none within the 1.5 s budget and 14 past the timeout.
- **The answered `language` was wrong for 2 of 8 suggestions:** `ru`, the card language, for the
  English notes "though" and "local LLM runners". The eval has no check for this field, so the pass
  rates do not show it.
- **Quality is not scored.** Accurate, Clear, Right sense and Builds on in the score sheet are
  pending: a person has to fill them in. The automatic checks do not say whether a card is true.
- **It is not the full set.** The runs used 8 of the 27 public notes, each once, with Russian cards
  and no local notes, so they do not accept an engine by the rubric.

To repeat this eval, copy the lines with these ids from
[`notes.jsonl`](../packages/app/evals/notes.jsonl) into two files outside the repository, set
`STOCKPOT_AGENT_COMMAND` as in the [example](#example), and run from the repository root:

```sh
# though, bun, local-llm-runners, index-fund: 12 calls
bun run eval -- --engine agent-command --notes <first file> --language ru \
  --suggest-timeout 60000 --limit 12 --deeper --out <folder>
# flashcards-app, digest-app, grocery-price-tracker, ketterman-ross: 8 calls
bun run eval -- --engine agent-command --notes <second file> --language ru \
  --suggest-timeout 60000 --limit 8 --out <folder>
```

### First cards since the richer format

[#216](https://github.com/MrStnr21/stockpot/pull/216) made the first `technology`, `comparison` and `concept`
cards full answers with a worked example, and asked reports for more too. Two experiments timed
the change and a third repeated two notes, all through the agent command, at level 1, with English
cards and one call at a time. In both comparisons these cards and reports took longer than before, and
`vocabulary` cards did not. The experiments differ in model, wording or notes, so compare a time only
with the others in its own row.

| Experiment                       | Cards timed                                   | Before #216                | After #216                 |
| -------------------------------- | --------------------------------------------- | -------------------------- | -------------------------- |
| A. Large model, full set         | `technology`, `comparison`, `concept` (n = 8) | p50 18.3 s, slowest 27.7 s | p50 59.7 s, slowest 82.0 s |
|                                  | The same and two `vocabulary` cards (n = 10)  | p50 16.3 s, slowest 27.7 s | p50 54.3 s, slowest 82.0 s |
|                                  | `vocabulary`, prompt unchanged (n = 2)        | 6.4 s, 7.9 s               | 6.3 s, 6.6 s               |
|                                  | `report` (n = 2)                              | 69.8 s, 95.9 s             | 106.1 s, 114.7 s           |
| B. Codex setup, earlier wording  | `technology`, `comparison`, `concept` (n = 8) | p50 12.9 s, slowest 24.3 s | p50 44.4 s, slowest 51.9 s |
|                                  | `vocabulary`, prompt unchanged (n = 2)        | 8.4 s, 9.3 s               | 8.4 s, 8.4 s               |
|                                  | `report` (n = 2)                              | 56.6 s, 64.8 s (invalid)   | 84.3 s, 84.2 s             |
| C. Two notes again, a week later | One `technology` and one `comparison` card    | Not run                    | 63.3 s, 63.9 s             |

- **A** ran the twelve [reference notes](../packages/app/evals/references/notes.jsonl), before on 2026-12-23
  and after on 2026-12-24 (UTC), with one large model at medium effort for every tier, and web search and page
  fetching as its only tools. The [record](../packages/app/evals/references/README.md#what-was-measured) keeps
  the model's name with the owner. "After" is the last of three runs, the only one on the final
  wording. The p50 of the eight cards was 52.9 s and 53.7 s in the first two. In the last run 4 of the 8 took over 60 s.
- **B** ran the same notes on the setup of [the agent command eval](#the-agent-command-eval), at medium effort
  for cards and high for reports, with the first version of the new prompts. The final wording was
  not measured there, because the usage limit ran out. The record gives no date.
- **C** ran only `sqlite-wal` and `mixture-of-experts` on 2026-12-30 (UTC), with the final wording and A's
  model settings. In A's last run the same two notes took 50.8 s and 77.4 s, so a single
  card's time moves by many seconds between runs. Its reports are not in the repository.

With eight cards the nearest-rank p50 is the fourth fastest, so half of the cards took longer, and p95 is
the slowest. One card written through the app took 111 s from the button to the page, while other work ran
on the machine; the eval times only the engine call. The
[full result](../packages/app/evals/references/README.md#the-result-of-res-6) has the quality scores and the bars that were missed.

**Through the app, 2026-12-31.** The request behind **Research now** was sent 22 times to a built copy of the app, one at a
time, with one large model at medium effort for every tier, and English cards. The time runs from the
request to `POST /api/notes/:id/research` to the end of its job, so it includes the link check but not showing
the card. All 22 finished on the first attempt.

| Card                                                                        | Time                         |
| --------------------------------------------------------------------------- | ---------------------------- |
| `technology`, `comparison`, `concept`: the eight reference notes, once each | p50 54.9 s, slowest 66.3 s   |
| The same, four of them again and `vector-databases` twice (n = 14)          | p50 56.2 s, slowest 75.8 s   |
| `vocabulary` (n = 2)                                                        | 6.3 s, 6.5 s                 |
| `report`, [prompt version 5][report-v5]: three ideas, twice each (n = 6)    | p50 107.1 s, slowest 113.2 s |

Of the 14 cards, 7 took over 60 s. The log of each report shows a single answer and no draft before it: the
last web result came after 55 to 75 s, and the whole report 27 to 39 s later, at the end. In these runs a stop before
that would have left no partial report to keep. No recorded run has reached the 15-minute limit, so a real timeout is unmeasured.

[report-v5]: ../packages/app/evals/references/README.md#idea-reports-prompt-version-5

**Not measured with the richer format:** Gemini, an OpenAI-compatible engine, Russian cards and level 2.

### The full public set

One run on 2027-01-02, 09:34–10:01 UTC, asked all 27 [public notes](../packages/app/evals/notes.jsonl) for a suggestion
and a first card: 54 calls on commit `33ff57f`, prompt version 5, with English cards. The agent was Codex CLI
0.172.0 on a subscription login with `gpt-6.2-sol`, at low effort for `fast`, medium for `standard` and high for
`deep`. It had web search and a read-only shell that it never used. It also loads the global instructions its owner
keeps on that machine, as the app's own calls do. Nothing was run again. All 54 calls answered, with no timeout,
usage limit or login error.

**These numbers describe prompt version 5.** [#271](https://github.com/MrStnr21/stockpot/pull/271) has since merged
version 6, which adds a rule on abbreviations to the first `technology`, `comparison` and `concept` cards. Version 6 was
[measured on another model only](../packages/app/evals/references/README.md#first-cards-prompt-version-6), where those
cards took longer, so their times and scores here may not hold for it. The other formats' instructions did not change.

| Format       | Cards | p50     | Slowest | Over 60 s | Accurate, mean | Clear, mean |
| ------------ | ----- | ------- | ------- | --------- | -------------- | ----------- |
| `vocabulary` | 5     | 10.0 s  | 10.9 s  | 0         | 5.0            | 4.6         |
| `technology` | 9     | 57.5 s  | 69.8 s  | 2         | 5.0            | 4.9         |
| `comparison` | 2     | 55.7 s  | 73.5 s  | 1         | 4.5            | 5.0         |
| `concept`    | 6     | 50.5 s  | 69.6 s  | 2         | 5.0            | 4.7         |
| `brief`      | 2     | 20.2 s  | 38.9 s  | 0         | 5.0            | 5.0         |
| `report`     | 3     | 104.4 s | 117.5 s | 3         | 5.0            | 4.3         |
| All cards    | 27    | 51.6 s  | 117.5 s | 8         | 4.96           | 4.74        |

Against the [rubric's thresholds](../packages/app/evals/rubric.md#thresholds):

- **Suggestion latency fails:** p50 7.4 s and p95 9.3 s (n = 27) against a p95 under 1.5 s. The fastest took 6.0 s, so the
  product's 3 s timeout would have dropped all 27. The run allowed 60 s to see their content. With the agent
  command alone, capture has only history.
- **Everything else it could measure passes.** Every card passed every automatic check, `private` included. `category`
  passed on 24 of 27 suggestions (89%) and `senses` on 4 of 4. Right sense was 27 of 27.
- **It does not accept the engine.** The threshold also asks for the owner's local notes, which were not run.
  `repeats` and Builds on need level 2, which was not run either.

**How quality was scored.** Two fresh agents of another model from the same vendor scored the cards, each card once, without
being told the engine, the thresholds or the check results. They checked one to three claims per card, those
on `vocabulary` cards from their own knowledge, so the scores are not a full fact check. Of 73 claims, 67 held, 5 could
not be verified and 1 was overstated. The owner scored none.

On the stricter [nine rows of the reference cards](../packages/app/evals/references/README.md#rubric), 5 of 7 cards passed:
all three reports, `sqlite-wal` and `mixture-of-experts`. `goodharts-law` and `local-llm-runners` each missed two must-holds.

### A suggest command through the app

One run on 2027-01-02 sent the 27 public notes to `POST /api/suggest` of a built copy of the app, one at a time, asking
again while an answer was pending, as the capture sheet does. The agent command was set too, and got no call.
`STOCKPOT_SUGGEST_COMMAND` ran a small model at low effort through a second CLI on a subscription login, with no tools.

| Measure                                 | Result                              |
| --------------------------------------- | ----------------------------------- |
| The engine call (n = 26)                | p50 1.4 s, p95 1.6 s, slowest 2.1 s |
| Until the sheet has the answer (n = 27) | p50 2.0 s, p95 2.0 s, slowest 2.1 s |
| `category`                              | 22 of 27 (81%)                      |
| `senses`                                | 4 of 4                              |
| Over the 3 s limit                      | 0                                   |

- **The budget is still missed.** The owner accepted this on 2027-01-02, because the alternative on this setup was no
  suggestion at all; the target stays at a p95 under 1.5 s, and [#16](https://github.com/MrStnr21/stockpot/issues/16) stays open.
- **The wait adds to the call.** The server answers `pending` after 1.2 s and the sheet asks again 0.8 s later, so most
  answers arrive at about 2 s.
- **Other runs were slower.** Three other runs of the same model, one of them through the app and stopped after 17 finished
  calls, had a p95 of 2.0 s or more, and each had one call over 3 s.
- **One miss never reached the engine:** "digest-app" is 81 characters long, and the app asks about 80 at most.

### Agent usage per ten notes

The last column of each table multiplies the mean by ten; it is an estimate, not a run of ten notes.

**Cards in the richer format**, from the 22 runs [through the app](#first-cards-since-the-richer-format) on
2026-12-31. Web calls are the agent's search and page-fetch calls, including fetches that failed or were redirected.

| Call                                           | Calls | Mean input tokens (cached) | Mean output tokens | Mean web calls | Input / output for ten |
| ---------------------------------------------- | ----- | -------------------------- | ------------------ | -------------- | ---------------------- |
| `technology`, `comparison`, `concept`, level 1 | 14    | 61,692 (40,283)            | 4,957              | 16.7           | 617 k / 50 k           |
| `vocabulary`, level 1                          | 2     | 6,096 (1,548)              | 570                | 0              | 61 k / 5.7 k           |
| `report`, level 1                              | 6     | 187,629 (137,203)          | 9,564              | 43.5           | 1.9 M / 96 k           |

The tokens above are the main model's, the ones stockpot recorded. The agent also read the pages with a smaller
model. With that model's tokens, ten cards of the first row come to about 2.6 M input and 211 k output, and ten
reports to 6.6 M and 488 k. Suggestions, level 2 and the share of a plan's quota were not measured.

**The same formats on Codex**, from [the full public set](#the-full-public-set) on 2027-01-02, prompt version 5. Web calls are the
agent's web search tool calls.

| Call                                           | Calls | Mean input tokens (cached) | Mean output tokens | Mean web calls | Input / output for ten |
| ---------------------------------------------- | ----- | -------------------------- | ------------------ | -------------- | ---------------------- |
| Suggestion                                     | 27    | 22,685 (14,251)            | 40                 | 0              | 227 k / 0.4 k          |
| `technology`, `comparison`, `concept`, level 1 | 17    | 145,993 (132,583)          | 1,324              | 8.2            | 1.5 M / 13 k           |
| `vocabulary`, level 1                          | 5     | 23,036 (12,979)            | 190                | 0              | 230 k / 1.9 k          |
| `brief`, level 1                               | 2     | 112,598 (85,485)           | 384                | 3.5            | 1.1 M / 3.8 k          |
| `report`, level 1                              | 3     | 307,179 (275,969)          | 2,588              | 27.3           | 3.1 M / 26 k           |

In this mix, ten notes with a suggestion and a first card that is not a report come to about 1.4 M input tokens, most of them cached, and
10 k output. Ten ideas come to about 3.3 M and 26 k. During the run the account's 5-hour window went from 37% to
64% used and its weekly window from 27% to 31%; other work may have shared it.

**Before the richer first card**, from [the agent command eval](#the-agent-command-eval) on an earlier
Codex setup and other notes, so comparing these tables does not show what the richer card added. In experiment B above, which used that
setup, the input of all 24 calls grew from 1.11 M to 1.73 M tokens. Web calls are the agent's web search tool calls: of
all 39, 30 were searches, 2 opened or searched a page and 7 did not say.

| Call              | Calls | Mean input tokens (cached) | Mean output tokens | Mean web calls | Input / output for ten |
| ----------------- | ----- | -------------------------- | ------------------ | -------------- | ---------------------- |
| Suggestion        | 8     | 13,682 (4,512)             | 43                 | 0              | 137 k / 0.4 k          |
| Card, level 1     | 5     | 45,304 (24,137)            | 444                | 1.4            | 453 k / 4.4 k          |
| Card, level 2     | 4     | 67,894 (46,491)            | 644                | 2              | 679 k / 6.4 k          |
| `report`, level 1 | 3     | 409,791 (339,427)          | 3,873              | 8              | 4.1 M / 38.7 k         |

- **Ten notes with a suggestion and a first card** come to about 590 k input and 4.9 k output
  tokens; ten ideas, with a suggestion and a report, to about 4.2 M and 39 k. The input counts
  include the agent's own instructions: the shortest call already took 13.7 k.
- **The share of a plan's quota is unmeasured.** Over the two runs the account's 5-hour window went
  from 31% to 51% used and its weekly window from 68% to 71%, but other work shared the account, so
  the difference cannot be attributed to the eval.
