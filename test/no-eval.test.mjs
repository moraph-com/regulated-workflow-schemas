// The README promises that validate() needs no eval, so it runs where code generation is forbidden: browsers with a
// strict Content-Security-Policy and Cloudflare Workers. This runs it in a Node.js process started with
// --disallow-code-generation-from-strings, where eval and new Function throw, and checks it gives the same answer for
// every example as it does normally.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { RECORD_TYPES, validate } from "../dist/index.js";

const root = new URL("..", import.meta.url).pathname;
const records = RECORD_TYPES.flatMap((t) => {
  const dir = new URL(`../examples/${t}/`, import.meta.url);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && !f.endsWith(".expect.json"))
    .map((f) => ({ name: `${t}/${f}`, record: JSON.parse(readFileSync(new URL(f, dir), "utf8")) }));
});

// Runs in the restricted process: reads the records from stdin, prints each result's valid flag and error count.
const child = `
  const { validate } = await import(${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)});
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  let blocked = false;
  try { new Function("return 1"); } catch { blocked = true; }
  const out = JSON.parse(input).map((r) => { const v = validate(r); return [v.valid, v.errors.length]; });
  process.stdout.write(JSON.stringify({ blocked, out }));
`;

test("validate() works, with the same results, where eval and new Function are forbidden", () => {
  const r = spawnSync(
    process.execPath,
    ["--disallow-code-generation-from-strings", "--input-type=module", "-e", child],
    { cwd: root, encoding: "utf8", input: JSON.stringify(records.map((x) => x.record)) },
  );
  assert.equal(r.status, 0, r.stderr);
  const { blocked, out } = JSON.parse(r.stdout);
  assert.equal(blocked, true, "code generation really is forbidden in the child process");
  assert.equal(out.length, records.length);
  records.forEach((x, i) => {
    const v = validate(x.record);
    assert.deepEqual(out[i], [v.valid, v.errors.length], x.name);
  });
});
