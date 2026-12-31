// Follows a schema `$ref` the one way every script here does, and the way src/redact.ts `follow` does: the file part is
// `common.schema.json` or empty (the schema the ref is in), and the fragment is a JSON Pointer (RFC 6901) whose
// segments are unescaped, `~1` to `/` and then `~0` to `~`. A ref that names another file, or a pointer that leads
// nowhere, throws: a script that guessed would quietly write the wrong bundle or docs.

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** The segments of a JSON Pointer such as `/$defs/a~1b`, unescaped. The empty pointer is the whole document. */
export function pointerSegments(pointer) {
  if (pointer === "") return [];
  if (!pointer.startsWith("/")) throw new Error(`JSON Pointer ${JSON.stringify(pointer)} doesn't start with /`);
  return pointer
    .split("/")
    .slice(1)
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/** `key` escaped as one JSON Pointer segment. */
export const escapeSegment = (key) => String(key).replace(/~/g, "~0").replace(/\//g, "~1");

/**
 * The target of `ref`, met in `doc`, as `{ node, doc, file, segments }`: `doc` is the document the target is in (so
 * its own local refs resolve against it), `file` is `"common.schema.json"` or `""`, and `segments` the unescaped
 * pointer. Throws on a ref into another file and on a pointer that doesn't lead to a schema object.
 */
export function followRef(ref, doc, common) {
  const hash = ref.indexOf("#");
  const file = hash === -1 ? ref : ref.slice(0, hash);
  const pointer = hash === -1 ? "" : ref.slice(hash + 1);
  const target = file === "common.schema.json" ? common : file === "" ? doc : null;
  if (!target) throw new Error(`can't follow $ref ${ref}: only common.schema.json and local refs are supported`);
  const segments = pointerSegments(pointer);
  let node = target;
  for (const s of segments) node = isObject(node) && Object.hasOwn(node, s) ? node[s] : undefined;
  if (!isObject(node)) throw new Error(`$ref ${ref} points at nothing`);
  return { node, doc: target, file: target === common ? "common.schema.json" : file, segments };
}
