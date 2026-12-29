import { describe, expect, it } from '@jest/globals';

import type { LessonMove } from '@/lesson/lesson';
import { SAMPLE } from '@/lesson/lesson.fixture';

import { lessonJson } from './lessonJson';

describe('lessonJson', () => {
  it('writes the lesson back as it was, one position per line', () => {
    const json = lessonJson(SAMPLE);
    expect(JSON.parse(json)).toEqual(SAMPLE);
    expect(json.split('\n')).toHaveLength(Object.keys(SAMPLE.positions).length + 3);
  });

  it('writes a move the same whether its note came before its counts or after', () => {
    const [[key, position]] = Object.entries(SAMPLE.positions);
    const withMove = (added: Partial<LessonMove>) =>
      lessonJson({
        ...SAMPLE,
        positions: { [key]: { ...position, moves: [{ uci: 'e2e4', ...added }] } },
      });
    const notes = [{ text: 'Your pawn holds d5.' }];
    expect(withMove({ games: [1], estimate: [0.5], notes })).toBe(
      withMove({ notes, games: [1], estimate: [0.5] }),
    );
  });
});
