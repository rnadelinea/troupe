import { useState } from "react";
import { mergeDraftRows } from "@/lib/draft-rows";

type Key = string | null | undefined;

/** Untouched fields follow the shared trip. Only a local change overrides its live value. */
export function useDraftField<T>(key: Key, live: T) {
  const [edit, setEdit] = useState<{ key: Key; value: T } | null>(null);
  const changed = edit && edit.key === key && !Object.is(edit.value, live) ? edit : null;
  if (edit && !changed) setEdit(null);
  const put = (value: T) => setEdit(Object.is(value, live) ? null : { key, value });
  return [changed ? changed.value : live, put, Boolean(changed), () => setEdit(null)] as const;
}

const EMPTY: never[] = [];

/** Lists can receive changes to individual rows while the sheet is open. */
export function useDraftRows<T extends { id: string }>(key: Key, live: T[] = EMPTY) {
  const [edit, setEdit] = useState<{ key: Key; base: T[]; rows: T[] } | null>(null);
  let rows = live;
  if (edit?.key === key && edit) {
    rows = edit.base === live ? edit.rows : mergeDraftRows(edit.base, edit.rows, live);
    if (edit.base !== live) setEdit(rows === live ? null : { key, base: live, rows });
  } else if (edit) setEdit(null);
  return [rows, (next: T[]) => setEdit({ key, base: live, rows: next }), rows !== live] as const;
}
