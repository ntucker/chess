import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, useReducer } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { haptic } from '@/components/haptics';
import { gameReducer, startGame } from '@/game/game';
import { readPositionKey, sanToUci } from '@/game/replay';
import { type PersonGames, type PlayedPerson, playedPerson } from '@/profile/person';
import { profileKey } from '@/profile/profile';
import { game, profileOf } from '@/profile/profile.fixture';
import { LessonIndexContext } from '@/resources/lesson';
import { DEFAULT_SETTINGS } from '@/settings/settings';

import { readShippedLesson, uciLine } from './lesson.fixture';
import { FIXTURE_INDEX } from './openings.fixture';
import { lineKeys } from './select';
import { initialScreen, screenReducer } from './screen';
import { useLesson } from './useLesson';

// What useLesson reads besides the lesson and the game is stood in for
// (useLesson.fixture.ts), but for the engine past the guide, which never answers.
type StandIns = typeof import('@/lesson/useLesson.fixture');
function mockStandIns() {
  return jest.requireActual<StandIns>('@/lesson/useLesson.fixture');
}
const mockSettings = { ...DEFAULT_SETTINGS, auto: true };
jest.mock('@/analysis/useMoveQualities', () => mockStandIns().moveQualities);
jest.mock('@/resources/analysis', () => mockStandIns().analysis);
jest.mock('@/resources/opponent', () => ({
  ...mockStandIns().opponent,
  gameOpponent: () => ({
    id: 'engine',
    reply: () => Promise.reject(new Error('No engine in tests')),
  }),
}));
// The person who plays the opponent, once a test chooses one.
let mockProfile: PlayedPerson | undefined;
jest.mock('@/resources/profiles', () => ({ usePlayedPerson: () => mockProfile }));
// What the person would likely play past their games, by the line, where a test says.
const mockGuesses = new Map<string, string>();
/** Whose games the opponent's guesses learned from last, and the list's where it wanted some. */
let mockLearnedFrom: PersonGames | undefined;
let mockListedFrom: PersonGames | undefined;
jest.mock('@/resources/habits', () => ({
  habitGuesses: (_ctrl: unknown, person: PersonGames) => {
    mockLearnedFrom = person;
    return async (line: readonly string[]) => {
      const uci = mockGuesses.get(line.join(' '));
      return uci ? [{ uci }] : [];
    };
  },
  useGuesses: (person: PersonGames | undefined, line: readonly string[], wanted: boolean) => {
    mockGuessed.push(wanted);
    if (wanted) mockListedFrom = person;
    const uci = mockGuesses.get(line.join(' '));
    return wanted && uci
      ? { rating: 1500, guesses: [{ uci, share: 1, level: 0.5, played: 0, expected: 0 }] }
      : undefined;
  },
}));
/** Whether the list wanted guesses on each render; the latest last. */
const mockGuessed: boolean[] = [];
jest.mock('@/engine/demand', () => mockStandIns().demand);
/** Whether the level's shares were wanted on each render; the latest last. */
const mockWanted: boolean[] = [];
jest.mock('@/lichess/useLevelShares', () => ({
  useLevelShares: (_line: unknown, _opponent: unknown, wanted: boolean) =>
    void mockWanted.push(wanted),
}));
jest.mock('@/components/haptics', () => ({ haptic: jest.fn() }));
jest.mock('@data-client/react', () => mockStandIns().dataClient(() => ({ fetch: async () => {} })));
jest.mock('@/settings/SettingsProvider', () => mockStandIns().settingsProvider(() => mockSettings));

// Black's Berlin: White's 5.Nxe5? is marked, punished by 5...c6 6.Bc4 Qa5+;
// 6.Bc4? is marked too, punished by 6...Qa5+ 7.Nc3 Qxe5.
const BERLIN = readShippedLesson('berlin');
const CUE_SANS = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'Nf6', 'd3', 'Ne7', 'Nxe5'];
const CUE = uciLine(...CUE_SANS);
const CUE_KEY = lineKeys(CUE).at(-1)!;
const at = (san: string) => sanToUci(readPositionKey(CUE_KEY)!, san)!;

let root: Root | undefined;
const renders: ReturnType<typeof useLesson>[] = [];
const lesson = () => renders[renders.length - 1];

function Lesson({ line = CUE }: { readonly line?: readonly string[] }) {
  renders.push(
    useLesson(
      BERLIN,
      useReducer(gameReducer, line, startGame),
      useReducer(screenReducer, initialScreen),
      { pending: false },
    ),
  );
  return null;
}

/** The opponent's least thinking time (`THINKING_MS` in useGame), and a little more. */
const replyTime = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  });

/** Opens the lesson at the cue, or at `line`. */
async function atCue(line?: readonly string[]) {
  await act(async () => {
    root = createRoot();
    root.render(
      <LessonIndexContext value={FIXTURE_INDEX}>
        <Lesson line={line} />
      </LessonIndexContext>,
    );
  });
}

/** The learner drops a piece for `san`, at the cue, as the board reports it. */
const play = (san: string) =>
  act(async () => {
    const uci = at(san);
    lesson().board.onMove?.(uci.slice(0, 2), uci.slice(2, 4));
  });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  renders.length = 0;
  jest.mocked(haptic).mockClear();
  mockProfile = undefined;
  mockGuesses.clear();
});

describe('useLesson at a cue', () => {
  it('shows its acts in Explore beside every hint', async () => {
    await atCue();
    expect(lesson().guidance.acts).toMatchObject({ replied: false, payoff: 'ahead' });
    expect(lesson().guidance.candidates.length).toBeGreaterThan(0);
    expect(lesson().canPlay).toBe(true);
  });

  it("plays the payoff: the opponent answers along the line after the line's reply", async () => {
    await atCue();
    await play('c6');
    await replyTime();
    expect(lesson().game.moves.slice(9)).toEqual([at('c6'), BERLIN_BC4]);
    // The line's next move is 6.Bc4, a cue of its own, so the acts turn to it, and 5.Nxe5's
    // trap, no longer the cue's own mistake, shows on its card.
    expect(lesson().guidance.acts).toMatchObject({ replied: false, payoff: 'ahead' });
    expect(lesson().guidance.trapIn).toBe('card');
  });

  it('plays the payoff before the moves of the person chosen, who then plays on', async () => {
    // Ned answers 5...c6 with 6.a3, not the line's 6.Bc4, and 5...a6 with 6.h3.
    mockProfile = playedPerson(
      profileOf(game('white', ...CUE_SANS, 'c6', 'a3'), game('white', ...CUE_SANS, 'a6', 'h3')),
    );
    await atCue();
    await play('c6');
    await replyTime();
    expect(lesson().game.moves.at(-1)).toBe(BERLIN_BC4);
    // Nor are they listed there: the guide's are what is played.
    await act(async () => lesson().game.goto(10));
    expect(lesson().view.theirs).toBeUndefined();
    expect(lesson().guidance.drawnCandidates.map(({ move }) => move.uci)).toContain(BERLIN_BC4);
    await act(async () => lesson().game.goto(9));
    await play('a6');
    await replyTime();
    expect(lesson().game.moves.at(-1)).toBe('h2h3');
  });

  it('has the person chosen play the likeliest guess past their games, learned from all of them', async () => {
    const rapid = { ...game('white', ...CUE_SANS, 'c6', 'a3'), speed: 'rapid' as const };
    const ned = profileOf(rapid, game('white', ...CUE_SANS, 'a6', 'a3'));
    mockProfile = playedPerson(ned, 'rapid');
    mockGuesses.set([...CUE, at('a6')].join(' '), 'h2h3');
    await atCue();
    await play('a6');
    await replyTime();
    expect(lesson().game.moves.at(-1)).toBe('h2h3');
    expect(lesson().game.guessedBy).toBe(profileKey(ned));
    expect(mockLearnedFrom).toBe(ned);
  });

  it('compares the person chosen with their level, also where the moves pick the opening', async () => {
    mockProfile = playedPerson(profileOf(game('white', 'c4', 'e5')));
    await atCue([]);
    expect(lesson().picking).toBe(true);
    expect(lesson().view.theirs).toMatchObject({ games: 1 });
    expect(mockWanted.at(-1)).toBe(true);
    expect(mockGuessed.at(-1)).toBe(false);
    // On the learner's turn nothing of the person's is listed.
    await act(async () => lesson().game.play('g1h3'));
    expect(mockWanted.at(-1)).toBe(false);
    expect(mockGuessed.at(-1)).toBe(false);
  });

  it("lists a person's likely moves where they have no game, not their level's", async () => {
    // One at another format, which doesn't count but tells of their habits.
    const ned = profileOf(game('white', 'e4', 'e5', 'Nc3'));
    mockProfile = playedPerson(ned, 'rapid');
    const line = uciLine('e4', 'e5');
    mockGuesses.set(line.join(' '), 'g1f3');
    await atCue(line);
    expect(mockGuessed.at(-1)).toBe(true);
    expect(mockListedFrom).toBe(ned);
    expect(mockWanted.at(-1)).toBe(false);
    expect(lesson().view.candidates[0]).toMatchObject({ move: { uci: 'g1f3' }, guessed: true });
  });

  it('holds nothing at a move off the line: the opponent answers, and the acts end', async () => {
    await atCue();
    await play('a6');
    await replyTime();
    expect(lesson().guidance.acts).toBeUndefined();
    // Past the guide the engine answers, which fails here: it was asked.
    expect(lesson().game.error).toBeDefined();
  });

  it("names nothing in Practice before the learner's move, and shows a miss after it", async () => {
    await atCue();
    await act(async () => lesson().chooseMode('practice'));
    expect(lesson().guidance.acts).toBeUndefined();
    expect(lesson().guidance.opportunity).toBeUndefined();
    await play('a6');
    expect(lesson().guidance.opportunity).toMatchObject({ found: false, tried: at('a6') });
  });

  it('ticks when the opponent plays the mistake', async () => {
    // A move before the cue, the opponent's most played is the mistake, 5.Nxe5.
    await atCue(CUE.slice(0, -1));
    await replyTime();
    expect(lesson().game.moves).toEqual(CUE);
    expect(haptic).toHaveBeenCalledTimes(1);
    expect(haptic).toHaveBeenCalledWith('moveLanded');
  });

  it('stays still opening at the cue, and stepping back onto it', async () => {
    await atCue();
    expect(haptic).not.toHaveBeenCalled();
    await play('c6');
    jest.mocked(haptic).mockClear();
    await act(async () => lesson().game.goto(9));
    expect(haptic).not.toHaveBeenCalled();
  });
});

/** White's 6.Bc4 after 5...c6: the line's move, which the band's most played may not be. */
const BERLIN_BC4 = uciLine(
  'e4',
  'e5',
  'Nf3',
  'Nc6',
  'Bb5',
  'Nf6',
  'd3',
  'Ne7',
  'Nxe5',
  'c6',
  'Bc4',
).at(-1)!;
