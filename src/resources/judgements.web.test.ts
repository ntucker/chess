import { expect, it } from '@jest/globals';

import type { Judgement } from '@/profile/lookOut';

import { keepJudgements } from './judgements';

const FINE: Judgement = { before: 0.5, loss: 0, best: 'e7e5' };
const COSTLY: Judgement = { before: 0.5, loss: 0.2, best: 'e7e5' };

it('keeps judgements with those there, the newest ones where there are too many', async () => {
  localStorage.setItem('judgements', JSON.stringify({ broken: { before: 'half' }, old: FINE }));
  expect(await keepJudgements({ first: FINE })).toEqual({ moves: { old: FINE, first: FINE } });

  const many = Object.fromEntries(Array.from({ length: 1999 }, (_, n) => [`move ${n}`, FINE]));
  // Judged again, so it is among the newest.
  const { moves } = await keepJudgements({ ...many, old: COSTLY });
  expect(Object.keys(moves)).toHaveLength(2000);
  expect(moves.old).toEqual(COSTLY);
  expect(moves).not.toHaveProperty('first');
  expect(JSON.parse(localStorage.getItem('judgements')!)).toEqual(moves);
});
