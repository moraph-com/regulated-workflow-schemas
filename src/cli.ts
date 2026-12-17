#!/usr/bin/env node
/**
 * `rws-validate`: check JSON record files against the regulated workflow schemas from the command line.
 *
 * ```
 * rws-validate [--schema <recordType>] [--schema-only] [--json] [--jsonl] <file.json | ->...
 * ```
 *
 * Each file holds one record, or with `--jsonl` one record per line (JSON Lines, as exports often are). The format is detected from the record's `$schema` or `recordType`, or forced with
 * `--schema`. `-` reads one record from standard input, so exports can be piped in.
 *
 * Exit codes, for scripts and CI:
 *
 * - `0` every file is valid
 * - `1` at least one file is invalid
 * - `2` a usage error, or a file that couldn't be read or isn't JSON (checked files are still reported)
 *
 * @module
 */
import * as fs from "node:fs";
import { parseArgs } from "node:util";
import { RECORD_TYPES, isRecordType, validate, type RecordType, type ValidationResult } from "./index.js";

const USAGE = `Usage: rws-validate [options] <file.json | ->...

Checks each JSON file against its record format, detected from $schema or recordType.
Use - to read one record from standard input.

Options:
  --schema <type>   check against this format: ${RECORD_TYPES.join(", ")}
  --schema-only     check JSON Schema only; skip the cross-field rules
  --json            print the results as JSON (an array, one entry per record)
  --jsonl           read JSON Lines: one record per line; blank lines are skipped
  -h, --help        show this help

Exit codes: 0 all valid, 1 some invalid, 2 usage or read error.
`;

/** One file's result, as printed by --json. */
export type FileResult = ValidationResult & {
  /** The path as given on the command line, or "-" for standard input. */
  file: string;
  /** With --jsonl, the record's line number in the file, counted from 1. */
  line?: number;
  /** Why the file couldn't be checked (not found, not JSON); absent when it was checked. */
  readError?: string;
};

/**
 * Expand a `*` pattern when the shell didn't (Windows `cmd.exe` passes patterns through literally). Uses
 * `fs.globSync`, available from Node.js 22; on older versions the pattern is left as is and reported as not found.
 */
function expand(arg: string): string[] {
  if (arg === "-" || !arg.includes("*") || fs.existsSync(arg)) return [arg];
  const globSync = (fs as unknown as { globSync?: (p: string) => string[] }).globSync;
  const matches = globSync ? globSync(arg).sort() : [];
  return matches.length ? matches : [arg];
}

/**
 * Read a file's text, or standard input for `-`. A file that starts with a UTF-16 byte order mark (Windows PowerShell
 * 5.1 writes `>` and `Out-File` output that way) is read as UTF-16, little- or big-endian; anything else as UTF-8. The
 * byte order mark, UTF-8 ones included (common in files saved by Windows tools), is dropped.
 */
function readText(file: string): string {
  const bytes = fs.readFileSync(file === "-" ? 0 : file);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString("utf16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return Buffer.from(bytes.subarray(2)).swap16().toString("utf16le");
  return bytes.toString("utf8").replace(/^\uFEFF/, "");
}

/** Why a file or line couldn't be checked, in the words the output uses. */
function readErrorOf(e: unknown, file?: string): string {
  const err = e as NodeJS.ErrnoException;
  if (err.code === "ENOENT") return file?.includes("*") ? `no files match ${file}` : "file not found";
  if (err.code === "EISDIR") return `is a folder: give the files, for example ${file ?? "<folder>"}/*.json`;
  if (err.code === "EACCES") return "no permission to read it";
  return err instanceof SyntaxError ? `not valid JSON: ${err.message}` : err.message;
}

type Options = Parameters<typeof validate>[1];

/** Check one file: one record, or with `jsonl` one per non-blank line. */
function checkFile(file: string, options: Options, jsonl: boolean): FileResult[] {
  let text: string;
  try {
    text = readText(file);
  } catch (e) {
    const readError = readErrorOf(e, file.replace(/[\\/]+$/, ""));
    return [{ file, valid: false, recordType: null, errors: [], readError }];
  }
  if (!jsonl) {
    try {
      return [{ file, ...validate(JSON.parse(text), options) }];
    } catch (e) {
      return [{ file, valid: false, recordType: null, errors: [], readError: readErrorOf(e) }];
    }
  }
  const results: FileResult[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    const line = i + 1;
    try {
      results.push({ file, line, ...validate(JSON.parse(l), options) });
    } catch (e) {
      results.push({ file, line, valid: false, recordType: null, errors: [], readError: readErrorOf(e) });
    }
  });
  if (!results.length) results.push({ file, valid: false, recordType: null, errors: [], readError: "no records" });
  return results;
}

function main(argv: string[]): number {
  let args;
  try {
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        schema: { type: "string" },
        "schema-only": { type: "boolean" },
        json: { type: "boolean" },
        jsonl: { type: "boolean" },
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
  if (!positionals.length) {
    process.stderr.write(USAGE);
    return 2;
  }
  if (values.schema !== undefined && !isRecordType(values.schema)) {
    process.stderr.write(`Unknown --schema ${values.schema}. Use one of: ${RECORD_TYPES.join(", ")}\n`);
    return 2;
  }
  if (positionals.filter((p) => p === "-").length > 1) {
    process.stderr.write("Standard input (-) can only be read once.\n");
    return 2;
  }

  const options = {
    ...(values.schema ? { recordType: values.schema as RecordType } : {}),
    schemaOnly: !!values["schema-only"],
  };
  const jsonl = !!values.jsonl;
  const results: FileResult[] = positionals.flatMap(expand).flatMap((file) => checkFile(file, options, jsonl));

  if (values.json) {
    process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);
  } else {
    for (const r of results) {
      const where = r.line ? `${r.file}:${r.line}` : r.file;
      if (r.readError) process.stdout.write(`✗ ${where}: can't check: ${r.readError}\n`);
      else if (r.valid) process.stdout.write(`✓ ${where} (${String(r.recordType)})\n`);
      else {
        process.stdout.write(`✗ ${where}${r.recordType ? ` (${r.recordType})` : ""}\n`);
        for (const e of r.errors)
          process.stdout.write(`    ${e.path || "/"} ${e.message} [${e.source}:${e.keyword}]\n`);
      }
    }
    const valid = results.filter((r) => r.valid).length;
    const unread = results.filter((r) => r.readError).length;
    const invalid = results.length - valid - unread;
    if (results.length > 1) {
      process.stdout.write(
        `\n${valid} valid, ${invalid} invalid${unread ? `, ${unread} not checked` : ""} (${results.length} ${jsonl ? "records" : "files"})\n`,
      );
    }
  }
  if (results.some((r) => r.readError)) return 2;
  return results.every((r) => r.valid) ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
