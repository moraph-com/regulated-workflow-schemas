# Changelog

All notable changes are recorded here. Each schema is versioned separately (see the README); repository releases are
tagged `vX.Y.Z`.

## Unreleased

- **Changed: `rws-redact --jsonl` exits 2 with `no records` for empty input** instead of printing nothing and exiting 0,
  as `rws-validate --jsonl` does, so an export that failed upstream isn't mistaken for a successful redaction.
- **Fixed: `validate(record, null)` threw** instead of using the defaults, as `redact(record, null)` does.
- **Fixed: `rws-validate` could print a malformed record's text.** For input that isn't JSON it repeated V8's
  message, which can quote the input. It now says `not valid JSON`, with the position where parsing stopped.
- A test requires every cross-field rule to be exercised by an invalid example or a test, so a new rule can't ship
  untested. It found one more, `voting-member`, now tested.
- `rws-validate` shows a tab in a field name, file name or message as `\t` instead of printing it raw, and escapes
  an unknown `--schema` value. `rws-validate` and `rws-redact` now share one escaping helper, so `rws-redact` shows a
  newline as `\n` (was `\u000a`).
- `rws-validate` and `rws-redact` share their version lookup, output writing and wording for a file they can't read
  (`src/cli-shared.ts`), so both now say "no permission to read it" for an unreadable file (rws-redact said
  `can't read (EACCES)`), and rws-redact says "is a folder" for a folder.
- `scripts/build-bundles.mjs` and `scripts/build-docs.mjs` follow `$ref`s with one helper, `scripts/json-pointer.mjs`,
  that decodes JSON Pointer escapes (`~1`, `~0`) and nested pointers as `redact()` does, and throws on a ref that leads
  nowhere instead of guessing. A new test builds a record with every field filled, per format, and checks that
  `bundles/sensitive-fields.json` lists exactly what `redact()` replaces in it.

## 0.12.3 (2026-12-20)

- `rws-validate` reports a failure to write its output other than a closed pipe (a full disk) in one line with exit
  code 2, as `rws-redact` does, instead of crashing with a stack trace. Tests cover `--help`, an unknown option and a
  missing JSON Lines file.
- Tests for `rws-redact`'s `--help`, an unknown option, a missing JSON Lines file, and its exit code 141 when the
  reader closes the output early.
- Tests for five cross-field rules no example exercised (`quorum-consistent`, `recused-not-acting`,
  `outcome-matches-motions`, `decided-has-outcome`, `history-in-order`): each is broken alone and must be the one
  reported.
- CONTRIBUTING: the steps for a schema change now work (every `$id` moves together, versioning before regenerating),
  and name the Python checks and the commit-message check CI runs. The pull request template includes
  `npm run bundles`. README and GOVERNANCE agree on what a breaking change is.

## 0.12.2 (2026-12-20)

- **Fixed: the README's Python redaction example could let personal data through.** It redacted any record, so in an
  invalid one a field the list can't name (an unknown field, or text where a person belongs) came out unchanged. It now
  validates the record against its bundle first and refuses an invalid one, as `redact()` fails closed, and it replaces
  `extensions` instead of dropping it, as `rws-redact` does. If you copied it, update your copy.
  `test/python/check_redaction.py` (run by `npm run test:python` and CI) runs the snippet from the README on every
  example and on planted leaks: a valid record must match `rws-redact` and an invalid one must be refused. Found by an
  independent review of the README.
- README: a redacted record is for people to read and no longer validates; the `$id` tag is the package release, not
  `schemaVersion`; `-q` prints the final counts; `--summary` is in Features.

## 0.12.1 (2026-12-20)

- `rws-validate --summary` fixes from an independent review: problems are grouped by data-free parts (where, which
  check, and a missing field's name), not by messages that quote the record, so many different unknown field names
  count as one kind and can't crowd the common problems out of the summary or fill memory. Each kind shows one
  example, cut to 200 characters, and the last line counts the problems not shown.
- Both commands also show C1 control characters and Unicode line separators in names as escapes.

## 0.12.0 (2026-12-20)

- `rws-validate --summary` ends with the most common problems and how often each occurs, with array positions folded
  together (`/motions/*`), so a large export's systematic problems stand out. It keeps at most 1,000 kinds in memory.
- The README's TypeScript example shows `redact()`, and is type-checked with it.
- SECURITY.md counts a redaction leak as a vulnerability, and CONTRIBUTING lists the redaction files.

## 0.11.1 (2026-12-20)

- Each format's docs point to the ways to share a record without its sensitive fields: `redact()`, `rws-redact`, and
  `bundles/sensitive-fields.json` for other languages.
- A test type-checks the README's TypeScript example against the package, so a renamed type or a wrong field in it
  fails the build instead of an adopter's editor.
- A test runs the README's Python redaction example on every valid example and requires the same result as
  `redact()`, so the example can't go stale. It is skipped where Python isn't installed.
- A test validates the README's sample record, which the README calls valid, with and without its extension example.

## 0.11.0 (2026-12-20)

- `bundles/sensitive-fields.json` lists every field marked `x-sensitivity`, per format and level, as JSON Pointers, so
  a program in any language can redact records without walking the schemas. The README shows it in Python. It is
  generated with the bundles and checked to match what `redact()` replaces in every valid example.

## 0.10.0 (2026-12-20)

- `rws-validate --version` and `rws-redact --version` (`-v`) print the package version.

## 0.9.1 (2026-12-20)

- `rws-redact` fixes from an independent review: a value that isn't a JSON object (`null`, a number, a string, an
  array) is refused even with `--schema`, instead of printing `"[redacted]"` and exiting 0. A failure to write the
  output (a full disk) is one line and exit code 2, not a stack trace. File names in messages show control characters
  as escapes.

## 0.9.0 (2026-12-20)

- `rws-redact` prints a record, or JSON Lines of records, with its sensitive fields replaced, as `redact()` does.
  `--personal-only` keeps free text. A record it can't read or redact is never printed, and its problem is reported
  without its content.

## 0.8.0 (2026-12-20)

- `redact(record)` returns a copy of a record with every field the schema marks `x-sensitivity` (personal data and
  narrative) replaced by `"[redacted]"`, for logs, support tickets and demos. Options choose the levels and the
  replacement. It fails closed: fields the schema doesn't describe are left out, names and all, extensions are
  replaced whole, and a value that doesn't fit its field (text where a person, a date or a code belongs) is replaced.
  A record whose `$schema` and `recordType` disagree, or a misspelled option, throws instead.
- Development: built and type-checked with TypeScript 6.0, as mcp-worker-kit is. The package's code and types are
  unchanged.

## 0.7.0 (2026-12-19)

- `rws-validate -q` (`--quiet`) prints only the records with problems and the summary, not a line for each valid
  record: easier to read for a large JSON Lines export.
- A test checks that each schema's `$id` serves that schema: the file at the release tag its `$id` names must be the
  file in the repository, so an edited schema can't keep an `$id` that sends tools the old text. CI fetches tags for
  it. A tag still to come (the release that will carry a change) is skipped.

## 0.6.2 (2026-12-19)

- `rws-validate --github` names files from the repository's root (`GITHUB_WORKSPACE`), as GitHub resolves annotation
  paths, so annotations land on the right files when a step runs in a subfolder (`working-directory`). The readable
  output keeps the names as given.

## 0.6.1 (2026-12-19)

Fixes from an independent review of 0.5.0 and 0.6.0. Upgrade if you use `--github`. No schema changed.

- `rws-validate` prints each file name, field name and message on one line, with control characters shown as escapes
  (`\n`, `\u001b`). A record chooses its own field names and they appear in error messages: with `--github` in a
  pull request workflow, a field name holding a newline could start a line of its own that GitHub Actions runs as a
  workflow command (a forged annotation, or `::stop-commands::` to hide the real ones). It could not change the exit
  code.
- `isValid()` no longer narrows a value that is already typed (say `BoardAction`) to `never` when the answer is false;
  the generated types don't express the formats and rules, so a typed value can still be invalid. The narrowed type
  carries a private mark that only `isValid()` gives.
- `isValid()` answers false when the format is missing (`undefined` or `null` from JavaScript) instead of accepting a
  valid record of any format.

## 0.6.0 (2026-12-19)

- A [pre-commit](https://pre-commit.com) hook, `rws-validate`, so records can be checked before they are committed
  (`.pre-commit-hooks.yaml`; the README shows the configuration).
- `.npmrc` sets `foreground-scripts=false`, so `npm pack` prints only the tarball's name. pre-commit installs a hook by
  reading that name; with the build's output mixed in, installing the hook failed. npm still shows a failing build's
  output.

No schema changed: every format is still at 0.1.0.

## 0.5.0 (2026-12-19)

Adds `rws-validate --github`, with a ready-to-copy GitHub Actions workflow in the README. No schema changed: every
format is still at 0.1.0.

- `rws-validate --github` also prints GitHub Actions error annotations (`::error file=...,line=...::...`), so in a
  workflow each problem shows on its file in the pull request. Values are escaped as GitHub requires; with `--jsonl`
  each annotation names its line. It can't be combined with `--json`.
- The README has a ready-to-copy GitHub Actions workflow that installs this release from GitHub and checks
  `records/*.json` on every pull request.

## 0.4.0 (2026-12-18)

Adds `isValid()`, a type guard for TypeScript. No schema changed: every format is still at 0.1.0.

- `isValid(record, recordType)`: the same checks as `validate()` (JSON Schema and cross-field rules) as a true/false
  answer. In TypeScript it is a type guard, so a valid record is narrowed to its format's type (`BoardAction`, ...)
  without a cast. `npm run typecheck` now also compiles a type-level test of the narrowing.
- Tests: the bundles are checked in Python's jsonschema too (`npm run test:python`, and in CI).

## 0.3.0 (2026-12-18)

Adds `bundles/`, one self-contained schema per format. No schema changed: every format is still at 0.1.0, and its `$id`
still names the v0.1.0 tag.

- `bundles/`: one self-contained schema per format, the record schema with `common.schema.json` embedded as JSON
  Schema 2020-12 defines bundling, so a validator in any language loads a single file. Each accepts exactly what its
  schema in `schemas/` accepts; tests check that in Ajv strict mode and in a second implementation, against every
  example. Exported as `@moraph/regulated-workflow-schemas/bundles/*`, kept current by `npm run bundles` and
  `bundles:check`. The README's Python example now loads one bundle.

## 0.2.0 (2026-12-18)

A minor release because it requires Node.js 22 or later (breaking before 1.0, as the README's Versioning section
allows). No schema changed: every format is still at 0.1.0, and its `$id` still names the v0.1.0 tag.

- `rws-validate` no longer exits 0 when its output is closed early (`rws-validate --jsonl export.jsonl | head`): the
  records after that point weren't checked. It exits with the worst result so far, or 141 if everything so far was
  valid, so `set -o pipefail` scripts fail on bad data again.
- `validate(record, { recordType: null })` detects the format again, as `undefined` does. Since the unknown-option check
  it had failed every record, which hit callers passing an absent query-string parameter.
- `rws-validate` reads a big-endian UTF-16 file with a stray odd byte at the end, as `--jsonl` already did, instead of
  reporting Node's "Buffer size must be a multiple of 16-bits".
- Tests: the second JSON Schema implementation (@hyperjump/json-schema) now checks formats too, as Ajv does, and a new
  example (`permit-application/invalid-created-at-not-iso`) has a malformed `createdAt`. Until now the cross-check
  couldn't notice two validators disagreeing about a date or an address.
- Breaking: Node.js 22 or later is required (`engines` is `>=22`); Node.js 20 reached end of life on 30 April 2026.
  CI now runs on Node 22, 24 and 26. `rws-validate` always expands `*` itself where the shell does not.
- `rws-validate` says plainly why it can't check a path: a folder ("is a folder: give the files, for example
  `examples/*.json`"), a file it may not read ("no permission to read it"), or a pattern that matches nothing ("no files
  match `examples/nomatch*.json`"). A folder used to print Node's raw "EISDIR" message, and an unmatched pattern "file
  not found".
- `rws-validate` exits quietly when the program reading its output stops early, as `head -1` does, instead of
  crashing with an `EPIPE` stack trace.

## 0.1.1 (2026-12-18)

- `rws-validate` reads UTF-16 files that start with a byte order mark, as Windows PowerShell 5.1 writes for `>` and
  `Out-File`, and standard input in the same encoding. Such files used to be reported as not valid JSON.
- `rws-validate --jsonl` checks JSON Lines files, one record per line, as many exports are written. Each record is
  reported with its line number, and a line that isn't JSON is reported without hiding the others.
- `rws-validate --jsonl` reads the file a line at a time and prints each result as it goes, so an export larger than
  about 512 MB, which used to fail with "Cannot create a string longer than ...", can be checked, in flat memory.
- Security: `detectRecordType()` and `validate()` no longer slow down on a long, crafted `$schema` (CodeQL
  js/polynomial-redos). A `$schema` is matched on its last path segment before any `#` fragment.
- Security: `validate()` rejects a `recordType` option that isn't one of the formats, with a `recordType` error.
  JavaScript callers could pass `"constructor"` and have any record reported valid, or `"foo"` and get a `TypeError`.
- Docs build: table cells escape backslashes before pipes (CodeQL js/incomplete-sanitization).

## 0.1.0 (2026-10-19)

First public draft.

- `vendor-risk-review` 0.1.0, `patient-safety-incident` 0.1.0, `permit-application` 0.1.0, `board-action` 0.1.0.
- `common.schema.json`: identifiers, dates, codes, people, organizations, money, addresses, places, jurisdictions,
  attachments, status history, audit trail, extensions.
- Detailed descriptions on every property and definition: why the field exists, how to fill it in, and the outside
  concept it maps to, with `examples`. Fields holding personal data or narrative carry an `x-sensitivity` annotation
  (`personal` or `free-text`), shown in the docs.
- Validator library and `rws-validate` command line, with cross-field rules for each format. The validators are
  precompiled at build time, so `validate()` runs without file access or `eval`: in Node.js, browsers and Cloudflare
  Workers. `createAjv()` moved to the `@moraph/regulated-workflow-schemas/ajv` entry point.
- Errors in plain language: a choice between fields is one message, conditional requirements say which condition
  applied, and type, format, pattern and list errors explain the expected form.
- `rws-validate` accepts files with a UTF-8 byte order mark, reports unreadable files without hiding other results,
  prints a summary, and expands `*` itself where the shell doesn't (Node.js 22 or later).
- Rules shared by every format: `statusHistory` and `auditTrail` are oldest first, `statusHistory` ends at the current
  status, `updatedAt` is not before `createdAt`.
- `board-action`: thresholds renamed and extended to follow Robert's Rules of Order Newly Revised (majority or
  two-thirds of votes cast, of members present, or of the entire membership); new rules for quorum, absent members
  moving or seconding, complete roll calls, and outcomes backed by an adopted motion. Recusal and abstention are
  distinguished in the descriptions.
- `patient-safety-incident`: age bands follow the AHRQ Common Formats patient age categories; near misses and unsafe
  conditions have no harm assessment (the AHRQ harm scale's "no harm" means the event reached the patient); an unsafe
  condition has no patient block; anonymous reports must not name the reporter in the submission entries;
  `encounterRef` must be a surrogate, not a record or account number.
- `permit-application`: `statutoryClock.timeZone` is required with `dueOn`; BLDS 1.2 mapping corrected (mapped and raw
  fields, residential classification, status mapping, fees, dates); more date-order checks.
- `vendor-risk-review`: life-cycle stages, critical activities and subcontractors described as in OCC Bulletin
  2023-17, with a note on the September 2026 proposed replacement guidance; more date-order checks; the payroll example
  no longer labels employee data as GLBA nonpublic personal information.
- Repository: Code of Conduct (Contributor Covenant 2.1), governance, issue and pull request templates, Prettier and
  ESLint in CI, and a second JSON Schema implementation (@hyperjump/json-schema) in the tests.
