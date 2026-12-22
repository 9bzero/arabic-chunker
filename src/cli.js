#!/usr/bin/env node
// arabic-chunker CLI — chunk a file (or stdin) into JSON or Markdown.
// Local-first: reads only the file you name, writes only where you say.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chunkText, summarizeChunks } from './index.js';

const HELP = `arabic-chunker — Arabic-aware chunking for RAG (zero dependencies, local-first)

Usage:
  arabic-chunker [file] [options]
  cat doc.md | arabic-chunker [options]

Options:
  --max-tokens <n>     Token budget per chunk (default 512)
  --min-tokens <n>     Merge undersized chunks when they fit (default 0)
  --overlap <n>        Overlap tokens between chunks (default 15% of max, cap 64)
  --format <fmt>       json (default) or markdown
  --source-id <id>     Source id used in chunk ids (default: file name)
  --no-heading-split   Allow chunks to span headings
  --no-headings        Do not include heading lines in chunk text
  --no-preserve-blocks Split tables/code fences to fit the token budget
                       (default: keep them whole, flagged oversized)
  --out <file>         Write output to a file instead of stdout
  -h, --help           Show this help
  -v, --version        Show version

Examples:
  arabic-chunker examples/sample-ar.md --max-tokens 120
  arabic-chunker doc.md --format markdown --out chunks.md
  cat doc.md | arabic-chunker --overlap 20
`;

function fail(message, code = 2) {
  process.stderr.write(`arabic-chunker: ${message}\n`);
  process.exit(code);
}

function parseArgs(argv) {
  const args = { file: null, format: 'json', options: {} };
  const valueFlags = new Map([
    ['--max-tokens', 'maxTokens'],
    ['--min-tokens', 'minTokens'],
    ['--overlap', 'overlapTokens'],
    ['--source-id', 'sourceId'],
    ['--format', 'format'],
    ['--out', 'out'],
  ]);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      process.stdout.write(HELP);
      process.exit(0);
    }
    if (arg === '-v' || arg === '--version') {
      const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
      process.stdout.write(`${JSON.parse(readFileSync(pkgPath, 'utf8')).version}\n`);
      process.exit(0);
    }
    if (arg === '--no-heading-split') {
      args.options.splitOnHeading = false;
      continue;
    }
    if (arg === '--no-headings') {
      args.options.includeHeadings = false;
      continue;
    }
    if (arg === '--no-preserve-blocks') {
      args.options.preserveBlocks = false;
      continue;
    }
    if (valueFlags.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined) fail(`${arg} needs a value`);
      i += 1;
      const key = valueFlags.get(arg);
      if (key === 'format' || key === 'out') args[key] = value;
      else if (key === 'sourceId') args.options.sourceId = value;
      else {
        const n = Number(value);
        if (!Number.isInteger(n)) fail(`${arg} must be an integer, got "${value}"`);
        args.options[key] = n;
      }
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') fail(`unknown option ${arg} (try --help)`);
    if (args.file) fail('only one input file is supported');
    args.file = arg;
  }
  if (args.format !== 'json' && args.format !== 'markdown') {
    fail(`--format must be json or markdown, got "${args.format}"`);
  }
  return args;
}

function toMarkdown(source, chunks, summary) {
  const lines = [
    `# Chunks: ${source}`,
    '',
    `${summary.chunkCount} chunks · ~${summary.totalTokens} tokens total · ` +
      `mean ~${summary.meanTokens} · mean Arabic ratio ${summary.meanArabicRatio}`,
    '',
  ];
  for (const chunk of chunks) {
    const where = chunk.headingPath.length ? ` · ${chunk.headingPath.join(' > ')}` : '';
    lines.push(
      `## ${chunk.id} · ~${chunk.tokenEstimate} tokens · chars ${chunk.start}–${chunk.end}${where}`,
      '',
      chunk.text,
      '',
    );
  }
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  let text;
  let source;
  try {
    if (args.file && args.file !== '-') {
      text = readFileSync(args.file, 'utf8');
      source = basename(args.file);
    } else {
      if (process.stdin.isTTY) fail('no input file and stdin is a terminal (try --help)');
      text = readFileSync(0, 'utf8');
      source = 'stdin';
    }
  } catch (err) {
    if (err.code === 'ENOENT') fail(`file not found: ${args.file}`, 1);
    fail(err.message, 1);
  }

  if (!args.options.sourceId) args.options.sourceId = source;
  let chunks;
  try {
    chunks = chunkText(text, args.options);
  } catch (err) {
    fail(err.message);
  }
  const summary = summarizeChunks(chunks);
  const output = args.format === 'markdown'
    ? toMarkdown(source, chunks, summary)
    : `${JSON.stringify({ source, options: args.options, summary, chunks }, null, 2)}\n`;

  if (args.out) {
    try {
      writeFileSync(args.out, output);
    } catch (err) {
      fail(err.message, 1);
    }
    process.stderr.write(
      `arabic-chunker: ${summary.chunkCount} chunks (~${summary.totalTokens} tokens) -> ${args.out}\n`,
    );
  } else {
    process.stdout.write(output);
  }
}

main();
