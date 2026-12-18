// Type-level test for isValid(), compiled by `npm run typecheck` (test/types/tsconfig.json), never run. It passes when
// the narrowing works: inside the guard the record has its format's type, and outside it is still unknown; and a
// false answer leaves an already typed record as it was.
import { isValid } from "../../src/index.js";
import type { AnyRecord, BoardAction } from "../../types/index.js";

declare const record: unknown;

if (isValid(record, "board-action")) {
  const action: BoardAction = record;
  const title: string = record.agendaItem.title;
  void action;
  void title;
}

// @ts-expect-error: without the guard, record is unknown and has no fields.
void record.agendaItem;

// @ts-expect-error: only the package's formats are accepted.
isValid(record, "not-a-format");

// A false answer must not narrow a value that is already typed to never: a typed value can still break a rule.
declare const typed: BoardAction;
if (!isValid(typed, "board-action")) {
  const stillTyped: BoardAction = typed;
  const title: string = typed.agendaItem.title;
  void stillTyped;
  void title;
}
declare const any: AnyRecord;
if (!isValid(any, "board-action")) {
  const stillAny: AnyRecord = any;
  // @ts-expect-error: the false branch is still the whole union, not never.
  const none: never = any;
  void stillAny;
  void none;
}
