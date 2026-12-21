# Contributing

Thanks for helping improve arabic-chunker. The project is deliberately small:
zero dependencies, Node ≥ 18, local-first, deterministic output.

## Ground rules

- **No runtime dependencies.** If a change seems to need one, open an issue
  first and explain why the standard library cannot do it.
- **Offsets are sacred.** Every chunk's `text` must remain an exact slice of
  the source (`text === source.slice(start, end)`). Tests enforce this.
- **Deterministic.** Same input and options must always produce the same
  chunks — no randomness, no network, no clock.
- **Arabic first, not Arabic only.** Mixed Arabic/Latin text is the normal
  case; keep both working.

## Development

```bash
npm test            # full suite (node --test)
npm run example     # chunk the sample document
node src/cli.js examples/sample-ar.md --format markdown
```

There is nothing to install.

## Making a change

1. Add or update a test that fails without your change. Sentence-splitting
   fixes should include the exact Arabic text that was mis-split.
2. Keep the public API backwards compatible within a major version; note
   user-visible changes in `CHANGELOG.md` under `[Unreleased]`.
3. Update `src/index.d.ts` and the README if you touch the API or options.
4. Run `npm test` and `npm pack --dry-run` before opening the pull request.

## Reporting bugs

Include the input text (or a minimal excerpt), the options used, the chunks
you got, and the chunks you expected. For sentence-boundary bugs, the exact
sentence matters more than a description of it.
