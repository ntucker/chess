import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, useReducer } from 'react';
import { createRoot, type Root } from 'test-renderer';

import { InFront } from '@/context/inFront';

import { type GameOpponent, gameReducer, initialGame, type Reply } from './game';
import type { Color } from './replay';
import { useGame } from './useGame';

// Labels read the evaluation engines through Data Client; these tests are
// about the opponent.
jest.mock('@/analysis/useMoveQualities', () => ({
  useMoveQualities: () => ({ qualities: [], refutations: [] }),
}));

/** An opponent whose every request waits until the test answers it. */
function scripted(id: string) {
  const asked: { line: readonly string[]; answer(reply: Reply): void; fail(): void }[] = [];
  const opponent: GameOpponent = {
    id,
    name: id,
    reply: (line) =>
      new Promise((resolve, reject) => {
        asked.push({ line, answer: resolve, fail: () => reject(new Error(`${id} is down`)) });
      }),
  };
  return { opponent, asked };
}

let root: Root | undefined;
/** What useGame answered on each render; the latest last. */
const renders: ReturnType<typeof useGame>[] = [];
const game = () => renders[renders.length - 1];

function Game(props: { opponent?: GameOpponent; side: Color }) {
  renders.push(
    useGame(useReducer(gameReducer, initialGame), props.opponent, { ...props, judge: 'stockfish' }),
  );
  return null;
}

/** Renders the game, its screen in front while `active`. */
const render = ({ active, ...props }: Parameters<typeof Game>[0] & { active: boolean }) =>
  act(async () => {
    root ??= createRoot();
    root.render(
      <InFront value={active}>
        <Game {...props} />
      </InFront>,
    );
  });

/** Lets the opponent's least thinking time pass and its answers arrive. */
const think = () => act(async () => jest.advanceTimersByTimeAsync(500));

beforeEach(() => {
  jest.useFakeTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  renders.length = 0;
  jest.useRealTimers();
});

describe('useGame', () => {
  it("asks for White's first move only once the screen is in front", async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'black', active: false });
    expect(game().thinking).toBe(true);
    expect(maia.asked).toHaveLength(0);

    await render({ opponent: maia.opponent, side: 'black', active: true });
    expect(maia.asked.map(({ line }) => line)).toEqual([[]]);
    maia.asked[0].answer('e2e4');
    await think();
    expect(game().moves).toEqual(['e2e4']);
    expect(game().thinking).toBe(false);
  });

  it('is replying only while the board shows the position the reply will follow', async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().play('e2e4'));
    expect(game()).toMatchObject({ thinking: true, replying: true });
    await act(async () => game().goto(0));
    expect(game()).toMatchObject({ thinking: true, replying: false });
  });

  it("says whether the opponent's last move shown was a guess, or the engine's for want of one", async () => {
    const ned = scripted('Ned');
    await render({ opponent: ned.opponent, side: 'white', active: true });
    await act(async () => game().play('e2e4'));
    expect(game().lastInPlaceOf?.guessed).toBeUndefined();
    ned.asked[0].answer({ uci: 'e7e5', guessed: 'ned' });
    await think();
    expect(game()).toMatchObject({ lastInPlaceOf: { guessed: 'ned' }, lastMover: 'Ned' });
    await act(async () => game().play('g1f3'));
    expect(game().lastInPlaceOf?.guessed).toBe('ned');
    ned.asked[1].answer({ uci: 'b8c6', unguessed: 'ned' });
    await think();
    expect(game().lastInPlaceOf?.guessed).toBeUndefined();
    expect(game().lastInPlaceOf?.unguessed).toBe('ned');
    await act(async () => game().goto(2));
    expect(game().lastInPlaceOf?.guessed).toBe('ned');
    await act(async () => game().goto(1));
    expect(game().lastInPlaceOf?.guessed).toBeUndefined();
    // The same move, played by hand.
    await render({ side: 'white', active: true });
    await act(async () => game().play('e7e5'));
    expect(game().lastInPlaceOf?.guessed).toBeUndefined();
  });

  it('asks nobody when there is no opponent, and lets the player move both sides', async () => {
    await render({ side: 'black', active: true });
    expect(game().thinking).toBe(false);
    expect(game().canMove).toBe(true);
  });

  it('drops a failure that arrives once nobody plays the opponent, and asks again on its return', async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    await render({ side: 'white', active: true });
    maia.asked[0].fail();
    await think();
    expect(game().error).toBe(undefined);
    await render({ opponent: maia.opponent, side: 'white', active: true });
    expect(maia.asked).toHaveLength(2);
  });

  it('has the side to move until the game ends, and none once mated', async () => {
    await render({ side: 'white', active: true });
    expect(game().toMove).toBe('white');
    await act(async () => game().play('f2f3'));
    expect(game().toMove).toBe('black');
    for (const uci of ['e7e5', 'g2g4', 'd8h4']) await act(async () => game().play(uci));
    expect(game().latest.result?.reason).toBe('checkmate');
    expect(game().toMove).toBeUndefined();
  });

  it("is started once the player's side has moved, not the other side", async () => {
    await render({ side: 'black', active: true });
    await act(async () => game().play('e2e4'));
    expect(game().started).toBe(false);
    await act(async () => game().play('c7c6'));
    expect(game().started).toBe(true);
    // Stepped back before Black's move, the line still holds it.
    await act(async () => game().goto(1));
    expect(game().started).toBe(true);
  });

  it("asks a newly chosen opponent at once, and drops the old one's answer", async () => {
    const maia = scripted('1500');
    const stockfish = scripted('stockfish');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    await render({ opponent: stockfish.opponent, side: 'white', active: true });
    expect(stockfish.asked.map(({ line }) => line)).toEqual([['e2e4']]);

    maia.asked[0].answer('e7e5');
    await think();
    expect(game().moves).toEqual(['e2e4']);
    stockfish.asked[0].answer('c7c5');
    await think();
    expect(game().moves).toEqual(['e2e4', 'c7c5']);
  });

  it('drops an answer that arrives behind another screen, and asks again in front', async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    await render({ opponent: maia.opponent, side: 'white', active: false });
    maia.asked[0].answer('e7e5');
    await think();
    expect(game().moves).toEqual(['e2e4']);
    await render({ opponent: maia.opponent, side: 'white', active: true });
    maia.asked[1].answer('c7c5');
    await think();
    expect(game().moves).toEqual(['e2e4', 'c7c5']);
  });

  it('drops an answer that arrives once nobody plays the opponent', async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    await render({ side: 'white', active: true });
    maia.asked[0].answer('e7e5');
    await think();
    expect(game().moves).toEqual(['e2e4']);
    expect(game().canMove).toBe(true);
  });

  it("asks a newly chosen opponent after the old one failed, and leaves the old one's failure", async () => {
    const maia = scripted('1500');
    const stockfish = scripted('stockfish');
    await render({ opponent: stockfish.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    stockfish.asked[0].fail();
    await think();
    expect(game().error?.message).toBe('stockfish is down');
    expect(game().thinking).toBe(false);

    await render({ opponent: maia.opponent, side: 'white', active: true });
    expect(game().error).toBe(undefined);
    expect(game().thinking).toBe(true);
    expect(maia.asked).toHaveLength(1);
  });

  it('waits behind another screen when the opponent changes there', async () => {
    const maia = scripted('1500');
    const stockfish = scripted('stockfish');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    await render({ opponent: stockfish.opponent, side: 'white', active: false });
    expect(stockfish.asked).toHaveLength(0);
    await render({ opponent: stockfish.opponent, side: 'white', active: true });
    expect(stockfish.asked).toHaveLength(1);
  });

  it('asks again on retry', async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'white', active: true });
    await act(async () => game().move('e2', 'e4'));
    maia.asked[0].fail();
    await think();
    await act(async () => game().retry());
    expect(game().error).toBe(undefined);
    expect(maia.asked.map(({ line }) => line)).toEqual([['e2e4'], ['e2e4']]);
    maia.asked[1].answer('e7e5');
    await think();
    expect(game().moves).toEqual(['e2e4', 'e7e5']);
  });

  it('credits the latest move to the opponent that played it, after another is picked', async () => {
    const patricia = scripted('Patricia');
    await render({ opponent: patricia.opponent, side: 'white', active: true });
    await act(async () => game().play('e2e4'));
    expect(game().lastMover).toBe('White');
    patricia.asked[0].answer('e7e5');
    await think();
    await render({ opponent: scripted('Maia').opponent, side: 'white', active: true });
    expect(game().lastMover).toBe('Patricia');
  });

  it('credits a move no opponent played to its side', async () => {
    await render({ side: 'white', active: true });
    await act(async () => game().play('e2e4'));
    await act(async () => game().play('e7e5'));
    expect(game().lastMover).toBe('Black');
  });

  it('drops the answer to a game since replaced, even from the same position', async () => {
    const maia = scripted('1500');
    await render({ opponent: maia.opponent, side: 'black', active: true });
    await act(async () => game().newGame());
    expect(maia.asked).toHaveLength(2);
    maia.asked[0].answer('d2d4');
    await think();
    expect(game().moves).toEqual([]);
    maia.asked[1].answer('e2e4');
    await think();
    expect(game().moves).toEqual(['e2e4']);
  });
});
