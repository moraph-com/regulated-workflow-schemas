#!/usr/bin/env node
/**
 * `rws-validate`: check JSON record files against the regulated workflow schemas from the command line.
 *
 * ```
 * rws-validate [--schema <recordType>] [--schema-only] [--json] [--jsonl] <file.json | ->...
 * ```
 *
 * Each file holds one record, or with `--jsonl` one record per line (JSON Lines, as exports often are). The format is detected from the record's `$schema` or `recordType`, or forced with
 * `--schema`. `-` reads standard input (one record, or JSON Lines with `--jsonl`), so exports can be piped in.
 *
 * Exit codes, for scripts and CI:
 *
 * - `0` every file is valid
 * - `1` at least one file is invalid
 * - `2` a usage error, or a file that couldn't be read or isn't JSON (checked files are still reported)
 * - when the output is closed early (`| head`): the worst of those so far, or `141` if all so far were valid, since the
 *   rest wasn't checked
 *
 * @module
 */
import * as fs from "node:fs";
import { once } from "node:events";
import * as path from "node:path";
import { parseArgs } from "node:util";
import { RECORD_TYPES, isRecordType, validate, type RecordType, type ValidationResult } from "./index.js";
import { jsonlLines, readText } from "./jsonl.js";

/** This package's version, from its package.json (next to dist/, where this file runs from). */
const version = (): string =>
  (JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

const USAGE = `Usage: rws-validate [options] <file.json | ->...

Checks each JSON file against its record format, detected from $schema or recordType.
Use - to read standard input (one record, or JSON Lines with --jsonl).

Options:
  --schema <type>   check against this format: ${RECORD_TYPES.join(", ")}
  --schema-only     check JSON Schema only; skip the cross-field rules
  --json            print the results as JSON (an array, one entry per record)
  --jsonl           read JSON Lines: one record per line; blank lines are skipped
  --github          also print GitHub Actions error annotations, so problems show on the files in a pull request
  -q, --quiet       print only problems and the summary, not a line for each valid record
  --summary         end with the most common problems and how often each occurs
  -v, --version     print the version
  -h, --help        show this help

Exit codes: 0 all valid, 1 some invalid, 2 usage or read error;
if the output is closed early, the worst result so far, or 141 if all so far were valid.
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

/** Expand a `*` pattern when the shell didn't (Windows `cmd.exe` passes patterns through literally). */
function expand(arg: string): string[] {
  if (arg === "-" || !arg.includes("*") || fs.existsSync(arg)) return [arg];
  const matches = fs.globSync(arg).sort();
  return matches.length ? matches : [arg];
}

/**
 * A file name, field name or message on one line, with control characters shown as escapes (`\n`, `\u001b`). A record
 * controls its field names, and they appear in error messages: a raw newline there could start a line of its own, which
 * GitHub Actions would run as a workflow command (forged annotations, `::stop-commands::`), and an escape sequence could
 * rewrite the terminal.
 */
function oneLine(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, (c) => {
    const named: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\t": "\t" };
    return named[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });
}

/**
 * A file's path as GitHub resolves annotation paths: from the repository's root (GITHUB_WORKSPACE), not from the
 * folder the command runs in, which a step's `working-directory` can change. Paths outside the workspace, standard
 * input and runs outside GitHub Actions keep the name given.
 */
function inWorkspace(file: string): string {
  const root = process.env.GITHUB_WORKSPACE;
  if (!root || file === "-") return file;
  const rel = path.relative(root, path.resolve(file));
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel.split(path.sep).join("/") : file;
}

/**
 * GitHub Actions workflow commands for one result's problems (`::error file=...,line=...,title=...::message`), so they
 * show on the file in a pull request. Values are escaped as GitHub requires: `%`, CR and LF everywhere, and `:` and `,`
 * in properties too, so a value can't end the command early or start another one.
 */
function annotations(r: FileResult): string {
  const data = (s: string) => oneLine(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const prop = (s: string) => data(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  const at = `file=${prop(inWorkspace(r.file))}${r.line ? `,line=${r.line}` : ""}`;
  const title = `title=${prop(`rws-validate: ${r.recordType ?? "record"}`)}`;
  if (r.readError) return `::error ${at},${title}::${data(`can't check: ${r.readError}`)}\n`;
  return r.errors
    .map((e) => `::error ${at},${title}::${data(`${e.path || "/"} ${e.message} [${e.source}:${e.keyword}]`)}\n`)
    .join("");
}

/** The worst result reported so far, for the exit code when the output pipe closes early (below). */
let worstSoFar = 0;

/** Why a file or line couldn't be checked, in the words the output uses. */
function readErrorOf(e: unknown, file?: string): string {
  const err = e as NodeJS.ErrnoException;
  if (err.code === "ENOENT") return file?.includes("*") ? `no files match ${file}` : "file not found";
  if (err.code === "EISDIR") return `is a folder: give the files, for example ${file ?? "<folder>"}/*.json`;
  if (err.code === "EACCES") return "no permission to read it";
  return err instanceof SyntaxError ? `not valid JSON: ${err.message}` : err.message;
}

type Options = Parameters<typeof validate>[1];

/** Check a file that holds one record. */
function checkFile(file: string, options: Options): FileResult {
  try {
    return { file, ...validate(JSON.parse(readText(file)), options) };
  } catch (e) {
    return { file, valid: false, recordType: null, errors: [], readError: readErrorOf(e, file.replace(/[\\/]+$/, "")) };
  }
}

/**
 * Check a JSON Lines file, one record per non-blank line, handing each result to `emit` as soon as its line is read
 * (b2af0916): the file is streamed, never read into one string, so an export of any size can be checked.
 */
async function checkJsonl(file: string, options: Options, emit: (r: FileResult) => Promise<void>): Promise<void> {
  let records = 0;
  try {
    for await (const { line, text } of jsonlLines(file === "-" ? process.stdin : fs.createReadStream(file))) {
      if (!text.trim()) continue;
      records++;
      let result: FileResult;
      try {
        result = { file, line, ...validate(JSON.parse(text), options) };
      } catch (e) {
        result = { file, line, valid: false, recordType: null, errors: [], readError: readErrorOf(e) };
      }
      await emit(result);
    }
  } catch (e) {
    await emit({
      file,
      valid: false,
      recordType: null,
      errors: [],
      readError: readErrorOf(e, file.replace(/[\\/]+$/, "")),
    });
    return;
  }
  if (!records) await emit({ file, valid: false, recordType: null, errors: [], readError: "no records" });
}

/** Write to standard output, waiting when a pipe is full so a long export doesn't pile up in memory. */
async function write(text: string): Promise<void> {
  if (!process.stdout.write(text)) await once(process.stdout, "drain");
}

async function main(argv: string[]): Promise<number> {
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
        github: { type: "boolean" },
        quiet: { type: "boolean", short: "q" },
        summary: { type: "boolean" },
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
  if (!positionals.length) {
    process.stderr.write(USAGE);
    return 2;
  }
  if (values.schema !== undefined && !isRecordType(values.schema)) {
    process.stderr.write(`Unknown --schema ${values.schema}. Use one of: ${RECORD_TYPES.join(", ")}\n`);
    return 2;
  }
  if (values.github && values.json) {
    process.stderr.write("--github and --json can't be used together: --github adds to the readable output.\n");
    return 2;
  }
  if (values.summary && values.json) {
    process.stderr.write("--summary and --json can't be used together: --json lists every problem.\n");
    return 2;
  }
  if (values.quiet && values.json) {
    process.stderr.write("--quiet and --json can't be used together: --json lists every record.\n");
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

  // Each result is printed as it comes; only the counts are kept for the summary and the exit code. With --summary,
  // problems are also counted by kind: where (array positions as *), which check, and for a missing field its name.
  // Kinds are built from those data-free parts only, never from a message that can quote the record (an unknown field
  // name, an id), so a few thousand distinct values can't crowd out the common problems. Each kind keeps one example
  // message, cut short, and at most MAX_KINDS kinds are kept, so memory stays flat.
  const MAX_KINDS = 1000;
  const kinds = new Map<string, { count: number; example: string }>();
  let otherProblems = 0;
  let total = 0;
  let valid = 0;
  let unread = 0;
  const emit = async (r: FileResult): Promise<void> => {
    total++;
    if (r.valid) valid++;
    if (r.readError) unread++;
    worstSoFar = Math.max(worstSoFar, r.readError ? 2 : r.valid ? 0 : 1);
    if (values.json) {
      // The same text JSON.stringify(results, null, 2) gives for the whole array, one entry at a time.
      const entry = JSON.stringify(r, null, 2).replace(/\n/g, "\n  ");
      await write(`${total === 1 ? "[\n" : ",\n"}  ${entry}`);
      return;
    }
    const where = oneLine(r.line ? `${r.file}:${r.line}` : r.file);
    if (values.github) await write(annotations(r));
    if (r.readError) await write(`✗ ${where}: can't check: ${oneLine(r.readError)}\n`);
    else if (r.valid) {
      if (!values.quiet) await write(`✓ ${where} (${String(r.recordType)})\n`);
    } else {
      await write(`✗ ${where}${r.recordType ? ` (${r.recordType})` : ""}\n`);
      for (const e of r.errors)
        await write(oneLine(`    ${e.path || "/"} ${e.message} [${e.source}:${e.keyword}]`) + "\n");
      if (values.summary)
        for (const e of r.errors) {
          const where = (e.path || "/").replace(/\/\d+(?=\/|$)/g, "/*");
          // A required field's name comes from the schema, not the record, so it can tell kinds apart safely.
          const key = `${where} [${e.source}:${e.keyword}]${e.keyword === "required" ? ` ${e.message}` : ""}`;
          const kind = kinds.get(key);
          if (kind) kind.count++;
          else if (kinds.size < MAX_KINDS) kinds.set(key, { count: 1, example: e.message.slice(0, 200) });
          else otherProblems++;
        }
    }
  };
  for (const file of positionals.flatMap(expand)) {
    if (jsonl) await checkJsonl(file, options, emit);
    else await emit(checkFile(file, options));
  }

  if (values.json) await write(total ? "\n]\n" : "[]\n");
  else if (total > 1) {
    const invalid = total - valid - unread;
    await write(
      `\n${valid} valid, ${invalid} invalid${unread ? `, ${unread} not checked` : ""} (${total} ${jsonl ? "records" : "files"})\n`,
    );
  }
  if (values.summary && !values.json && kinds.size) {
    const top = [...kinds].sort((a, b) => b[1].count - a[1].count).slice(0, 10);
    await write("\nMost common problems:\n");
    for (const [key, { count, example }] of top) {
      const [where = "", check = ""] = key.split(" ");
      const eg = check === "[schema:required]" ? "" : "e.g. ";
      await write(oneLine(`${String(count).padStart(7)} × ${where} ${check} ${eg}${example}`) + "\n");
    }
    const more = [...kinds.values()].reduce((n, k) => n + k.count, 0) - top.reduce((n, [, k]) => n + k.count, 0);
    if (more || otherProblems)
      await write(
        `        and ${more + otherProblems} more problems of ${kinds.size - top.length}${otherProblems ? "+" : ""} other kinds\n`,
      );
  }
  if (unread) return 2;
  return valid === total ? 0 : 1;
}

// A reader that stops early (`rws-validate --jsonl export.jsonl | head -1`) closes the pipe while output is still being
// written. Exit quietly instead of crashing with a stack trace, but never with 0: the records after that point weren't
// checked. The exit code is the worst result so far (2 a read error, 1 an invalid record), or 141 if everything so far
// was valid (128 + SIGPIPE, what a shell reports for a program stopped by a closed pipe), so `set -o pipefail` scripts
// still fail. Any other output failure (a full disk) is reported in one line with exit code 2, as rws-redact does,
// never a stack trace.
process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") process.exit(worstSoFar || 141);
  process.stderr.write(`can't write the output${err.code ? ` (${err.code})` : ""}\n`);
  process.exit(2);
});

void main(process.argv.slice(2)).then((code) => {
  process.exitCode = code;
});
