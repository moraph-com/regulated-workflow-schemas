/**
 * A file name, field name, option or message on one line, with control characters shown as escapes (`\n`, `\t`,
 * `\u001b`). A record controls its field names, and they appear in error messages: a raw newline there could start a
 * line of its own, which GitHub Actions would run as a workflow command (forged annotations, `::stop-commands::`), and
 * an escape sequence could rewrite the terminal. Shared by rws-validate and rws-redact so both show the same escapes.
 */
export function oneLine(s: string): string {
  return s.replace(/[\p{Cc}\u2028\u2029]/gu, (c) => {
    const named: Record<string, string> = { "\n": "\\n", "\r": "\\r", "\t": "\\t" };
    return named[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
  });
}
