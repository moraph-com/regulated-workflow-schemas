// Tests for redact(): which fields it replaces, its options, failing closed on fields the schema doesn't describe, and
// leaving the record it was given unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { RECORD_TYPES, commonSchema, redact, schemas } from "../dist/index.js";

const example = (type, name) =>
  JSON.parse(readFileSync(new URL(`../examples/${type}/${name}`, import.meta.url), "utf8"));
const fall = () => example("patient-safety-incident", "valid-inpatient-fall.json");

test("redact replaces personal and free-text fields and keeps the rest", () => {
  const record = fall();
  const out = redact(record);
  assert.equal(out.description, "[redacted]");
  assert.equal(out.eventSubcategory, "[redacted]");
  assert.equal(out.harm.assessedBy, "[redacted]");
  for (const k of [
    "$schema",
    "recordType",
    "schemaVersion",
    "id",
    "createdAt",
    "eventType",
    "status",
    "reachedPatient",
  ])
    assert.deepEqual(out[k], record[k], k);
  assert.deepEqual(record, fall(), "the record given is unchanged");
});

test("redact replaces a marked object or array whole, whatever its type", () => {
  const out = redact(example("permit-application", "valid-residential-addition.json"));
  assert.equal(out.applicant.person, "[redacted]");
  assert.equal(out.applicant.mailingAddress, "[redacted]");
});

test("redact takes the levels to replace and the replacement", () => {
  const record = fall();
  const personal = redact(record, { sensitivity: ["personal"] });
  assert.equal(personal.description, record.description);
  assert.equal(personal.harm.assessedBy, "[redacted]");
  const freeText = redact(record, { sensitivity: ["free-text"], replacement: null });
  assert.equal(freeText.description, null);
  assert.deepEqual(freeText.harm.assessedBy, record.harm.assessedBy);
  assert.deepEqual(redact(record, { sensitivity: [] }), record);
});

test("redact fails closed: fields the schema doesn't describe are replaced", () => {
  const record = JSON.parse(
    '{"recordType":"board-action","extensions":{"examplecity:district":{"councillor":"Ana"}},"surprise":[1,2],"__proto__":{"x":1}}',
  );
  const out = redact(record);
  assert.deepEqual(out.extensions, { "examplecity:district": "[redacted]" });
  assert.equal(out.surprise, "[redacted]");
  assert.ok(Object.hasOwn(out, "__proto__"), "a __proto__ field stays an ordinary field");
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  assert.equal(out.__proto__, "[redacted]");
});

test("redact needs a format it can detect", () => {
  assert.throws(() => redact({ title: "no format" }), TypeError);
  assert.throws(() => redact(fall(), { recordType: "__proto__" }), TypeError);
  assert.equal(redact(fall(), { recordType: "patient-safety-incident" }).description, "[redacted]");
});

test("redact replaces every marked field present in the examples", () => {
  // Every path the schemas mark, collected independently by walking the schemas' own annotations; each such field in a
  // valid example must come back redacted.
  const marked = (node, doc, seen = new Set()) => {
    if (!node || typeof node !== "object" || seen.has(node)) return [];
    seen.add(node);
    if (node["x-sensitivity"]) return [[]];
    if (node.$ref) {
      const [file, ptr] = node.$ref.split("#");
      const target = file === "common.schema.json" ? commonSchema : doc;
      const n = ptr
        .split("/")
        .slice(1)
        .reduce((o, k) => o[k], target);
      return marked(n, target, seen);
    }
    const out = [];
    for (const [k, v] of Object.entries(node.properties ?? {}))
      for (const p of marked(v, doc, new Set(seen))) out.push([k, ...p]);
    if (node.items) for (const p of marked(node.items, doc, new Set(seen))) out.push(["*", ...p]);
    return out;
  };
  let checked = 0;
  for (const type of RECORD_TYPES) {
    const paths = marked(schemas[type], schemas[type]);
    const dir = new URL(`../examples/${type}/`, import.meta.url);
    for (const name of readdirSync(dir).filter((n) => n.startsWith("valid-"))) {
      const out = redact(example(type, name));
      const at = (v, path) =>
        !path.length
          ? [v]
          : path[0] === "*"
            ? Array.isArray(v)
              ? v.flatMap((x) => at(x, path.slice(1)))
              : []
            : v && typeof v === "object" && path[0] in v
              ? at(v[path[0]], path.slice(1))
              : [];
      for (const p of paths)
        for (const v of at(out, p)) {
          assert.equal(v, "[redacted]", `${name} ${p.join("/")}`);
          checked++;
        }
    }
  }
  assert.ok(checked > 50, `only ${checked} marked fields found in the examples`);
});
