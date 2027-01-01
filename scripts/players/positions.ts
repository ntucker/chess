// Writes what train.py learns from: `tsx positions.ts <games.json> <part> <parts> <out>` writes every
// `parts`th game's positions from the `part`th, each as a record of RECORD bytes. In parts, as one
// process takes 20 minutes for a million.
import { closeSync, openSync, readFileSync, writeSync } from 'node:fs';

import { moverAt } from '@/game/replay';
import { prepareInput, slotsPlayedFirst } from '@/maia/maia';
import type { LearnedGame } from '@/maia/tuning/tune';

/** The planes of 64 squares that are each 0 or 1, as bits: 8 positions of 13 (`encodeInput`). */
const BOARDS = 104;
/** The planes of one value all over. */
const WHOLE = 8;
/** The most legal moves kept, the one played first: few positions have more. */
const LEGAL = 80;
const RECORD = BOARDS * 8 + WHOLE + LEGAL * 2;

const [gamesFile, part, parts, out] = process.argv.slice(2);
const games = (JSON.parse(readFileSync(gamesFile, 'utf8')) as LearnedGame[]).filter(
  (_, i) => i % Number(parts) === Number(part),
);
const file = openSync(out, 'w');
for (const { side, moves } of games) {
  const records = moves.flatMap((move, ply) =>
    moverAt(ply) === side ? [record(moves.slice(0, ply), move)] : [],
  );
  writeSync(file, Buffer.concat(records));
}
closeSync(file);

function record(line: readonly string[], played: string) {
  const { pos, planes } = prepareInput(line);
  const bytes = Buffer.alloc(RECORD);
  for (let i = 0; i < BOARDS * 64; i++) if (planes[i]) bytes[i >> 3] |= 1 << (i & 7);
  for (let i = 0; i < WHOLE; i++) bytes[BOARDS * 8 + i] = planes[(BOARDS + i) * 64];
  const slots = slotsPlayedFirst(pos, played).slice(0, LEGAL);
  // 0xFFFF where there is no more.
  for (let i = 0; i < LEGAL; i++) {
    bytes.writeUInt16LE(slots[i] ?? 0xffff, BOARDS * 8 + WHOLE + 2 * i);
  }
  return bytes;
}
