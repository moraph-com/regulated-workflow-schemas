# Contributing

Thanks for helping. Issues and pull requests are welcome from anyone who works with these workflows: risk and
compliance teams, clinicians and patient safety staff, permit technicians and plan reviewers, clerks and board
secretaries, and the people who build their software. Everyone taking part is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

For a schema change, open an issue first with the
[proposal template](https://github.com/moraph-com/regulated-workflow-schemas/issues/new?template=propose-field-or-schema.yml)
so we can agree on the shape before you write it. For a bug in the validator or the commands, a
[bug report](https://github.com/moraph-com/regulated-workflow-schemas/issues/new?template=bug-report.yml) is enough. Good proposals:

- describe the workflow and who needs the data;
- cite the public standard, regulation or common practice behind it;
- give a realistic, fictional example value;
- say whether the change can make a currently valid record invalid (a major version change, see the README).

[GOVERNANCE.md](GOVERNANCE.md) explains how proposals are decided.

## Design rules for schemas

- Every property and definition has a `description` written for the people who fill in the record: what it is, why it
  exists, how to fill it in, and the outside concept it maps to, with the document's name and version. Every enum value
  is explained in its description. Add `examples` where a value's form isn't obvious.
- Say only what a cited document says. Never claim certification or conformance; say a format is informed by, follows
  the concepts of, or maps to a document.
- Objects set `additionalProperties: false`. Local needs go in `extensions`.
- Enum values are lower-case kebab-case. Closed lists have an `other` value where real-world variety needs one.
- Money is `common.schema.json#/$defs/money` (decimal strings). Dates and times are RFC 3339, instants always with a UTC
  offset. Countries and subdivisions are ISO 3166 codes. Currencies are ISO 4217.
- Require only what every organization will have. Prefer optional fields with clear descriptions.
- Keep sensitive data out where possible (see the patient block in `patient-safety-incident`). Mark fields that
  identify or contact a person `"x-sensitivity": "personal"` and narrative fields `"x-sensitivity": "free-text"`.
- A rule JSON Schema can't express goes in `src/rules.ts`, with a WHY comment naming the real-world mistake it prevents,
  and an entry in `RULE_DOCS`.

## Making a change

1. Edit the schema in `schemas/`.
2. Add or update examples in `examples/<format>/`: `valid-*.json` must pass; each `invalid-*.json` needs an
   `invalid-*.expect.json` with the reason and the exact list of errors it must produce (`source`, `keyword`, `path`).
3. Version it, in the same pull request (ask in the issue which release will carry it if it isn't clear):
   - Move **every** schema's `$id`, `common.schema.json` included, to that release's tag (`.../vX.Y.Z/schemas/...`).
     They move together because each record schema reaches the shared definitions through
     `common.schema.json#/$defs/...`, which resolves against its own `$id`. A test fails while a schema differs from the
     file at the tag its `$id` names; a tag still to come is skipped, so the moved `$id`s pass until the release.
   - Bump the changed schema's `schemaVersion` (it's a `const`) and the `schemaVersion` of its examples, and update any
     test or README example that names the old version or `$id`.
   - No schema has changed since v0.1.0. A dry run of these steps (every `$id` to a future tag, `board-action` to
     `0.1.1` with its examples, then step 5) passed every test and check.
   - Because `schemaVersion` is a `const`, this package's `validate()` and `rws-validate` then reject a record that still
     says the old version, even after a change that adds only an optional field. That record stays valid against the
     old schema at its old `$id`. Say so in the changelog line. Whether to keep it that way is open in
     [#100](https://github.com/moraph-com/regulated-workflow-schemas/issues/100).
4. Add a line under `## Unreleased` in `CHANGELOG.md` (add the heading if there isn't one) saying what changed and
   whether it can make a valid record invalid.
5. Run `npm run types && npm run bundles && npm run docs` and commit the regenerated `types/`, `bundles/` and `docs/`.
   They hold the `$id`s and versions, so run this after step 3.
6. Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run format:check` (or `npm run format` to fix). With
   Python and `pip install "jsonschema[format-nongpl]==4.25.1"`, `npm run test:python` checks the bundles and the
   README's Python redaction as CI does. CI also checks the examples from the command line, the package contents
   (`npm pack --dry-run`), and that no commit carries an AI `Co-Authored-By` or "Generated with" line.

All example data must be fictional. Don't paste real records, even redacted ones.

## How the code is laid out

- `schemas/`: the JSON Schemas, the source of truth.
- `scripts/build-generated.mjs`: bundles the schemas into `src/generated/` and precompiles them into standalone
  validators, so the library needs neither file access nor `eval` at run time.
- `src/index.ts` (`validate`, `redact`, error messages), `src/rules.ts` (cross-field rules), `src/redact.ts` (the
  redaction walk), `src/schemas.ts`, `src/ajv.ts` (`createAjv`, a separate entry point), `src/cli.ts`
  (`rws-validate`), `src/redact-cli.ts` (`rws-redact`), `src/jsonl.ts` (the commands' input reader: whole files and
  streaming JSON Lines).
- `scripts/build-types.mjs`, `scripts/build-bundles.mjs` and `scripts/build-docs.mjs`: generate `types/`, `bundles/`
  and `docs/` from the schemas. `bundles/` includes `sensitive-fields.json`, the redaction paths for other languages, so
  a new or changed `x-sensitivity` mark needs `npm run bundles` too.
- `test/`: Node's built-in test runner; `npm test` builds first.

## Dependencies

Dependabot proposes updates weekly, with the development dependencies in one group. It skips two kinds of major
update on purpose (`.github/dependabot.yml`):

- **TypeScript.** `typescript-eslint` declares which TypeScript versions it supports, and a TypeScript major outside
  that range makes `npm ci` fail with `ERESOLVE`, which blocks the whole group. Don't upgrade TypeScript by hand
  either. When `typescript-eslint` publishes support for the next major, raise both together and remove the
  `typescript` entry under `ignore`.
- **`@types/node`.** It follows the oldest Node version in `engines`, so a newer major would type-check calls that
  version lacks. Raise it by hand when the supported range moves.

## License

By contributing you agree that your contribution is licensed under the Apache License 2.0, the license of this
repository.
