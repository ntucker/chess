import { afterEach, beforeAll, describe, expect, it, jest } from '@jest/globals';
import { router, Slot, useIsFocused } from 'expo-router';
import { act, use, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { goBack, runNavigationInTransitions, useSettledPush } from '@/components/navigation';
import { RootStack, shown } from '@/components/testing';
import { uciLine } from '@/lesson/lesson.fixture';
import { lessonHref, variationHref } from '@/lesson/openings';
import { FIXTURE_INDEX } from '@/lesson/openings.fixture';
import { LessonIndexContext, type LessonId } from '@/resources/lesson';
import { opportunityHref, playOnHref } from '@/review/address';
import { SettingsProvider } from '@/settings/SettingsProvider';

import {
  useBackFromOpportunity,
  useCloseOpportunity,
  useOpeningsAddress,
} from './useOpeningsAddress';
import { useOpeningsGame } from './useOpeningsGame';

// The real router, so its keys and params are what the page gets in the app:
// a push or replace makes a new history entry, a change of variation keeps it.
import 'expo-router/build/testing-library/mocks';
import { ExpoRoot } from 'expo-router/build/ExpoRoot';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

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

/**
 * While set, an opportunity's page loads until it settles, as the lesson's
 * screen may: the navigation to it stays under way, the page left still up.
 */
let loading: Promise<void> | undefined;
function Loading({ opportunity }: { readonly opportunity?: string }) {
  if (opportunity && loading) use(loading);
  return null;
}

let latest: ReturnType<typeof useOpeningsGame> & {
  readonly id?: string;
  readonly back: ReturnType<typeof useBackFromOpportunity>;
  readonly close: () => void;
  readonly push: ReturnType<typeof useSettledPush>;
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
    back: useBackFromOpportunity(),
    close: useCloseOpportunity(),
    push: useSettledPush(),
  };
  const focused = useIsFocused();
  useLayoutEffect(() => {
    if (focused) latest = answer;
  });
  return (
    <>
      <Loading opportunity={at.opportunity} />
      <Slot />
    </>
  );
}

let root: Root | undefined;
async function open(url: string) {
  const context = getMockContext({
    _layout: RootStack,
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
  });
  // As the app's entry does, before the router first renders.
  runNavigationInTransitions();
  root = createRoot();
  await act(async () => root!.render(<ExpoRoot context={context} location={url} />));
}
const moves = () => latest.store[0].moves;
const run = (step: () => void) => act(async () => step());
const play = (...ucis: string[]) =>
  run(() => {
    for (const uci of ucis) latest.store[1]({ type: 'move', uci });
  });

beforeAll(() => {
  // Load the routes at once, as the test's context holds them, not lazily.
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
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
    await play('c7c6', 'd2d4');
    expect(latest.back).toBeUndefined();
    await run(() => router.push(opportunityHref('caro-kann', opened, 'cue')));
    expect([latest.id, moves(), shown.params.opportunity]).toEqual(['caro-kann', opened, 'cue']);
    // A move past its line keeps the opportunity, the address naming the game: Back still returns.
    await play('c8f5');
    expect([shown.params.moves, shown.params.opportunity]).toEqual([
      [...opened, 'c8f5'].join(' '),
      'cue',
    ]);
    await run(() => latest.back!.onPress());
    expect([moves(), latest.back]).toEqual([left, undefined]);
    // Closing it from the guide goes the same way.
    await run(() => router.push(opportunityHref('caro-kann', opened, 'cue')));
    await run(() => latest.close());
    expect(moves()).toEqual(left);
    await run(() => router.push(opportunityHref('caro-kann', opened, 'cue')));
    await run(() => router.back());
    expect(moves()).toEqual(left);
    expect(router.canGoBack()).toBe(false);
  });

  it('opens an opportunity once for two taps before its page shows: Back resumes the game left', async () => {
    const left = uciLine('e4', 'c6', 'd4');
    const opened = opportunityHref('caro-kann', uciLine('e4', 'c6', 'd4', 'd5', 'e5'), 'cue');
    await open(lessonHref('caro-kann'));
    await play('c7c6', 'd2d4');
    let loaded!: () => void;
    loading = new Promise((resolve) => (loaded = resolve));
    try {
      await run(() => latest.push(opened));
      await run(() => latest.push(opened));
      await run(loaded);
    } finally {
      loading = undefined;
    }
    expect(shown.params.opportunity).toBe('cue');
    await run(() => router.back());
    expect([moves(), shown.params.opportunity]).toEqual([left, undefined]);
  });

  it('keeps an opened opportunity when its game moves to another lesson, so its header back still returns', async () => {
    const left = uciLine('e4', 'c6', 'd4');
    await open(lessonHref('caro-kann'));
    await play('c7c6', 'd2d4');
    await run(() => router.push(opportunityHref('caro-kann', uciLine('e4', 'c6'), 'cue')));
    await run(() => latest.store[1]({ type: 'goto', ply: 0 }));
    await play('d2d4', 'd7d5', 'c2c4');
    expect([latest.id, shown.params.opportunity]).toEqual(['slav', 'cue']);
    await run(() => latest.back!.onPress());
    expect([latest.id, moves()]).toEqual(['caro-kann', left]);
  });

  it("names an opportunity's game in its address as it moves, so a reload shows that game", async () => {
    const played = {
      moves: uciLine('e4', 'c6', 'd4', 'd5', 'e5'),
      players: { white: 'Lance5500', black: 'TryingHard87' },
    };
    const opened = opportunityHref('caro-kann', played.moves, 'cue', 3, played);
    await open(lessonHref('caro-kann'));
    await run(() => router.push(opened));
    const reloaded = async () => {
      const params = Object.entries(shown.params).filter(
        (param): param is [string, string] => param[0] !== 'id' && typeof param[1] === 'string',
      );
      await open(`${shown.path}?${new URLSearchParams(params)}`);
      return latest.store[0];
    };
    // A step: the move shown, the game played elsewhere still its own.
    await run(() => latest.store[1]({ type: 'goto', ply: 4 }));
    expect(shown.params).toMatchObject(
      opportunityHref('caro-kann', played.moves, 'cue', 4, played).params,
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
      ...opportunityHref('caro-kann', row, 'cue').params,
    });
    expect([await reloaded(), latest.played]).toMatchObject([
      { moves: row, ply: row.length },
      undefined,
    ]);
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
