import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const SAMPLE = fileURLToPath(new URL('../examples/sample-ar.md', import.meta.url));

function run(args, input) {
  return spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });
}

test('CLI chunks a file to JSON with summary and metadata', () => {
  const result = run([SAMPLE, '--max-tokens', '90', '--overlap', '10']);
  assert.equal(result.status, 0, result.stderr);
  const payload = JSON.parse(result.stdout);
  assert.equal(payload.source, 'sample-ar.md');
  assert.ok(payload.chunks.length >= 3);
  assert.equal(payload.summary.chunkCount, payload.chunks.length);
  assert.equal(payload.chunks[0].id, 'sample-ar.md:0');
  assert.ok(payload.chunks[0].headingPath.length >= 1);
  assert.ok(payload.chunks[0].language.arabicRatio > 0.5);
});

test('CLI reads stdin and emits markdown', () => {
  const result = run(['--format', 'markdown', '--max-tokens', '30'], '# عنوان\n\nنص عربي قصير هنا للتجربة فقط.');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.startsWith('# Chunks: stdin'));
  assert.ok(result.stdout.includes('## stdin:0'));
  assert.ok(result.stdout.includes('نص عربي قصير'));
});

test('CLI --out writes the file and reports to stderr', () => {
  const dir = mkdtempSync(join(tmpdir(), 'arabic-chunker-'));
  const out = join(dir, 'chunks.json');
  const input = join(dir, 'doc.md');
  writeFileSync(input, '# قسم\n\nمحتوى القسم هنا بالكامل.');
  const result = run([input, '--out', out]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /1 chunks/);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).chunks.length, 1);
});

test('CLI errors: missing file, bad format, unknown flag, bad number', () => {
  assert.equal(run(['/no/such/file.md']).status, 1);
  assert.match(run(['/no/such/file.md']).stderr, /file not found/);
  assert.equal(run(['--format', 'yaml'], 'نص').status, 2);
  assert.equal(run(['--bogus'], 'نص').status, 2);
  assert.equal(run(['--max-tokens', 'abc'], 'نص').status, 2);
  assert.equal(run(['--max-tokens', '10', '--overlap', '10'], 'نص').status, 2);
});

test('CLI --help and --version', () => {
  const help = run(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--max-tokens/);
  const version = run(['--version']);
  assert.equal(version.status, 0);
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
});
