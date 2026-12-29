import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Controller, NetworkManager } from '@data-client/react';
import { initialState, prepareStore } from '@data-client/react/redux';

import { lineKeys } from '@/lesson/select';
import { Superseded } from '@/lichess/explorer';
import { json, scriptedFetch } from '@/resources/testing';

import {
  AccountsSync,
  getAccounts,
  forgetChesscomName,
  rememberChesscomName,
  saveChesscomName,
  signInLichess,
  signOutLichess,
} from './accounts';
import { countsKey, getBoardCounts, getExplorerCounts } from './explorer';
import { LichessTokens } from './lichessTokens';

// The explorer's pace (src/lichess/explorer.test.ts tests it) would hold each request up to
// 2.5 s after the previous test's, so here it lets every request out at once.
jest.mock('@/lichess/explorer', () => {
  const actual = jest.requireActual<typeof import('@/lichess/explorer')>('@/lichess/explorer');
  return { ...actual, pacedExplorer: () => actual.pacedExplorer({ sleep: async () => {} }) };
});

/** 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6, after which White may castle. */
const CASTLES = lineKeys(['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6']).at(-1)!;
const AT_CASTLES = countsKey(1400, CASTLES);
const GRANT = {
  code: 'code',
  codeVerifier: 'verifier',
  redirectUri: 'io.github.ntucker.openingnight://lichess',
};
const saved = () => JSON.parse(localStorage.getItem('accounts') ?? 'null');
/** The device as the learner left it, signed in to lichess with `token`. */
const signedIn = (token = 'lip_token') =>
  localStorage.setItem(
    'accounts',
    JSON.stringify({ version: 1, lichess: { username: 'learner', token } }),
  );

const server = scriptedFetch();

const syncs: AccountsSync[] = [];
function newStore() {
  const sync = new AccountsSync();
  syncs.push(sync);
  const { controller } = prepareStore(
    initialState,
    () => [sync, new LichessTokens(), new NetworkManager()],
    Controller,
  );
  sync.init();
  // The store takes in an answer a moment after the fetch resolves.
  const shown = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return controller.getResponse(getAccounts, controller.getState()).data;
  };
  return { controller, shown };
}

/** A store on a device signed in to lichess, whose next request lichess refuses. */
async function refusedStore() {
  signedIn();
  server.answers = [async () => ({ ok: false, status: 401 }) as Response, json({})];
  const store = newStore();
  await store.controller.fetch(getAccounts);
  return store;
}

beforeEach(server.install);
afterEach(() => syncs.splice(0).forEach((sync) => sync.cleanup()));

describe('lichess account on the device', () => {
  it('trades the sign-in code for a token, names the account with it, and keeps both', async () => {
    server.answers = [json({ access_token: 'lip_token' }), json({ username: 'learner' })];
    const { controller, shown } = newStore();
    await controller.fetch(getAccounts);
    await controller.fetch(signInLichess, GRANT);

    const [trade, account] = server.calls;
    expect(trade.url).toBe('https://lichess.org/api/token');
    // Expo's fetch on the phone adds no Content-Type for a URLSearchParams body.
    expect(trade.init!.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(Object.fromEntries(trade.init!.body as URLSearchParams)).toEqual({
      grant_type: 'authorization_code',
      code: 'code',
      code_verifier: 'verifier',
      redirect_uri: 'io.github.ntucker.openingnight://lichess',
      client_id: 'opening-night',
    });
    expect(account.init!.headers).toEqual({ Authorization: 'Bearer lip_token' });
    const lichess = { username: 'learner', token: 'lip_token' };
    expect((await shown())?.lichess).toEqual(lichess);
    expect(saved()).toEqual({ version: 1, lichess });
  });

  it('forgets the account on signing out, revoking its token, offline too', async () => {
    signedIn();
    server.answers = [async () => Promise.reject(new Error('offline'))];
    const { controller, shown } = newStore();
    expect((await controller.fetch(getAccounts)).lichess?.username).toBe('learner');
    await controller.fetch(signOutLichess);

    expect(server.calls[0]).toMatchObject({
      url: 'https://lichess.org/api/token',
      init: { method: 'DELETE', headers: { Authorization: 'Bearer lip_token' } },
    });
    expect((await shown())?.lichess).toBeUndefined();
    expect(saved()).toEqual({ version: 1 });
  });

  it('keeps nothing when lichess refuses the code, or answers without a token', async () => {
    server.answers = [async () => ({ ok: false, status: 400 }) as Response, json({})];
    const { controller } = newStore();
    await expect(controller.fetch(signInLichess, GRANT)).rejects.toThrow('HTTP 400');
    await expect(controller.fetch(signInLichess, GRANT)).rejects.toThrow('without a token');
    expect(server.calls).toHaveLength(2);
    expect(saved()).toBeNull();
  });

  it("asks the explorer with the account's token, and not at all without one", async () => {
    const { controller } = newStore();
    await expect(controller.fetch(getExplorerCounts, AT_CASTLES)).rejects.toThrow(
      'Sign in with lichess',
    );
    expect(server.calls).toEqual([]);

    signedIn();
    server.answers = [
      json({
        white: 6,
        draws: 2,
        black: 2,
        moves: [{ uci: 'e1h1', white: 6, draws: 2, black: 2 }],
      }),
    ];
    expect(await controller.fetch(getExplorerCounts, AT_CASTLES)).toMatchObject({
      band: 1400,
      position: CASTLES,
      counts: { e1g1: 10 },
      total: 10,
    });
    expect(server.calls[0].init!.headers).toEqual({ Authorization: 'Bearer lip_token' });
  });

  it('signs out when the explorer refuses the token, so the finder goes back to Maia', async () => {
    const { controller, shown } = await refusedStore();
    await expect(controller.fetch(getExplorerCounts, AT_CASTLES)).rejects.toThrow('401');
    expect((await shown())?.lichess).toBeUndefined();
    expect(server.calls.at(-1)?.init?.method).toBe('DELETE');

    // Signing in again forgets the refusal, so the finder asks with the new token.
    const failed = () => controller.getError(getExplorerCounts, AT_CASTLES, controller.getState());
    expect(failed()).toBeDefined();
    server.answers = [json({ access_token: 'lip_new' }), json({ username: 'learner' })];
    await controller.fetch(signInLichess, GRANT);
    await shown();
    expect(failed()).toBeUndefined();
  });

  it("signs out when the explorer refuses the lesson list's question too", async () => {
    const { controller, shown } = await refusedStore();
    await expect(controller.fetch(getBoardCounts, AT_CASTLES)).rejects.toThrow('401');
    expect((await shown())?.lichess).toBeUndefined();
  });

  it("drops the board's waiting question once the board moves on, but not the finder's", async () => {
    signedIn();
    const counted = json({ white: 1, draws: 0, black: 0, moves: [] });
    server.answers = [counted, counted];
    const { controller } = newStore();
    const [left, finders, newest] = lineKeys(['e2e4', 'e7e5', 'g1f3']).map((position) =>
      countsKey(1400, position),
    );
    const waiting = controller.fetch(getBoardCounts, left);
    const kept = controller.fetch(getExplorerCounts, finders);
    const asked = controller.fetch(getBoardCounts, newest);
    await expect(waiting).rejects.toBeInstanceOf(Superseded);
    expect(await kept).toMatchObject(finders);
    expect(await asked).toMatchObject(newest);

    // The drop is forgotten once, not again when an account is read.
    const invalidate = jest.spyOn(controller, 'invalidate');
    await controller.fetch(getAccounts);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('asks again with the new token when one from before signing in again is refused', async () => {
    signedIn('lip_old');
    server.answers = [
      async () => {
        // The learner signs in again while the request is out.
        signedIn('lip_new');
        return { ok: false, status: 401 } as Response;
      },
      json({ white: 1, draws: 0, black: 0, moves: [] }),
    ];
    const { controller } = newStore();

    expect((await controller.fetch(getExplorerCounts, AT_CASTLES)).total).toBe(1);
    expect(server.calls.map((call) => call.init?.headers)).toEqual([
      { Authorization: 'Bearer lip_old' },
      { Authorization: 'Bearer lip_new' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(saved().lichess.token).toBe('lip_new');
  });
});

describe('chess.com name on the device', () => {
  it('keeps the name beside the lichess account, and forgets it when blank', async () => {
    const lichess = { username: 'learner', token: 'lip_token' };
    localStorage.setItem('accounts', JSON.stringify({ version: 1, lichess }));
    const { controller, shown } = newStore();
    await controller.fetch(getAccounts);
    await controller.fetch(saveChesscomName, ' Erik ');
    expect(await shown()).toEqual({ lichess, chesscom: { username: 'Erik' } });
    expect(saved()).toEqual({ version: 1, lichess, chesscom: { username: 'Erik' } });
    // Signing out of lichess leaves the chess.com name.
    server.answers = [json({})];
    await controller.fetch(signOutLichess);
    expect(saved()).toEqual({ version: 1, chesscom: { username: 'Erik' } });
    await controller.fetch(saveChesscomName, '');
    expect(await shown()).toEqual({ lichess: undefined, chesscom: undefined });
    expect(saved()).toEqual({ version: 1 });
  });

  it('remembers only the first name, so a found game never writes over a kept one', async () => {
    const { controller, shown } = newStore();
    await controller.fetch(getAccounts);
    await controller.fetch(rememberChesscomName, 'ana');
    await controller.fetch(rememberChesscomName, 'erik');
    expect(await shown()).toEqual({ lichess: undefined, chesscom: { username: 'ana' } });
    expect(saved()).toEqual({ version: 1, chesscom: { username: 'ana' } });
  });

  it('forgets the name shown, but not another that another tab has saved since', async () => {
    const { controller, shown } = newStore();
    await controller.fetch(getAccounts);
    await controller.fetch(saveChesscomName, 'Erik');
    localStorage.setItem('accounts', JSON.stringify({ version: 1, chesscom: { username: 'ana' } }));
    await controller.fetch(forgetChesscomName, 'Erik');
    expect(await shown()).toEqual({ lichess: undefined, chesscom: { username: 'ana' } });
    await controller.fetch(forgetChesscomName, 'Ana');
    expect(saved()).toEqual({ version: 1 });
  });
});
