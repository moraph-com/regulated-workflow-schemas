// Tests for the rws-validate command line (exit codes, output, stdin, globbing, byte order marks), for the
// published package's entry points, and that the generated types/ and docs/ match the schemas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const run = (args) => spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });

test("rws-validate exits 0 when every file is valid", () => {
  const r = run([
    "dist/cli.js",
    "examples/board-action/valid-council-contract-award.json",
    "examples/permit-application/valid-skip-licence-minimal.json",
  ]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /✓ .*valid-council-contract-award\.json \(board-action\)/);
});

test("rws-validate exits 1 and explains when a file is invalid", () => {
  const r = run(["dist/cli.js", "examples/board-action/invalid-self-second.json"]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /\/motions\/0\/secondedBy .*\[rule:second-differs\]/);
});

test("rws-validate --quiet prints only problems and the summary", () => {
  const valid = "examples/board-action/valid-council-contract-award.json";
  const invalid = "examples/board-action/invalid-self-second.json";
  const r = run(["dist/cli.js", "-q", valid, invalid]);
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /✓/);
  assert.match(r.stdout, /✗ .*invalid-self-second\.json/);
  assert.match(r.stdout, /1 valid, 1 invalid \(2 files\)/);
  const ok = run(["dist/cli.js", "--quiet", valid]);
  assert.deepEqual([ok.status, ok.stdout], [0, ""]);
  const both = run(["dist/cli.js", "--quiet", "--json", valid]);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--quiet and --json/);
});

test("rws-validate --summary ends with the most common problems, array positions folded together", () => {
  const summarize = (records) =>
    spawnSync(process.execPath, ["dist/cli.js", "-q", "--summary", "--jsonl", "-"], {
      cwd: root,
      encoding: "utf8",
      input: records.map((x) => JSON.stringify(x)).join("\n"),
    });
  const r = summarize([
    { recordType: "board-action", motions: [{}, {}] },
    { recordType: "board-action", motions: [{}] },
  ]);
  assert.equal(r.status, 1);
  const lines = r.stdout.split("Most common problems:\n")[1].trimEnd().split("\n");
  // Ten kinds at most, most frequent first, then what's left.
  assert.equal(lines.length, 11);
  const counts = lines.slice(0, 10).map((l) => Number(l.trim().split(" ")[0]));
  assert.deepEqual(
    counts,
    [...counts].sort((a, b) => b - a),
  );
  // Three motions across two records, each missing its id: one kind, counted three times.
  assert.ok(lines.includes('      3 × /motions/* [schema:required] is missing the required field "id"'), r.stdout);
  assert.match(lines[10], /^ +and \d+ more problems of \d+ other kinds$/);
  const both = run(["dist/cli.js", "--summary", "--json", "examples/board-action/invalid-self-second.json"]);
  assert.equal(both.status, 2);
  const none = run(["dist/cli.js", "--summary", "examples/board-action/valid-council-contract-award.json"]);
  assert.doesNotMatch(none.stdout, /Most common/);
});

test("rws-validate --summary isn't crowded out by problems that quote record data", () => {
  // 1,005 different unknown fields are one kind of problem, not 1,005, so the 500 records missing a motion id show.
  const records = [
    ...Array.from({ length: 1005 }, (_, i) => ({ recordType: "board-action", [`zz${i}`]: 1 })),
    ...Array.from({ length: 500 }, () => ({ recordType: "board-action", motions: [{}] })),
  ];
  const r = spawnSync(process.execPath, ["dist/cli.js", "-q", "--summary", "--jsonl", "-"], {
    cwd: root,
    encoding: "utf8",
    input: records.map((x) => JSON.stringify(x)).join("\n"),
    maxBuffer: 64 * 1024 * 1024,
  });
  const summary = r.stdout.split("Most common problems:\n")[1];
  assert.match(summary, /^ {3}1005 × \/ \[schema:additionalProperties\] e\.g\. /m);
  assert.match(summary, /^ {4}500 × \/motions\/\* \[schema:required\] is missing the required field "id"$/m);
});

test("rws-validate answers --help and refuses an unknown option or a missing JSON Lines file", () => {
  const help = run(["dist/cli.js", "--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: rws-validate/);
  const unknown = run(["dist/cli.js", "--nope", "x.json"]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Usage: rws-validate/);
  const missing = run(["dist/cli.js", "--jsonl", "no-such-export.jsonl"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /no-such-export\.jsonl: can't check: /);
});

test("rws-validate --json prints machine-readable results", () => {
  const r = run(["dist/cli.js", "--json", "examples/vendor-risk-review/invalid-unknown-criticality.json"]);
  assert.equal(r.status, 1);
  const [result] = JSON.parse(r.stdout);
  assert.equal(result.recordType, "vendor-risk-review");
  assert.equal(result.errors[0].keyword, "enum");
});

test("rws-validate exits 2 on usage and read errors", () => {
  assert.equal(run(["dist/cli.js"]).status, 2);
  assert.equal(run(["dist/cli.js", "--schema", "nope", "x.json"]).status, 2);
  const missing = run(["dist/cli.js", "does-not-exist.json"]);
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /does-not-exist\.json: can't check: file not found/);
  assert.equal(run(["dist/cli.js", "-", "-"]).status, 2);
});

test("rws-validate says plainly when a path is a folder or a pattern matches nothing", () => {
  const folder = run(["dist/cli.js", "examples"]);
  assert.equal(folder.status, 2);
  assert.match(folder.stdout, /examples: can't check: is a folder: give the files, for example examples\/\*\.json/);
  const nomatch = run(["dist/cli.js", "examples/nomatch*.json"]);
  assert.equal(nomatch.status, 2);
  assert.match(nomatch.stdout, /can't check: no files match examples\/nomatch\*\.json/);
});

test("rws-validate reports a file that isn't JSON without hiding the other results", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-"));
  writeFileSync(join(dir, "broken.json"), "{ not json");
  const r = run(["dist/cli.js", join(dir, "broken.json"), "examples/board-action/valid-council-contract-award.json"]);
  assert.equal(r.status, 2);
  assert.match(r.stdout, /broken\.json: can't check: not valid JSON/);
  assert.match(r.stdout, /✓ .*valid-council-contract-award\.json/);
  assert.match(r.stdout, /1 valid, 0 invalid, 1 not checked \(2 files\)/);
});

test("rws-validate never quotes a malformed record's text in its 'not valid JSON' message", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-"));
  // V8's own message for this input quotes it: Unexpected token 'J', "Jane Roe ..." is not valid JSON.
  writeFileSync(join(dir, "pasted.json"), "Jane Roe, 12 Example Street");
  for (const args of [
    [join(dir, "pasted.json")],
    ["--json", join(dir, "pasted.json")],
    ["--jsonl", join(dir, "pasted.json")],
  ]) {
    const r = run(["dist/cli.js", ...args]);
    assert.equal(r.status, 2);
    assert.match(r.stdout, /not valid JSON/);
    assert.doesNotMatch(r.stdout + r.stderr, /Jane|Roe|Example Street/);
  }
  // Where the parser gives a position, it is kept: that tells the person where to look without quoting anything.
  writeFileSync(join(dir, "cut.json"), '{"recordType": "board-action" x}');
  const cut = run(["dist/cli.js", join(dir, "cut.json")]);
  assert.match(cut.stdout, /not valid JSON \(stops at position 30 \(line 1 column 31\)\)/);
});

test("rws-validate accepts files saved with a UTF-8 byte order mark", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-"));
  const file = join(dir, "bom.json");
  writeFileSync(
    file,
    `\uFEFF${readFileSync(new URL("../examples/board-action/valid-council-contract-award.json", import.meta.url), "utf8")}`,
  );
  assert.equal(run(["dist/cli.js", file]).status, 0);
});

test("rws-validate accepts files saved as UTF-16 with a byte order mark (Windows PowerShell output)", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-"));
  const text = `\uFEFF${readFileSync(new URL("../examples/board-action/valid-council-contract-award.json", import.meta.url), "utf8")}`;
  const le = join(dir, "utf16le.json");
  const be = join(dir, "utf16be.json");
  writeFileSync(le, Buffer.from(text, "utf16le"));
  writeFileSync(be, Buffer.from(text, "utf16le").swap16());
  const result = run(["dist/cli.js", le, be]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("rws-validate drops a stray odd byte at the end of a UTF-16 file, as --jsonl does", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-"));
  const text = `\uFEFF${readFileSync(new URL("../examples/board-action/valid-council-contract-award.json", import.meta.url), "utf8")}`;
  const be = join(dir, "odd-be.json");
  writeFileSync(be, Buffer.concat([Buffer.from(text, "utf16le").swap16(), Buffer.from([0x0a])]));
  const result = run(["dist/cli.js", be]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("rws-validate expands a quoted * pattern itself when the shell didn't", () => {
  const r = run(["dist/cli.js", "examples/*/valid-*.json"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /8 valid, 0 invalid \(8 files\)/);
});

test("generated TypeScript types are up to date", () => {
  const r = run(["scripts/build-types.mjs", "--check"]);
  assert.equal(r.status, 0, r.stderr);
});

test("generated docs are up to date", () => {
  const r = run(["scripts/build-docs.mjs", "--check"]);
  assert.equal(r.status, 0, r.stderr);
});

test("rws-validate reads a record from stdin with -", () => {
  const input = readFileSync(
    new URL("../examples/board-action/valid-council-contract-award.json", import.meta.url),
    "utf8",
  );
  const r = spawnSync(process.execPath, ["dist/cli.js", "-"], { cwd: root, encoding: "utf8", input });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /✓ - \(board-action\)/);
});

test("rws-validate --jsonl checks one record per line and names each line", () => {
  const read = (f) => JSON.stringify(JSON.parse(readFileSync(new URL(`../examples/${f}`, import.meta.url), "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "rws-jsonl-"));
  const file = join(dir, "export.jsonl");
  writeFileSync(
    file,
    [
      read("board-action/valid-council-contract-award.json"),
      "",
      read("board-action/invalid-self-second.json"),
      "{not json",
    ].join("\r\n") + "\n",
  );
  const r = run(["dist/cli.js", "--jsonl", file]);
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /✓ .*export\.jsonl:1 \(board-action\)/);
  assert.match(
    r.stdout,
    /✗ .*export\.jsonl:3 \(board-action\)\n {4}\/motions\/0\/secondedBy .*\[rule:second-differs\]/,
  );
  assert.match(r.stdout, /✗ .*export\.jsonl:4: can't check: not valid JSON/);
  assert.match(r.stdout, /1 valid, 1 invalid, 1 not checked \(3 records\)/);

  const j = run(["dist/cli.js", "--jsonl", "--json", file]);
  const results = JSON.parse(j.stdout);
  assert.deepEqual(
    results.map((x) => [x.line, x.valid]),
    [
      [1, true],
      [3, false],
      [4, false],
    ],
  );

  const ok = spawnSync(process.execPath, ["dist/cli.js", "--jsonl", "-"], {
    cwd: root,
    encoding: "utf8",
    input: `${read("board-action/valid-council-contract-award.json")}\n`,
  });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /✓ -:1 \(board-action\)/);

  writeFileSync(file, "\n\n");
  const empty = run(["dist/cli.js", "--jsonl", file]);
  assert.equal(empty.status, 2);
  assert.match(empty.stdout, /can't check: no records/);
});

// Like `rws-validate --jsonl many.jsonl | head -1`: the reader closes the pipe after the first output.
async function closedEarly(example) {
  const record = JSON.stringify(JSON.parse(readFileSync(new URL(`../examples/${example}`, import.meta.url), "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "rws-epipe-"));
  const file = join(dir, "many.jsonl");
  writeFileSync(file, `${Array(5000).fill(record).join("\n")}\n`);
  const child = spawn(process.execPath, ["dist/cli.js", "--jsonl", file], { cwd: root });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  child.stdout.once("data", () => child.stdout.destroy());
  const [code, signal] = await new Promise((resolve) => child.on("close", (c, s) => resolve([c, s])));
  return { code, signal, stderr };
}

test("rws-validate exits quietly when its output pipe closes early, never with 0", async () => {
  // Everything seen was valid, but the rest wasn't checked: 141, as a shell reports a program stopped by a closed pipe.
  const valid = await closedEarly("board-action/valid-council-contract-award.json");
  assert.equal(valid.signal, null);
  assert.equal(valid.stderr, "");
  assert.equal(valid.code, 141, valid.stderr);
  // An invalid record was already reported: 1, so `set -o pipefail` scripts fail on bad data.
  const invalid = await closedEarly("board-action/invalid-self-second.json");
  assert.equal(invalid.stderr, "");
  assert.equal(invalid.code, 1, invalid.stderr);
});

test("rws-validate --github adds GitHub Actions annotations, escaped, with line numbers for JSON Lines", () => {
  const r = run(["dist/cli.js", "--github", "examples/board-action/invalid-self-second.json"]);
  assert.equal(r.status, 1);
  assert.match(
    r.stdout,
    /^::error file=examples\/board-action\/invalid-self-second\.json,title=rws-validate%3A board-action::\/motions\/0\/secondedBy .*\[rule:second-differs\]$/m,
  );
  assert.match(r.stdout, /^✗ examples\/board-action\/invalid-self-second\.json/m, "the readable output is still there");

  const dir = mkdtempSync(join(tmpdir(), "rws-github-"));
  const odd = join(dir, "a,b:c.jsonl");
  const record = readFileSync(new URL("../examples/board-action/invalid-self-second.json", import.meta.url), "utf8");
  writeFileSync(odd, `${JSON.stringify(JSON.parse(record))}\n{not json\n`);
  const j = run(["dist/cli.js", "--github", "--jsonl", odd]);
  const lines = j.stdout.split("\n").filter((l) => l.startsWith("::error"));
  assert.ok(
    lines.every((l) => l.includes("a%2Cb%3Ac.jsonl")),
    "commas and colons in the file name are escaped",
  );
  assert.ok(lines.some((l) => l.includes(",line=1,")));
  assert.ok(lines.some((l) => l.includes(",line=2,") && l.includes("can't check")));
  assert.ok(lines.every((l) => !/[\r]/.test(l)));

  const both = run(["dist/cli.js", "--github", "--json", "examples/board-action/invalid-self-second.json"]);
  assert.equal(both.status, 2);
});

test("rws-validate --github names files from the repository root, whatever folder it runs in", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const env = { ...process.env, GITHUB_WORKSPACE: root };
  const r = spawnSync(process.execPath, [join(root, "dist/cli.js"), "--github", "invalid-self-second.json"], {
    cwd: join(root, "examples/board-action"),
    env,
    encoding: "utf8",
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^::error file=examples\/board-action\/invalid-self-second\.json,/m);
  assert.match(r.stdout, /^✗ invalid-self-second\.json/m, "the readable output keeps the name given");
  const outside = spawnSync(process.execPath, [join(root, "dist/cli.js"), "--github", "x.json"], {
    cwd: tmpdir(),
    env,
    encoding: "utf8",
  });
  assert.match(outside.stdout, /^::error file=x\.json,/m, "a file outside the workspace keeps its name");
});

test("rws-validate keeps each problem on one line, so a record can't forge GitHub workflow commands", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-forge-"));
  const file = join(dir, "forge.json");
  const record = JSON.parse(
    readFileSync(new URL("../examples/board-action/valid-council-contract-award.json", import.meta.url), "utf8"),
  );
  record["x\n::warning file=forged.json::injected\r::stop-commands::t\u001b[2J"] = 1;
  writeFileSync(file, JSON.stringify(record));
  for (const args of [["--github", file], [file]]) {
    const r = run(["dist/cli.js", ...args]);
    assert.equal(r.status, 1);
    for (const line of r.stdout.split(/\r?\n/)) {
      assert.ok(!/^\s*::(warning|stop-commands)/.test(line), `a forged command line: ${JSON.stringify(line)}`);
      assert.ok(!line.includes("\u001b") && !line.includes("\r"), "control characters are shown as escapes");
    }
    assert.match(r.stdout, /x\\n::warning file=forged\.json::injected\\r::stop-commands::t\\u001b\[2J/);
  }
});

test("a tab in a field name is shown as \\t", () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-tab-"));
  const file = join(dir, "tab.json");
  const record = JSON.parse(
    readFileSync(new URL("../examples/board-action/valid-council-contract-award.json", import.meta.url), "utf8"),
  );
  record["a\tb"] = 1;
  writeFileSync(file, JSON.stringify(record));
  for (const args of [["--github", file], [file]]) {
    const r = run(["dist/cli.js", ...args]);
    assert.equal(r.status, 1);
    assert.ok(!r.stdout.includes("\t"), "no raw tab in the output");
    assert.ok(r.stdout.includes("a\\tb"), "the tab is shown as \\t");
  }
});

test("the package's exports resolve by name", async () => {
  const pkg = await import("@moraph/regulated-workflow-schemas");
  assert.equal(typeof pkg.validate, "function");
  const { createAjv } = await import("@moraph/regulated-workflow-schemas/ajv");
  assert.equal(typeof createAjv().getSchema(pkg.schemas["board-action"].$id), "function");
  const schemaPath = new URL(
    import.meta.resolve("@moraph/regulated-workflow-schemas/schemas/board-action.schema.json"),
  );
  assert.equal(JSON.parse(readFileSync(schemaPath, "utf8")).title, "Board action");
  const { default: meta } = await import("@moraph/regulated-workflow-schemas/package.json", { with: { type: "json" } });
  assert.equal(meta.name, "@moraph/regulated-workflow-schemas");
});

test("the README's field counts match the docs", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  for (const t of ["vendor-risk-review", "patient-safety-incident", "permit-application", "board-action"]) {
    const doc = readFileSync(new URL(`../docs/${t}.md`, import.meta.url), "utf8");
    const fields = doc
      .split("## Fields")[1]
      .split("## Conditional requirements")[0]
      .split("\n")
      .filter((l) => l.startsWith("| `")).length;
    const row = readme.split("\n").find((l) => l.startsWith(`| [\`${t}\`]`));
    assert.equal(Number(row.split("|").at(-2).trim()), fields, t);
  }
});

test(
  "rws-validate --jsonl streams its input: each line is read before the rest arrives (b2af0916)",
  { timeout: 10_000 },
  async () => {
    const { jsonlLines } = await import("../dist/jsonl.js");
    // The second chunk is sent only once the first line has come out, so a reader that waited for the whole text would hang.
    let release;
    const gate = new Promise((r) => (release = r));
    async function* source() {
      yield Buffer.from('\xef\xbb\xbf{"a":1}\r\n{"b":"\xc3', "latin1"); // a UTF-8 BOM, CRLF, and "é" split across chunks
      await gate;
      yield Buffer.from('\xa9"}\r', "latin1");
      yield Buffer.from('\n\n{"c":3}', "latin1");
    }
    const lines = [];
    for await (const l of jsonlLines(source())) {
      lines.push(l);
      if (lines.length === 1) release();
    }
    assert.deepEqual(lines, [
      { line: 1, text: '{"a":1}' },
      { line: 2, text: '{"b":"é"}' },
      { line: 3, text: "" },
      { line: 4, text: '{"c":3}' },
    ]);

    // UTF-16 big-endian with its BOM, cut at odd byte counts.
    const be = Buffer.from("﻿x\ny", "utf16le").swap16();
    const parts = [be.subarray(0, 1), be.subarray(1, 4), be.subarray(4)];
    const got = [];
    for await (const l of jsonlLines(
      (async function* () {
        yield* parts;
      })(),
    ))
      got.push(l);
    assert.deepEqual(got, [
      { line: 1, text: "x" },
      { line: 2, text: "y" },
    ]);
  },
);
