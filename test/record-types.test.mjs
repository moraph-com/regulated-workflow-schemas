// Tests that the build scripts' list of record formats (scripts/record-types.mjs) and the library's (src/schemas.ts)
// are the same, so a format added to one can't silently miss its types, bundle or docs page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECORD_TYPES as SCRIPT_TYPES } from "../scripts/record-types.mjs";

test("the build scripts and the library list the same formats", () => {
  const src = readFileSync(new URL("../src/schemas.ts", import.meta.url), "utf8");
  const m = src.match(/export const RECORD_TYPES = \[([^\]]*)\] as const;/);
  assert.ok(m, "src/schemas.ts declares RECORD_TYPES as an array literal");
  const libraryTypes = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(libraryTypes, SCRIPT_TYPES);
});
