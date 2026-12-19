// Writes one self-contained schema per format into bundles/: the record schema with common.schema.json embedded, so a
// validator in any language loads one file instead of two. With --check, fails if the committed bundles are stale.
//
// This is JSON Schema 2020-12's own bundling (Core §9.3, "Bundling"): common.schema.json goes into $defs under its $id,
// unchanged, as an embedded schema resource. The record schema's `common.schema.json#/$defs/...` references resolve
// against its $id to that same URL, which the validator now finds inside the file. Nothing is rewritten, so a bundle
// accepts exactly the records its schema does; test/bundles.test.mjs checks that structurally, not only on examples.
//
// It also writes bundles/sensitive-fields.json: for each format, the JSON Pointer of every field the schema marks
// x-sensitivity, by level, with * for "each item of an array". A program in any language can redact with it without
// walking the schemas. A marked field's whole value is sensitive, so paths stop there.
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
/** Every marked field under `node`, as [path, level] pairs. Follows $ref into common or the same schema. */
function marked(node, doc, path, out, stack = []) {
  if (!node || typeof node !== "object" || stack.includes(node)) return;
  const level = node["x-sensitivity"];
  if (level) {
    out.push([path, level]);
    return;
  }
  const next = [...stack, node];
  if (node.$ref) {
    const [file, pointer] = node.$ref.split("#");
    const target = file === "common.schema.json" ? common : file === "" ? doc : null;
    if (!target) throw new Error(`can't follow $ref ${node.$ref}`);
    const sub = pointer
      .split("/")
      .slice(1)
      .reduce((o, k) => o?.[k], target);
    marked(sub, target, path, out, next);
  }
  for (const k of ["allOf", "anyOf", "oneOf"]) for (const b of node[k] ?? []) marked(b, doc, path, out, next);
  for (const k of ["then", "else"]) marked(node[k], doc, path, out, next);
  for (const [k, v] of Object.entries(node.properties ?? {}))
    marked(v, doc, `${path}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`, out, next);
  if (node.items) marked(node.items, doc, `${path}/*`, out, next);
}

const fields = {
  $comment:
    "Generated from schemas/ by scripts/build-bundles.mjs. For each format, the JSON Pointer of every field marked x-sensitivity, by level; * means each item of an array. Replace the whole value at each path. Fields a schema doesn't describe aren't listed: drop them, or validate the record first. Nor is extensions, whose content no schema describes: drop or replace it too. Do not edit by hand: run npm run bundles.",
};
for (const t of RECORD_TYPES) {
  const schema = read(`${t}.schema.json`);
  const found = [];
  marked(schema, schema, "", found);
  const byLevel = { personal: [], "free-text": [] };
  for (const [path, level] of found) if (!byLevel[level].includes(path)) byLevel[level].push(path);
  for (const l of Object.keys(byLevel)) byLevel[l].sort();
  fields[t] = byLevel;
}
{
  const text = await prettier.format(JSON.stringify(fields), options);
  const file = out("sensitive-fields.json");
  if (check) {
    if (!existsSync(file) || readFileSync(file, "utf8") !== text) stale.push("bundles/sensitive-fields.json");
  } else writeFileSync(file, text);
}

if (check && stale.length) {
  console.error(`Stale bundles: ${stale.join(", ")}. Run npm run bundles.`);
  process.exit(1);
}
console.log(check ? "Bundles are up to date." : `Wrote ${RECORD_TYPES.length + 1} files to bundles/.`);
