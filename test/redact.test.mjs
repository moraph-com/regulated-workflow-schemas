// Tests for redact(): which fields it replaces, its options, failing closed on fields the schema doesn't describe, and
// leaving the record it was given unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { RECORD_TYPES, commonSchema, redact, schemas } from "../dist/index.js";
import { followRef } from "../scripts/json-pointer.mjs";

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

test("redact fails closed: unknown fields are left out, names and all, and extensions replaced whole", () => {
  const record = JSON.parse(
    '{"recordType":"board-action","extensions":{"examplecity:Ana Lopez":"x"},"Ana Lopez 1 Elm St":[1],"__proto__":{"x":1}}',
  );
  const out = redact(record);
  assert.deepEqual(Object.keys(out), ["recordType", "extensions"]);
  assert.equal(out.extensions, "[redacted]");
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
});

test("redact replaces a value that doesn't fit its field, whatever the field", () => {
  const out = redact({
    recordType: "patient-safety-incident",
    patient: "Jane Doe, DOB 1950-01-02",
    reporter: "Nurse Ana Lopez 555-0100",
    eventType: "Jane Doe fell in room 4",
    id: "Jane Doe",
    createdAt: "Jane",
  });
  for (const k of ["patient", "reporter", "eventType", "id", "createdAt"]) assert.equal(out[k], "[redacted]", k);
  const board = redact({
    recordType: "board-action",
    members: ["Ana Lopez"],
    agendaItem: { publicComments: ["Bob: 1 Elm"] },
  });
  assert.deepEqual(board.members, ["[redacted]"]);
  assert.deepEqual(board.agendaItem.publicComments, ["[redacted]"]);
  assert.equal(redact("Jane Doe", { recordType: "patient-safety-incident" }), "[redacted]");
});

test("redact keeps unmarked nested values that fit", () => {
  const record = fall();
  const out = redact(record);
  assert.deepEqual(out.harm.level ?? null, record.harm.level ?? null);
  assert.deepEqual(
    out.statusHistory.map((s) => s.status),
    record.statusHistory.map((s) => s.status),
  );
  assert.deepEqual(out.facility, record.facility);
});

test("redact refuses what it can't redact safely", () => {
  assert.throws(() => redact({ title: "no format" }), /can't be detected/);
  assert.throws(() => redact(fall(), { recordType: "__proto__" }), /unknown format/);
  const mismatch = { ...fall(), recordType: "board-action" };
  assert.throws(() => redact(mismatch), /names patient-safety-incident but recordType is board-action/);
  for (const sensitivity of [["Personal"], "personal", {}, [null]])
    assert.throws(() => redact(fall(), { sensitivity }), TypeError, JSON.stringify(sensitivity));
  assert.equal(redact(fall(), null).description, "[redacted]");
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

test("bundles/sensitive-fields.json lists exactly what redact replaces in the examples", () => {
  // The same answer two ways: the generated list for other languages, and redact() itself.
  const fields = JSON.parse(readFileSync(new URL("../bundles/sensitive-fields.json", import.meta.url), "utf8"));
  const matches = (pattern, path) => {
    const a = pattern.split("/");
    const b = path.split("/");
    return a.length === b.length && a.every((x, i) => x === "*" || x === b[i]);
  };
  let compared = 0;
  for (const type of RECORD_TYPES) {
    const listed = [...fields[type].personal, ...fields[type]["free-text"]];
    const dir = new URL(`../examples/${type}/`, import.meta.url);
    for (const name of readdirSync(dir).filter((n) => n.startsWith("valid-"))) {
      const flat = (v, p = "") =>
        v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => flat(x, `${p}/${k}`)) : [[p, v]];
      // Leaves redact replaced, and the deepest replaced ancestors (a marked object comes back as one string).
      const replaced = flat(redact(example(type, name)))
        .filter(([, v]) => v === "[redacted]")
        .map(([p]) => p);
      // extensions is replaced whole because nothing describes its content; the list says so instead of naming it.
      for (const p of replaced.filter((x) => !/(^|\/)extensions(\/|$)/.test(x)))
        assert.ok(
          listed.some((l) => matches(l, p)),
          `${type} ${name}: ${p} isn't listed`,
        );
      for (const l of listed)
        for (const [p] of flat(example(type, name)))
          if (
            l.split("/").every((x, i) => x === "*" || x === p.split("/")[i]) &&
            p.split("/").length >= l.split("/").length
          ) {
            const at = p.split("/").slice(0, l.split("/").length).join("/");
            assert.ok(replaced.includes(at), `${type} ${name}: ${at} is listed but not redacted`);
            compared++;
          }
    }
  }
  assert.ok(compared > 50, `only ${compared} listed fields found in the examples`);
});

test("sensitive-fields.json matches redact() on a record with every field filled", () => {
  // The examples fill only some fields, so build, per format, a record from the schema itself with every property
  // present (one item in each array) and a value that fits each field. redact() must then replace exactly the paths
  // bundles/sensitive-fields.json lists, with * as item 0: no more (a field the list misses), no fewer.
  const fields = JSON.parse(readFileSync(new URL("../bundles/sensitive-fields.json", import.meta.url), "utf8"));
  const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  // Every schema node that applies at one place, as redact() sees them: $refs followed, combinator branches included.
  const expand = (start) => {
    const out = [];
    const queue = [start];
    for (let at = queue.shift(); at; at = queue.shift()) {
      if (out.some((o) => o.node === at.node)) continue;
      out.push(at);
      const { node, doc } = at;
      if (typeof node.$ref === "string") queue.push(followRef(node.$ref, doc, commonSchema));
      for (const k of ["allOf", "anyOf", "oneOf"]) for (const n of node[k] ?? []) queue.push({ node: n, doc });
      for (const k of ["then", "else"]) if (isObject(node[k])) queue.push({ node: node[k], doc });
    }
    return out;
  };
  const FORMATS = {
    date: "2026-01-02",
    "date-time": "2026-01-02T03:04:05Z",
    email: "a@example.org",
    uri: "https://example.org/a",
  };
  const fill = (at, stack = []) => {
    const nodes = expand(at).map(({ node, doc }) => ({ node, doc }));
    const first = (k) => nodes.find(({ node }) => k in node)?.node[k];
    if (first("const") !== undefined) return first("const");
    if (first("enum")) return first("enum")[0];
    const types = nodes.flatMap(({ node }) => node.type ?? []);
    const props = nodes.filter(({ node }) => isObject(node.properties));
    if (props.length) {
      if (nodes.some(({ node }) => stack.includes(node))) return {};
      const next = [...stack, ...nodes.map(({ node }) => node)];
      const out = {};
      for (const { node, doc } of props)
        for (const [k, v] of Object.entries(node.properties))
          // extensions is replaced whole because nothing describes its content; the list says so instead of naming it.
          if (k !== "extensions" && !(k in out)) out[k] = fill({ node: v, doc }, next);
      return out;
    }
    const items = nodes.find(({ node }) => isObject(node.items));
    if (items) return [fill({ node: items.node.items, doc: items.doc }, stack)];
    const example = first("examples")?.[0];
    if (example !== undefined) return example;
    if (types.includes("string")) return FORMATS[first("format")] ?? "x".repeat(first("minLength") ?? 1);
    if (types.includes("integer") || types.includes("number")) return first("minimum") ?? 1;
    if (types.includes("boolean")) return true;
    return null;
  };
  const flat = (v, p = "") =>
    v && typeof v === "object"
      ? Object.entries(v).flatMap(([k, x]) => flat(x, `${p}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`))
      : [[p, v]];
  for (const type of RECORD_TYPES) {
    const record = fill({ node: schemas[type], doc: schemas[type] });
    assert.deepEqual(redact(record, { sensitivity: [] }), record, `${type}: every generated value fits its field`);
    const replaced = flat(redact(record))
      .filter(([, v]) => v === "[redacted]")
      .map(([p]) => p)
      .sort();
    const listed = [...fields[type].personal, ...fields[type]["free-text"]]
      .map((p) =>
        p
          .split("/")
          .map((s) => (s === "*" ? "0" : s))
          .join("/"),
      )
      .sort();
    assert.deepEqual(replaced, listed, type);
    assert.ok(listed.length > 10, `${type}: only ${listed.length} listed fields`);
  }
});
