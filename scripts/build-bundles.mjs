// Writes one self-contained schema per format into bundles/: the record schema with common.schema.json embedded, so a
// validator in any language loads one file instead of two. With --check, fails if the committed bundles are stale.
//
// This is JSON Schema 2020-12's own bundling (Core §9.3, "Bundling"): common.schema.json goes into $defs under its $id,
// unchanged, as an embedded schema resource. The record schema's `common.schema.json#/$defs/...` references resolve
// against its $id to that same URL, which the validator now finds inside the file. Nothing is rewritten, so a bundle
// accepts exactly the records its schema does; test/bundles.test.mjs checks that structurally, not only on examples.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import * as prettier from "prettier";

const RECORD_TYPES = ["vendor-risk-review", "patient-safety-incident", "permit-application", "board-action"];
const check = process.argv.includes("--check");
const read = (f) => JSON.parse(readFileSync(new URL(`../schemas/${f}`, import.meta.url), "utf8"));
const out = (f) => new URL(`../bundles/${f}`, import.meta.url);
const common = read("common.schema.json");
const options = { ...(await prettier.resolveConfig(out("x.json").pathname)), parser: "json" };

const stale = [];
if (!check) mkdirSync(out(""), { recursive: true });
for (const t of RECORD_TYPES) {
  const schema = read(`${t}.schema.json`);
  if (schema.$defs?.[common.$id]) throw new Error(`${t} already has a $defs entry named ${common.$id}`);
  const bundle = {
    $comment:
      "Generated from schemas/ by scripts/build-bundles.mjs: the record schema with common.schema.json embedded. Do not edit by hand: run npm run bundles.",
    ...schema,
    $defs: { ...schema.$defs, [common.$id]: common },
  };
  const text = await prettier.format(JSON.stringify(bundle), options);
  const file = out(`${t}.schema.json`);
  if (check) {
    if (!existsSync(file) || readFileSync(file, "utf8") !== text) stale.push(`bundles/${t}.schema.json`);
  } else writeFileSync(file, text);
}
if (check && stale.length) {
  console.error(`Stale bundles: ${stale.join(", ")}. Run npm run bundles.`);
  process.exit(1);
}
console.log(check ? "Bundles are up to date." : `Wrote ${RECORD_TYPES.length} files to bundles/.`);
