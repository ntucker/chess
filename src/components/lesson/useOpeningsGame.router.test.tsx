import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { router, Slot, useIsFocused } from 'expo-router';
import { use, useLayoutEffect } from 'react';

import { goBack, usePushUnlessNavigating } from '@/components/navigation';
import { closeRouter, gameSteps, openRouter, run, shown } from '@/components/testing';
import { keyAfter, uciLine } from '@/lesson/lesson.fixture';
import { lessonHref, variationHref } from '@/lesson/openings';
import { FIXTURE_INDEX } from '@/lesson/openings.fixture';
import type { SavedSetup } from '@/opportunity/saved';
import { LessonIndexContext, type LessonId } from '@/resources/lesson';
import { exploreHref, opportunityHref, opportunityName, playOnHref } from '@/review/address';
import { SettingsProvider } from '@/settings/SettingsProvider';

import {
  useBackFromOpportunity,
  useCloseOpportunity,
  useRenameOpportunity,
  useOpeningsAddress,
} from './useOpeningsAddress';
import { useOpeningsGame } from './useOpeningsGame';

// The real router, so its keys and params are what the page gets in the app:
// a push or replace makes a new history entry, a change of variation keeps it.
import 'expo-router/build/testing-library/mocks';

// The app's entry (index.ts) without Expo Router's, which would render the
// app: it notes the transition mode the router would first render with. Jest
// runs this once, when the entry test first requires index.ts.
let mockModeAtEntry: string | undefined;
jest.mock('expo-router/entry', () => {
  mockModeAtEntry = jest
    .requireActual<typeof import('expo-router/build/global-state/router')>(
      'expo-router/build/global-state/router',
    )
    .getDefaultTransitionMode();
  return {};
});

// What the device answers of the save an address names: none, unless a test saves.
let mockSave: Partial<SavedSetup> | null | undefined = null;
jest.mock('@/resources/savedSetups', () => ({ useSavedSetup: (at?: object) => at && mockSave }));

/**
 * While set, an opportunity's page loads until it settles, as the lesson's
 * screen may: the navigation to it stays under way, the page left still up.
 */
let loading: Promise<void> | undefined;

let latest: ReturnType<typeof useOpeningsGame> & {
  readonly id?: string;
  readonly opportunity?: string;
  readonly back: ReturnType<typeof useBackFromOpportunity>;
  readonly close: () => void;
  readonly rename: ReturnType<typeof useRenameOpportunity>;
  readonly push: ReturnType<typeof usePushUnlessNavigating>;
};
/** The openings layout, as `src/app/(openings)/_layout.tsx` reads its address; `latest` is the one in front. */
function Page() {
  const {
    params: { id, ...at },
    entry,
  } = useOpeningsAddress();
  const answer = {
    ...useOpeningsGame({ ...at, address: id as LessonId | undefined }, entry),
    id,
    opportunity: at.opportunity,
    back: useBackFromOpportunity(),
    close: useCloseOpportunity(),
    rename: useRenameOpportunity(),
    push: usePushUnlessNavigating(),
  };
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) latest = answer;
  });
  if (at.opportunity && loading) use(loading);
  return <Slot />;
}

const open = (url: string) =>
  openRouter(
    {
      '(openings)/_layout': () => (
        <LessonIndexContext value={FIXTURE_INDEX}>
          <SettingsProvider>
            <Page />
          </SettingsProvider>
        </LessonIndexContext>
      ),
      '(openings)/index': () => null,
      '(openings)/lesson/[id]': () => null,
      openings: () => null,
      review: () => null,
    },
    url,
  );
const { moves, play } = gameSteps(() => latest.store);
/** The game after a reload: the page opened afresh at the address it shows. */
const reloaded = async () => {
  const params = Object.entries(shown.params).filter(
    (param): param is [string, string] => param[0] !== 'id' && typeof param[1] === 'string',
  );
  await open(`${shown.path}?${new URLSearchParams(params)}`);
  return latest.store[0];
};

afterEach(() => {
  closeRouter();
  loading = undefined;
  mockSave = null;
});

describe('useOpeningsGame on the router', () => {
  it("runs navigation in transitions from the app's entry, before the router renders", () => {
    // Back to Expo Router's default, which other tests' `open()` changes, so
    // only the entry can set it.
    router.setTransitionMode('preload-only');
    jest.requireActual('../../../index');
    expect(mockModeAtEntry).toBe('always');
  });

  it('keeps the game as its own picks move the address, and resumes it on Back', async () => {
    await open('/');
    await play('e2e4', 'c7c6');
    expect(latest.id).toBe('caro-kann');
    expect(moves()).toEqual(uciLine('e4', 'c6'));
    await run(() => latest.store[1]({ type: 'goto', ply: 0 }));
    await play('d2d4', 'd7d5', 'c2c4');
    expect(latest.id).toBe('slav');
    expect(moves()).toEqual(uciLine('d4', 'd5', 'c4'));
    await run(() => router.back());
    expect(latest.id).toBeUndefined();
    expect(moves()).toEqual([]);
  });

  it('reads a repeated param as its first, opened or linked to', async () => {
    await open(`${lessonHref('caro-kann')}?moves=e2e4 c7c6&moves=d2d4`);
    expect(moves()).toEqual(uciLine('e4', 'c6'));
    await run(() => router.push('/?moves=g1f3&moves=d2d4&side=black&side=white'));
    expect([moves(), latest.side]).toEqual([uciLine('Nf3'), 'black']);
  });

  it('opens a line picked from the list on the board underneath, and resumes the game on Back', async () => {
    await open(lessonHref('caro-kann'));
    await play('c7c6', 'd2d4');
    await run(() => router.push('/openings'));
    await run(() => goBack(router, '/', variationHref('caro-kann', 'advance')));
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
    await run(() => router.back());
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4'));
    // Back left the list for good: the lesson the test opened is the first page.
    expect(router.canGoBack()).toBe(false);
  });

  it('opens an opportunity as an entry of its own: its header back, or Back, resumes the game left', async () => {
    const left = uciLine('e4', 'c6', 'd4');
    const opened = uciLine('e4', 'c6', 'd4', 'd5', 'e5');
    await open(lessonHref('caro-kann'));
    await play('c7c6');
    const ned = { name: 'Ned', guessed: 'lichess/ned' };
    await run(() => {
      const [{ moves: after }, dispatch] = latest.store;
      dispatch({ type: 'reply', uci: 'd2d4', opponent: 'ned', after, ...ned });
    });
    expect(latest.back).toBeUndefined();
    await run(() =>
      router.push(opportunityHref('cue', opened, opened.length, 'black', 'caro-kann')),
    );
    expect([latest.id, moves(), shown.params.opportunity]).toEqual(['caro-kann', opened, 'cue']);
    // A move past its line keeps the opportunity, the address naming the game: Back still returns.
    await play('c8f5');
    expect([shown.params.moves, shown.params.opportunity]).toEqual([
      [...opened, 'c8f5'].join(' '),
      'cue',
    ]);
    await run(() => latest.back!.onPress());
    expect([moves(), latest.back]).toEqual([left, undefined]);
    // With who played each move, so a guess is still marked as one.
    expect(latest.store[0].playedBy).toEqual([undefined, undefined, ned]);
    // Closing it from the guide goes the same way.
    await run(() =>
      router.push(opportunityHref('cue', opened, opened.length, 'black', 'caro-kann')),
    );
    await run(() => latest.close());
    expect(moves()).toEqual(left);
    await run(() =>
      router.push(opportunityHref('cue', opened, opened.length, 'black', 'caro-kann')),
    );
    await run(() => router.back());
    expect(moves()).toEqual(left);
    expect(router.canGoBack()).toBe(false);
  });

  it('opens an opportunity once for two taps before its page shows: Back resumes the game left', async () => {
    const left = uciLine('e4', 'c6', 'd4');
    const opened = opportunityHref(
      'cue',
      uciLine('e4', 'c6', 'd4', 'd5', 'e5'),
      5,
      'black',
      'caro-kann',
    );
    await open(lessonHref('caro-kann'));
    await play('c7c6', 'd2d4');
    let loaded!: () => void;
    loading = new Promise((resolve) => (loaded = resolve));
    await run(() => latest.push(opened));
    await run(() => latest.push(opened));
    await run(loaded);
    expect(shown.params.opportunity).toBe('cue');
    await run(() => router.back());
    expect([moves(), shown.params.opportunity]).toEqual([left, undefined]);
  });

  it('keeps an opened opportunity when its game moves to another lesson, so its header back still returns', async () => {
    const left = uciLine('e4', 'c6', 'd4');
    await open(lessonHref('caro-kann'));
    await play('c7c6', 'd2d4');
    await run(() =>
      router.push(opportunityHref('cue', uciLine('e4', 'c6'), 2, 'black', 'caro-kann')),
    );
    await run(() => latest.store[1]({ type: 'goto', ply: 0 }));
    await play('d2d4', 'd7d5', 'c2c4');
    expect([latest.id, shown.params.opportunity]).toEqual(['slav', 'cue']);
    await run(() => latest.back!.onPress());
    expect([latest.id, moves()]).toEqual(['caro-kann', left]);
  });

  it('keeps an opportunity opened before a lesson is picked as its game moves, into the lesson picked', async () => {
    await open('/');
    await run(() => latest.playAs('black'));
    await play('a2a3');
    await run(() => router.push(opportunityHref('cue', ['a2a3'], 1, 'black')));
    await play('e7e5');
    expect(shown.params).toMatchObject({ moves: 'a2a3 e7e5', side: 'black', opportunity: 'cue' });
    // Starting over leaves it open, on no moves.
    await run(() => latest.store[1]({ type: 'newGame', moves: [] }));
    expect([latest.id, moves(), latest.side, shown.params.opportunity]).toEqual([
      undefined,
      [],
      'black',
      'cue',
    ]);
    await play('e2e4', 'c7c6');
    expect([latest.id, shown.params.opportunity]).toEqual(['caro-kann', 'cue']);
    // One entry throughout: Back returns to the game it was opened from.
    await run(() => latest.back!.onPress());
    expect([latest.id, moves(), latest.back]).toEqual([undefined, ['a2a3'], undefined]);
  });

  it("drops an opportunity before a lesson is picked for the other side's game, and after a reload", async () => {
    await open('/');
    await run(() => latest.playAs('black'));
    await play('a2a3');
    await run(() => router.push(opportunityHref('cue', ['a2a3'], 1, 'black')));
    await run(() => latest.playAs('white'));
    expect([latest.side, moves(), shown.params.opportunity]).toEqual(['white', [], undefined]);
    await open('/?moves=a2a3&side=black&opportunity=cue');
    expect([moves(), latest.side, latest.opportunity]).toEqual([['a2a3'], 'black', undefined]);
    // So the opening picked adds its entry, and Back returns to the start.
    await run(() => latest.store[1]({ type: 'goto', ply: 0 }));
    await play('e2e4');
    expect([latest.id, shown.params.opportunity]).toEqual(['caro-kann', undefined]);
    await run(() => router.back());
    expect([latest.id, moves()]).toEqual([undefined, ['a2a3']]);
  });

  it('keeps a saved opportunity at the start with nothing under it, as starting over after a reload', async () => {
    const line = uciLine('d4', 'd5');
    const savedIn = (lesson: string) =>
      opportunityName({ key: keyAfter('d4', 'd5'), from: 'saved', lesson });
    const key = savedIn('slav');
    mockSave = {};
    await open(
      `${lessonHref('slav')}?moves=${uciLine('d4', 'd5', 'c4').join('+')}&opportunity=${encodeURIComponent(key)}`,
    );
    await run(() => latest.store[1]({ type: 'newGame', moves: line }));
    expect([latest.id, moves(), latest.opportunity]).toEqual([undefined, line, key]);
    // Renamed in place, the game stays.
    await run(() => latest.rename(savedIn('london')));
    expect([latest.id, moves(), latest.opportunity]).toEqual([undefined, line, savedIn('london')]);
    // A step shown before the new name arrives sends the game alone, and the name stays.
    await run(() => {
      latest.rename(key);
      latest.store[1]({ type: 'goto', ply: 1 });
    });
    expect([shown.params.ply, shown.params.opportunity]).toEqual(['1', key]);
  });

  it('drops a saved opportunity at the start with nothing under it once forgotten, but not while it loads', async () => {
    const line = uciLine('d4', 'd5');
    const key = opportunityName({ key: keyAfter('d4', 'd5'), from: 'saved', lesson: 'slav' });
    mockSave = undefined;
    await open(`/?moves=${line.join('+')}&side=black&opportunity=${encodeURIComponent(key)}`);
    expect(latest.opportunity).toBe(key);
    mockSave = {};
    await run(() => latest.store[1]({ type: 'goto', ply: 1 }));
    expect(latest.opportunity).toBe(key);
    mockSave = null;
    await run(() => latest.store[1]({ type: 'goto', ply: 2 }));
    expect([moves(), latest.opportunity]).toEqual([line, undefined]);
    // So the opening picked adds its entry, and Back returns to the start.
    await play('c2c4');
    expect([latest.id, shown.params.opportunity]).toEqual(['slav', undefined]);
    await run(() => router.back());
    expect([latest.id, moves()]).toEqual([undefined, line]);
  });

  it("names an opportunity's game in its address as it moves, so a reload shows that game", async () => {
    const played = {
      moves: uciLine('e4', 'c6', 'd4', 'd5', 'e5'),
      players: { white: 'Lance5500', black: 'TryingHard87' },
    };
    const opened = opportunityHref('cue', played.moves, 3, 'black', 'caro-kann', played);
    await open(lessonHref('caro-kann'));
    await run(() => router.push(opened));
    // A step: the move shown, the game played elsewhere still its own.
    await run(() => latest.store[1]({ type: 'goto', ply: 4 }));
    expect(shown.params).toMatchObject(
      opportunityHref('cue', played.moves, 4, 'black', 'caro-kann', played).params,
    );
    expect([latest.played?.players, await reloaded()]).toMatchObject([
      played.players,
      { moves: played.moves, ply: 4 },
    ]);
    // Another line, as a guide's row starts: its moves, played nowhere else.
    const row = uciLine('e4', 'c6', 'd4', 'd5', 'exd5', 'cxd5');
    await run(() => latest.store[1]({ type: 'newGame', moves: row }));
    expect(shown.params).toEqual({
      id: 'caro-kann',
      ...opportunityHref('cue', row, row.length, 'black', 'caro-kann').params,
    });
    expect([await reloaded(), latest.played]).toMatchObject([
      { moves: row, ply: row.length },
      undefined,
    ]);
  });

  it('keeps a game opened at the start in the lesson its moves pick, held, through a reload', async () => {
    const game = uciLine('e4', 'c6', 'd4', 'd5', 'e5');
    const { pathname, params } = exploreHref(game, game.slice(0, 3), 'black');
    await open(`${pathname}?${new URLSearchParams(params)}`);
    expect([latest.id, latest.played]).toEqual(['caro-kann', { moves: game }]);
    expect(await reloaded()).toMatchObject({ moves: game, ply: 3 });
    expect([latest.id, latest.played, latest.side]).toEqual([
      'caro-kann',
      { moves: game },
      'black',
    ]);
    // A move that leaves the game drops it from the address.
    await play('d7d6');
    expect([latest.played, shown.params.moves, shown.params.held]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('keeps a line opened in a lesson its moves leave at the start, held, through a reload and Back', async () => {
    const line = uciLine('h3');
    const { pathname, params } = exploreHref(uciLine('e4', 'c6'), line, 'black', 'caro-kann');
    await open('/review');
    await run(() => router.push({ pathname, params }));
    const held = [undefined, { moves: line }, 'black'];
    expect([latest.id, latest.played, latest.side]).toEqual(held);
    await run(() => router.back());
    expect(shown.path).toBe('/review');
    await run(() => router.push({ pathname, params }));
    expect(await reloaded()).toMatchObject({ moves: line, ply: 1 });
    expect([latest.id, latest.played, latest.side]).toEqual(held);
  });

  it('closes an opportunity opened with nothing under it, as after a reload, in place, offering no header back', async () => {
    await open(`${lessonHref('caro-kann')}?moves=${uciLine('e4', 'c6').join('+')}&opportunity=cue`);
    expect([moves(), latest.back]).toEqual([uciLine('e4', 'c6'), undefined]);
    await run(() => latest.close());
    expect([moves(), shown.params.opportunity]).toEqual([uciLine('e4', 'c6'), undefined]);
    // It stays closed as the game moves on.
    await play('d2d4');
    expect([moves(), shown.params.opportunity]).toEqual([uciLine('e4', 'c6', 'd4'), undefined]);
  });

  it('starts the other side at `/`, not the lesson the page opened at', async () => {
    await open(lessonHref('caro-kann'));
    await run(() => latest.playAs('white'));
    expect([latest.id, moves(), latest.side]).toEqual([undefined, [], 'white']);
  });

  it('starts links to the page already open, and keeps the game dropping a variation', async () => {
    await open(lessonHref('caro-kann'));
    await play('c7c6');
    await run(() => router.navigate(variationHref('caro-kann', 'advance')));
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5'));
    await run(() => router.navigate(lessonHref('caro-kann')));
    expect(moves()).toEqual(uciLine('e4'));
    await run(() => router.navigate(variationHref('caro-kann', 'advance')));
    await play('c8f5');
    expect(moves()).toEqual(uciLine('e4', 'c6', 'd4', 'd5', 'e5', 'Bf5'));
    await run(() => router.navigate(lessonHref('london')));
    expect([moves(), latest.side]).toEqual([uciLine('d4'), 'white']);
    await run(() => router.navigate(variationHref('slav', 'semi-slav')));
    expect(latest.id).toBe('slav');
    expect(latest.side).toBe('black');
  });

  it('plays on from the review over it: Back returns to the review, then to the game reviewed', async () => {
    const corrected = uciLine('e4', 'c6', 'd4', 'd5');
    await open(lessonHref('caro-kann'));
    await play('c7c6', 'd2d4', 'e7e5');
    await run(() => router.push('/review'));
    await run(() => router.push(playOnHref(corrected, 'black', 'caro-kann')));
    expect([shown.path, latest.id, moves()]).toEqual(['/lesson/caro-kann', 'caro-kann', corrected]);
    expect(shown.params.moves).toBe(corrected.join(' '));
    // A move past the line drops it from the address.
    await play('g1f3');
    expect([moves(), shown.params.moves]).toEqual([[...corrected, 'g1f3'], undefined]);
    await run(() => router.back());
    expect(shown.path).toBe('/review');
    await run(() => router.back());
    expect([shown.path, moves()]).toEqual(['/lesson/caro-kann', uciLine('e4', 'c6', 'd4', 'e5')]);
    expect(router.canGoBack()).toBe(false);
  });

  it('plays on from a review opened on its own, over it', async () => {
    await open('/review');
    const corrected = uciLine('e4', 'c6', 'd4', 'd5');
    await run(() => router.push(playOnHref(corrected, 'black', 'caro-kann')));
    expect([latest.id, moves(), latest.side]).toEqual(['caro-kann', corrected, 'black']);
    await run(() => router.back());
    expect(shown.path).toBe('/review');
  });
});
