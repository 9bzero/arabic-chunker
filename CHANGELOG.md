# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
