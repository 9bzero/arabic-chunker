# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0]

### Added

- Pluggable token counter: `countTokens: (text) => number` in
  `chunkText` options. Budgets, overlap, and `tokenEstimate` follow
  your embedding model's real tokenizer instead of the built-in
  heuristic. A counter returning 0 for non-empty text, or a
  non-finite/negative number, throws instead of silently disabling
  the budget.
- Published benchmark: 14 synthetic Arabic/mixed documents in
  `benchmark/`, measuring exact offsets, budget compliance,
  coverage, heading discipline, and sentence-boundary endings
  against a fixed-character baseline. Playground now loads a synced
  local copy of the library.

### Added

- Atomic tables and code blocks: GitHub-flavoured Markdown tables are now
  parsed as blocks, and tables/fenced code are kept whole by default
  (`preserveBlocks: true`) instead of being split at word boundaries. A
  block larger than `maxTokens` gets its own chunk flagged `oversized`
  (with `blockTypes` metadata) and is never repeated as overlap;
  `preserveBlocks: false` / CLI `--no-preserve-blocks` restores budget-fit
  splitting. Playground gained a preserve-blocks toggle and a sample table.

## [0.1.0] - 2026-12-21

### Added

- `chunkText`: Arabic-aware chunking for RAG with heading/paragraph/sentence/
  clause boundaries, token budgets (`maxTokens`/`minTokens`), sentence- and
  word-level overlap, and exact source offsets on every chunk.
- Chunk metadata: heading path/level, section id, token estimate, word and
  sentence counts, overlap size, `belowMinTokens` flag, per-chunk language
  analysis, and `contextualText` (heading path + body) for embedding.
- `splitSentences` with Arabic punctuation (`؟` `…`), closing quotes,
  decimals (including Arabic-Indic digits), abbreviations, and initials.
- `estimateTokens`, `countWords`, `analyzeLanguage`, `normalizeArabic`,
  and `summarizeChunks` helpers.
- CLI (`arabic-chunker`) reading a file or stdin, emitting JSON or Markdown,
  with `--max-tokens`, `--min-tokens`, `--overlap`, `--source-id`,
  `--no-heading-split`, `--no-headings`, and `--out`.
- Examples, browser playground (`docs/index.html`), TypeScript declarations,
  and a zero-dependency test suite.
