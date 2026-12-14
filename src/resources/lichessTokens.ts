import { actionTypes, type Manager, type Middleware } from '@data-client/react';

import type { Accounts } from '@/accounts/accounts';
import type { PositionKey } from '@/lesson/lesson';
import { ExplorerRefusal } from '@/lichess/explorer';

import { getAccounts, signInLichess, signOutLichess } from './accounts';
import { getExplorerCounts } from './explorer';

/**
 * Keeps the explorer's answers in step with the lichess token. It signs out
 * when the explorer refuses the account's token (401: the learner revoked it
 * on lichess, or it expired), so the finder goes back to Maia's estimates
 * and the lesson list stops asking, rather than failing at every position;
 * only a refusal of the token saved now arrives as one (`askCounts`). And when an account is signed in,
 * here or in another tab, it forgets the answers that failed: the finder
 * doesn't ask again for a failed answer by itself, so this lets it ask with
 * the new token.
 */
export class LichessTokens implements Manager {
  /** The explorer's failed answers by key, with what they asked. */
  private readonly failed = new Map<string, readonly [number, PositionKey]>();

  middleware: Middleware = (controller) => (next) => (action) => {
    if (action.type !== actionTypes.SET_RESPONSE) return next(action);
    if (
      action.error &&
      action.response instanceof ExplorerRefusal &&
      action.response.status === 401
    )
      void controller.fetch(signOutLichess);
    if (action.endpoint === getExplorerCounts) {
      if (action.error) this.failed.set(action.key, action.args as [number, PositionKey]);
      else this.failed.delete(action.key);
    } else if (
      !action.error &&
      (action.endpoint === signInLichess || action.endpoint === getAccounts) &&
      (action.response as Accounts).lichess
    ) {
      // Controller.invalidateAll passes over keys that hold only an error.
      for (const args of this.failed.values())
        void controller.invalidate(getExplorerCounts, ...args);
      this.failed.clear();
    }
    return next(action);
  };

  cleanup() {}
}
