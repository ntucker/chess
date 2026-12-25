import type { Controller } from '@data-client/react';

import { signInLichess } from '@/resources/accounts';

import { ACCESS_DENIED, isSignInPending, takePendingSignIn } from './oauth';

/** How a web sign-in ended in the popup: signed in as `username`, refused, failed, replaced by a later one, or nothing to finish. */
export type SignInOutcome =
  | { readonly type: 'signed-in'; readonly username: string }
  | { readonly type: 'refused' }
  | { readonly type: 'replaced' }
  | { readonly type: 'failed' }
  | { readonly type: 'none' };

/**
 * Finishes the web sign-in that lichess's answer (`search`, the popup's
 * query string) belongs to: trades its code for a token and saves the
 * account (`signInLichess`). Replaced where another sign-in waits instead
 * (the learner pressed again while this popup was open), and nothing to
 * finish where none waits: a direct visit, or one already finished.
 */
export async function finishSignIn(ctrl: Controller, search: string): Promise<SignInOutcome> {
  const answer = new URLSearchParams(search);
  const state = answer.get('state');
  const pending = takePendingSignIn(state ?? '');
  // An answer to an earlier press, after a later one began its own sign-in.
  if (!pending) return state && isSignInPending() ? { type: 'replaced' } : { type: 'none' };
  const error = answer.get('error');
  if (error === ACCESS_DENIED) return { type: 'refused' };
  try {
    const code = answer.get('code');
    if (!code) {
      const why = answer.get('error_description') ?? error ?? 'no reason given';
      throw new Error(`lichess gave no code: ${why}`);
    }
    const { codeVerifier, redirectUri } = pending;
    const { lichess } = await ctrl.fetch(signInLichess, { code, codeVerifier, redirectUri });
    return lichess ? { type: 'signed-in', username: lichess.username } : { type: 'failed' };
  } catch (cause) {
    console.error(cause);
    return { type: 'failed' };
  }
}
