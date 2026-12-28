import { expect, it } from '@jest/globals';

import { keyAfter, uci } from '@/lesson/lesson.fixture';

import { playedAt } from './moves';
import { game } from './profile.fixture';

it('counts the moves played in a position, most played first, a tie by the newest game', () => {
  const games = [
    game('black', 'e4', 'e5'),
    game('black', 'e4', 'c5'),
    game('black', 'e4', 'c6'),
    game('black', 'e4', 'c6'),
  ];
  expect(playedAt(games, keyAfter('e4'))).toEqual([
    { uci: uci('e4', 'c6'), games: 2 },
    { uci: uci('e4', 'e5'), games: 1 },
    { uci: uci('e4', 'c5'), games: 1 },
  ]);
  expect(playedAt(games, keyAfter('d4'))).toEqual([]);
});

it('counts a game that comes back to a position once, by the move it played first', () => {
  const again = game('white', 'Nf3', 'Nf6', 'Ng1', 'Ng8', 'e4', 'e5');
  expect(playedAt([again], keyAfter())).toEqual([{ uci: uci('Nf3'), games: 1 }]);
});
