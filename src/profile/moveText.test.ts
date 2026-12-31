import { expect, it } from '@jest/globals';

import { movesText, parseMovesText } from './moveText';

const SAVED = '\u041c\u1e3c\u2d39\u34c7\u4dba';
const FILES = 'abcdefgh';
const SQUARES = [...FILES].flatMap((file) => [...'12345678'].map((rank) => file + rank));

it('keeps every move in one character that JSON writes as it is', () => {
  const squares = SQUARES.flatMap((from) => SQUARES.map((to) => from + to));
  const promotions = [...'qrbn'].flatMap((role) => [`a7a8${role}`, `h2g1${role}`]);
  const moves = [...squares, ...promotions];
  const text = movesText(moves);
  expect(text).toHaveLength(moves.length);
  expect(new Set(text).size).toBe(moves.length);
  expect(JSON.stringify(text)).toHaveLength(moves.length + 2);
  expect(parseMovesText(text)).toEqual(moves);
});

it('reads what is on devices already', () => {
  const moves = ['e2e4', 'e7e8q', 'a7b8n', 'h2h1r', 'c7c8b'];
  expect(movesText(moves)).toBe(SAVED);
  expect(parseMovesText(SAVED)).toEqual(moves);
});

it('reads no moves from damaged text', () => {
  expect(parseMovesText(`${movesText(['e2e4'])}e`)).toBeUndefined();
  expect(parseMovesText('\u{FFFF}')).toBeUndefined();
  expect(() => movesText(['P@e4'])).toThrow('P@e4');
});
