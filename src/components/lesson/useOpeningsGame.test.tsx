import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, Suspense, use, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { AT_ONCE } from '@/components/navigation';
import type { Color } from '@/game/replay';
import { uci, uciLine } from '@/lesson/lesson.fixture';
import { needsOf } from '@/lesson/guides';
import {
  type LessonIndex,
  lessonIndex,
  lessonOf,
  openingAt,
  variationLine,
} from '@/lesson/openings';
import {
  BOTVINNIK,
  FIXTURE_INDEX,
  FIXTURE_LESSONS,
  MEETING_INDEX,
  MEETING_LINE,
} from '@/lesson/openings.fixture';
import { LESSON_INDEX, LessonIndexContext, type LessonId } from '@/resources/lesson';
import { clearedParams, opportunityHref, opportunityName, START_PARAMS } from '@/review/address';
import { DEFAULT_SETTINGS } from '@/settings/settings';
import { SettingsProvider, useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';

import { type Address, useOpeningsGame } from './useOpeningsGame';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let root: Root | undefined;
/** What the hook answered on each committed render; the latest last. */
const renders: (ReturnType<typeof useOpeningsGame> & {
  readonly setting: string;
  readonly settingsDispatch: ReturnType<typeof useSettingsDispatch>;
})[] = [];
const latest = () => renders[renders.length - 1];

/** A lesson that never finishes loading, like a slow lesson file. */
const loadingForever = new Promise<never>(() => {});
/** Whether lessons load slowly: the page's lesson then waits forever. */
const slow = { lessons: false };

/** The page's lesson: with slow lessons, it waits once the shown game picks one. */
function Lesson({ side, moves }: { readonly side: Color; readonly moves: readonly string[] }) {
  if (slow.lessons && lessonOf(FIXTURE_INDEX, side, moves)) use(loadingForever);
  return 'lesson';
}

function Page({ at, entry }: { readonly at: Address; readonly entry?: string }) {
  const answer = useOpeningsGame(at, entry);
  const setting = useSettings().side;
  const settingsDispatch = useSettingsDispatch();
  // On commit: a render that waits for a lesson never shows.
  useLayoutEffect(() => {
    renders.push({ ...answer, setting, settingsDispatch });
  });
  return (
    <Suspense fallback="placeholder">
      <Lesson side={answer.side} moves={answer.store[0].moves} />
    </Suspense>
  );
}

/** The history entry the page is at: its depth, as the router's keys follow the stack. */
let entry = 0;
/** How many times each depth's entry was replaced, as each replace makes a new key. */
let replaced: number[] = [];
/** The page at an address, with any other `params` it names, in the history entry `key` names. */
const render = (
  address: LessonId | undefined,
  variation: string | undefined,
  key?: string,
  params?: Omit<Address, 'address' | 'variation'>,
  index = FIXTURE_INDEX,
) =>
  act(() => {
    root ??= createRoot();
    root.render(
      <LessonIndexContext value={index}>
        <SettingsProvider>
          <Page at={{ address, variation, ...params }} entry={key} />
        </SettingsProvider>
      </LessonIndexContext>,
    );
  });
/**
 * The page at an address, in the same history entry, as the router keeps it
 * when only the variation changes: the game dropping it, or a link to it.
 */
const show = (address?: LessonId, variation?: string) =>
  render(address, variation, `${entry}.${replaced[entry] ?? 0}`);
/** A new history entry, or Forward to the next one: a pick from the list, or the game's own push. */
const push = (address?: LessonId, variation?: string) => {
  entry += 1;
  return show(address, variation);
};
/** A new entry in place of this one: the game's own replace arriving, or a link to another lesson. */
const replace = (address?: LessonId, variation?: string) => {
  replaced[entry] = (replaced[entry] ?? 0) + 1;
  return show(address, variation);
};
/** Back to the history entry before. */
const back = (address?: LessonId, variation?: string) => {
  entry -= 1;
  return show(address, variation);
};
const moves = () => latest().store[0].moves;
/** The lesson the page names at the move it shows. */
const opening = () => openingAt(latest().path, latest().store[0].ply);
/** The game starting over at a line, as the page's own moves do (a side swapped, a lesson's start). */
const start = (...sans: string[]) =>
  act(() => latest().store[1]({ type: 'newGame', moves: uciLine(...sans) }));
const play = (...ucis: string[]) =>
  act(() => {
    for (const uci of ucis) latest().store[1]({ type: 'move', uci });
  });

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  entry = 0;
  replaced = [];
  jest.clearAllMocks();
  slow.lessons = false;
});

describe('useOpeningsGame', () => {
  it('opens a shared position at the start at its move, from its side, and drops it once the line changes', async () => {
    // A line no lesson of Black's plays.
    await render(undefined, undefined, '0.0', { moves: 'h2h3 h7h6 a2a3', ply: '2', side: 'black' });
    expect(latest().store[0]).toEqual({
      moves: uciLine('h3', 'h6', 'a3'),
      playedBy: [undefined, undefined, undefined],
      ply: 2,
    });
    expect([opening(), latest().side, latest().setting]).toEqual([undefined, 'black', 'black']);
    // Stepping through the shared moves keeps the address.
    await act(() => latest().store[1]({ type: 'goto', ply: 3 }));
    expect(mockRouter.setParams).not.toHaveBeenCalled();
    await act(() => latest().store[1]({ type: 'goto', ply: 2 }));
    await play('b2b3');
    expect(mockRouter.setParams).toHaveBeenCalledWith({
      variation: undefined,
      moves: undefined,
      ply: undefined,
      side: undefined,
    });
  });

  it('keeps a game played elsewhere into the lesson it picks, while the moves are its own', async () => {
    const origin = { white: 'Lance5500', black: 'TryingHard87', whiteElo: '1612', result: '0-1' };
    await render(undefined, undefined, '0.0', {
      moves: 'e2e4 c7c6 d2d4',
      side: 'black',
      ...origin,
    });
    const played = {
      moves: uciLine('e4', 'c6', 'd4'),
      players: { white: 'Lance5500', black: 'TryingHard87' },
      ratings: { white: 1612, black: undefined },
      from: undefined,
      result: '0-1',
    };
    expect(latest().played).toEqual(played);
    // The game picks the Caro-Kann, and the lesson's address takes the start's place, naming the
    // game still: Back to moves that pick it would only pick it again.
    expect(mockRouter.replace).toHaveBeenCalledWith(
      { pathname: '/lesson/caro-kann', params: { moves: 'e2e4 c7c6 d2d4', ...origin } },
      AT_ONCE,
    );
    expect(mockRouter.push).not.toHaveBeenCalled();
    await render('caro-kann', undefined, '0.1', { moves: 'e2e4 c7c6 d2d4', ...origin });
    expect(latest().played).toEqual(played);
    // Stepping back keeps it; a move from there leaves it, even the game's own.
    await act(() => latest().store[1]({ type: 'goto', ply: 1 }));
    expect(latest().played).toEqual(played);
    await play('c7c6');
    expect(moves()).toEqual(uciLine('e4', 'c6'));
    expect(latest().played).toBeUndefined();
  });

  it('waits for a replace on its way before setting the address after a move', async () => {
    const line = { moves: 'h2h3', held: '1' };
    await render('caro-kann', undefined, '0.0', line);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await play('e7e5');
    // A set now would land on the address being left.
    expect(mockRouter.setParams).not.toHaveBeenCalled();
    await render(undefined, undefined, '0.1', { ...line, side: 'black' });
    expect(moves()).toEqual(uciLine('h3', 'e5'));
    expect(mockRouter.setParams).toHaveBeenCalledTimes(1);
    expect(mockRouter.setParams).toHaveBeenCalledWith(
      clearedParams([...START_PARAMS, 'opportunity']),
    );
  });

  it('keeps the side the learner changed to while a replace that names the other was on its way', async () => {
    const line = { moves: 'd2d4', held: '1' };
    await render('caro-kann', undefined, '0.0', line);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await act(() => latest().playAs('white'));
    await render(undefined, undefined, '0.1', { ...line, side: 'black' });
    expect(mockRouter.setParams).toHaveBeenCalledTimes(1);
    await render(undefined, undefined, '0.1');
    expect([moves(), latest().side, latest().setting]).toEqual([[], 'white', 'white']);
  });

  it("opens a shared position in a lesson at its move, from the lesson's side", async () => {
    await render('caro-kann', undefined, '0.0', { moves: 'e2e4 c7c6 d2d4 d7d5', ply: '2' });
    expect(latest().store[0]).toEqual({
      moves: uciLine('e4', 'c6', 'd4', 'd5'),
      playedBy: [undefined, undefined, undefined, undefined],
      ply: 2,
    });
    expect(latest().side).toBe('black');
  });

  it('starts at the line that opens the variation an address names, and keeps it while the game is that line', async () => {
    await show('caro-kann', 'advance');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
    expect(mockRouter.setParams).not.toHaveBeenCalled();
    expect(latest().settingParams).toBe(false);
    await play('c8f5');
    expect(mockRouter.setParams).toHaveBeenCalledWith({ variation: undefined, moves: undefined });
    // Until the set arrives, a navigation is the page's own, which loads nothing.
    expect(latest().settingParams).toBe(true);
    // The address dropping it keeps the game.
    await show('caro-kann');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'));
    expect(latest().settingParams).toBe(false);
  });

  it("names an opportunity's game in its address, one write on its way at a time", async () => {
    const line = uciLine('e4', 'c6', 'd4');
    const at = (ply = line.length) =>
      opportunityHref('cue', line, ply, 'black', 'caro-kann').params;
    // Each write names the game and clears every start param it doesn't name. It leaves out
    // the opportunity, which the entry keeps, so it can't undo a new name.
    const written = (ply: number) => {
      const { opportunity: _, ...shown } = at(ply);
      return { ...clearedParams(START_PARAMS), ...shown };
    };
    const key = `${entry}.0`;
    await render('caro-kann', undefined, key, at());
    await act(() => latest().store[1]({ type: 'goto', ply: 2 }));
    await act(() => latest().store[1]({ type: 'goto', ply: 1 }));
    expect(mockRouter.setParams.mock.calls).toStrictEqual([[written(2)]]);
    // Once it arrives, the next names the game as it is then.
    await render('caro-kann', undefined, key, at(2));
    expect(mockRouter.setParams.mock.calls).toStrictEqual([[written(2)], [written(1)]]);
    // At the last move it names no ply, so it clears it.
    await render('caro-kann', undefined, key, at(1));
    await act(() => latest().store[1]({ type: 'goto', ply: 3 }));
    expect(mockRouter.setParams.mock.calls).toStrictEqual([
      [written(2)],
      [written(1)],
      [written(3)],
    ]);
    // Named as undefined, not left out: the router merges params, so one left out stays.
    expect(mockRouter.setParams.mock.calls.at(-1)?.[0]).toHaveProperty('ply', undefined);
  });

  it('opens a variation picked from another lesson, or of the same name in another lesson', async () => {
    await show('caro-kann');
    await play('c7c6');
    await push('caro-kann', 'classical');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'Nc3'));
    await push('slav', 'semi-slav');
    expect(moves()).toEqual(
      FIXTURE_INDEX.slav.variations.find(({ id }) => id === 'semi-slav')!.moves,
    );
    await push('anti-london', 'main-line');
    await push('london', 'main-line');
    expect(moves()).toEqual(
      FIXTURE_INDEX.london.variations.find(({ id }) => id === 'main-line')!.moves,
    );
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('starts an address opened in place that the game did not move to', async () => {
    await show('caro-kann');
    await play('c7c6');
    // An Android deep link to the open page keeps its history entry.
    await show('caro-kann', 'advance');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
    await show('slav');
    expect(moves()).toEqual(uciLine('d4', 'd5', 'c4'));
    await show();
    expect(moves()).toEqual([]);
    // The same variation id in another lesson.
    await show('london', 'main-line');
    await show('anti-london', 'main-line');
    expect(moves()).toEqual(variationLine(FIXTURE_INDEX['anti-london'], 'main-line'));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('keeps the game when the address arrives at a lesson the game has already left', async () => {
    await show('caro-kann');
    await play('c7c6');
    // The game picks the Slav, the anti-London and the Slav again, then leaves
    // every lesson, before any replace arrives.
    await start('d4', 'd5', 'c4');
    await start('d4', 'd5', 'Bf4');
    await start('d4', 'd5', 'c4');
    await start('d4');
    await replace('slav');
    await replace('anti-london');
    await replace('slav');
    await replace();
    expect(moves()).toEqual(uciLine('d4'));
    // Once they have arrived, a link to one of them starts it.
    await replace('slav');
    expect(moves()).toEqual(uciLine('d4', 'd5', 'c4'));
  });

  it('keeps the game when the address arrives at a lesson it left, then came back from', async () => {
    await show('caro-kann');
    await play('c7c6');
    await start('d4', 'd5', 'c4');
    await start('e4', 'c6');
    await replace('slav');
    expect(moves()).toEqual(uciLine('e4', 'c6'));
    await replace('caro-kann');
    expect(moves()).toEqual(uciLine('e4', 'c6'));
  });

  it("keeps the other side's moves when the start's address arrives after them", async () => {
    await show('slav');
    await act(() => latest().playAs('white'));
    await play('d2d4');
    await replace();
    expect([moves(), latest().side]).toEqual([uciLine('d4'), 'white']);
  });

  it('sends each address once, and keeps the moves played while they arrive', async () => {
    await show('caro-kann');
    await play('c7c6');
    await start('d4', 'd5', 'c4');
    await start('d4', 'd5', 'Bf4');
    await replace('slav');
    await play('e7e6');
    await replace('anti-london');
    expect(moves()).toEqual(uciLine('d4', 'd5', 'Bf4', 'e6'));
    expect(mockRouter.replace.mock.calls).toEqual([
      ['/lesson/slav', AT_ONCE],
      ['/lesson/anti-london', AT_ONCE],
    ]);
  });

  it('resumes the start from the side its game was played from, on Back', async () => {
    await show();
    await act(() => latest().playAs('white'));
    await play('e2e4');
    await push('slav', 'semi-slav');
    expect(latest().side).toBe('black');
    await back();
    expect([moves(), latest().side, latest().setting]).toEqual([uciLine('e4'), 'white', 'white']);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('starts an address that arrives with the history entry', async () => {
    await render(undefined, undefined);
    await render('caro-kann', undefined, 'k1');
    expect(moves()).toEqual(uciLine('e4'));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('starts a link to the lesson the game plays, in a new entry', async () => {
    await show('caro-kann');
    await play('c7c6');
    await replace('caro-kann');
    expect(moves()).toEqual(uciLine('e4'));
  });

  it("starts a link to the plain lesson while the game is on its variation's line", async () => {
    await show('caro-kann', 'advance');
    await show('caro-kann');
    expect(moves()).toEqual(uciLine('e4'));
  });

  it("starts an address opened in place for a lesson of the other side that shares the game's moves", async () => {
    await show('slav');
    // From White's side the Slav's moves pick the London, but the game plays the Slav.
    await show('london');
    expect(moves()).toEqual(uciLine('d4'));
    expect(latest().side).toBe('white');
  });

  it('starts an address opened in place for the lesson the game left in another history entry', async () => {
    await show('caro-kann');
    await play('c7c6');
    await push('slav');
    await show('caro-kann');
    expect(moves()).toEqual(uciLine('e4'));
  });

  it("starts a lesson's own start for a variation it doesn't have", async () => {
    await show('slav', 'no-such-variation');
    expect(moves()).toEqual(uciLine('d4', 'd5', 'c4'));
  });

  it('starts where the address says', async () => {
    await show();
    expect(moves()).toEqual([]);
    act(() => root?.unmount());
    root = undefined;
    await show('slav');
    expect(moves()).toEqual(['d2d4', 'd7d5', 'c2c4']);
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("adds a lesson's address to the history when it is picked at the start", async () => {
    await show();
    await play('e2e4');
    expect(mockRouter.push).toHaveBeenCalledWith('/lesson/caro-kann', AT_ONCE);
    // The address catching up keeps the game, moves played since included.
    await play('c7c6');
    await push('caro-kann');
    expect(moves()).toEqual(['e2e4', 'c7c6']);
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('keeps the side of a lesson picked at the start when another tab changes the setting', async () => {
    await show();
    await play('e2e4', 'c7c6');
    await push('caro-kann');
    await act(() =>
      latest().settingsDispatch({
        type: 'loaded',
        settings: { ...DEFAULT_SETTINGS, side: 'white' },
      }),
    );
    expect([opening(), latest().side, latest().setting]).toEqual(['caro-kann', 'black', 'white']);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('adds a lesson picked after moves the start names to the history', async () => {
    // e4 picks the Caro-Kann for Black; the address's d4 picks no lesson of Black's.
    await render(undefined, undefined, '0.0', { moves: 'd2d4', side: 'black' });
    await act(() => latest().store[1]({ type: 'goto', ply: 0 }));
    await play('e2e4');
    expect(mockRouter.push).toHaveBeenCalledWith('/lesson/caro-kann', AT_ONCE);
  });

  it('adds one entry over the start, however often the game comes back to pick again', async () => {
    await render(undefined, undefined, '0.0', undefined, MEETING_INDEX);
    await act(() => latest().playAs('white'));
    await play('e2e4', 'e7e5', 'g1f3', 'g8f6');
    expect(mockRouter.push).toHaveBeenCalledWith('/lesson/boden-kieseritzky', AT_ONCE);
    await render('boden-kieseritzky', undefined, '1.0', undefined, MEETING_INDEX);
    // Back to 1.e4 e5, where the address is the start's, in the lesson's place.
    await play('f3g1', 'f6g8');
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/', AT_ONCE);
    await render(undefined, undefined, '1.1', undefined, MEETING_INDEX);
    // Another way from an earlier move, so the game no longer holds the lesson's moves.
    await act(() => latest().store[1]({ type: 'goto', ply: 2 }));
    await play('g1f3', 'b8c6');
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/lesson/italian', AT_ONCE);
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
  });

  it('adds an entry over a start opened by a link, whatever guides its moves went through', async () => {
    const at = { moves: 'e2e4 e7e5 g1f3 g8f6 f3g1 f6g8 g1f3', side: 'white' };
    await render(undefined, undefined, '0.0', at, MEETING_INDEX);
    await act(() => latest().store[1]({ type: 'goto', ply: 6 }));
    await play('g1f3', 'g8f6');
    expect(mockRouter.push).toHaveBeenCalledWith('/lesson/boden-kieseritzky', AT_ONCE);
  });

  it('adds a start under the lesson picked after a linked lesson is left for it', async () => {
    await show('caro-kann');
    await act(() => latest().playAs('white'));
    await replace();
    await act(() => latest().playAs('black'));
    await play('e2e4', 'c7c6');
    expect(mockRouter.push).toHaveBeenCalledWith('/lesson/caro-kann', AT_ONCE);
  });

  it('keeps the game of a link under a lesson, where it goes on to a position an opening is picked at', async () => {
    const origin = { white: 'Lance5500', black: 'TryingHard87', result: '0-1' };
    const linked = { moves: 'e2e4 e7e5 g1f3 g8f6 f3g1 f6g8', ply: '3', ...origin };
    await render('boden-kieseritzky', undefined, '0.0', linked, MEETING_INDEX);
    const [[sent]] = mockRouter.replace.mock.calls as [[{ pathname: string; params: Address }]];
    expect(sent).toEqual({ pathname: '/', params: { ...linked, side: 'white' } });
    const { params } = sent;
    const { played, side, store } = latest();
    const [game] = store;
    expect([game.moves.length, game.ply, side]).toEqual([6, 3, 'white']);
    expect(played).toMatchObject({ players: { white: 'Lance5500' }, result: '0-1' });
    await render(undefined, undefined, '0.1', params, MEETING_INDEX);
    // A reload starts from the address alone.
    act(() => root?.unmount());
    root = undefined;
    await render(undefined, undefined, '0.1', params, MEETING_INDEX);
    expect([latest().store[0], latest().side, latest().played]).toEqual([game, side, played]);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });

  it("replaces a lesson's address when another is picked from it", async () => {
    await show('caro-kann');
    await play('c7c6');
    await act(() => latest().store[1]({ type: 'goto', ply: 0 }));
    await play('d2d4', 'd7d5', 'c2c4');
    expect(mockRouter.replace).toHaveBeenCalledWith('/lesson/slav', AT_ONCE);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('goes on in the lesson its moves lead to by another order, and back in the one before', async () => {
    const showIn = (address: LessonId, params?: Omit<Address, 'address' | 'variation'>) =>
      render(address, undefined, '0.0', params, MEETING_INDEX);
    await showIn('boden-kieseritzky');
    const [last, ...before] = uciLine(...MEETING_LINE.slice(0, 6)).reverse();
    await play(...before.reverse().slice(latest().store[0].ply));
    expect([opening(), needsOf(latest().path)]).toEqual(['boden-kieseritzky', 'boden-kieseritzky']);
    await play(last);
    expect(opening()).toBe('italian');
    expect(needsOf(latest().path)).toBe('boden-kieseritzky italian');
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/lesson/italian', AT_ONCE);
    // Both are loaded: a step from one to the other shows at once.
    const rendered = renders.length;
    await act(() => latest().store[1]({ type: 'goto', ply: 5 }));
    expect(renders.slice(rendered).some(({ pending }) => pending)).toBe(false);
    expect(opening()).toBe('boden-kieseritzky');
    expect(moves()).toEqual(uciLine(...MEETING_LINE.slice(0, 6)));
    // The address stays the game's, so a step changes no history.
    await showIn('italian');
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect([opening(), latest().store[0].ply]).toEqual(['boden-kieseritzky', 5]);
  });

  it('keeps the moves of a link to the lesson its game started in', async () => {
    const link = { moves: uciLine(...MEETING_LINE).join(' '), ply: '7' };
    await render('boden-kieseritzky', undefined, '0.0', link, MEETING_INDEX);
    expect(opening()).toBe('italian');
    expect(mockRouter.replace).toHaveBeenLastCalledWith(
      { pathname: '/lesson/italian', params: link },
      AT_ONCE,
    );
  });

  it("keeps the lesson of its own opened opportunity for as long as the game goes through it, not a set-up's", async () => {
    const line = uciLine(...MEETING_LINE);
    const open = (opportunity: string) => {
      const at = ['white', 'boden-kieseritzky'] as const;
      const { params } = opportunityHref(opportunity, line, line.length, ...at);
      return render('boden-kieseritzky', undefined, '0.0', params, MEETING_INDEX);
    };
    await open('cue');
    expect([opening(), moves()]).toEqual(['boden-kieseritzky', line]);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    // The learner's set-ups stay open from one lesson into another.
    await open(opportunityName({ key: 'cue', from: 'saved', lesson: 'boden-kieseritzky' }));
    expect(opening()).toBe('italian');
  });

  it("keeps the lesson of its own opened opportunity where its guide has the game's position, though the game is in another", async () => {
    const index = lessonIndex([
      ...Object.values(FIXTURE_LESSONS),
      BOTVINNIK,
    ]) as LessonIndex<LessonId>;
    const line = uciLine('d4', 'd5', 'c4', 'c6', 'Nf3');
    const id = BOTVINNIK.id as LessonId;
    const open = (opportunity?: string) =>
      render(
        id,
        undefined,
        '0.0',
        opportunity
          ? opportunityHref(opportunity, line, line.length, 'black', id).params
          : { moves: line.join(' ') },
        index,
      );
    await open('cue');
    expect([opening(), moves()]).toEqual([id, line]);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    // Until the game leaves it: 5.e3 is the Slav's alone.
    play(...uciLine('d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6').slice(5));
    expect(opening()).toBe(id);
    play(uci('d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3'));
    expect(opening()).toBe('slav');
    await open();
    expect(opening()).toBe('slav');
  });

  it("opens another guide's opportunity where the game is stepped back to a position it has, until the board goes on", async () => {
    const index = lessonIndex([
      ...Object.values(FIXTURE_LESSONS),
      BOTVINNIK,
    ]) as LessonIndex<LessonId>;
    // 5.e3 is the Slav's alone.
    const line = uciLine('d4', 'd5', 'c4', 'c6', 'Nf3', 'Nf6', 'Nc3', 'e6', 'e3');
    const id = BOTVINNIK.id as LessonId;
    const { params } = opportunityHref('cue', line, 8, 'black', id);
    await render(id, undefined, '0.0', params, index);
    expect([opening(), moves()]).toEqual([id, line]);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    act(() => latest().store[1]({ type: 'goto', ply: 5 }));
    expect(opening()).toBe(id);
    act(() => latest().store[1]({ type: 'goto', ply: 9 }));
    expect(opening()).toBe('slav');
  });

  it("closes another guide's opportunity where the game is back to pick an opening again", async () => {
    // The Evans Gambit has 3...Bc5 too, and 4.Bf1 Bf8 takes the bishops home.
    const line = uciLine('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'Bf1', 'Bf8');
    const { params } = opportunityHref('cue', line, 6, 'white', 'evans-gambit');
    await render('evans-gambit', undefined, '0.0', params, LESSON_INDEX);
    expect(opening()).toBe('evans-gambit');
    act(() => latest().store[1]({ type: 'goto', ply: 8 }));
    // The page names no opening again.
    expect(latest().path.named).toBeUndefined();
    expect(mockRouter.replace.mock.calls).toMatchObject([[{ pathname: '/' }, {}]]);
  });

  it("waits for a replace on its way before naming an opportunity's step", async () => {
    const line = uciLine(...MEETING_LINE);
    const name = opportunityName({ key: 'cue', from: 'saved', lesson: 'boden-kieseritzky' });
    const at = (lesson: LessonId, ply = line.length) =>
      opportunityHref(name, line, ply, 'white', lesson).params;
    await render('boden-kieseritzky', undefined, '0.0', at('boden-kieseritzky'), MEETING_INDEX);
    expect([opening(), mockRouter.replace.mock.calls.length]).toEqual(['italian', 1]);
    await act(() => latest().store[1]({ type: 'goto', ply: 2 }));
    expect(mockRouter.setParams).not.toHaveBeenCalled();
    await render('italian', undefined, '0.1', at('italian'), MEETING_INDEX);
    const { opportunity: _, ...shown } = at('italian', 2);
    expect(mockRouter.setParams.mock.calls).toStrictEqual([
      [{ ...clearedParams(START_PARAMS), ...shown }],
    ]);
  });

  it('resumes the game a history entry had on Back and Forward, or starts its address', async () => {
    await show();
    await play('e2e4', 'c7c6');
    await act(() => latest().store[1]({ type: 'goto', ply: 1 }));
    await push('caro-kann');
    await back();
    expect(moves()).toEqual([]);
    await push('caro-kann');
    expect(latest().store[0]).toEqual({
      moves: ['e2e4', 'c7c6'],
      playedBy: [undefined, undefined],
      ply: 1,
    });
    await push('slav');
    expect(moves()).toEqual(['d2d4', 'd7d5', 'c2c4']);
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('tells apart lessons of the two sides that share moves', async () => {
    await show('anti-london');
    await play('c7c5');
    await push('london');
    expect(moves()).toEqual(uciLine('d4'));
    await back('anti-london');
    expect(moves()).toEqual(uciLine('d4', 'd5', 'Bf4', 'c5'));
  });

  it('resumes the game left for another line of the same opening, on Back', async () => {
    await show('caro-kann');
    await play('c7c6', 'd2d4', 'd7d5', 'b1c3');
    await push('caro-kann', 'advance');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
    await back('caro-kann');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'Nc3'));
    await push('caro-kann', 'advance');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
    // A move past the line drops it from the address, in the same entry.
    await play('c8f5');
    await show('caro-kann');
    await back('caro-kann');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'Nc3'));
    // Picking the line again starts it afresh.
    await push('caro-kann', 'advance');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
  });

  it('returns to the start when a first move picks no lesson', async () => {
    await show();
    await push('caro-kann');
    await act(() => latest().store[1]({ type: 'goto', ply: 0 }));
    await play('g1f3');
    expect(mockRouter.replace).toHaveBeenCalledWith('/', AT_ONCE);
    // Arriving there keeps the game.
    await replace();
    expect(moves()).toEqual(['g1f3']);
  });

  it("keeps the start's game when a lesson after it starts the other side", async () => {
    await show();
    await play('g1f3');
    await push('caro-kann');
    await play('c7c6');
    await act(() => latest().playAs('white'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/', AT_ONCE);
    await replace();
    expect(moves()).toEqual([]);
    // Back to the entry before: its game, not the one the side's start replaced.
    await back();
    expect(moves()).toEqual(['g1f3']);
  });

  it('moves the address at the pick, while the page shows the start until the lesson loads', async () => {
    slow.lessons = true;
    await show();
    await play('e2e4');
    expect(mockRouter.push).toHaveBeenCalledWith('/lesson/caro-kann', AT_ONCE);
    expect(moves()).toEqual([]);
    expect(latest().pending).toBe(true);
    // The move that picked it, for its row to show the wait.
    expect(latest().pendingMove).toBe('e2e4');
    expect(JSON.stringify(root?.container.toJSON())).not.toContain('placeholder');
    // Back while it loads: the page is at the start again, with nothing pending.
    await push('caro-kann');
    await back();
    expect(moves()).toEqual([]);
    expect(latest().pending).toBe(false);
    expect(latest().pendingMove).toBeUndefined();
  });

  it('names no pick when Forward goes to a game one move longer down another line', async () => {
    await show();
    await play('e2e4', 'c7c6', 'c2c4');
    await push('caro-kann');
    await back();
    await play('d2d4', 'd7d5');
    slow.lessons = true;
    await push('caro-kann');
    expect(latest().pending).toBe(true);
    // The page still shows 1.d4 d5, whose rows list c4 too, but nobody played it there.
    expect(latest().pendingMove).toBeUndefined();
  });

  it("drops the learner's moves and steps while the page shows an older game", async () => {
    slow.lessons = true;
    await show();
    await play('e2e4');
    await push('caro-kann');
    expect(latest().pending).toBe(true);
    // The page shows the start, but the game is 1.e4's. Applied to it, this
    // step to the start and then 1.d4 d5 2.c4 would replace e4 and pick the Slav.
    act(() => latest().store[1]({ type: 'goto', ply: 0 }));
    await play('d2d4', 'd7d5', 'c2c4');
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(opening()).toBeUndefined();
    // Back to the start: the page shows the game again, and takes moves.
    await back();
    expect(latest().pending).toBe(false);
    slow.lessons = false;
    await play('d2d4', 'd7d5', 'c2c4');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/lesson/slav', AT_ONCE);
  });

  it("plays a lesson's address from its side, and keeps that side at the start", async () => {
    await show();
    expect(latest().side).toBe('black');
    await push('london');
    expect(latest().side).toBe('white');
    expect(moves()).toEqual(['d2d4']);
    // The address saves its side, so a reload at the start agrees.
    expect(latest().setting).toBe('white');
    // A first move that picks no White lesson returns to a White start.
    await act(() => latest().store[1]({ type: 'goto', ply: 0 }));
    await play('e2e4');
    expect(mockRouter.replace).toHaveBeenCalledWith('/', AT_ONCE);
    await replace();
    expect(latest().side).toBe('white');
  });

  it('starts again from the other side when the learner plays as it', async () => {
    await show();
    await play('d2d4', 'd7d5');
    await act(() => latest().playAs('white'));
    expect(latest().side).toBe('white');
    expect(latest().setting).toBe('white');
    expect(moves()).toEqual([]);
    // Choosing the side already played keeps the game.
    await play('d2d4');
    await act(() => latest().playAs('white'));
    expect(moves()).toEqual(['d2d4']);
    expect(mockRouter.push).toHaveBeenLastCalledWith('/lesson/london', AT_ONCE);
  });

  it("shows the other side's start at once, from shared moves inside a lesson", async () => {
    slow.lessons = true;
    await show('slav');
    await act(() => latest().store[1]({ type: 'goto', ply: 2 }));
    const before = renders.length;
    await act(() => latest().playAs('white'));
    // No commit keeps the Slav's board, as a deferred copy would.
    const shown = renders.slice(before);
    expect(shown.length).toBeGreaterThan(0);
    for (const { store, side, path } of shown) {
      expect([store[0].moves, side, openingAt(path, store[0].ply)]).toEqual([
        [],
        'white',
        undefined,
      ]);
    }
    expect(latest().pending).toBe(false);
  });

  it('keeps the shown side and the saved one together through Forward and Back after a swap', async () => {
    await show();
    await play('e2e4', 'c7c6');
    await show('caro-kann');
    await act(() => latest().store[1]({ type: 'goto', ply: 0 }));
    await act(() => latest().playAs('white'));
    // In the same history entry, as a new move would, so no Forward returns to the lesson left.
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/', AT_ONCE);
    await replace();
    expect([latest().side, latest().setting]).toEqual(['white', 'white']);
    // Forward to the Caro-Kann plays it as Black, and Back keeps Black.
    await show('caro-kann');
    expect([latest().side, latest().setting]).toEqual(['black', 'black']);
    await show();
    expect([latest().side, latest().setting]).toEqual(['black', 'black']);
  });

  it('shows a move within a lesson at once', async () => {
    await show('caro-kann');
    const before = renders.length;
    await play('c7c6');
    // No commit shows the game before the move, as a deferred copy would.
    const shown = renders.slice(before).map(({ store }) => store[0].moves);
    expect(shown.length).toBeGreaterThan(0);
    for (const moves of shown) expect(moves).toEqual(['e2e4', 'c7c6']);
  });
});
