#!/usr/bin/env node
/**
 * `rws-redact`: print a record, or JSON Lines of records, with its sensitive fields replaced (see `redact` in
 * `index.ts`), for logs, support tickets and demos.
 *
 * A record that can't be read or redacted is never printed, not even in part: its problem goes to standard error,
 * without the record's content, and the exit code is 2. With `--jsonl` the other lines are still printed, in order.
 *
 * Exit codes: 0 every record printed, 2 a usage error, a record that couldn't be read or redacted, or (with `--jsonl`)
 * input with no records.
 */
import * as fs from "node:fs";
import { parseArgs } from "node:util";
import { RECORD_TYPES, isRecordType, redact, type RecordType, type RedactOptions } from "./index.js";
import { cantReadFile, onOutputError, version, write } from "./cli-shared.js";
import { jsonlLines, readText } from "./jsonl.js";

const USAGE = `Usage: rws-redact [options] <file.json | ->

Prints the record with every field its schema marks personal or free-text replaced by "[redacted]".
Fields the schema doesn't describe are left out. Use - to read standard input.

Options:
  --schema <type>   the record's format: ${RECORD_TYPES.join(", ")} (detected otherwise)
  --personal-only   replace personal fields only, and keep free text
  --jsonl           read JSON Lines: one record per line, printed one per line; blank lines are skipped
  -v, --version     print the version
  -h, --help        show this help

Exit codes: 0 every record printed, 2 a usage error, a record that couldn't be read or redacted,
or --jsonl input with no records.
`;

/** A file name or option on one line: control characters (a newline could fake a line of output) shown as escapes. */
const oneLine = (s: string) =>
  s.replace(/[\p{Cc}\u2028\u2029]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** The redacted copy of one parsed value, which must be a JSON object: anything else isn't a record. */
function redactOne(value: unknown, options: RedactOptions): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("not a JSON object");
  return redact(value, options);
}

/** Why a record couldn't be redacted, in words that never quote the record. */
function problem(e: unknown): string {
  if (e instanceof SyntaxError) return "not valid JSON";
  if (e instanceof TypeError) return e.message.replace(/^redact: /, "").replace(/\.$/, "");
  return "couldn't be redacted";
}

async function main(argv: string[]): Promise<number> {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        schema: { type: "string" },
        "personal-only": { type: "boolean" },
        jsonl: { type: "boolean" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    process.stderr.write(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = args;
  if (values.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${version()}\n`);
    return 0;
  }
  if (positionals.length !== 1) {
    process.stderr.write(`Give one file, or - for standard input.\n\n${USAGE}`);
    return 2;
  }
  if (values.schema !== undefined && !isRecordType(values.schema)) {
    process.stderr.write(`Unknown --schema ${oneLine(values.schema)}. Use one of: ${RECORD_TYPES.join(", ")}\n`);
    return 2;
  }
  const options: RedactOptions = {
    ...(values.schema ? { recordType: values.schema as RecordType } : {}),
    ...(values["personal-only"] ? { sensitivity: ["personal"] as const } : {}),
  };
  const [file] = positionals as [string];
  const name = file === "-" ? "standard input" : oneLine(file);

  if (!values.jsonl) {
    let out: string;
    try {
      out = JSON.stringify(redactOne(JSON.parse(readText(file)) as unknown, options), null, 2);
    } catch (e) {
      process.stderr.write(`${name}: ${cantReadFile(e) ?? problem(e)}\n`);
      return 2;
    }
    await write(`${out}\n`);
    return 0;
  }

  let failed = false;
  let records = 0;
  try {
    for await (const { line, text } of jsonlLines(file === "-" ? process.stdin : fs.createReadStream(file))) {
      if (!text.trim()) continue;
      records++;
      let out: string;
      try {
        out = JSON.stringify(redactOne(JSON.parse(text) as unknown, options));
      } catch (e) {
        process.stderr.write(`${name}:${line}: ${problem(e)}; line left out\n`);
        failed = true;
        continue;
      }
      await write(`${out}\n`);
    }
  } catch (e) {
    process.stderr.write(`${name}: ${cantReadFile(e) ?? "can't read"}\n`);
    return 2;
  }
  // An empty export is far more often a step before this one that failed (`export | rws-redact --jsonl -` without
  // pipefail) than a real empty one: say so, and don't report success, as rws-validate does.
  if (!records) {
    process.stderr.write(`${name}: no records\n`);
    return 2;
  }
  return failed ? 2 : 0;
}

// A reader that stops early (`rws-redact --jsonl export.jsonl | head`) closes the pipe: exit quietly, not with 0. Any
// other output failure (a full disk) is reported in one line, with exit code 2, never a stack trace.
onOutputError(() => 141);

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
