# Security Policy

## Supported versions

Only the latest release receives security fixes.

## Reporting a vulnerability

Please report vulnerabilities privately via GitHub's
[private vulnerability reporting](https://github.com/9bzero/arabic-chunker/security/advisories/new)
instead of opening a public issue. Include a minimal reproduction.

## Threat model notes

arabic-chunker is a local, zero-dependency library and CLI:

- It makes **no network calls** and reads only the file you pass to the CLI
  (or stdin), writing only to stdout or the `--out` path you name.
- Input text is treated as data. The library never evaluates it, and the
  browser playground renders chunk text with `textContent`, not `innerHTML`.
- Pathological inputs (very long tokens, deeply repeated punctuation) are
  handled with bounded work per character; reports of super-linear behaviour
  on crafted input are welcome as security issues.
