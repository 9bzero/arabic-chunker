# Benchmark

14 synthetic documents — Arabic prose, headings (ATX and setext),
questions with `؟`/`…`, a Markdown table, a code fence, mixed
Arabic/English, one very long clause-joined sentence, abbreviations
(`د.`) and decimals (`92.5`, `١٩٨.٥`-style), lists, quoted speech, and
plain English — chunked at the budgets recorded in
[`corpus.json`](corpus.json).

```bash
node benchmark/run.mjs          # print metrics, exit 1 if an invariant breaks
node benchmark/run.mjs --write  # also refresh results.json
```

Current snapshot: **124 chunks, exact offsets 124/124, budget
compliance 100% (within `maxTokens` or flagged `oversized`), coverage
100% of non-whitespace characters, zero heading crossings, and 86.3%
of chunks ending at a sentence boundary vs 30.6% for a naive
fixed-character baseline cut into the same number of pieces** (see
[`results.json`](results.json)).

Honest scope: synthetic documents, invariant checks — this shows the
chunker keeps its promises, not that any chunk size retrieves well on
your corpus. Retrieval quality still needs measuring with your
embeddings and queries; chunk boundaries are a schema, so pin them
before indexing.
