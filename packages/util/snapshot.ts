/**
 * What a library snapshot holds, one line per field (ADR 0160). Sync, the shared folder and the backup file read this table, and the types make
 * a new field answer here first and then in device.ts, which reads and takes each one.
 * `whole`: each entry is one piece in a merge (a signed app, a sealed blob, a wrapped key), never mixed cell by cell.
 * `file`: a readable file in the shared folder shows it too (utopia.json's own fields, in this order); everything travels in the merge content.
 * `backup`: a backup file carries it. What isn't: the publishers' pins come again from the signatures, passes and push addresses end by themselves.
 */
type Field = { whole?: true; file?: true; backup?: true };
export const FIELDS = {
  order: { file: true, backup: true },
  apps: { whole: true, file: true, backup: true },
  data: { file: true, backup: true },
  folders: { file: true, backup: true },
  grants: { file: true, backup: true },
  signers: { file: true },
  locks: { whole: true, file: true, backup: true },
  push: { whole: true },
  revoked: {},
  workspaces: { whole: true },
  prefs: {},
  notes: { whole: true },
} satisfies Record<string, Field>;
type Fields = typeof FIELDS;
export type FieldName = keyof Fields;
export type FieldsIn<M extends keyof Field> = { [K in FieldName]: Fields[K] extends { [P in M]: true } ? K : never }[FieldName];
export const fieldsIn = <M extends keyof Field>(m: M) => (Object.keys(FIELDS) as FieldName[]).filter((k) => (FIELDS[k] as Field)[m]) as FieldsIn<M>[];
/** The part of a snapshot that a folder or a backup carries; a field that isn't there stays out. */
export const only = <S extends object, M extends keyof Field>(s: S, m: M) =>
  Object.fromEntries(fieldsIn(m).flatMap((k) => { const v = (s as Record<string, unknown>)[k]; return v === undefined ? [] : [[k, v]]; })) as Pick<S, Extract<keyof S, FieldsIn<M>>>;
