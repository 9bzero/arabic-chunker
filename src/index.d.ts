export interface ChunkOptions {
  /** Token budget per chunk (heuristic estimate). Default 512. */
  maxTokens?: number;
  /** Undersized chunks merge into a same-section neighbour when they fit. Default 0. */
  minTokens?: number;
  /** Trailing tokens repeated into the next chunk. Default: 15% of maxTokens, capped at 64. */
  overlapTokens?: number | null;
  /** Never let a chunk span two headings. Default true. */
  splitOnHeading?: boolean;
  /** Include the heading line in the first chunk of its section. Default true. */
  includeHeadings?: boolean;
  /**
   * Keep Markdown tables and fenced code blocks whole, even when one exceeds
   * `maxTokens` (it then gets its own chunk, flagged `oversized`).
   * Default true; `false` splits them at word boundaries to fit the budget.
   */
  preserveBlocks?: boolean;
  /** Prefix for chunk ids (`${sourceId}:${index}`) and `sourceId` metadata. */
  sourceId?: string | null;
  /**
   * Plug in a real tokenizer: budgets, overlap, and `tokenEstimate` then
   * follow it instead of the built-in heuristic. Must return a
   * non-negative finite number, and > 0 for non-empty text.
   */
  countTokens?: ((text: string) => number) | null;
}

export interface LanguageInfo {
  dominant: 'ar' | 'en' | 'mixed' | 'other' | 'unknown';
  arabicRatio: number;
  latinRatio: number;
  otherRatio: number;
  arabicLetters: number;
  latinLetters: number;
  otherLetters: number;
  digits: number;
}

export interface Chunk {
  id: string;
  index: number;
  /** Exact source slice: `text === source.slice(start, end)`. */
  text: string;
  /** Heading path prepended, for embedding. */
  contextualText: string;
  start: number;
  end: number;
  charCount: number;
  tokenEstimate: number;
  wordCount: number;
  sentenceCount: number;
  paragraphCount: number;
  heading: string | null;
  headingPath: string[];
  headingLevel: number;
  sectionId: number;
  overlapTokens: number;
  belowMinTokens: boolean;
  /** Atomic blocks held by this chunk: any of `'table'`, `'code'`. */
  blockTypes: ('table' | 'code')[];
  /** True when the chunk exceeds `maxTokens` (a preserved table/code block). */
  oversized: boolean;
  language: LanguageInfo;
  sourceId?: string;
}

export interface Sentence {
  text: string;
  start: number;
  end: number;
}

export interface ChunkSummary {
  chunkCount: number;
  totalTokens: number;
  meanTokens: number;
  minTokens: number;
  maxTokens: number;
  totalChars: number;
  meanArabicRatio: number;
  sections: number;
}

export declare function chunkText(text: string, options?: ChunkOptions): Chunk[];
export declare function splitSentences(text: string): Sentence[];
export declare function estimateTokens(text: string): number;
export declare function countWords(text: string): number;
export declare function analyzeLanguage(text: string): LanguageInfo;
export declare function normalizeArabic(
  text: string,
  options?: { taMarbuta?: boolean },
): string;
export declare function summarizeChunks(chunks: Chunk[]): ChunkSummary;
