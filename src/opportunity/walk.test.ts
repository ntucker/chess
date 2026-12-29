import { describe, expect, it } from '@jest/globals';
import { INITIAL_FEN } from 'chessops/fen';

import { positionKey, sanToUci } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

import { LIMITS } from './limits';
import { at, emptyEstimate, repliesOf, START } from './opportunity.fixture';
import { answering } from './setups.fixture';
import {
  type Answers,
  legalChild,
  maiaReplies,
  type Node,
  openingAt,
  reachOf,
  repliesAt,
  repliesFrom,
  type Request,
  type Spot,
  Walk,
  walkTo,
} from './walk';

describe('repliesFrom', () => {
  it('gives a key that is no move no share', () => {
    // The e-pawn can't reach e5 in one move.
    const { key } = walkTo(INITIAL_FEN, [])!;
    expect(repliesFrom(key, { counts: { e2e4: 30, e2e5: 10 }, total: 40 })).toEqual({
      shares: { e2e4: 0.75 },
      thin: true,
      games: 40,
    });
  });

  it('counts a game that ended at the position toward the games there, though no move lists it', () => {
    const { key } = walkTo(INITIAL_FEN, [])!;
    expect(repliesFrom(key, { counts: { e2e4: 99 }, total: 100 })).toEqual({
      shares: { e2e4: 0.99 },
      thin: false,
      games: 100,
    });
  });

  it('throws on a key that is no position', () => {
    expect(() => repliesFrom('not a key', { counts: { e2e4: 30 }, total: 30 })).toThrow(
      'Not a position key',
    );
  });
});

describe('openingAt', () => {
  it('plays each move from the last opening once, and changes no position it gave', () => {
    const opening = openingAt(INITIAL_FEN, ['e2e4']);
    const { key, pos } = legalChild(opening, 'e7e5', 1);
    legalChild(legalChild(opening, 'e7e5', 1), 'g1f3', 1);
    expect(legalChild(openingAt(INITIAL_FEN, ['e2e4']), 'e7e5', 0.5)).toMatchObject({ key });
    expect(legalChild(openingAt(INITIAL_FEN, ['e2e4']), 'e7e5', 0.5).pos).toBe(pos);
    expect(positionKey(pos)).toBe(key);
  });

  it('throws on an illegal line or move every time, and still opens elsewhere', () => {
    const opening = openingAt(INITIAL_FEN, []);
    for (let time = 0; time < 2; time++) {
      expect(() => openingAt(INITIAL_FEN, ['e2e5'])).toThrow("isn't legal");
      expect(() => legalChild(opening, 'e2e5', 1)).toThrow('is illegal');
    }
    expect(openingAt(INITIAL_FEN, ['d2d4']).line).toEqual(['d2d4']);
  });
});

describe('repliesAt', () => {
  const start = walkTo(INITIAL_FEN, [])!;
  const counted = (total: number) => repliesOf(start.key, { e2e4: total });
  const maia = maiaReplies({ d2d4: 1 }, 1500);
  /** `repliesAt` at the start with `bound`, answering with `answers`; what it returns and asks. */
  const read = (bound: number | undefined, answers: Omit<Answers, 'analysis'>) => {
    const asked: string[] = [];
    const ask = (kind: Request['kind'], spot: Spot) => asked.push(`${kind} ${spot.key}`);
    const replies = repliesAt(start, bound, {
      answers: { analysis: () => undefined, ...answers },
      ask,
    });
    return { replies, asked };
  };

  it('reads the counts where enough games reach the position', () => {
    expect(read(undefined, { replies: () => counted(500), estimate: () => maia }).replies).toEqual(
      counted(500),
    );
  });

  it("reads Maia's estimate where too few do, keeping the games as the bound below", () => {
    expect(read(undefined, { replies: () => counted(40), estimate: () => maia }).replies).toEqual({
      ...maia,
      games: 40,
      estimated: true,
    });
    // The bound alone shows it: the counts aren't asked for.
    expect(read(30, { replies: () => undefined, estimate: () => undefined })).toEqual({
      replies: undefined,
      asked: [`estimate ${start.key}`],
    });
  });
});

describe('Walk', () => {
  // Black punishes, playing 1...d5 and 2...Nf6. 1.Nf3 d5 2.d4 and 1.d4 d5 2.Nf3 meet. The counts
  // after 1.Nf3 d5 say at most 60 games play 2.d4, so 1.Nf3 d5 2.d4 Nf6 is thin by them; the
  // counts after 1.d4 d5 say 2,000 games play 2.Nf3 (the other move orders), which lift it.
  const { counts, games } = answering();
  games('', { Nf3: 900, d4: 100 });
  games('Nf3 d5', { d4: 60, c4: 60 });
  games('d4 d5', { Nf3: 2000 });
  games('Nf3 d5 d4 Nf6', { c4: 500 });
  const ours = new Map(
    [
      ['Nf3', 'd5'],
      ['d4', 'd5'],
      ['Nf3 d5 d4', 'Nf6'],
      ['Nf3 d5 c4', 'e6'],
      ['Nf3 d5 d4 Nf6 e3', 'e6'],
    ].map(([sans, san]) => [at(sans).key, sanToUci(at(sans).pos, san)!]),
  );

  /** The walk to the end with every answer at hand, and the positions whose replies it read, in order. */
  const walked = (limits = {}) => {
    const read: string[] = [];
    const answers: Answers = {
      replies: ({ key }) => {
        read.push(key);
        return repliesOf(key, counts.get(key) ?? {});
      },
      estimate: emptyEstimate,
      analysis: () => undefined,
    };
    const asked: Request[] = [];
    const walk = new Walk(START, [], {
      side: 'black',
      answers,
      limits: { ...LIMITS, ...limits },
      ask: (kind, spot) => asked.push({ kind, spot }),
    });
    for (const node of walk) {
      if (node.pos.turn === 'black') {
        const uci = ours.get(node.key);
        if (uci) walk.play(node, uci, false);
        continue;
      }
      for (const reply of walk.replies(node) ?? []) walk.follow(node, reply);
    }
    return { walk, read, asked };
  };
  const NF6 = at('Nf3 d5 d4 Nf6').key;

  it('reads no replies where the counts before show too few games, until another way in lifts them', () => {
    const { walk, read, asked } = walked();
    expect(asked).toEqual([]);
    // Read once, after 1.d4 d5 2.Nf3 lifts it, though 1.Nf3 d5 2.d4 Nf6 came off the frontier first.
    expect(read.filter((key) => key === NF6)).toHaveLength(1);
    expect(read.indexOf(NF6)).toBeGreaterThan(read.indexOf(at('d4 d5').key));
    expect(walk.gamesAt(NF6)).toBe(2000);
  });

  it('records each move once, though a position is walked again', () => {
    const { walk } = walked();
    const ids = walk.moves.map(({ from, to }) => `${from} ${to}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(walk.reachOf().reach(NF6, false)).toBeCloseTo(0.9 * 0.5 + 0.1);
  });

  /**
   * The walk with Maia's estimate at 1.Nf3 d5 2.d4 Nf6, thin there by the counts before: 3.e3
   * `e3` of the time, else 3.c4. `more.maia` gives Maia's estimates at other positions, and
   * `more.ours` our moves, in place of the shared ones.
   */
  const walkedWithMaia = (
    e3: number,
    more: { maia?: Map<string, Record<Uci, number>>; ours?: Map<string, Uci> } = {},
  ) => {
    const { pos } = at('Nf3 d5 d4 Nf6');
    const walk = new Walk(START, [], {
      side: 'black',
      answers: {
        replies: ({ key }) => repliesOf(key, counts.get(key) ?? {}),
        estimate: ({ key }) =>
          maiaReplies(
            key === NF6
              ? { [sanToUci(pos, 'e3')!]: e3, [sanToUci(pos, 'c4')!]: 1 - e3 }
              : (more.maia?.get(key) ?? {}),
            1500,
          ),
        analysis: () => undefined,
      },
      limits: LIMITS,
      ask: () => undefined,
    });
    const yielded: string[] = [];
    const held = new Map<string, Node>();
    for (const node of walk) {
      yielded.push(node.key);
      held.set(node.key, node);
      if (node.pos.turn === 'black') {
        const uci = more.ours?.get(node.key) ?? ours.get(node.key);
        if (uci) walk.play(node, uci, false);
        continue;
      }
      for (const reply of walk.replies(node) ?? []) walk.follow(node, reply);
    }
    return { walk, yielded, held };
  };
  const E3 = at('Nf3 d5 d4 Nf6 e3').key;
  const E6 = at('Nf3 d5 d4 Nf6 e3 e6').key;

  it("walks nothing on from a reply of Maia's that the counts drop once another way in lifts the position", () => {
    // 3.e3 a fifth of the time comes off the frontier after 1.d4 d5 2.Nf3 lifts the position,
    // whose 2,000 games play only 3.c4.
    const { yielded } = walkedWithMaia(0.2);
    expect(yielded.filter((key) => key === NF6)).toHaveLength(2);
    expect(yielded).toContain(at('Nf3 d5 d4 Nf6 c4').key);
    expect(yielded).not.toContain(E3);
  });

  it('forgets what it walked under such a reply before the lift, and the positions only it led to', () => {
    // 3.e3 half the time comes off the frontier first, and 3...e6 after it.
    const { walk, yielded } = walkedWithMaia(0.5);
    expect(yielded).toEqual(expect.arrayContaining([E3, E6]));
    expect([E3, E6].map((key) => walk.reached(key))).toEqual([false, false]);
    expect(walk.moves.filter(({ from, to }) => [E3, E6].includes(from) || to === E3)).toEqual([]);
  });

  it('forgets a loop such a reply alone led to, though its moves lead into each other', () => {
    // 4.Ng1 Ng8 5.Nf3 Nf6 comes back to 3...e6: each position in the loop has a move taken into it.
    const loop = ['Ng1', 'Ng1 Ng8', 'Ng1 Ng8 Nf3', 'Ng1 Ng8 Nf3 Nf6'].map((sans) =>
      at(`Nf3 d5 d4 Nf6 e3 e6 ${sans}`),
    );
    const { walk, yielded } = walkedWithMaia(0.5, {
      maia: new Map([
        [E6, { [sanToUci(loop[3].pos, 'Ng1')!]: 1 }],
        [loop[1].key, { [sanToUci(loop[1].pos, 'Nf3')!]: 1 }],
      ]),
      ours: new Map([
        [loop[0].key, sanToUci(loop[0].pos, 'Ng8')!],
        [loop[2].key, sanToUci(loop[2].pos, 'Nf6')!],
      ]),
    });
    expect(loop[3].key).toBe(E6);
    expect(yielded).toEqual(expect.arrayContaining(loop.map(({ key }) => key)));
    expect(loop.map(({ key }) => walk.reached(key))).toEqual([false, false, false, false]);
    expect(walk.moves.filter(({ from }) => loop.some(({ key }) => key === from))).toEqual([]);
  });

  it('takes no move from a position a lift forgot, though the finder still holds it', () => {
    const { walk, held } = walkedWithMaia(0.5);
    const [e3, e6] = [held.get(E3)!, held.get(E6)!];
    expect([walk.holds(e3), walk.holds(e6)]).toEqual([false, false]);
    const played = walk.play(e3, sanToUci(e3.pos, 'e6')!, false);
    const uci = sanToUci(e6.pos, 'Ng1')!;
    const followed = legalChild(e6, uci, e6.reach);
    walk.follow(e6, { uci, share: 1, next: followed });
    expect([played, followed].map(({ key }) => walk.reached(key))).toEqual([false, false]);
    expect(walk.moves.filter(({ from }) => from === E3 || from === E6)).toEqual([]);
  });

  it('walks a position a lift forgot by the way that reaches it again, not the forgotten one', () => {
    // 1.d4 d5 2.e3 Nf6 3.Nf3 comes to 3.e3's position after the lift, with Maia's 3.e3 (a tenth
    // of the time, so more often than by 1.d4 d5 2.e3) still queued.
    games('d4 d5', { Nf3: 2000, e3: 2000 });
    games('d4 d5 e3 Nf6', { Nf3: 1000, c4: 1000 });
    const e3 = at('d4 d5 e3');
    try {
      const { yielded, held } = walkedWithMaia(0.1, {
        ours: new Map([[e3.key, sanToUci(e3.pos, 'Nf6')!]]),
      });
      expect(yielded.filter((key) => key === E3)).toHaveLength(1);
      expect(held.get(E3)?.line).toEqual(at('d4 d5 e3 Nf6 Nf3').line);
    } finally {
      games('d4 d5', { Nf3: 2000 });
      counts.delete(at('d4 d5 e3 Nf6').key);
    }
  });

  it("walks a lifted position's replies by the counts, though Maia's are still queued", () => {
    // 1.d4 Nf6 2.Nf3 d5 lifts 1.Nf3 d5 2.d4 Nf6 itself (reach 0.45), walked by Maia's 3.c4 at 15%
    // when its 2,000 games play it a tenth of the time: Maia's 3.c4 is still queued and more reached.
    games('d4 Nf6', { Nf3: 2000 });
    games('Nf3 d5 d4 Nf6', { c4: 100, e3: 900 });
    const [d4, nf3] = [at('d4'), at('d4 Nf6 Nf3')];
    try {
      const { held } = walkedWithMaia(0.85, {
        ours: new Map([
          [d4.key, sanToUci(d4.pos, 'Nf6')!],
          [nf3.key, sanToUci(nf3.pos, 'd5')!],
        ]),
      });
      expect(held.get(at('Nf3 d5 d4 Nf6 c4').key)?.reach).toBeCloseTo(0.45 * 0.1);
    } finally {
      games('Nf3 d5 d4 Nf6', { c4: 500 });
      counts.delete(at('d4 Nf6').key);
    }
  });

  it('walks again by another way a position whose way in a lift forgot', () => {
    // Maia's 3.c4 at 1.Nf3 d5 2.d4 Nf6 is walked first; 1.Nf3 d5 2.c4 Nf6 3.d4 reaches it too.
    // 1.d4 Nf6 2.Nf3 d5 then lifts 2...Nf6, whose 2,000 games play 3.c4 under the share floor.
    games('d4 Nf6', { Nf3: 2000 });
    games('Nf3 d5 d4 Nf6', { c4: 40, e3: 960 });
    const [d4, nf3, c4, r] = [at('d4'), at('d4 Nf6 Nf3'), at('Nf3 d5 c4'), at('Nf3 d5 c4 Nf6')];
    const C4 = at('Nf3 d5 d4 Nf6 c4');
    try {
      const { walk, held } = walkedWithMaia(0.5, {
        maia: new Map([[r.key, { [sanToUci(r.pos, 'd4')!]: 0.1, [sanToUci(r.pos, 'e3')!]: 0.9 }]]),
        ours: new Map([
          [d4.key, sanToUci(d4.pos, 'Nf6')!],
          [nf3.key, sanToUci(nf3.pos, 'd5')!],
          [c4.key, sanToUci(c4.pos, 'Nf6')!],
        ]),
      });
      expect(at('Nf3 d5 c4 Nf6 d4').key).toBe(C4.key);
      expect(walk.holds(held.get(C4.key)!)).toBe(true);
    } finally {
      games('Nf3 d5 d4 Nf6', { c4: 500 });
      counts.delete(at('d4 Nf6').key);
    }
  });
});

describe('reachOf', () => {
  /** An erring-side reply, played in `share` of the games at `from`. */
  const reply = (from: string, to: string, share: number, guided = true) => ({
    from,
    to,
    share,
    guided,
    chosen: false,
  });
  /** A punishing-side move, which its side chooses. */
  const choice = (from: string, to: string, guided = true) => ({
    from,
    to,
    share: 1,
    guided,
    chosen: true,
  });

  it('sums the move orders that reach a position, and with `guided`, only those the guide plays', () => {
    const moves = [
      reply('S', 'A', 0.5),
      reply('S', 'B', 0.2),
      reply('A', 'C', 0.4),
      reply('B', 'C', 0.5, false),
    ];
    const { reach } = reachOf('S', moves, 10);
    expect(reach('C', false)).toBeCloseTo(0.5 * 0.4 + 0.2 * 0.5);
    expect(reach('C', true)).toBeCloseTo(0.5 * 0.4);
  });

  it('adds up the ways to several targets, each game once', () => {
    // From S the opponent plays A (5%) or B (10%), each a target, or C (23%),
    // after which 30% play into the target D, and 20% into the target E.
    const moves = [
      reply('S', 'A', 0.05),
      reply('S', 'B', 0.1),
      reply('S', 'C', 0.23),
      reply('C', 'D', 0.3),
      reply('C', 'E', 0.2),
    ];
    const { reach } = reachOf('S', moves, 10);
    expect(reach(['A', 'B', 'D'], false)).toBeCloseTo(0.05 + 0.1 + 0.23 * 0.3);
    // Two targets after one move add up.
    expect(reach(['D', 'E'], false)).toBeCloseTo(0.23 * (0.3 + 0.2));
  });

  it('counts two book moves that meet again once, as the punishing side steers', () => {
    // The learner books two moves at P; the opponent's replies to each reach X.
    const moves = [
      choice('P', 'A'),
      choice('P', 'B'),
      reply('A', 'X', 0.6),
      reply('A', 'Y', 0.4),
      reply('B', 'X', 0.8),
    ];
    const { reach } = reachOf('P', moves, 10);
    expect(reach('X', false)).toBeCloseTo(0.8);
    expect(reach('Y', false)).toBeCloseTo(0.4);
    expect(['P', 'A', 'B', 'X', 'Y'].every((key) => reach(key, false) <= 1)).toBe(true);
  });

  it('counts move orders of every length, and with `guided`, only those the guide plays', () => {
    // S -> A -> B -> C on the guide; S -> C off it, in fewer moves.
    const moves = [
      reply('S', 'A', 0.5),
      choice('A', 'B'),
      reply('B', 'C', 0.5),
      reply('S', 'C', 0.1, false),
    ];
    const { reach } = reachOf('S', moves, 10);
    expect(reach('C', false)).toBeCloseTo(0.1 + 0.25);
    expect(reach('C', true)).toBeCloseTo(0.25);
  });

  it('counts a repetition for nothing, so the start stays 1 and each game counts once', () => {
    // S -> X -> Y -> Z, then Z back to X and to S.
    const moves = [
      reply('S', 'X', 0.5),
      choice('X', 'Y'),
      reply('Y', 'Z', 0.5),
      reply('Z', 'X', 0.5),
      reply('Z', 'S', 0.5),
    ];
    const { reach } = reachOf('S', moves, 10);
    expect(['S', 'X', 'Y', 'Z'].map((key) => reach(key, false))).toEqual([1, 0.5, 0.5, 0.25]);
  });

  it('counts a move order that goes round a circle where it leads somewhere new, whatever the list order', () => {
    // S -> X <-> Y, and S -> Y: the game S, Y, X gets to X first by way of Y.
    const moves = [
      reply('S', 'X', 0.5),
      reply('X', 'Y', 0.5),
      reply('Y', 'X', 0.5),
      reply('S', 'Y', 0.5),
    ];
    for (const listed of [moves, [...moves].reverse()]) {
      const { reach } = reachOf('S', listed, 10);
      expect(reach('X', false)).toBeCloseTo(0.5 + 0.5 * 0.5);
      expect(reach('Y', false)).toBeCloseTo(0.5 + 0.5 * 0.5);
    }
  });

  it('gives a game that goes round a circle one chance at each move on it, wherever it comes in', () => {
    // A -> B -> C -> D and back to A; the opponent leaves for T from A, for U from C.
    const moves = [
      reply('S', 'A', 0.5),
      reply('S', 'C', 0.5),
      reply('A', 'T', 0.1),
      reply('A', 'B', 0.9),
      choice('B', 'C'),
      reply('C', 'U', 0.2),
      reply('C', 'D', 0.8),
      choice('D', 'A'),
    ];
    const { reach } = reachOf('S', moves, 50);
    // In at A: T at once. In at C: T after D.
    expect(reach('T', false)).toBeCloseTo(0.5 * 0.1 + 0.5 * 0.8 * 0.1);
    expect(reach('U', false)).toBeCloseTo(0.5 * 0.9 * 0.2 + 0.5 * 0.2);
    // Steering toward either, every game has both chances, whichever comes first.
    expect(reach(['T', 'U'], false)).toBeCloseTo(1 - 0.9 * 0.8);
  });

  it('keeps games apart that meet after as many moves, where only some have used a chance', () => {
    // S -> A or B, both to X; X -> Y -> Z -> A. The opponent leaves for T from A.
    const moves = [
      reply('S', 'A', 0.5),
      reply('S', 'B', 0.5),
      reply('A', 'T', 0.1),
      reply('A', 'X', 0.9),
      choice('B', 'X'),
      choice('X', 'Y'),
      choice('Y', 'Z'),
      choice('Z', 'A'),
    ];
    for (const listed of [moves, [...moves].reverse()]) {
      // By way of B, the game's one chance of T comes at the end of the circle.
      expect(reachOf('S', listed, 10).reach('T', false)).toBeCloseTo(0.5 * 0.1 + 0.5 * 0.1);
    }
  });

  it('counts only move orders within the plies the walk went', () => {
    const moves = [reply('S', 'A', 0.5), reply('A', 'B', 0.5), reply('S', 'B', 0.1)];
    expect(reachOf('S', moves, 1).reach('B', false)).toBeCloseTo(0.1);
    expect(reachOf('S', moves, 2).reach('B', false)).toBeCloseTo(0.35);
  });

  it('says whether every way there goes through a move played once', () => {
    const once = (from: string, to: string) => ({ ...reply(from, to, 0.5), once: true });
    /** Whether getting to `keys` rests on one game, by the moves in either order. */
    const rests = (keys: string | string[], ...moves: (typeof choices)[number][]) => {
      const [listed, reversed] = [moves, [...moves].reverse()].map((order) =>
        reachOf('S', order, 10).once(keys, false),
      );
      expect(listed).toBe(reversed);
      return listed;
    };
    const choices = [choice('S', 'A'), choice('S', 'B')];
    expect(rests('X', once('S', 'A'), choice('A', 'B'), reply('B', 'X', 0.5))).toBe(true);
    expect(rests('X', reply('S', 'A', 0.5), reply('A', 'X', 0.5))).toBe(false);
    // Two games, each by its own way; one game, by either order.
    expect(rests('X', once('S', 'A'), once('S', 'B'), choice('A', 'X'), choice('B', 'X'))).toBe(
      false,
    );
    expect(rests('X', ...choices, reply('A', 'C', 0.5), reply('B', 'C', 0.5), once('C', 'X'))).toBe(
      true,
    );
    // The learner takes the likelier way, which their games play often.
    expect(rests('X', ...choices, once('A', 'X'), reply('B', 'X', 0.9))).toBe(false);
    // Two moves as good, one of them to a reply they play often.
    expect(rests('X', ...choices, { ...once('A', 'X'), share: 1 }, reply('B', 'X', 1))).toBe(false);
    // Nobody gets there, and everybody is there.
    expect(rests('Y', once('S', 'A'))).toBe(false);
    expect(rests(['S', 'A'], once('S', 'A'))).toBe(false);
  });

  it('counts the games that reach any of several positions once, steering toward any', () => {
    // S -> X -> Y, and S -> Y directly: a game through X to Y counts at X.
    const moves = [reply('S', 'X', 0.5), reply('X', 'Y', 0.5), reply('S', 'Y', 0.2)];
    const { reach } = reachOf('S', moves, 10);
    expect(reach(['X', 'Y'], false)).toBeCloseTo(0.5 + 0.2);
    expect(reach('Y', false)).toBeCloseTo(0.25 + 0.2);
  });
});
