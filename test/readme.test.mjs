// The README's TypeScript example still compiles against the published types, as an adopter would write it: the
// ```ts block is type-checked with test/types/tsconfig.json, importing the package by name. It relies on isValid
// narrowing `record` to the format's type, which this also proves. The sample record the README calls valid, and its
// extension example, are validated too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const root = new URL("..", import.meta.url).pathname;

test("the README's TypeScript example type-checks against the package", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const blocks = [...readme.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 1, "the README has a TypeScript example");
  const config = ts.getParsedCommandLineOfConfigFile(
    join(root, "test/types/tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => assert.fail(ts.flattenDiagnosticMessageText(d.messageText, "\n")),
    },
  );
  // `record` is whatever the adopter parsed: unknown until checked.
  const files = new Map(
    blocks.map((code, i) => [join(root, "test/types", `__readme_${i}.ts`), `declare const record: unknown;\n${code}`]),
  );
  const host = ts.createCompilerHost(config.options);
  const read = host.readFile.bind(host);
  const exists = host.fileExists.bind(host);
  host.readFile = (f) => files.get(f) ?? read(f);
  host.fileExists = (f) => files.has(f) || exists(f);
  const program = ts.createProgram([...files.keys()], config.options, host);
  const problems = ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.file && files.has(d.file.fileName))
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  assert.deepEqual(problems, []);
});

test("the README's sample record is valid, as it says, and stays valid with its extension example", async () => {
  const { validate } = await import("../dist/index.js");
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const [record, extension] = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  const parsed = JSON.parse(record);
  assert.deepEqual(validate(parsed), { valid: true, recordType: "permit-application", errors: [] });
  assert.equal(validate({ ...parsed, ...JSON.parse(`{${extension}}`) }).valid, true);
});
