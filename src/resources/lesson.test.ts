import { describe, expect, it, jest } from '@jest/globals';
import { makeSan } from 'chessops/san';
import { parseUci } from 'chessops/util';

import { readAsset } from '@/files/readAsset';
import { NAMED_MOVE } from '@/game/notation';
import { COLORS, parsePosition, positionKey } from '@/game/replay';
import { checkLesson } from '@/lesson/check';
import { lineGoesOn } from '@/lesson/cleanRun';
import { facingParts } from '@/lesson/facingPart';
import type { GuidePages, Lesson, PositionKey } from '@/lesson/lesson';
import {
  readShippedFacing,
  readShippedLesson,
  readShippedShared,
  SAMPLE,
  shippedIds,
} from '@/lesson/lesson.fixture';
import { markedMoves, markId } from '@/lesson/mistakes';
import { lessonIndex, startsWith } from '@/lesson/openings';
import { measuredIn } from '@/lesson/share';
import { sharedGuides } from '@/lesson/shared';
import { RATING_BANDS } from '@/lichess/explorer';

import {
  FACING,
  getFacing,
  getLesson,
  getShared,
  LESSON_INDEX,
  type LessonId,
  LESSONS,
  SHARED,
} from './lesson';

jest.mock('@/files/readAsset', () => ({ readAsset: jest.fn() }));

/** The moves played on some line from the lesson's start to each position, in SAN without check marks. */
function playedBefore(lesson: Lesson): Map<string, Set<string>> {
  const start = parsePosition(lesson.start)!;
  const played = new Map([[positionKey(start), new Set<string>()]]);
  const queue = [start];
  for (let pos = queue.shift(); pos; pos = queue.shift()) {
    const before = played.get(positionKey(pos))!;
    for (const { uci } of lesson.positions[positionKey(pos)]?.moves ?? []) {
      const next = pos.clone();
      const move = parseUci(uci)!;
      const san = makeSan(next, move).replace(/[+#]$/, '');
      next.play(move);
      const key = positionKey(next);
      const known = played.get(key) ?? new Set<string>();
      const size = played.has(key) ? known.size : -1;
      for (const at of [...before, san]) known.add(at);
      played.set(key, known);
      if (known.size !== size) queue.push(next);
    }
  }
  return played;
}

describe('shipped lessons', () => {
  it('registers every file in assets/lessons', () => {
    expect(Object.keys(LESSONS).sort()).toEqual([...shippedIds].sort());
    expect(Object.keys(FACING).sort()).toEqual([...shippedIds].sort());
  });

  it.each(shippedIds)('%s passes the rules checker', (id) => {
    const lesson = readShippedLesson(id);
    expect(lesson.id).toBe(id);
    expect(checkLesson(lesson)).toEqual([]);
  });

  it.each(shippedIds)(
    '%s counts or estimates the replies at every position where the opponent moves, in each band',
    (id) => {
      // A position with neither says nothing of how often a trap further on comes up.
      const { positions, side } = readShippedLesson(id);
      const uncounted = Object.entries(positions)
        .filter(([key, { moves }]) => moves.length && parsePosition(key)?.turn !== side)
        .filter(([, entry]) => !RATING_BANDS.every((_, band) => measuredIn(entry, band)));
      expect(uncounted.map(([key]) => key)).toEqual([]);
    },
  );

  it.each(shippedIds)('%s measures every trap: its cost, and its set-up or its gain', (id) => {
    // The importer measures every mark, a study's trap or a find: its set-up in each band (piece M),
    // or until a lesson's set-ups are measured, its gain in each band (piece D3).
    const lesson = readShippedLesson(id);
    const unmeasured = markedMoves(lesson)
      .filter(
        ({ key, move: { mistake } }) =>
          mistake.cost === undefined || (!mistake.gain && !lesson.positions[key].setup),
      )
      .map(({ key, move }) => markId(key, move.uci));
    expect(unmeasured).toEqual([]);
  });

  it.each(shippedIds)("%s names no variation after a guide's contents page", (id) => {
    const names = Object.values(readShippedLesson(id).variations).map(({ name }) => name);
    expect(names.filter((name) => /\b(?:index|contents)\b/i.test(name))).toEqual([]);
  });

  it.each(shippedIds)('%s names no position after a move not yet played on the way there', (id) => {
    // "Early ...Bf5" waits for ...Bf5; a name giving several moves ("4.h4 & 4.g4") needs one of them.
    const lesson = readShippedLesson(id);
    const moves = (name: string) =>
      [...name.matchAll(new RegExp(NAMED_MOVE, 'g'))].map(([, , , , san]) =>
        san.replace(/[+#]$/, ''),
      );
    const early = [...playedBefore(lesson)].flatMap(([key, played]) => {
      const names: string[] = [];
      for (
        let at: string | undefined = lesson.positions[key]?.variation;
        at;
        at = lesson.variations[at].parent
      )
        names.push(lesson.variations[at].name);
      return names
        .filter((name) => {
          const named = moves(name);
          return named.length > 0 && !named.some((san) => played.has(san));
        })
        .map((name) => `${key}: ${name}`);
    });
    expect(early).toEqual([]);
  });

  // In the index's order.
  const lessons = Object.keys(LESSON_INDEX).map(readShippedLesson);

  it('indexes every lesson as their files say', () => {
    expect(LESSON_INDEX).toEqual(lessonIndex(lessons));
  });

  it.each(COLORS)("shares %s's positions as their files say", (side) => {
    expect(readShippedShared(side)).toEqual(sharedGuides(lessons, side));
  });

  it('has what each lesson says to the other side as their files say', () => {
    const parts = Object.fromEntries(shippedIds.map((id) => [id, readShippedFacing(id)]));
    expect(parts).toEqual(facingParts(lessons, LESSON_INDEX));
  });

  it.each(COLORS)("goes on in %s's shared file wherever the lesson's line does", (side) => {
    // A line's end is told from either (`endedAt`).
    const goesOn = (guide: GuidePages, keys: readonly PositionKey[]) =>
      keys.filter((key) => lineGoesOn(guide, key));
    for (const guide of Object.values(readShippedShared(side))) {
      const keys = Object.keys(guide.positions) as PositionKey[];
      expect(goesOn(guide, keys)).toEqual(goesOn(readShippedLesson(guide.id), keys));
    }
  });

  it.each(shippedIds)('%s branches from the lesson its file names, if any', (id) => {
    // lessonIndex leaves out a host it doesn't index, so a misspelled one would go unnoticed.
    expect(LESSON_INDEX[id as LessonId].branchOf?.lesson).toBe(readShippedLesson(id).branchOf);
  });

  it.each(shippedIds)('%s has a line from the start that picks it', (id) => {
    expect(LESSON_INDEX[id as LessonId].lines.length).toBeGreaterThan(0);
  });

  it("starts no line with another lesson's, so a line picks one lesson", () => {
    const lines = Object.entries(LESSON_INDEX).flatMap(([id, { side, lines }]) =>
      lines.map(({ moves }) => ({ id, side, moves })),
    );
    for (const a of lines)
      for (const b of lines)
        if (a !== b && a.side === b.side)
          expect({ a, b, starts: startsWith(a.moves, b.moves) }).toMatchObject({ starts: false });
  });
});

describe('getLesson on Android', () => {
  it('reads the lesson from the asset its import() names', async () => {
    const asset = 7;
    jest.spyOn(LESSONS, 'caro-kann').mockResolvedValueOnce({ default: asset });
    const text = async () => JSON.stringify(SAMPLE);
    jest.mocked(readAsset).mockResolvedValueOnce({ text } as Awaited<ReturnType<typeof readAsset>>);
    expect(await getLesson('caro-kann')).toEqual(SAMPLE);
    expect(readAsset).toHaveBeenCalledWith(asset);
  });

  it("reads a side's shared file the same way", async () => {
    const asset = 8;
    jest.spyOn(SHARED, 'white').mockResolvedValueOnce({ default: asset });
    const text = async () => '{"london":{}}';
    jest.mocked(readAsset).mockResolvedValueOnce({ text } as Awaited<ReturnType<typeof readAsset>>);
    expect(await getShared('white')).toEqual({ london: {} });
    expect(readAsset).toHaveBeenCalledWith(asset);
  });

  it('reads what lessons say to the other side the same way, by lesson', async () => {
    const asset = 9;
    jest.spyOn(FACING, 'albin').mockResolvedValueOnce({ default: asset });
    const text = async () => '{"id":"albin"}';
    jest.mocked(readAsset).mockResolvedValueOnce({ text } as Awaited<ReturnType<typeof readAsset>>);
    expect(await getFacing(['albin'])).toEqual({ albin: { id: 'albin' } });
    expect(readAsset).toHaveBeenCalledWith(asset);
  });
});
