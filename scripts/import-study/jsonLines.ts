/**
 * The importer's caches: one JSON value per line, appended as answers arrive,
 * so a stopped run keeps what it already fetched.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

/**
 * Every whole line of `file`, unparsed, leaving out a last line a stopped run
 * left half-written (or the NUL bytes a hard reset leaves). The file is left
 * as it is, since another process may be writing that line. A missing file
 * throws (ENOENT), since a reader of a listing must notice a file that moved.
 */
export function readLines(file: string): string[] {
  const data = readFileSync(file);
  return wholeLines(data, data.lastIndexOf('\n') + 1);
}

const wholeLines = (data: Buffer, whole: number) =>
  data.subarray(0, whole).toString('utf8').split('\n').filter(Boolean);

/**
 * Every value in `file`, cutting off a half-written last line so the next
 * append starts a fresh one: for a file only this process appends to.
 */
export function readJsonLines(file: string): unknown[] {
  if (!existsSync(file)) return [];
  const data = readFileSync(file);
  const whole = data.lastIndexOf('\n') + 1;
  if (whole < data.length) truncateSync(file, whole);
  return wholeLines(data, whole).map((line) => JSON.parse(line) as unknown);
}

export function appendLine(file: string, line: string): void {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${line}\n`);
}

export const appendJsonLine = (file: string, value: unknown): void =>
  appendLine(file, JSON.stringify(value));

/** Replaces `file` with `lines`, all at once, so a stopped run never leaves it half-written. */
export function writeLines(file: string, lines: readonly string[]): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, lines.length ? `${lines.join('\n')}\n` : '');
  renameSync(`${file}.tmp`, file);
}

/**
 * A committed answers file (JSON lines): the answers a lesson's last import
 * used, so the next one gets the same answers instead of asking again.
 * `rows` lists every answer; `get` and `add` mark one used; `add` appends it at once, so a stopped
 * run keeps it. `saveUsed` rewrites the file with only the used answers,
 * sorted by key, so a rerun that asks the same questions writes the same file.
 */
export interface AnswersFile<Row> {
  rows(): Row[];
  get(key: string): Row | undefined;
  add(row: Row): void;
  saveUsed(): void;
}

/** `file` as an answers file whose rows are keyed by `keyOf`; rows `keep` refuses are left out. */
export function answersFile<Row>(
  file: string,
  keyOf: (row: Row) => string,
  keep: (row: Row) => boolean,
): AnswersFile<Row> {
  const rows = new Map<string, Row>();
  for (const row of readJsonLines(file) as Row[]) if (keep(row)) rows.set(keyOf(row), row);
  const used = new Set<string>();
  return {
    rows: () => [...rows.values()],
    get(key) {
      const row = rows.get(key);
      if (row !== undefined) used.add(key);
      return row;
    },
    add(row) {
      const key = keyOf(row);
      rows.set(key, row);
      used.add(key);
      appendJsonLine(file, row);
    },
    saveUsed() {
      writeLines(
        file,
        [...used].sort().map((key) => JSON.stringify(rows.get(key))),
      );
    },
  };
}
