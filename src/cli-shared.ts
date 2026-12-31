/**
 * Plumbing shared by the command-line tools (`rws-validate` in `cli.ts`, `rws-redact` in `redact-cli.ts`), so a wording
 * or behaviour fix made for one reaches the other.
 *
 * @module
 */
import { once } from "node:events";
import * as fs from "node:fs";

/** This package's version, from its package.json (next to dist/, where the tools run from). */
export const version = (): string =>
  (JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

/** Write to standard output, waiting when a pipe is full so a long export doesn't pile up in memory. */
export async function write(text: string): Promise<void> {
  if (!process.stdout.write(text)) await once(process.stdout, "drain");
}

/**
 * Why a file couldn't be read, in the words both tools use, or `undefined` when `e` isn't a file-system error (a parse
 * or validation problem, which each tool words itself). Never quotes the file's content.
 */
export function cantReadFile(e: unknown, file?: string): string | undefined {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  if (typeof code !== "string") return undefined;
  if (code === "ENOENT") return file?.includes("*") ? `no files match ${file}` : "file not found";
  if (code === "EISDIR") return "is a folder";
  if (code === "EACCES" || code === "EPERM") return "no permission to read it";
  return `can't read (${code})`;
}

/**
 * Report a failure writing standard output in one line, never a stack trace. A reader that stops early (`| head`)
 * closes the pipe (EPIPE): exit quietly with the tool's own code for that; any other failure (a full disk) exits 2.
 */
export function onOutputError(epipeExitCode: () => number): void {
  process.stdout.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") process.exit(epipeExitCode());
    process.stderr.write(`can't write the output${err.code ? ` (${err.code})` : ""}\n`);
    process.exit(2);
  });
}
