// Tests for redact(): which fields it replaces, its options, failing closed on fields the schema doesn't describe, and
// leaving the record it was given unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("the README's Python redaction gives what redact() gives, on every valid example", (t) => {
  if (spawnSync("python3", ["--version"]).status !== 0) return t.skip("python3 isn't installed");
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const snippet = readme
    .split("```python\n")
    .slice(1)
    .map((b) => b.split("```")[0])
    .find((b) => b.includes("sensitive-fields.json"));
  assert.ok(snippet, "the README has the Python redaction example");
  const dir = mkdtempSync(join(tmpdir(), "rws-py-"));
  try {
    writeFileSync(
      join(dir, "sensitive-fields.json"),
      readFileSync(new URL("../bundles/sensitive-fields.json", import.meta.url)),
    );
    const script =
      snippet.replace('open("bundles/sensitive-fields.json")', 'open("sensitive-fields.json")') +
      "\nprint(json.dumps(record))\n";
    writeFileSync(join(dir, "redact.py"), script);
    let compared = 0;
    for (const type of RECORD_TYPES) {
      const examples = new URL(`../examples/${type}/`, import.meta.url);
      for (const name of readdirSync(examples).filter((n) => n.startsWith("valid-"))) {
        writeFileSync(join(dir, "my-record.json"), JSON.stringify(example(type, name)));
        const r = spawnSync("python3", ["-I", "redact.py"], { cwd: dir, encoding: "utf8" });
        assert.equal(r.status, 0, r.stderr);
        const { extensions: _, ...js } = redact(example(type, name));
        assert.deepEqual(JSON.parse(r.stdout), js, `${type} ${name}`);
        compared++;
      }
    }
    assert.ok(compared >= 8);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
