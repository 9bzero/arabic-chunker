// Basic usage: chunk the sample document and print chunk metadata.
// Run from the repo root:  node examples/basic.mjs
import { readFileSync } from 'node:fs';
import { chunkText, summarizeChunks } from '../src/index.js';

const text = readFileSync(new URL('./sample-ar.md', import.meta.url), 'utf8');
const chunks = chunkText(text, { maxTokens: 90, overlapTokens: 15, sourceId: 'sample-ar' });

for (const chunk of chunks) {
  console.log(
    `${chunk.id}  ~${chunk.tokenEstimate} tokens  chars ${chunk.start}-${chunk.end}` +
      `  heading: ${chunk.headingPath.join(' > ') || '(none)'}` +
      `  arabic: ${chunk.language.arabicRatio}`,
  );
}
console.log('\nsummary:', summarizeChunks(chunks));
console.log('\nfirst chunk contextualText (what you would embed):\n');
console.log(chunks[0].contextualText);
