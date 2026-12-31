# Handoff

## Fault hunt (2026-12-31)

Defects found and fixed, each with a test:

1. **`rws-validate` printed a malformed record's text.** For a file or JSON Lines line that isn't JSON, it repeated
   the parser's message, and for some input V8 quotes what it read (`Unexpected token 'J', "Jane Roe..." is not valid
JSON`). That text went to terminals, CI logs and `--json` reports, so personal data in a broken export was printed.
   It now says `not valid JSON`, with the position where the parser stopped when there is one, as `rws-redact` already
   did. Test: `test/cli-and-sync.test.mjs`, "never quotes a malformed record's text".
2. **`validate(record, null)` threw** `TypeError: Cannot read properties of null`, though `validate()` is documented
   never to throw on bad input and `redact(record, null)` already treats null options as the defaults. A caller
   writing `validate(record, opts ?? null)` crashed. null options now mean the defaults. Test:
   `test/validate.test.mjs`, "null options mean the defaults".
3. **`rws-redact --jsonl` succeeded silently on empty input.** Given an empty file, or an empty pipe from an export
   that failed upstream, it printed nothing and exited 0, so `export | rws-redact --jsonl - > redacted.jsonl` looked
   like a successful run. `rws-validate --jsonl` already reports "no records" with exit code 2; `rws-redact` now says
   `<input>: no records` on standard error and exits 2 too. This changes the exit code for a deliberately empty
   export. Test: `test/redact-cli.test.mjs`, "says so when the input has no records".
