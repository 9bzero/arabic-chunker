// Sketch of a RAG ingestion step: chunk -> embed contextualText -> store
// metadata for citations. The embedder here is a stub; swap in your model.
// Run from the repo root:  node examples/rag-pipeline.mjs
import { readFileSync } from 'node:fs';
import { chunkText } from '../src/index.js';

const text = readFileSync(new URL('./sample-ar.md', import.meta.url), 'utf8');

const records = chunkText(text, {
  maxTokens: 160,
  minTokens: 40,
  overlapTokens: 24,
  sourceId: 'sample-ar.md',
}).map((chunk) => ({
  id: chunk.id,
  // Embed the heading-prefixed text so retrieval keeps section context…
  embedText: chunk.contextualText,
  // …but cite the exact source slice.
  citation: { source: chunk.sourceId, start: chunk.start, end: chunk.end },
  metadata: {
    headingPath: chunk.headingPath,
    tokenEstimate: chunk.tokenEstimate,
    arabicRatio: chunk.language.arabicRatio,
  },
}));

console.log(JSON.stringify(records, null, 2));
