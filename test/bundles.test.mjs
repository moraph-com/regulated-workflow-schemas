// The self-contained schemas in bundles/ (scripts/build-bundles.mjs): up to date with schemas/, and each one, loaded
// on its own with nothing else registered, accepts exactly the records the package's validator accepts against the
// JSON Schema, in Ajv and in a second implementation. Runs in its own process, so the second implementation's registry
// holds only the bundles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  registerSchema,
  setShouldValidateFormat,
  validate as hyperjumpValidate,
} from "@hyperjump/json-schema/draft-2020-12";
import "@hyperjump/json-schema/formats";
import { RECORD_TYPES, validate } from "../dist/index.js";
import { ANNOTATION_KEYWORDS, STRICT } from "../dist/ajv.js";

const root = new URL("..", import.meta.url).pathname;
const bundle = (t) => JSON.parse(readFileSync(new URL(`../bundles/${t}.schema.json`, import.meta.url), "utf8"));
const examples = (t) => {
  const dir = new URL(`../examples/${t}/`, import.meta.url);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".expect.json"))
    .map((f) => [f, JSON.parse(readFileSync(new URL(f, dir), "utf8"))]);
};

test("bundles/ is up to date with schemas/", () => {
  const r = spawnSync(process.execPath, ["scripts/build-bundles.mjs", "--check"], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("each bundle is its schema with common.schema.json embedded unchanged, and nothing else", () => {
  // The structural check: the example-based tests below can't notice a weakened definition the examples don't touch.
  const read = (f) => JSON.parse(readFileSync(new URL(`../schemas/${f}`, import.meta.url), "utf8"));
  const common = read("common.schema.json");
  for (const t of RECORD_TYPES) {
    const { $comment, ...rest } = bundle(t);
    assert.equal(typeof $comment, "string", t);
    const { [common.$id]: embedded, ...ownDefs } = rest.$defs;
    assert.deepStrictEqual(embedded, common, `${t}: embedded common`);
    const schema = read(`${t}.schema.json`);
    assert.deepStrictEqual(
      { ...rest, $defs: ownDefs },
      { ...schema, $defs: schema.$defs ?? {} },
      `${t}: record schema`,
    );
  }
});

test("each bundle alone, in Ajv strict mode, accepts exactly what the package's schema check accepts", () => {
  for (const t of RECORD_TYPES) {
    // The package's own strict settings, so a bundle is held to the same standard as the schemas.
    const ajv = new Ajv2020({ ...STRICT, allErrors: true });
    addFormats(ajv);
    for (const k of ANNOTATION_KEYWORDS) ajv.addKeyword(k);
    const check = ajv.compile(bundle(t));
    for (const [f, record] of examples(t))
      assert.equal(check(record), validate(record, { schemaOnly: true }).valid, `${t}/${f}`);
  }
});

test("each bundle alone, in a second implementation, agrees too", async () => {
  setShouldValidateFormat(true);
  for (const t of RECORD_TYPES) {
    const b = bundle(t);
    registerSchema(b);
    for (const [f, record] of examples(t))
      assert.equal(
        (await hyperjumpValidate(b.$id, record)).valid,
        validate(record, { schemaOnly: true }).valid,
        `${t}/${f}`,
      );
  }
});

test("bundles are exported by the package", () => {
  const url = import.meta.resolve("@moraph/regulated-workflow-schemas/bundles/board-action.schema.json");
  assert.equal(JSON.parse(readFileSync(new URL(url), "utf8")).title, "Board action");
});
