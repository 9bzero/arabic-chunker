// Reproducible benchmark over benchmark/corpus.json. Measures invariants
// a RAG pipeline depends on, plus sentence-boundary endings against a
// naive fixed-character baseline cut into the same number of pieces.
// Usage: node benchmark/run.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs';
import { chunkText } from '../src/index.js';

const { documents } = JSON.parse(readFileSync(new URL('./corpus.json', import.meta.url), 'utf8'));
const SENTENCE_END = /[.!?؟…»"']\s*$/u;
let chunks = 0, exactOffsets = 0, withinBudget = 0, headingCrossings = 0;
let boundaryEnds = 0, baselineBoundaryEnds = 0, baselinePieces = 0;
let coveredChars = 0, totalChars = 0;
const perDocument = {};
for (const doc of documents) {
  const result = chunkText(doc.text, doc.options);
  const covered = new Set();
  let docBoundary = 0;
  for (const c of result) {
    chunks += 1;
    if (doc.text.slice(c.start, c.end) === c.text) exactOffsets += 1;
    if (!c.oversized && c.tokenEstimate <= doc.options.maxTokens) withinBudget += 1;
    else if (c.oversized) withinBudget += 1; // flagged atomic block, by design
    if ((c.text.match(/^#{1,6}\s/gm) ?? []).length > 1) headingCrossings += 1;
    if (SENTENCE_END.test(c.text.trim())) { boundaryEnds += 1; docBoundary += 1; }
    for (let i = c.start; i < c.end; i++) if (!/\s/.test(doc.text[i])) covered.add(i);
  }
  const nonSpace = [...doc.text].filter((ch) => !/\s/.test(ch)).length;
  coveredChars += covered.size;
  totalChars += nonSpace;
  // Naive baseline: fixed-character slices, same piece count.
  const size = Math.ceil(doc.text.length / Math.max(1, result.length));
  for (let s = 0; s < doc.text.length; s += size) {
    baselinePieces += 1;
    if (SENTENCE_END.test(doc.text.slice(s, s + size).trim())) baselineBoundaryEnds += 1;
  }
  perDocument[doc.id] = { chunks: result.length, boundaryEnds: docBoundary };
}
const results = {
  documents: documents.length,
  chunks,
  exactOffsets: `${exactOffsets}/${chunks}`,
  budgetCompliance: withinBudget / chunks,
  coverage: coveredChars / totalChars,
  headingCrossings,
  sentenceBoundaryRate: boundaryEnds / chunks,
  baselineSentenceBoundaryRate: baselineBoundaryEnds / baselinePieces,
  perDocument,
};
console.log(`${documents.length} documents · ${chunks} chunks · exact offsets ${exactOffsets}/${chunks} · budget ${(results.budgetCompliance * 100).toFixed(1)}% · coverage ${(results.coverage * 100).toFixed(1)}% · heading crossings ${headingCrossings}`);
console.log(`sentence-boundary endings: arabic-chunker ${(results.sentenceBoundaryRate * 100).toFixed(1)}% vs fixed-character baseline ${(results.baselineSentenceBoundaryRate * 100).toFixed(1)}%`);
if (process.argv.includes('--write')) {
  writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
}
const ok = exactOffsets === chunks && headingCrossings === 0 && results.coverage > 0.99;
process.exit(ok ? 0 : 1);
