/**
 * Reading input for the command-line tools. JSON Lines are read as a stream, one line at a time, so an export larger
 * than the longest string V8 can hold (about 512 MB) can still be checked, and memory stays flat however long the file
 * is.
 *
 * Decoding matches the whole-file reader, {@link readText}: a UTF-16 byte order mark (little- or big-endian) means
 * UTF-16, anything else is UTF-8, and the byte order mark is dropped. Lines end at `\n`, with a `\r` before it removed,
 * as `text.split(/\r?\n/)` would.
 *
 * @module
 */
import * as fs from "node:fs";
import { StringDecoder } from "node:string_decoder";

/** One line of the input and its number, counted from 1 (blank lines count, so numbers match an editor's). */
export type JsonlLine = { line: number; text: string };

/** Split a byte stream into its lines without ever holding more than one line and one chunk. */
export async function* jsonlLines(source: AsyncIterable<Uint8Array | string>): AsyncGenerator<JsonlLine> {
  let decoder: StringDecoder | undefined;
  let bigEndian = false;
  let held: Buffer = Buffer.alloc(0); // bytes not decoded yet: under 2 before the BOM check, or a big-endian odd byte
  let started = false;
  let rest = "";
  let line = 0;

  const decode = (bytes: Buffer, end: boolean): string => {
    bytes = held.length ? Buffer.concat([held, bytes]) : bytes;
    held = Buffer.alloc(0);
    if (!decoder) {
      if (bytes.length < 2 && !end) {
        held = bytes;
        return "";
      }
      const le = bytes[0] === 0xff && bytes[1] === 0xfe;
      bigEndian = bytes[0] === 0xfe && bytes[1] === 0xff;
      decoder = new StringDecoder(le || bigEndian ? "utf16le" : "utf8");
      if (le || bigEndian) bytes = bytes.subarray(2);
    }
    if (bigEndian) {
      const even = bytes.length - (bytes.length % 2);
      if (!end) held = Buffer.from(bytes.subarray(even));
      bytes = Buffer.from(bytes.subarray(0, even)).swap16();
    }
    let text = decoder.write(bytes) + (end ? decoder.end() : "");
    if (!started && text) {
      text = text.replace(/^\uFEFF/, "");
      started = true;
    }
    return text;
  };

  const take = function* (text: string): Generator<JsonlLine> {
    rest += text;
    let from = 0;
    let at: number;
    while ((at = rest.indexOf("\n", from)) !== -1) {
      line++;
      yield { line, text: rest.slice(from, at > from && rest[at - 1] === "\r" ? at - 1 : at) };
      from = at + 1;
    }
    rest = rest.slice(from);
  };

  for await (const chunk of source) {
    const bytes: Buffer =
      typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    yield* take(decode(bytes, false));
  }
  yield* take(decode(Buffer.alloc(0), true));
  line++;
  yield { line, text: rest };
}

/**
 * Read a file's text, or standard input for `-`. A file that starts with a UTF-16 byte order mark (Windows PowerShell
 * 5.1 writes `>` and `Out-File` output that way) is read as UTF-16, little- or big-endian; anything else as UTF-8. The
 * byte order mark, UTF-8 ones included (common in files saved by Windows tools), is dropped.
 */
export function readText(file: string): string {
  const bytes = fs.readFileSync(file === "-" ? 0 : file);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString("utf16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    // An odd trailing byte can't be part of a UTF-16 character; drop it, as the --jsonl reader does.
    const body = bytes.subarray(2, bytes.length - (bytes.length % 2));
    return Buffer.from(body).swap16().toString("utf16le");
  }
  return bytes.toString("utf8").replace(/^\uFEFF/, "");
}
