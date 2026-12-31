# Handoff

## Fault hunt (2026-12-31)

Defects found and fixed, each with a test:

1. **`rws-validate` printed a malformed record's text.** For a file or JSON Lines line that isn't JSON, it repeated
   the parser's message, and for some input V8 quotes what it read (`Unexpected token 'J', "Jane Roe..." is not valid
JSON`). That text went to terminals, CI logs and `--json` reports, so personal data in a broken export was printed.
   It now says `not valid JSON`, with the position where the parser stopped when there is one, as `rws-redact` already
   did. Test: `test/cli-and-sync.test.mjs`, "never quotes a malformed record's text".
