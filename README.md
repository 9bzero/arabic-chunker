# arabic-chunker

[![CI](https://github.com/9bzero/arabic-chunker/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/arabic-chunker/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

Arabic-aware, **semantic-ish chunking for RAG** — locally, deterministically,
with zero dependencies. Boundaries follow document structure (headings →
paragraphs → sentences → clauses) and Arabic punctuation (`؟` `…` `،` `؛`),
instead of slicing every N characters and hoping.

"Semantic-ish" is honest wording: this does not compute embedding similarity.
It gives you coherent, section-respecting chunks with the metadata a retrieval
pipeline actually needs — exact source offsets for citations, heading paths
for context, token estimates for budgeting, and per-chunk language ratios —
without an API key, a model download, or a network call.

```bash
node src/cli.js examples/sample-ar.md --max-tokens 90 --overlap 15 --format markdown
```

```js
import { chunkText } from 'arabic-chunker';

const chunks = chunkText(markdown, {
  maxTokens: 512,     // token budget per chunk (heuristic estimate)
  minTokens: 64,      // merge undersized tails into a neighbour when they fit
  overlapTokens: 64,  // trailing context repeated into the next chunk
  sourceId: 'doc-7',  // chunk ids become "doc-7:0", "doc-7:1", …
});

for (const chunk of chunks) {
  await embed(chunk.contextualText);        // heading path + body
  store(chunk.id, chunk.start, chunk.end);  // cite the exact source slice
}
```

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

### Token estimate

`estimateTokens` is a heuristic, **not** a model tokenizer: Arabic words cost
~3 characters/token, Latin ~4, numbers ~3 digits/token, standalone symbols 1;
diacritics and tatweel are ignored. It is good for chunk sizing and rough
budgeting. If you run close to a hard embedding-model limit, verify with that
model's real tokenizer and leave headroom.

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
- [`docs/index.html`](docs/index.html) — browser playground (paste text, tune
  budgets, inspect chunks; runs locally in your browser)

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
npm run example
npm pack --dry-run
```

Node ≥ 18. MIT licensed. Issues and pull requests welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md).
