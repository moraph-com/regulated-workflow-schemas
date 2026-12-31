// The record formats this package ships, by `recordType`: the one list the build scripts (build-generated, build-types,
// build-bundles and build-docs) share, so a format added here gets its validator, types, bundle, sensitive-fields entry
// and docs page together. src/schemas.ts keeps its own `as const` copy for the library's types;
// test/record-types.test.mjs checks the two lists match.
import { readdirSync } from "node:fs";

export const RECORD_TYPES = ["vendor-risk-review", "patient-safety-incident", "permit-application", "board-action"];

// Fail loudly if someone adds a schema file without registering its record type here and in src/schemas.ts.
const schemaDir = new URL("../schemas/", import.meta.url);
const files = readdirSync(schemaDir)
  .filter((f) => f.endsWith(".schema.json"))
  .sort();
const expected = ["common.schema.json", ...RECORD_TYPES.map((t) => `${t}.schema.json`)].sort();
if (JSON.stringify(files) !== JSON.stringify(expected)) {
  throw new Error(`schemas/ holds ${files.join(", ")}; expected ${expected.join(", ")}`);
}
