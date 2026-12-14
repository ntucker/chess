import { describe, expect, it } from '@jest/globals';

import { clockTime, momentUrl, noteShows, ratingBandIndex, readLesson } from './lesson';

describe('noteShows', () => {
  it('tells drawn ideas from a badge and from text alone', () => {
    expect(noteShows([{ type: 'evaluation', value: 'equal' }])).toBe('badge');
    expect(
      noteShows([
        { type: 'evaluation', value: 'equal' },
        { type: 'imbalance', side: 'white', kind: 'space' },
      ]),
    ).toBe('drawn');
    expect(noteShows(undefined)).toBe('text');
  });
});

describe('ratingBandIndex', () => {
  const popularity = {
    ratingBands: [1000, 1200, 1400, 1600, 1800],
    speeds: [],
    unanswered: 0,
    maia: [1100, 1300, 1500, 1700, 1900],
  };

  it.each([
    [1100, 0],
    [1200, 1],
    [1300, 1],
    [1500, 2],
    [1700, 3],
    [1900, 4],
    [800, 0],
  ])('reads rating %i from band %i', (rating, index) => {
    expect(ratingBandIndex(popularity.ratingBands, rating)).toBe(index);
  });
});

describe('readLesson', () => {
  it('refuses a file in another format', () => {
    expect(() => readLesson({ format: 2 })).toThrow('Lesson format 2 is not 4');
    expect(() => readLesson(null)).toThrow('Lesson format undefined is not 4');
  });
});

describe('momentUrl', () => {
  it('starts the video at the moment', () => {
    expect(momentUrl({ video: 'https://www.youtube.com/watch?v=qUews8fEGkc', at: 312 })).toBe(
      'https://www.youtube.com/watch?v=qUews8fEGkc&t=312s',
    );
  });
});

describe('clockTime', () => {
  it.each([
    [38, '0:38'],
    [312, '5:12'],
    [3725, '1:02:05'],
  ])('shows %i seconds as %s', (seconds, time) => {
    expect(clockTime(seconds)).toBe(time);
  });
});
