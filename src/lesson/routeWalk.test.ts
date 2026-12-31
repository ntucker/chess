import { describe, expect, it } from '@jest/globals';

import { nextStop, routeStops, shownStop, startWalk, type Walk } from './routeWalk';
import { keyAfter, uciLine } from './lesson.fixture';

const LINE = ['e4', 'e5', 'Nf3', 'Nf6', 'Nxe5', 'Nc6', 'Nxc6', 'dxc6', 'd3', 'Bc5'];
/** The set-up `ahead` of LINE's moves on from the one after `from`. */
const setup = (from: number, to: number) => ({
  at: keyAfter(...LINE.slice(0, to)),
  route: uciLine(...LINE).slice(from, to),
});
const HERE = keyAfter(...LINE.slice(0, 3));
const shownOf = (walk: Walk) => walk.stops.map(({ route }) => route.length);
const settled = (walk: Walk): Walk => (walk.settled ? walk : settled(nextStop(walk)));

describe('routeStops', () => {
  it('stops after every move of a short route, and skips the middle of a long one', () => {
    const lengths = (to: number) =>
      routeStops(HERE, setup(3, to)).map(({ route, skips }) => [route.length, skips]);
    expect(lengths(3)).toEqual([]);
    expect(lengths(7)).toEqual([1, 2, 3, 4].map((shown) => [shown, false]));
    expect(lengths(10)).toEqual([
      [1, false],
      [5, true],
      [6, false],
      [7, false],
    ]);
    expect(routeStops(HERE, setup(3, 10))[1].at).toBe(keyAfter(...LINE.slice(0, 8)));
  });

  it('stops nowhere on a route that does not lead there from the board', () => {
    expect(routeStops(HERE, { at: HERE })).toEqual([]);
    expect(routeStops(keyAfter('e4'), setup(3, 10))).toEqual([]);
    expect(routeStops(HERE, { ...setup(3, 10), at: HERE })).toEqual([]);
  });
});

describe('a walk', () => {
  it('rests on the game, shows each stop, then settles at the set-up', () => {
    const start = startWalk(HERE, setup(3, 10));
    expect(shownOf(start)).toEqual([1, 5, 6, 7]);
    expect(start).toMatchObject({ shown: 0, resting: true, settled: false });
    expect(shownStop(start)).toBeUndefined();
    const first = nextStop(start);
    expect(shownStop(first)?.at).toBe(keyAfter(...LINE.slice(0, 4)));
    const last = nextStop(nextStop(nextStop(first)));
    expect(last).toMatchObject({ shown: 7, settled: false });
    expect(nextStop(last)).toMatchObject({ shown: 7, settled: true });
    expect(nextStop(start, true)).toMatchObject({ shown: 7, settled: true });
  });

  it("goes on from another's as far as they share, cutting there, and else from the game", () => {
    const parent = settled(startWalk(HERE, setup(3, 8)));
    const child = startWalk(HERE, setup(3, 10), parent);
    expect(child).toMatchObject({ shown: 5, resting: true });
    expect(shownStop(child)).toMatchObject({ skips: true });
    const [other] = uciLine(...LINE.slice(0, 3), 'd6').slice(3);
    const at = keyAfter(...LINE.slice(0, 3), 'd6');
    expect(startWalk(HERE, { at, route: [other] }, parent).shown).toBe(0);
  });
});
