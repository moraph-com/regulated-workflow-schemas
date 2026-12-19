/**
 * Redaction: a copy of a record with its sensitive fields replaced, for logs, support tickets, demos and test data.
 *
 * The schemas mark every field that can identify or contact a person `x-sensitivity: personal`, and every narrative
 * field `x-sensitivity: free-text`. {@link redactRecord} walks the record beside its schema and replaces each value at
 * a marked field, whatever its type. It fails closed: a field the schema doesn't describe (an extension, or an unknown
 * field in an invalid record) is replaced too, because nothing says what it holds.
 */
import { commonSchema, schemas, type RecordType } from "./schemas.js";

/** The `x-sensitivity` levels the schemas use. */
export type Sensitivity = "personal" | "free-text";

/** Options for `redact`. */
export interface RedactOptions {
  /** The record's format. Detected from `$schema` or `recordType` when absent. */
  recordType?: RecordType;
  /** Which levels to replace. Default: both, `["personal", "free-text"]`. */
  sensitivity?: readonly Sensitivity[];
  /** What replaces each redacted value. Default: the string `"[redacted]"`. */
  replacement?: unknown;
}

type Node = { readonly [key: string]: unknown };
/** A schema node and the document its local `$ref`s point into. */
type At = { node: Node; doc: Node };

const isObject = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);

/** Follows a `$ref` (`common.schema.json#/$defs/x` or `#/$defs/x`) to its target. */
function follow(ref: string, doc: Node): At {
  const [file, pointer = ""] = ref.split("#");
  const target = file === "common.schema.json" ? commonSchema : file === "" ? doc : null;
  if (!target) throw new Error(`redact: can't follow $ref ${ref}`);
  let node: unknown = target;
  for (const part of pointer.split("/").slice(1))
    node = isObject(node) ? node[part.replace(/~1/g, "/").replace(/~0/g, "~")] : undefined;
  if (!isObject(node)) throw new Error(`redact: $ref ${ref} points at nothing`);
  return { node, doc: target };
}

/** Every schema node that applies at one place: the nodes given, what they `$ref`, and their combinator branches. */
function expand(start: At[]): At[] {
  const out: At[] = [];
  const queue = [...start];
  for (let at = queue.shift(); at; at = queue.shift()) {
    if (out.some((o) => o.node === at!.node)) continue;
    out.push(at);
    const { node, doc } = at;
    if (typeof node.$ref === "string") queue.push(follow(node.$ref, doc));
    for (const key of ["allOf", "anyOf", "oneOf"])
      if (Array.isArray(node[key]))
        for (const n of node[key] as unknown[]) if (isObject(n)) queue.push({ node: n, doc });
    for (const key of ["then", "else"]) if (isObject(node[key])) queue.push({ node: node[key], doc });
  }
  return out;
}

function walk(value: unknown, at: At[], levels: readonly string[], replacement: unknown): unknown {
  const nodes = expand(at);
  // Fail closed: no schema here means nothing says what the value holds.
  if (!nodes.length || nodes.some((n) => levels.includes(n.node["x-sensitivity"] as string))) return replacement;
  if (Array.isArray(value)) {
    const items = nodes.flatMap(({ node, doc }) => (isObject(node.items) ? [{ node: node.items, doc }] : []));
    return value.map((v) => walk(v, items, levels, replacement));
  }
  if (isObject(value)) {
    // Object.fromEntries defines own properties, so a "__proto__" key stays an ordinary field.
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => {
        const props = nodes.flatMap(({ node, doc }) => {
          const p = isObject(node.properties) && Object.hasOwn(node.properties, k) ? node.properties[k] : undefined;
          return isObject(p) ? [{ node: p, doc }] : [];
        });
        return [k, walk(v, props, levels, replacement)];
      }),
    );
  }
  return value;
}

/**
 * A copy of `record` with every value at a field marked with one of `levels` replaced by `replacement`, and every
 * field its schema doesn't describe replaced too. The record itself is never changed.
 */
export function redactRecord(
  record: unknown,
  recordType: RecordType,
  levels: readonly Sensitivity[],
  replacement: unknown,
): unknown {
  const root = schemas[recordType];
  return walk(record, [{ node: root, doc: root }], levels, replacement);
}
