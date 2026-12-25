import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { json, newController, scriptedFetch } from '@/resources/testing';

import { finishSignIn } from './finishSignIn';
import { savePendingSignIn, takePendingSignIn } from './oauth';

const PENDING = {
  state: 'abc',
  codeVerifier: 'verifier',
  redirectUri: 'https://ntucker.github.io/chess/lichess',
};
const saved = () => JSON.parse(localStorage.getItem('accounts') ?? 'null');

const server = scriptedFetch();
const reportErrors = () => jest.spyOn(console, 'error').mockImplementation(() => {});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});
beforeEach(server.install);

describe('a web sign-in waiting for lichess', () => {
  it('is taken once, by the answer that repeats its state', () => {
    savePendingSignIn(PENDING);
    expect(takePendingSignIn('other')).toBeUndefined();
    expect(takePendingSignIn('abc')).toEqual(PENDING);
    expect(takePendingSignIn('abc')).toBeUndefined();
    expect(takePendingSignIn('')).toBeUndefined();
  });

  it('waits however long the learner takes on lichess', () => {
    // lichess's one-time code expires on its side; a slow login (two-factor, a reset) still finishes.
    jest.useFakeTimers();
    savePendingSignIn(PENDING);
    jest.advanceTimersByTime(60 * 60 * 1000);
    expect(takePendingSignIn('abc')).toEqual(PENDING);
  });

  it('is replaced by a later sign-in', () => {
    savePendingSignIn(PENDING);
    savePendingSignIn({ ...PENDING, state: 'later' });
    expect(takePendingSignIn('abc')).toBeUndefined();
    expect(takePendingSignIn('later')?.state).toBe('later');
  });
});

describe("the popup's answer from lichess", () => {
  it('trades the code with the waiting verifier and saves the account', async () => {
    savePendingSignIn(PENDING);
    server.answers = [json({ access_token: 'lip_token' }), json({ username: 'learner' })];
    const outcome = await finishSignIn(newController(), '?code=c&state=abc');

    expect(outcome).toEqual({ type: 'signed-in', username: 'learner' });
    expect(Object.fromEntries(server.calls[0].init!.body as URLSearchParams)).toMatchObject({
      code: 'c',
      code_verifier: 'verifier',
      redirect_uri: PENDING.redirectUri,
    });
    expect(saved()).toEqual({ version: 1, lichess: { username: 'learner', token: 'lip_token' } });
    // A second run of the page has nothing left to trade.
    expect(await finishSignIn(newController(), '?code=c&state=abc')).toEqual({ type: 'none' });
    expect(server.calls).toHaveLength(2);
  });

  it('is refused, with nothing to report, where the learner says no on lichess', async () => {
    const report = reportErrors();
    savePendingSignIn(PENDING);
    expect(await finishSignIn(newController(), '?error=access_denied&state=abc')).toEqual({
      type: 'refused',
    });
    expect(server.calls).toEqual([]);
    expect(report).not.toHaveBeenCalled();
  });

  it.each([
    ['any other error', '&error=invalid_request&error_description=bad+redirect', 'bad redirect'],
    [
      'an error it leaves undescribed',
      '&error=invalid_request&error_description=',
      'invalid_request',
    ],
    ['neither a code nor an error', '', 'no reason given'],
  ])('fails where lichess answers with %s, reporting it', async (_, answer, why) => {
    const report = reportErrors();
    savePendingSignIn(PENDING);
    expect(await finishSignIn(newController(), `?state=abc${answer}`)).toEqual({ type: 'failed' });
    expect(server.calls).toEqual([]);
    expect(report).toHaveBeenCalledWith(new Error(`lichess gave no code: ${why}`));
  });

  it('fails where lichess refuses the code, keeping nothing and reporting why', async () => {
    const report = reportErrors();
    savePendingSignIn(PENDING);
    server.answers = [async () => ({ ok: false, status: 400 }) as Response];
    expect(await finishSignIn(newController(), '?code=c&state=abc')).toEqual({ type: 'failed' });
    expect(saved()).toBeNull();
    expect(report).toHaveBeenCalledWith(expect.any(Error));
  });

  it('says a later sign-in replaced it, where another one waits, and trades nothing', async () => {
    savePendingSignIn(PENDING);
    expect(await finishSignIn(newController(), '?code=c&state=earlier')).toEqual({
      type: 'replaced',
    });
    expect(server.calls).toEqual([]);
    // The later sign-in still finishes.
    expect(takePendingSignIn('abc')).toEqual(PENDING);
  });

  it('has nothing to finish where no sign-in waits', async () => {
    expect(await finishSignIn(newController(), '?code=c&state=abc')).toEqual({ type: 'none' });
    savePendingSignIn(PENDING);
    expect(await finishSignIn(newController(), '')).toEqual({ type: 'none' });
    expect(server.calls).toEqual([]);
  });
});
