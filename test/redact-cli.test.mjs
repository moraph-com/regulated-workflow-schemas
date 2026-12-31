// Tests for the rws-redact command line: one record, standard input, --personal-only, JSON Lines with lines that can't
// be redacted (never printed, not even in error messages), and usage errors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const run = (args, input) =>
  spawnSync(process.execPath, ["dist/redact-cli.js", ...args], { cwd: root, encoding: "utf8", input });
const fall = "examples/patient-safety-incident/valid-inpatient-fall.json";

test("rws-redact prints the record with sensitive fields replaced", () => {
  const r = run([fall]);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.description, "[redacted]");
  assert.equal(out.harm.assessedBy, "[redacted]");
  assert.equal(out.recordType, "patient-safety-incident");
  assert.doesNotMatch(r.stdout, /Casey Example/);
});

test("rws-redact reads standard input and keeps free text with --personal-only", () => {
  const record = readFileSync(join(root, fall), "utf8");
  const r = run(["--personal-only", "-"], record);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.description, JSON.parse(record).description);
  assert.equal(out.harm.assessedBy, "[redacted]");
});

test("rws-redact --jsonl prints each record on a line and never prints one it can't redact", () => {
  const record = JSON.stringify(JSON.parse(readFileSync(join(root, fall), "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "rws-redact-"));
  const file = join(dir, "export.jsonl");
  writeFileSync(file, [record, '{"name": "Jane Secret"', "", '{"title": "Jane Secret"}', record].join("\n") + "\n");
  const r = run(["--jsonl", file]);
  rmSync(dir, { recursive: true });
  assert.equal(r.status, 2);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 2);
  for (const l of lines) assert.equal(JSON.parse(l).description, "[redacted]");
  assert.match(r.stderr, /export\.jsonl:2: not valid JSON; line left out/);
  assert.match(r.stderr, /export\.jsonl:4: .*can't be detected; line left out/);
  assert.doesNotMatch(r.stdout + r.stderr, /Jane Secret/);
});

test("rws-redact --jsonl says so when the input has no records, instead of succeeding silently", () => {
  for (const input of ["", "\n\n", "  \r\n"]) {
    const r = run(["--jsonl", "-"], input);
    assert.deepEqual([r.status, r.stdout, r.stderr], [2, "", "standard input: no records\n"], JSON.stringify(input));
  }
  const dir = mkdtempSync(join(tmpdir(), "rws-redact-"));
  writeFileSync(join(dir, "empty.jsonl"), "");
  const file = run(["--jsonl", join(dir, "empty.jsonl")]);
  rmSync(dir, { recursive: true });
  assert.equal(file.status, 2);
  assert.match(file.stderr, /empty\.jsonl: no records/);
});

test("rws-redact refuses a value that isn't a record, even with --schema", () => {
  const r = run(
    ["--schema", "board-action", "--jsonl", "-"],
    'null\n42\n"Jane Secret"\n[{}]\n{"recordType":"board-action"}\n',
  );
  assert.equal(r.status, 2);
  assert.deepEqual(r.stdout.trim().split("\n"), ['{"recordType":"board-action"}']);
  assert.equal(r.stderr.match(/not a JSON object; line left out/g)?.length, 4);
  assert.doesNotMatch(r.stdout + r.stderr, /Jane Secret/);
  const one = run(["--schema", "board-action", "-"], '"Jane Secret"');
  assert.deepEqual([one.status, one.stdout], [2, ""]);
});

test("rws-redact shows control characters in a file name as escapes", () => {
  const r = run(["a\nfake: line.json"]);
  assert.equal(r.status, 2);
  assert.equal(r.stderr, "a\\u000afake: line.json: file not found\n");
});

test("rws-redact exits 2 on usage and read errors, without printing the record", () => {
  assert.equal(run([]).status, 2);
  assert.equal(run([fall, fall]).status, 2);
  assert.equal(run(["--schema", "nope", fall]).status, 2);
  const missing = run(["no-such-file.json"]);
  assert.deepEqual([missing.status, missing.stderr.trim()], [2, "no-such-file.json: file not found"]);
  const bad = run(["-"], '{"recordType": "board-action", "secret": "Jane Secret"');
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, "");
  assert.doesNotMatch(bad.stderr, /Jane Secret/);
  const mismatch = run(["--schema", "board-action", fall]);
  assert.equal(mismatch.status, 0, "a forced format is used as given");
});

test("both commands print the package version", () => {
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const [cli, flag] of [
    ["dist/cli.js", "--version"],
    ["dist/redact-cli.js", "-v"],
  ]) {
    const r = spawnSync(process.execPath, [cli, flag], { cwd: root, encoding: "utf8" });
    assert.deepEqual([r.status, r.stdout], [0, `${version}\n`], cli);
  }
});

test("both commands escape C1 controls and line separators in names, not only ASCII controls", () => {
  for (const cli of ["dist/cli.js", "dist/redact-cli.js"]) {
    const r = spawnSync(process.execPath, [cli, "a\u009b2Jb\u2028c.json"], { cwd: root, encoding: "utf8" });
    const out = r.stdout + r.stderr;
    assert.match(out, /a\\u009b2Jb\\u2028c\.json/, cli);
    assert.doesNotMatch(out, /[\u009b\u2028]/, cli);
  }
});

test("rws-redact answers --help and refuses an unknown option or a missing JSON Lines file", () => {
  const help = run(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^Usage: rws-redact/);
  const unknown = run(["--nope", fall]);
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /Usage: rws-redact/);
  const missing = run(["--jsonl", "no-such-export.jsonl"]);
  assert.deepEqual([missing.status, missing.stderr], [2, "no-such-export.jsonl: file not found\n"]);
});

test("rws-redact exits quietly with 141 when its output pipe closes early", async () => {
  const record = JSON.stringify(JSON.parse(readFileSync(join(root, fall), "utf8")));
  const dir = mkdtempSync(join(tmpdir(), "rws-redact-epipe-"));
  const file = join(dir, "many.jsonl");
  writeFileSync(file, `${Array(5000).fill(record).join("\n")}\n`);
  const child = spawn(process.execPath, ["dist/redact-cli.js", "--jsonl", file], { cwd: root });
  let stderr = "";
  child.stderr.on("data", (d) => (stderr += d));
  child.stdout.once("data", () => child.stdout.destroy());
  const [code, signal] = await new Promise((resolve) => child.on("close", (c, s) => resolve([c, s])));
  rmSync(dir, { recursive: true });
  assert.deepEqual([code, signal, stderr], [141, null, ""]);
});

test("rws-redact is installed as a command", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  assert.equal(pkg.bin["rws-redact"], "./dist/redact-cli.js");
  assert.match(readFileSync(join(root, "dist/redact-cli.js"), "utf8"), /^#!\/usr\/bin\/env node\n/);
});

test("both tools word an unreadable file the same", { skip: process.platform === "win32" && "no file modes" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "rws-unreadable-"));
  const file = join(dir, "locked.json");
  writeFileSync(file, "{}");
  chmodSync(file, 0o000);
  chmodSync(dir, 0o755);
  // root reads any file, so run the tools as nobody there.
  const as = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : {};
  try {
    for (const tool of ["dist/cli.js", "dist/redact-cli.js"]) {
      const r = spawnSync(process.execPath, [tool, file], { cwd: root, encoding: "utf8", ...as });
      assert.equal(r.status, 2, `${tool}: ${r.stderr}`);
      assert.match(r.stdout + r.stderr, /locked\.json: (can't check: )?no permission to read it\n/, tool);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});
