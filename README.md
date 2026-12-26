# Will your Arabic RAG chunks break mid-sentence?

[![CI](https://github.com/9bzero/arabic-chunker/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/arabic-chunker/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/arabic-chunker)](https://github.com/9bzero/arabic-chunker/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

**Arabic-aware chunking for RAG — locally, deterministically, with zero
dependencies.** Boundaries follow document structure (headings →
paragraphs → sentences → clauses) and Arabic punctuation (`؟` `…` `،`
`؛`), instead of slicing every N characters and hoping.

- **Exact offsets:** `chunk.text === source.slice(chunk.start, chunk.end)`,
  always — citations and highlighting are trivial.
- **Sections stay intact:** chunks never span two headings by default,
  and tables/code blocks are atomic, never split mid-row or mid-fence.
- **Your tokenizer, if you have one:** budgets use a built-in heuristic,
  or plug in `countTokens` from your embedding model.
- **Honest scope:** "semantic-ish" — structure-aware, not embedding
  similarity. No API key, no model download, no network.

**[Try it in your browser](https://9bzero.github.io/arabic-chunker/)** —
paste Arabic text, tune budgets, inspect chunks; runs in your page.

## 10-second demo

```bash
git clone https://github.com/9bzero/arabic-chunker.git
cd arabic-chunker
node src/cli.js examples/sample-ar.md --max-tokens 90 --overlap 15 --format markdown
```

Requires Node.js 18+. The npm name is reserved in `package.json`, but
until it is published, clone-and-run is the supported install path.

```js
import { chunkText } from 'arabic-chunker';

const chunks = chunkText(markdown, {
  maxTokens: 512,     // token budget per chunk (heuristic estimate)
  minTokens: 64,      // merge undersized tails into a neighbour when they fit
  overlapTokens: 64,  // trailing context repeated into the next chunk
  sourceId: 'doc-7',  // chunk ids become "doc-7:0", "doc-7:1", …
  // countTokens: (text) => tokenizer.encode(text).length,  // optional, exact
});

for (const chunk of chunks) {
  await embed(chunk.contextualText);        // heading path + body
  store(chunk.id, chunk.start, chunk.end);  // cite the exact source slice
}
```

## Evidence, not adjectives

| Check | Published result |
| --- | ---: |
| Benchmark documents / chunks | 14 / 124 |
| Exact offsets | 124/124 |
| Budget compliance | 100% (within budget or flagged `oversized`) |
| Coverage of non-whitespace text | 100% |
| Heading crossings | 0 |
| Chunks ending at a sentence boundary | 86.3% (fixed-character baseline: 30.6%) |
| Tests | 43 passing |
| Dependencies | 0 |

Reproduce it: `node benchmark/run.mjs`. The corpus is synthetic and
published in [`benchmark/`](benchmark/) — invariant evidence, not a
retrieval-quality claim for your corpus.

## Why Arabic-aware?

Generic splitters break Arabic text in predictable places:

- `؟` and `…` are not sentence terminators in most Latin-centric splitters,
  so questions glue onto the next sentence.
- `،` and `؛` are clause boundaries — the natural fallback when one long
  Arabic sentence exceeds the chunk budget.
- Abbreviations like `د.` (doctor) and decimals like `92.5` / `١٩٨.٥` must
  not split a sentence.
- Arabic words tokenize differently from Latin words, so a character budget
  tuned for English silently overflows an Arabic chunk.

`arabic-chunker` handles all four, plus closing quotes (`«انتهينا.»`),
ellipses, initials, dotted abbreviations (`e.g.`), list items, code fences,
ATX and setext headings, and Arabic-Indic digits (`١٢٣`).

## Guarantees

- **Exact offsets.** `chunk.text === source.slice(chunk.start, chunk.end)`
  for every chunk, always. Citations and highlighting are trivial.
- **Sections stay intact.** By default a chunk never spans two headings, and
  overlap never crosses a heading boundary.
- **Overlap always progresses.** Overlap repeats trailing sentences — or, when
  one sentence alone exceeds the overlap budget, its trailing words — but
  never the whole previous chunk.
- **Budget respected.** Chunks fit `maxTokens` under the built-in estimate
  (a heading line attached to its first chunk is one deliberate exception).
  Over-budget sentences subdivide at clauses, then words, then — for a
  pathological single token — characters.
- **Tables and code stay whole.** A GitHub-flavoured Markdown table or a
  fenced code block is atomic by default (`preserveBlocks: true`): it is
  never split mid-row/mid-fence and never repeated as overlap, because a
  row without its header (or a line without its fence) retrieves as noise.
  A block larger than `maxTokens` gets its own chunk flagged `oversized`,
  with `blockTypes` naming what it holds; set `preserveBlocks: false` (or
  `--no-preserve-blocks`) when a hard token cap matters more than intact
  structure.
- **Deterministic and offline.** Same input, same chunks. No network, no
  randomness, no dependencies.

## Chunk metadata

| Field | Meaning |
|---|---|
| `id`, `index` | `chunk-3`, or `${sourceId}:3` with a `sourceId` |
| `text` | Exact source slice |
| `contextualText` | Heading path prepended to the body — embed this |
| `start`, `end`, `charCount` | Offsets into the source string |
| `tokenEstimate`, `wordCount` | Heuristic size (see below) |
| `sentenceCount`, `paragraphCount` | Structure counts |
| `heading`, `headingPath`, `headingLevel`, `sectionId` | Section context |
| `overlapTokens` | Tokens repeated from the previous chunk |
| `belowMinTokens` | True when a small chunk could not merge |
| `blockTypes` | Atomic blocks held: any of `'table'`, `'code'` |
| `oversized` | True when a preserved table/code block exceeds `maxTokens` |
| `language` | `{ dominant, arabicRatio, latinRatio, … }` for this chunk |

## API

```js
import {
  chunkText,        // (text, options?) -> Chunk[]
  splitSentences,   // (text) -> [{ text, start, end }]
  estimateTokens,   // (text) -> number (heuristic, not a model tokenizer)
  analyzeLanguage,  // (text) -> { dominant, arabicRatio, latinRatio, digits, … }
  normalizeArabic,  // (text, { taMarbuta? }) -> dedup/search key
  countWords,       // (text) -> number
  summarizeChunks,  // (chunks) -> { chunkCount, meanTokens, sections, … }
} from 'arabic-chunker';
```

### Options

| Option | Default | Notes |
|---|---|---|
| `maxTokens` | `512` | Integer ≥ 1 |
| `minTokens` | `0` | Undersized chunks merge into a same-section neighbour when the result fits; otherwise kept and flagged `belowMinTokens` |
| `overlapTokens` | 15% of `maxTokens`, cap 64 | Must be `< maxTokens`; `0` disables |
| `splitOnHeading` | `true` | `false` lets chunks span headings |
| `includeHeadings` | `true` | Heading line included in its section's first chunk |
| `preserveBlocks` | `true` | Tables/code fences never split; an over-budget block gets its own `oversized` chunk. `false` splits them to fit |
| `sourceId` | `null` | Prefixes chunk ids, carried in metadata |
| `countTokens` | `null` | `(text) => number` — plug in your embedding model's real tokenizer; budgets, overlap, and `tokenEstimate` follow it. Returning 0 for non-empty text throws |

### Token estimate

`estimateTokens` is a heuristic, **not** a model tokenizer: Arabic words cost
~3 characters/token, Latin ~4, numbers ~3 digits/token, standalone symbols 1;
diacritics and tatweel are ignored. It is good for chunk sizing and rough
budgeting. If you run close to a hard embedding-model limit, pass that
model's real tokenizer as `countTokens` (library only — the CLI keeps the
heuristic) or leave headroom.

## CLI

```bash
arabic-chunker doc.md --max-tokens 256 --min-tokens 40 --overlap 32
arabic-chunker doc.md --format markdown --out chunks.md
arabic-chunker doc.md --no-preserve-blocks   # hard cap over intact tables/code
cat doc.md | arabic-chunker --source-id my-doc
arabic-chunker --help
```

JSON output is `{ source, options, summary, chunks }`. Markdown output is a
human-readable chunk listing with token counts, offsets, and heading paths.
Exit codes: `0` success, `1` I/O error, `2` usage/option error.

## Examples & playground

- [`examples/basic.mjs`](examples/basic.mjs) — chunk the sample Arabic
  document and print metadata: `node examples/basic.mjs`
- [`examples/rag-pipeline.mjs`](examples/rag-pipeline.mjs) — ingestion sketch:
  embed `contextualText`, cite `start`/`end`
- [`examples/sample-ar.md`](examples/sample-ar.md) — the sample document
- [Live playground](https://9bzero.github.io/arabic-chunker/) — paste text, tune
  budgets, inspect chunks; a synced local copy of the library runs in
  your browser

## How it compares

[LangChain's text splitters](https://docs.langchain.com/oss/python/langchain/chunking)
are the default most people reach for, with the widest menu (code,
HTML, JSON, Markdown headers) and tokenizer-backed variants;
[Chonkie](https://github.com/chonkie-inc/chonkie) is token-native and
fast, with semantic and late chunking; Docling's HybridChunker ties
chunks to a parsed document model. All are Python-first and stronger
for general corpora.

This package is the narrow Arabic end, in JavaScript with zero
dependencies: `؟`/`…` sentence ends, `،`/`؛` clause fallback, `د.`
abbreviations, Arabic-Indic digits, exact offsets, heading paths, and
atomic tables/code — the places Latin-centric splitters break Arabic
text. If your pipeline is Python and your text is mostly English, use
the tools above.

## FAQ

**Is this semantic chunking?** No. Boundaries follow structure and
punctuation, deterministically. Embedding-similarity chunking can find
topic shifts in unstructured prose, at the cost of embedding every
sentence while splitting.

**Can I use my model's tokenizer?** Yes — `countTokens` in the
library. The CLI uses the heuristic; budgets there are approximate.

**What happens to a table bigger than the budget?** It stays whole in
its own chunk, flagged `oversized` with `blockTypes: ['table']`.
Set `preserveBlocks: false` when a hard cap matters more.

**Does overlap duplicate citations?** Overlap repeats trailing
sentences into the next chunk's text, and `overlapTokens` says how
much. Offsets stay exact, so you can deduplicate by range.

**Is the text normalized or rewritten?** Never. Chunk text is an exact
source slice; `normalizeArabic` is a separate helper for dedup/search
keys.

## Honest limits

- **Heuristic tokens by default.** Arabic/Latin character ratios are
  approximations; a chunk can exceed a real model's limit if you size
  to the edge without `countTokens`.
- **Structure, not meaning.** A topic shift inside one paragraph with
  no heading will not be found. Headings help more than any splitter
  setting — fix the documents if you can.
- **Markdown-flavoured input.** Headings, tables, and code fences are
  recognised in Markdown form; HTML/PDF need converting first.
- **Sentence splitting is rule-based.** Abbreviations and initials are
  handled for common Arabic/Latin patterns, not every convention.

## Tuning notes

- Start with `maxTokens` at roughly half your embedding model's context if
  you also prepend instructions/metadata at query time.
- Overlap of 10–20% is a sane default; more overlap mostly buys duplicate
  retrieval hits.
- Pair with a lexical baseline before trusting embeddings blindly — chunk
  size changes retrieval quality, and you can measure it.

## Development

```bash
npm test          # node --test, no dependencies to install
node benchmark/run.mjs
npm run example
npm pack --dry-run
```

Node ≥ 18. MIT licensed. Issues and pull requests welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md).

## Related tools

- [rag-eval-lite](https://github.com/9bzero/rag-eval-lite) — measure retrieval quality locally
- [arabic-prompt-check](https://github.com/9bzero/arabic-prompt-check) — lint Arabic prompts before they reach a model
- [prompt-regression](https://github.com/9bzero/prompt-regression) — regression-test prompts with snapshots and assertions
- [llm-trace-redactor](https://github.com/9bzero/llm-trace-redactor) — redact secrets and PII from LLM traces
