// arabic-chunker — Arabic-aware, semantic-ish chunking for RAG.
// Zero dependencies, local-first: no network, no API key, no model download.
//
// "Semantic-ish" is deliberate wording: boundaries follow document structure
// (headings, paragraphs, sentences, clauses) rather than embedding similarity,
// so results are deterministic, explainable, and cheap to run anywhere.

const ARABIC_LETTER = /\p{Script=Arabic}/u;
const LATIN_LETTER = /\p{Script=Latin}/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{Nd}/u;
const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g; // harakat + superscript alef + tatweel

const DEFAULTS = {
  maxTokens: 512,
  minTokens: 0,
  overlapTokens: null, // null -> derived: 15% of maxTokens, capped at 64
  splitOnHeading: true,
  includeHeadings: true,
  sourceId: null,
};

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function assertText(text, fn) {
  if (typeof text !== 'string') {
    throw new TypeError(`${fn}: text must be a string, got ${text === null ? 'null' : typeof text}`);
  }
}

/**
 * Rough token estimate for Arabic/Latin mixed text.
 *
 * This is a heuristic, NOT a model tokenizer. Arabic words are costed at
 * ~3 characters per token and Latin words at ~4, numbers at ~3 digits per
 * token, and standalone symbols at 1. Diacritics and tatweel are ignored.
 * Use it for chunk sizing and budgeting; verify against your embedding
 * model's real tokenizer if you run close to a hard limit.
 */
export function estimateTokens(text) {
  assertText(text, 'estimateTokens');
  const clean = text.replace(DIACRITICS, '');
  let tokens = 0;
  const wordRe = /[\p{L}\p{M}\p{N}]+(?:[.'’\-][\p{L}\p{N}]+)*/gu;
  let lastIndex = 0;
  for (const match of clean.matchAll(wordRe)) {
    tokens += countSymbols(clean.slice(lastIndex, match.index));
    lastIndex = match.index + match[0].length;
    const word = match[0];
    const chars = [...word.replace(/[.'’\-]/g, '')].length;
    if (/^\p{Nd}+$/u.test(word)) {
      tokens += Math.max(1, Math.ceil(chars / 3));
    } else {
      let arabic = 0;
      let letters = 0;
      for (const ch of word) {
        if (LETTER.test(ch)) {
          letters += 1;
          if (ARABIC_LETTER.test(ch)) arabic += 1;
        }
      }
      const divisor = letters > 0 && arabic / letters > 0.5 ? 3 : 4;
      tokens += Math.max(1, Math.ceil(chars / divisor));
    }
  }
  tokens += countSymbols(clean.slice(lastIndex));
  return tokens;
}

function countSymbols(segment) {
  // Sentence punctuation rides along with its word in most tokenizers;
  // standalone symbols/emoji usually cost a token each.
  let n = 0;
  for (const ch of segment) {
    if (/\s/u.test(ch)) continue;
    if ('.!?؟…،؛:؛«»"\'()[]{}<>|/\\@#$%^&*_+=~`'.includes(ch)) continue;
    n += 1;
  }
  return n;
}

export function countWords(text) {
  assertText(text, 'countWords');
  const matches = text.match(/[\p{L}\p{N}]+(?:[.'’\-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

/**
 * Language composition of a text.
 * Ratios are over letters only (digits reported separately), so a chunk of
 * Arabic prose with Latin product names reads as mostly Arabic, as it should.
 */
export function analyzeLanguage(text) {
  assertText(text, 'analyzeLanguage');
  let arabic = 0;
  let latin = 0;
  let other = 0;
  let digits = 0;
  for (const ch of text) {
    if (DIGIT.test(ch)) digits += 1;
    else if (LETTER.test(ch)) {
      if (ARABIC_LETTER.test(ch)) arabic += 1;
      else if (LATIN_LETTER.test(ch)) latin += 1;
      else other += 1;
    }
  }
  const letters = arabic + latin + other;
  const arabicRatio = letters ? arabic / letters : 0;
  const latinRatio = letters ? latin / letters : 0;
  let dominant = 'unknown';
  if (letters > 0) {
    if (arabicRatio >= 0.6) dominant = 'ar';
    else if (latinRatio >= 0.6) dominant = 'en';
    else if (arabicRatio > 0.2 && latinRatio > 0.2) dominant = 'mixed';
    else dominant = 'other';
  }
  return {
    dominant,
    arabicRatio: round4(arabicRatio),
    latinRatio: round4(latinRatio),
    otherRatio: round4(letters ? other / letters : 0),
    arabicLetters: arabic,
    latinLetters: latin,
    otherLetters: other,
    digits,
  };
}

/**
 * Light Arabic normalization for dedup/search keys (not for display):
 * strips diacritics/tatweel and unifies alef forms, alef maksura, and
 * (optionally) ta marbuta. The original text is never mutated by chunking.
 */
export function normalizeArabic(text, options = {}) {
  assertText(text, 'normalizeArabic');
  const { taMarbuta = false } = options;
  let out = text
    .replace(DIACRITICS, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
  if (taMarbuta) out = out.replace(/ة/g, 'ه');
  return out;
}

// ---------------------------------------------------------------------------
// Sentence splitting
// ---------------------------------------------------------------------------

const TERMINATORS = new Set(['.', '؟', '?', '!', '…', '‽']);
const CLOSERS = new Set(['»', '"', "'", '’', '”', ')', ']', '}', '﴾', '›']);
// Abbreviations whose period does not end a sentence (Arabic + common Latin).
const ABBREVIATIONS = new Set([
  'د', 'م', 'هـ', 'ه', 'ق', 'ص', 'ج', 'ط', 'ع', 'س',
  'dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'vs', 'etc', 'fig', 'no',
]);

function isSpace(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === ' ';
}

function wordBefore(text, index) {
  let i = index - 1;
  while (i >= 0 && /[\p{L}]/u.test(text[i])) i -= 1;
  return text.slice(i + 1, index);
}

function periodEndsSentence(text, i) {
  const prev = text[i - 1] ?? '';
  const next = text[i + 1] ?? '';
  // Decimals and version numbers: 3.14, ١.٥ (Arabic-Indic digits included).
  if (DIGIT.test(prev) && DIGIT.test(next)) return false;
  // Ellipsis written as dots is handled by the caller as one terminator.
  const word = wordBefore(text, i);
  if (word) {
    if (ABBREVIATIONS.has(word.toLowerCase())) return false;
    // Single-letter initial: "أ. محمد" / "A. Smith" — but only when what
    // follows looks like a name continuing, i.e. space + letter. A lone
    // letter ending a real sentence is rare enough to accept this trade.
    if ([...word].length === 1 && isSpace(next)) return false;
    // Dotted abbreviations: e.g. i.e. U.S.A.
    if (prev && LETTER.test(prev) && text[i - 2] === '.') return false;
  }
  return true;
}

/**
 * Split text into sentences with exact offsets into the original string.
 * Handles Arabic punctuation (؟ …) alongside Latin, decimals, common
 * abbreviations, initials, ellipses, and closing quotes/brackets.
 * The Arabic semicolon (؛) and comma (،) are clause separators, not
 * sentence terminators — they are used only when a sentence must be
 * subdivided to fit a chunk budget.
 *
 * @returns {{text: string, start: number, end: number}[]}
 *   `text` is always `source.slice(start, end)`.
 */
export function splitSentences(text) {
  assertText(text, 'splitSentences');
  const sentences = [];
  let start = skipSpace(text, 0);
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (TERMINATORS.has(ch)) {
      let end = i + 1;
      if (ch === '.') {
        // Collapse "..." / "...." into one terminator.
        while (text[end] === '.') end += 1;
        if (end - i === 1 && !periodEndsSentence(text, i)) {
          i = end;
          continue;
        }
      }
      // Absorb repeated terminators: ؟! !! ?!
      while (end < text.length && TERMINATORS.has(text[end]) && text[end] !== '.') end += 1;
      // Absorb closing quotes/brackets: «انتهى.» قال
      while (end < text.length && CLOSERS.has(text[end])) end += 1;
      const after = text[end] ?? '';
      // A terminator glued to a following lowercase Latin letter is usually
      // part of a token (file.txt, example.com), not a sentence break.
      if (after && /[a-z]/.test(after) && ch === '.') {
        i = end;
        continue;
      }
      pushSentence(sentences, text, start, end);
      start = skipSpace(text, end);
      i = start;
      continue;
    }
    i += 1;
  }
  if (start < text.length) pushSentence(sentences, text, start, text.length);
  return sentences;
}

function skipSpace(text, i) {
  while (i < text.length && isSpace(text[i])) i += 1;
  return i;
}

function pushSentence(out, text, start, end) {
  let e = end;
  while (e > start && isSpace(text[e - 1])) e -= 1;
  if (e > start) out.push({ text: text.slice(start, e), start, end: e });
}

// ---------------------------------------------------------------------------
// Block parsing (headings / paragraphs / list items / code fences)
// ---------------------------------------------------------------------------

const ATX_HEADING = /^(#{1,6})(?:[ \t]+|(?=[\u0600-\u06FF]))(.+?)[ \t]*#*[ \t]*$/;
const FENCE = /^(```|~~~)/;
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)]|[٠-٩]{1,9}[.)])[ \t]+/;
const HR = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const SETEXT = /^[ \t]*(=+|-+)[ \t]*$/;

function parseBlocks(text) {
  const blocks = [];
  const lines = [];
  let pos = 0;
  for (const raw of text.split('\n')) {
    lines.push({ raw, start: pos, end: pos + raw.length });
    pos += raw.length + 1;
  }

  let paragraph = null; // {start, end, type}
  const flushParagraph = () => {
    if (paragraph) blocks.push(paragraph);
    paragraph = null;
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const trimmed = line.raw.trim();

    if (FENCE.test(trimmed)) {
      flushParagraph();
      const marker = trimmed.slice(0, 3);
      let end = line.end;
      idx += 1;
      while (idx < lines.length) {
        end = lines[idx].end;
        if (lines[idx].raw.trim().startsWith(marker)) break;
        idx += 1;
      }
      blocks.push({ type: 'code', start: line.start, end });
      continue;
    }

    if (trimmed === '') {
      flushParagraph();
      continue;
    }

    const heading = ATX_HEADING.exec(line.raw.trimStart());
    if (heading) {
      flushParagraph();
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        title: heading[2].trim(),
        start: line.start + (line.raw.length - line.raw.trimStart().length),
        end: line.end,
      });
      continue;
    }

    // Setext heading: a text line underlined with === or ---.
    const next = lines[idx + 1];
    if (next && SETEXT.test(next.raw) && !LIST_ITEM.test(line.raw) && paragraph === null) {
      blocks.push({
        type: 'heading',
        level: next.raw.trim().startsWith('=') ? 1 : 2,
        title: trimmed,
        start: line.start,
        end: next.end,
      });
      idx += 1;
      continue;
    }

    if (HR.test(line.raw)) {
      flushParagraph();
      continue;
    }

    if (LIST_ITEM.test(line.raw)) {
      flushParagraph();
      paragraph = { type: 'list-item', start: line.start, end: line.end };
      continue;
    }

    if (paragraph) {
      paragraph.end = line.end;
    } else {
      paragraph = { type: 'paragraph', start: line.start, end: line.end };
    }
  }
  flushParagraph();
  return blocks;
}

// ---------------------------------------------------------------------------
// Units: the smallest pieces packing may move around.
// A unit never crosses a sentence boundary unless the sentence itself is
// over budget, in which case it is subdivided at clauses, then words,
// then (for a single pathological word) characters.
// ---------------------------------------------------------------------------

const CLAUSE_SEPARATORS = new Set(['،', '؛', ':', '—', '–', ';', ',']);

function splitClauses(text, base) {
  const clauses = [];
  let start = skipSpace(text, 0);
  for (let i = start; i < text.length; i += 1) {
    if (CLAUSE_SEPARATORS.has(text[i])) {
      // Keep the separator with the clause it ends.
      pushSentence(clauses, text, start, i + 1);
      start = skipSpace(text, i + 1);
      i = start - 1;
    }
  }
  if (start < text.length) pushSentence(clauses, text, start, text.length);
  return clauses.map((c) => ({ start: base + c.start, end: base + c.end }));
}

function splitWords(text, base, maxTokens) {
  const words = [...text.matchAll(/\S+/gu)].map((m) => ({
    start: base + m.index,
    end: base + m.index + m[0].length,
    text: m[0],
  }));
  const units = [];
  let current = null;
  for (const word of words) {
    const wordTokens = estimateTokens(word.text);
    if (wordTokens > maxTokens) {
      if (current) units.push(current);
      current = null;
      // Pathological single token (long URL/hash): hard-split by characters.
      const charsPerPiece = Math.max(1, maxTokens * 3);
      for (let s = 0; s < word.text.length; s += charsPerPiece) {
        const piece = word.text.slice(s, s + charsPerPiece);
        units.push({
          start: word.start + s,
          end: word.start + s + piece.length,
          tokens: estimateTokens(piece),
        });
      }
      continue;
    }
    if (current && current.tokens + wordTokens > maxTokens) {
      units.push(current);
      current = null;
    }
    if (!current) current = { start: word.start, end: word.end, tokens: wordTokens };
    else {
      current.end = word.end;
      current.tokens += wordTokens;
    }
  }
  if (current) units.push(current);
  return units;
}

function sentenceUnits(source, sentence, maxTokens) {
  const tokens = estimateTokens(sentence.text);
  if (tokens <= maxTokens) {
    return [{ start: sentence.start, end: sentence.end, tokens, kind: 'sentence' }];
  }
  const units = [];
  for (const clause of splitClauses(sentence.text, sentence.start)) {
    const clauseText = source.slice(clause.start, clause.end);
    const clauseTokens = estimateTokens(clauseText);
    if (clauseTokens <= maxTokens) {
      units.push({ ...clause, tokens: clauseTokens, kind: 'clause' });
    } else {
      for (const piece of splitWords(clauseText, clause.start, maxTokens)) {
        units.push({ ...piece, kind: 'words' });
      }
    }
  }
  return units;
}

/** Trailing words of a unit fitting a token budget, as an overlap unit. */
function trailingWords(source, unit, budget) {
  if (budget <= 0) return null;
  const slice = source.slice(unit.start, unit.end);
  const words = [...slice.matchAll(/\S+/gu)];
  let tokens = 0;
  let first = null;
  for (let i = words.length - 1; i >= 0; i -= 1) {
    const wordTokens = estimateTokens(words[i][0]);
    if (tokens + wordTokens > budget) break;
    tokens += wordTokens;
    first = words[i];
  }
  if (!first) return null;
  return {
    start: unit.start + first.index,
    end: unit.end,
    tokens,
    kind: 'overlap',
  };
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

function resolveOptions(options) {
  if (options === undefined) options = {};
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('chunkText: options must be an object');
  }
  const opts = { ...DEFAULTS, ...options };
  for (const key of ['maxTokens', 'minTokens']) {
    if (!Number.isInteger(opts[key]) || opts[key] < (key === 'maxTokens' ? 1 : 0)) {
      throw new RangeError(`chunkText: ${key} must be an integer >= ${key === 'maxTokens' ? 1 : 0}`);
    }
  }
  if (opts.minTokens > opts.maxTokens) {
    throw new RangeError('chunkText: minTokens must not exceed maxTokens');
  }
  if (opts.overlapTokens === null || opts.overlapTokens === undefined) {
    opts.overlapTokens = Math.min(64, Math.floor(opts.maxTokens * 0.15));
  }
  if (!Number.isInteger(opts.overlapTokens) || opts.overlapTokens < 0) {
    throw new RangeError('chunkText: overlapTokens must be an integer >= 0');
  }
  if (opts.overlapTokens >= opts.maxTokens) {
    throw new RangeError('chunkText: overlapTokens must be smaller than maxTokens');
  }
  opts.splitOnHeading = Boolean(opts.splitOnHeading);
  opts.includeHeadings = Boolean(opts.includeHeadings);
  if (opts.sourceId !== null && opts.sourceId !== undefined && typeof opts.sourceId !== 'string') {
    throw new TypeError('chunkText: sourceId must be a string');
  }
  return opts;
}

/**
 * Chunk a document for retrieval.
 *
 * Boundaries prefer, in order: headings (a chunk never spans two sections
 * unless `splitOnHeading: false`), paragraph breaks, sentence ends, clause
 * punctuation (، ؛ :), then word boundaries. Overlap repeats trailing
 * sentences of the previous chunk — never across a heading, and never the
 * whole previous chunk, so packing always makes progress.
 *
 * Every chunk's `text` is an exact slice of the source:
 * `text === source.slice(chunk.start, chunk.end)`, which makes citations
 * and offset-based highlighting trivial. `contextualText` prepends the
 * heading path for embedding, so a chunk deep in a document still carries
 * its section context without breaking the offset guarantee.
 */
export function chunkText(text, options = {}) {
  assertText(text, 'chunkText');
  const opts = resolveOptions(options);
  if (text.trim() === '') return [];

  const blocks = parseBlocks(text);
  const rawChunks = []; // {units, sectionId, headingPath, headingLevel}
  let headingStack = []; // [{level, title}]
  let sectionId = 0;
  let current = null; // {units, tokens, sectionId, headingPath, headingLevel}
  let pendingHeadings = []; // heading units waiting for their first content

  const snapshot = () => ({
    sectionId,
    headingPath: headingStack.map((h) => h.title),
    headingLevel: headingStack.length ? headingStack[headingStack.length - 1].level : 0,
  });

  const flush = () => {
    if (current && current.units.some((u) => u.kind !== 'heading')) {
      rawChunks.push(current);
    }
    current = null;
  };

  const startChunk = (overlapUnits = []) => {
    current = {
      units: [...overlapUnits],
      tokens: overlapUnits.reduce((sum, u) => sum + u.tokens, 0),
      overlapTokens: overlapUnits.reduce((sum, u) => sum + u.tokens, 0),
      ...snapshot(),
    };
  };

  const addUnit = (unit) => {
    if (!current) startChunk();
    if (
      current.tokens + unit.tokens > opts.maxTokens &&
      current.units.some((u) => u.kind !== 'heading')
    ) {
      const previous = current;
      flush();
      // Overlap: trailing non-heading units of the previous chunk, trimmed
      // from the front until the incoming unit also fits.
      let overlap = [];
      if (opts.overlapTokens > 0 && previous.sectionId === sectionId) {
        let budget = Math.min(opts.overlapTokens, opts.maxTokens - unit.tokens);
        const candidates = previous.units.filter((u) => u.kind !== 'heading');
        // Never repeat the entire previous chunk: whole units are capped at
        // candidates.length - 1 (a partial trailing-words unit may still be
        // taken from a single-unit chunk, since it cannot cover it fully).
        const maxCount = Math.max(0, candidates.length - 1);
        for (
          let i = candidates.length - 1;
          i >= 0 && (overlap.length < maxCount || (candidates.length === 1 && overlap.length === 0));
          i -= 1
        ) {
          if (candidates[i].tokens > budget || candidates.length === 1) {
            // The trailing sentence alone exceeds the overlap budget (common
            // when overlap < one sentence): repeat its trailing words instead
            // of dropping overlap entirely.
            const cap = candidates.length === 1
              ? Math.min(budget, candidates[i].tokens - 1)
              : budget;
            const partial = trailingWords(text, candidates[i], cap);
            if (partial) overlap.unshift(partial);
            break;
          }
          budget -= candidates[i].tokens;
          overlap.unshift(candidates[i]);
        }
      }
      startChunk(overlap);
    }
    current.units.push(unit);
    current.tokens += unit.tokens;
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      if (opts.splitOnHeading) flush();
      while (headingStack.length && headingStack[headingStack.length - 1].level >= block.level) {
        headingStack.pop();
      }
      headingStack.push({ level: block.level, title: block.title });
      sectionId += 1;
      if (opts.includeHeadings) {
        const unit = {
          start: block.start,
          end: block.end,
          tokens: estimateTokens(text.slice(block.start, block.end)),
          kind: 'heading',
        };
        if (opts.splitOnHeading) pendingHeadings.push(unit);
        else addUnit(unit);
      }
      continue;
    }

    const blockText = text.slice(block.start, block.end);
    let units;
    if (block.type === 'code') {
      const tokens = estimateTokens(blockText);
      units = tokens <= opts.maxTokens
        ? [{ start: block.start, end: block.end, tokens, kind: 'code' }]
        : splitWords(blockText, block.start, opts.maxTokens).map((u) => ({ ...u, kind: 'code' }));
    } else {
      units = [];
      for (const sentence of splitSentences(blockText)) {
        const shifted = {
          text: sentence.text,
          start: block.start + sentence.start,
          end: block.start + sentence.end,
        };
        units.push(...sentenceUnits(text, shifted, opts.maxTokens));
      }
      if (units.length === 0 && blockText.trim() !== '') {
        units = splitWords(blockText, block.start, opts.maxTokens)
          .map((u) => ({ ...u, kind: 'words' }));
      }
    }

    for (const unit of units) {
      if (pendingHeadings.length) {
        // Headings attach to the first chunk of their section. If they alone
        // would crowd out the first unit, the chunk still starts with them:
        // section context is worth more than a slightly fuller chunk.
        if (!current) startChunk();
        for (const h of pendingHeadings) {
          current.units.push(h);
          current.tokens += h.tokens;
        }
        pendingHeadings = [];
        Object.assign(current, snapshot());
      }
      addUnit({ ...unit, paragraphStart: unit === units[0] });
    }
  }
  flush();

  // minTokens: merge an undersized chunk into its same-section neighbour
  // when the result still fits the budget. A small chunk that cannot merge
  // is kept and flagged via metadata rather than silently padded.
  const merged = [];
  for (const chunk of rawChunks) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      chunk.tokens < opts.minTokens &&
      prev.sectionId === chunk.sectionId &&
      prev.tokens + chunk.tokens - chunk.overlapTokens <= opts.maxTokens
    ) {
      // Drop the overlap duplication: keep units starting after prev's end.
      const prevEnd = prev.units[prev.units.length - 1].end;
      const extra = chunk.units.filter((u) => u.end > prevEnd);
      prev.units.push(...extra);
      prev.tokens = prev.units.reduce((sum, u) => sum + u.tokens, 0);
      continue;
    }
    merged.push(chunk);
  }

  return merged.map((chunk, index) => {
    const start = chunk.units[0].start;
    const end = chunk.units[chunk.units.length - 1].end;
    const chunkTextValue = text.slice(start, end);
    const heading = chunk.headingPath.length
      ? chunk.headingPath[chunk.headingPath.length - 1]
      : null;
    // Avoid duplicating the heading: when the chunk text already starts
    // with heading lines, the contextual body starts at the first content.
    const firstContent = chunk.units.find((u) => u.kind !== 'heading');
    const body = firstContent ? text.slice(firstContent.start, end) : chunkTextValue;
    const contextualText = chunk.headingPath.length
      ? `${chunk.headingPath.join(' > ')}\n\n${body}`
      : chunkTextValue;
    return {
      id: opts.sourceId ? `${opts.sourceId}:${index}` : `chunk-${index}`,
      index,
      text: chunkTextValue,
      contextualText,
      start,
      end,
      charCount: end - start,
      tokenEstimate: estimateTokens(chunkTextValue),
      wordCount: countWords(chunkTextValue),
      sentenceCount: chunk.units.filter((u) => u.kind === 'sentence').length,
      paragraphCount: chunk.units.filter((u) => u.paragraphStart).length,
      heading,
      headingPath: [...chunk.headingPath],
      headingLevel: chunk.headingLevel,
      sectionId: chunk.sectionId,
      overlapTokens: chunk.overlapTokens ?? 0,
      belowMinTokens: estimateTokens(chunkTextValue) < opts.minTokens,
      language: analyzeLanguage(chunkTextValue),
      ...(opts.sourceId ? { sourceId: opts.sourceId } : {}),
    };
  });
}

/** Summary statistics over a chunk array (for CLI reports and tuning). */
export function summarizeChunks(chunks) {
  if (!Array.isArray(chunks)) throw new TypeError('summarizeChunks: chunks must be an array');
  if (chunks.length === 0) {
    return {
      chunkCount: 0, totalTokens: 0, meanTokens: 0, minTokens: 0,
      maxTokens: 0, totalChars: 0, meanArabicRatio: 0, sections: 0,
    };
  }
  const tokens = chunks.map((c) => c.tokenEstimate);
  const totalTokens = tokens.reduce((a, b) => a + b, 0);
  return {
    chunkCount: chunks.length,
    totalTokens,
    meanTokens: round4(totalTokens / chunks.length),
    minTokens: Math.min(...tokens),
    maxTokens: Math.max(...tokens),
    totalChars: chunks.reduce((sum, c) => sum + c.charCount, 0),
    meanArabicRatio: round4(
      chunks.reduce((sum, c) => sum + c.language.arabicRatio, 0) / chunks.length,
    ),
    sections: new Set(chunks.map((c) => c.sectionId)).size,
  };
}
