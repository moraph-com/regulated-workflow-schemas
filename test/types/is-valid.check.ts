// Type-level test for isValid(), compiled by `npm run typecheck` (test/types/tsconfig.json), never run. It passes when
// the narrowing works: inside the guard the record has its format's type, and outside it is still unknown.
import { isValid } from "../../src/index.js";
import type { BoardAction } from "../../types/index.js";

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
