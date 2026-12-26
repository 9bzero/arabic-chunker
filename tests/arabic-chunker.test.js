import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkText,
  splitSentences,
  estimateTokens,
  countWords,
  analyzeLanguage,
  normalizeArabic,
  summarizeChunks,
} from '../src/index.js';

const LONG_AR =
  'القهوة مشروب عالمي له تاريخ طويل في الجزيرة العربية. ' +
  'انتشرت المقاهي في المدن الكبرى منذ قرون عديدة. ' +
  'هل تعرف أن أول مقهى موثق ظهر في القرن السادس عشر؟ ' +
  'اليوم تُعد القهوة المختصة صناعة متنامية حول العالم! ' +
  'يختار المحمّصون محاصيلهم بعناية فائقة من مزارع مرتفعة. ' +
  'تؤثر درجة التحميص في النكهة النهائية للكوب بشكل مباشر.';

test('empty and whitespace-only input produce no chunks', () => {
  assert.deepEqual(chunkText(''), []);
  assert.deepEqual(chunkText('  \n\n  '), []);
});

test('rejects non-string input and invalid options', () => {
  assert.throws(() => chunkText(42), TypeError);
  assert.throws(() => chunkText('نص', { maxTokens: 0 }), RangeError);
  assert.throws(() => chunkText('نص', { maxTokens: 10, minTokens: 11 }), RangeError);
  assert.throws(() => chunkText('نص', { maxTokens: 10, overlapTokens: 10 }), RangeError);
  assert.throws(() => chunkText('نص', { overlapTokens: -1 }), RangeError);
});

test('short text is a single chunk with exact offsets', () => {
  const text = 'مرحباً بالعالم. هذا نص قصير.';
  const chunks = chunkText(text);
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].text, text);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks[0].end, text.length);
  assert.equal(chunks[0].id, 'chunk-0');
  assert.equal(chunks[0].sentenceCount, 2);
});

test('every chunk text is an exact source slice', () => {
  const text = `# عنوان\n\n${LONG_AR}\n\n## قسم آخر\n\n${LONG_AR}`;
  const chunks = chunkText(text, { maxTokens: 40, overlapTokens: 8 });
  assert.ok(chunks.length > 2);
  for (const chunk of chunks) {
    assert.equal(chunk.text, text.slice(chunk.start, chunk.end));
    assert.equal(chunk.charCount, chunk.end - chunk.start);
  }
});

test('chunks respect the token budget (allowing heading attachment)', () => {
  const chunks = chunkText(LONG_AR, { maxTokens: 30, overlapTokens: 5 });
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) {
    assert.ok(chunk.tokenEstimate <= 30, `chunk ${chunk.id} has ${chunk.tokenEstimate}`);
  }
});

test('overlap repeats trailing sentences but never the whole chunk', () => {
  const chunks = chunkText(LONG_AR, { maxTokens: 35, overlapTokens: 12 });
  assert.ok(chunks.length >= 2);
  for (let i = 1; i < chunks.length; i += 1) {
    assert.ok(chunks[i].start < chunks[i - 1].end, 'overlap region exists');
    assert.ok(chunks[i].start > chunks[i - 1].start, 'packing made progress');
    assert.ok(chunks[i].overlapTokens > 0);
    assert.ok(chunks[i].overlapTokens <= 12);
  }
});

test('zero overlap produces contiguous, non-overlapping chunks', () => {
  const chunks = chunkText(LONG_AR, { maxTokens: 30, overlapTokens: 0 });
  for (let i = 1; i < chunks.length; i += 1) {
    assert.ok(chunks[i].start >= chunks[i - 1].end);
    assert.equal(chunks[i].overlapTokens, 0);
  }
});

test('headings split sections and populate heading metadata', () => {
  const text = `# الأول\n\n${LONG_AR}\n\n# الثاني\n\n${LONG_AR}`;
  const chunks = chunkText(text, { maxTokens: 200, overlapTokens: 0 });
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].heading, 'الأول');
  assert.equal(chunks[1].heading, 'الثاني');
  assert.notEqual(chunks[0].sectionId, chunks[1].sectionId);
  assert.ok(chunks[0].text.startsWith('# الأول'));
  assert.ok(!chunks[0].text.includes('الثاني'));
});

test('nested headings build a heading path and contextualText', () => {
  const text = '# الدليل\n\nمقدمة قصيرة هنا.\n\n## التحضير\n\n### التقطير\n\nاسكب الماء ببطء شديد.';
  const chunks = chunkText(text, { maxTokens: 200, overlapTokens: 0 });
  const last = chunks[chunks.length - 1];
  assert.deepEqual(last.headingPath, ['الدليل', 'التحضير', 'التقطير']);
  assert.equal(last.headingLevel, 3);
  assert.ok(last.contextualText.startsWith('الدليل > التحضير > التقطير\n\n'));
});

test('heading-only sections do not emit empty chunks', () => {
  const text = '# فارغ\n\n# ممتلئ\n\nنص فعلي هنا.';
  const chunks = chunkText(text);
  assert.equal(chunks.length, 1);
  assert.ok(chunks[0].text.includes('نص فعلي'));
  assert.equal(chunks[0].heading, 'ممتلئ');
});

test('splitOnHeading false lets chunks span headings', () => {
  const text = '# أ\n\nجملة أولى هنا.\n\n# ب\n\nجملة ثانية هنا.';
  const chunks = chunkText(text, { maxTokens: 500, splitOnHeading: false });
  assert.equal(chunks.length, 1);
  assert.ok(chunks[0].text.includes('# ب'));
});

test('includeHeadings false keeps heading lines out of chunk text', () => {
  const text = '# العنوان\n\nنص القسم هنا بالكامل.';
  const chunks = chunkText(text, { includeHeadings: false });
  assert.equal(chunks.length, 1);
  assert.ok(!chunks[0].text.includes('#'));
  assert.equal(chunks[0].heading, 'العنوان');
});

test('setext headings are recognised', () => {
  const text = 'عنوان رئيسي\n===========\n\nنص تحت العنوان.';
  const chunks = chunkText(text);
  assert.equal(chunks[0].heading, 'عنوان رئيسي');
  assert.equal(chunks[0].headingLevel, 1);
});

test('Arabic sentence punctuation: ؟ ! … and closing quotes', () => {
  const text = 'هل أنت جاهز؟ نعم! قال: «انتهينا.» ثم غادر… وبقي الصمت.';
  const sentences = splitSentences(text).map((s) => s.text);
  assert.deepEqual(sentences, [
    'هل أنت جاهز؟',
    'نعم!',
    'قال: «انتهينا.»',
    'ثم غادر…',
    'وبقي الصمت.',
  ]);
});

test('decimals, abbreviations and initials do not split sentences', () => {
  const text = 'قال د. محمد إن الحرارة 92.5 درجة، أي ١٩٨.٥ فهرنهايت تقريباً. ثم بدأ التحضير.';
  const sentences = splitSentences(text).map((s) => s.text);
  assert.equal(sentences.length, 2);
  assert.ok(sentences[0].includes('د. محمد'));
  assert.ok(sentences[0].includes('92.5'));
});

test('Latin abbreviations and domains do not split sentences', () => {
  const text = 'See e.g. the docs at example.com for details. Dr. Smith agreed.';
  const sentences = splitSentences(text).map((s) => s.text);
  assert.deepEqual(sentences, [
    'See e.g. the docs at example.com for details.',
    'Dr. Smith agreed.',
  ]);
});

test('splitSentences offsets slice back to the sentence text', () => {
  const text = '  أول جملة هنا.   ثاني جملة؟\nثالث جملة بلا نقطة';
  for (const s of splitSentences(text)) {
    assert.equal(s.text, text.slice(s.start, s.end));
  }
  assert.equal(splitSentences(text).length, 3);
});

test('an over-budget sentence subdivides at Arabic clauses', () => {
  const text =
    'عندما تصل إلى المزرعة في الصباح الباكر، ستلاحظ الضباب يغطي القمم، ' +
    'وسيسمع صوت الطيور من بعيد؛ ثم تبدأ رحلة الحصاد الطويلة، ' +
    'وتُجمع الثمار الحمراء واحدة تلو الأخرى بعناية شديدة.';
  const chunks = chunkText(text, { maxTokens: 18, overlapTokens: 0 });
  assert.ok(chunks.length >= 2);
  for (const chunk of chunks) assert.ok(chunk.tokenEstimate <= 18);
  // Clause boundaries keep the separator with its clause.
  assert.ok(chunks[0].text.endsWith('،') || chunks[0].text.endsWith('؛'));
});

test('a pathological long token is hard-split and still progresses', () => {
  const text = `بداية ${'x'.repeat(300)} نهاية.`;
  const chunks = chunkText(text, { maxTokens: 20, overlapTokens: 0 });
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) assert.ok(chunk.tokenEstimate <= 25);
  assert.ok(chunks[chunks.length - 1].text.includes('نهاية'));
});

test('minTokens merges an undersized tail into its neighbour', () => {
  const text = `${LONG_AR} جملة أخيرة قصيرة.`;
  const without = chunkText(text, { maxTokens: 60, overlapTokens: 0 });
  const withMin = chunkText(text, { maxTokens: 60, minTokens: 25, overlapTokens: 0 });
  assert.ok(withMin.length <= without.length);
  for (const chunk of withMin.slice(0, -1)) {
    assert.ok(!chunk.belowMinTokens || chunk.tokenEstimate >= 25);
  }
});

test('belowMinTokens flags a small chunk that cannot merge', () => {
  const text = `# أ\n\n${LONG_AR}\n\n# ب\n\nقصير.`;
  const chunks = chunkText(text, { maxTokens: 200, minTokens: 50, overlapTokens: 0 });
  const last = chunks[chunks.length - 1];
  assert.equal(last.heading, 'ب');
  assert.equal(last.belowMinTokens, true);
});

test('language analysis: Arabic, English, mixed, unknown', () => {
  assert.equal(analyzeLanguage('هذا نص عربي خالص تماماً').dominant, 'ar');
  assert.equal(analyzeLanguage('This is plain English text').dominant, 'en');
  const mixed = analyzeLanguage('استخدم مكتبة chunking لتقسيم النصوص العربية الطويلة جداً');
  assert.ok(mixed.arabicRatio > 0.5 && mixed.latinRatio > 0);
  assert.equal(analyzeLanguage('12345 !!!').dominant, 'unknown');
  assert.equal(analyzeLanguage('١٢٣٤٥').digits, 5);
});

test('chunk language metadata reflects the chunk, not the document', () => {
  const text = `# عربي\n\n${LONG_AR}\n\n# English\n\nThis section is written entirely in English for testing purposes only.`;
  const chunks = chunkText(text, { maxTokens: 300, overlapTokens: 0 });
  assert.equal(chunks[0].language.dominant, 'ar');
  assert.equal(chunks[1].language.dominant, 'en');
});

test('estimateTokens: empty is zero, grows with text, ignores diacritics', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('   '), 0);
  assert.ok(estimateTokens(LONG_AR) > estimateTokens('قهوة'));
  assert.equal(estimateTokens('السَّلَامُ'), estimateTokens('السلام'));
  assert.equal(estimateTokens('قهــــوة'), estimateTokens('قهوة'));
});

test('countWords handles Arabic and Latin', () => {
  assert.equal(countWords('مرحباً بالعالم hello world'), 4);
  assert.equal(countWords(''), 0);
});

test('normalizeArabic unifies forms without touching other text', () => {
  assert.equal(normalizeArabic('إلى المدرسة'), 'الي المدرسة');
  assert.equal(normalizeArabic('المدرسة', { taMarbuta: true }), 'المدرسه');
  assert.equal(normalizeArabic('hello'), 'hello');
});

test('sourceId prefixes ids and is carried in metadata', () => {
  const chunks = chunkText(LONG_AR, { maxTokens: 30, sourceId: 'doc-7' });
  assert.equal(chunks[0].id, 'doc-7:0');
  assert.equal(chunks[0].sourceId, 'doc-7');
});

test('list items and code fences survive as content', () => {
  const text = 'خطوات:\n\n- أول خطوة هنا\n- ثاني خطوة هنا\n\n```js\nconst x = 1;\n```\n\nانتهى.';
  const chunks = chunkText(text, { maxTokens: 200, overlapTokens: 0 });
  const joined = chunks.map((c) => c.text).join('\n');
  assert.ok(joined.includes('أول خطوة'));
  assert.ok(joined.includes('const x = 1;'));
});

test('summarizeChunks aggregates and handles empty input', () => {
  assert.equal(summarizeChunks([]).chunkCount, 0);
  const chunks = chunkText(`# أ\n\n${LONG_AR}\n\n# ب\n\n${LONG_AR}`, {
    maxTokens: 50,
    overlapTokens: 0,
  });
  const summary = summarizeChunks(chunks);
  assert.equal(summary.chunkCount, chunks.length);
  assert.equal(summary.sections, 2);
  assert.ok(summary.maxTokens <= 50);
  assert.ok(summary.meanArabicRatio > 0.8);
});

test('default overlap derives from maxTokens', () => {
  const chunks = chunkText(LONG_AR.repeat(4), { maxTokens: 40 });
  assert.ok(chunks.length > 2);
  assert.ok(chunks[1].overlapTokens > 0 && chunks[1].overlapTokens <= 6);
});

const TABLE_DOC = [
  'مقدمة قصيرة عن مبيعات هذا الربع في المنطقة.',
  '',
  '| المدينة | المبيعات | النمو |',
  '|---|---:|:---:|',
  '| الرياض | ١٢٠ | ٥٪ |',
  '| جدة | ٩٠ | ٣٪ |',
  '| الطائف | ٤٠ | ٢٪ |',
  '| الدمام | ٧٥ | ٤٪ |',
  '',
  'خاتمة التقرير هنا الآن.',
].join('\n');

test('a table larger than the budget stays whole in its own oversized chunk', () => {
  const chunks = chunkText(TABLE_DOC, { maxTokens: 25, overlapTokens: 5 });
  const tableChunks = chunks.filter((c) => c.blockTypes.includes('table'));
  assert.equal(tableChunks.length, 1);
  const [table] = tableChunks;
  assert.equal(table.oversized, true);
  assert.ok(table.tokenEstimate > 25);
  // Header, delimiter, and every row travel together; offsets stay exact.
  for (const row of ['| المدينة |', '| الرياض |', '| جدة |', '| الطائف |', '| الدمام |']) {
    assert.ok(table.text.includes(row), row);
  }
  assert.equal(table.text, TABLE_DOC.slice(table.start, table.end));
  // No row leaks into a neighbouring chunk, and prose chunks stay in budget.
  for (const chunk of chunks) {
    if (chunk !== table) {
      assert.ok(!chunk.text.includes('| الرياض |'));
      assert.equal(chunk.oversized, false);
      assert.ok(chunk.tokenEstimate <= 25);
    }
  }
});

test('a fenced code block larger than the budget is never split mid-fence', () => {
  const code = [
    '```js',
    'const rows = loadSalesReport(region, quarter);',
    'const total = rows.reduce((sum, row) => sum + row.sales, 0);',
    'console.log(formatCurrency(total, "SAR"));',
    '```',
  ].join('\n');
  const text = `شرح قبل الكود هنا.\n\n${code}\n\nشرح بعد الكود هنا.`;
  const chunks = chunkText(text, { maxTokens: 20, overlapTokens: 4 });
  const codeChunks = chunks.filter((c) => c.blockTypes.includes('code'));
  assert.equal(codeChunks.length, 1);
  assert.equal(codeChunks[0].text, code);
  assert.equal(codeChunks[0].oversized, true);
  // The fence is not repeated as overlap into the following chunk.
  assert.equal(chunks.filter((c) => c.text.includes('loadSalesReport')).length, 1);
});

test('preserveBlocks: false splits tables and code to fit the budget', () => {
  const chunks = chunkText(TABLE_DOC, { maxTokens: 25, overlapTokens: 0, preserveBlocks: false });
  assert.ok(chunks.length > 2);
  for (const chunk of chunks) {
    assert.equal(chunk.oversized, false);
    assert.ok(chunk.tokenEstimate <= 25, `${chunk.id} ~${chunk.tokenEstimate}`);
  }
  // Content is still all there, just cut across chunks.
  const joined = chunks.map((c) => c.text).join('\n');
  assert.ok(joined.includes('| الدمام |'));
});

test('a table that fits packs with prose and is not repeated as overlap', () => {
  const text = [
    '| الاسم | القيمة |',
    '|---|---|',
    '| أ | ١ |',
    '',
    LONG_AR,
  ].join('\n');
  const chunks = chunkText(text, { maxTokens: 40, overlapTokens: 10 });
  assert.ok(chunks.length > 1);
  assert.equal(chunks.filter((c) => c.text.includes('| الاسم |')).length, 1);
  assert.deepEqual(chunks[0].blockTypes, ['table']);
  assert.equal(chunks[0].oversized, false);
});

test('pipe prose above a rule is not mistaken for a table', () => {
  const text = 'اختر أ | ب من القائمة المتاحة اليوم.\n\n---\n\nنص لاحق بعد الفاصل هنا.';
  const chunks = chunkText(text, { maxTokens: 100, overlapTokens: 0 });
  assert.ok(chunks.every((c) => c.blockTypes.length === 0));
  assert.ok(chunks.map((c) => c.text).join('\n').includes('اختر أ | ب'));
});

test('countTokens plugs a real tokenizer into budgets and metadata', () => {
  const text = 'كلمة '.repeat(40).trim() + '.';
  // A counter that charges 10 tokens per word: budget 50 -> <=5 words/chunk.
  const byWord = (t) => t.trim() === '' ? 0 : t.trim().split(/\s+/).length * 10;
  const chunks = chunkText(text, { maxTokens: 50, overlapTokens: 0, countTokens: byWord });
  assert.ok(chunks.length >= 8);
  for (const c of chunks) {
    assert.ok(c.tokenEstimate <= 50, `chunk over budget: ${c.tokenEstimate}`);
    assert.equal(c.tokenEstimate, byWord(c.text));
    assert.equal(text.slice(c.start, c.end), c.text);
  }
  assert.throws(() => chunkText(text, { countTokens: 'nope' }), /must be a function/);
  assert.throws(() => chunkText(text, { countTokens: () => 0 }), /returned 0/);
  assert.throws(() => chunkText(text, { countTokens: () => Number.NaN }), /non-negative finite/);
});

test('benchmark corpus invariants hold', async () => {
  const { readFileSync } = await import('node:fs');
  const { documents } = JSON.parse(readFileSync(new URL('../benchmark/corpus.json', import.meta.url), 'utf8'));
  assert.ok(documents.length >= 10);
  for (const doc of documents) {
    for (const c of chunkText(doc.text, doc.options)) {
      assert.equal(doc.text.slice(c.start, c.end), c.text, doc.id);
      assert.ok(c.oversized || c.tokenEstimate <= doc.options.maxTokens, doc.id);
    }
  }
});

test('playground ships a synced local copy of the library (no CDN dependency)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const docsCopy = readFileSync(new URL('../docs/arabic-chunker.js', import.meta.url), 'utf8');
  assert.equal(docsCopy, src, 'docs/arabic-chunker.js must match src/index.js — copy it over after editing the library');
  const page = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.match(page, /import\('\.\/arabic-chunker\.js'\)/);
});
