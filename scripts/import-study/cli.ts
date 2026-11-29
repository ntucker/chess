/** What the report scripts share: reading their flags, writing the report, and numbering its moves. */
import { writeFileSync } from 'node:fs';

import type { Chess } from 'chessops/chess';

import { lineSans, numberedLine } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/** The command line after the script. */
export const args = process.argv.slice(2);

/** The value after `--<name>` on the command line, if it's there. */
export const flag = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};

/** Writes `report` to `out`, or prints it without one. */
export const write = (report: string, out: string | undefined) => {
  if (out) writeFileSync(out, report);
  else console.log(report);
};

/** `moves`, played from `start` after `from`, numbered from where they start: "5...Bc5 6.Bg5". */
export const numberedAfter = (start: Chess, from: readonly Uci[], moves: readonly Uci[]) =>
  numberedLine(lineSans([...from, ...moves], start).slice(from.length), from.length + 1);
