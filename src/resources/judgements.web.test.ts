import { expect, it } from '@jest/globals';

import { remakeableKey } from '@/context/storage';
import type { Judgement } from '@/profile/lookOut';

import { DeviceJudgements, keepJudgements } from './judgements';

const FINE: Judgement = { before: 0.5, loss: 0, best: 'e7e5' };
const COSTLY: Judgement = { before: 0.5, loss: 0.2, best: 'e7e5' };

it('keeps judgements with those there, the newest ones where there are too many', async () => {
  localStorage.setItem(
    remakeableKey('judgements'),
    JSON.stringify({ broken: { before: 'half' }, old: FINE }),
  );
  const kept = () => JSON.parse(localStorage.getItem(remakeableKey('judgements'))!);
  await keepJudgements({ first: FINE });
  expect(kept()).toEqual({ old: FINE, first: FINE });

  const many = Object.fromEntries(Array.from({ length: 1999 }, (_, n) => [`move ${n}`, FINE]));
  // Judged again, so it is among the newest.
  await keepJudgements({ ...many, old: COSTLY });
  expect(Object.keys(kept())).toHaveLength(2000);
  expect(kept().old).toEqual(COSTLY);
  expect(kept()).not.toHaveProperty('first');
});

it('holds those the device has no room for while the app is open, so none is judged again', () => {
  const here = DeviceJudgements.fromJS({ moves: { old: FINE } });
  const judged = DeviceJudgements.fromJS({ moves: { first: COSTLY } });
  expect(DeviceJudgements.merge(here, judged)).toEqual({ moves: { old: FINE, first: COSTLY } });
});
