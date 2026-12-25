import { actionTypes, type Manager, type Middleware } from '@data-client/react';

import type { Accounts } from '@/accounts/accounts';
import { ExplorerRefusal, Superseded } from '@/lichess/explorer';

import { getAccounts, signInLichess, signOutLichess } from './accounts';
import { ExplorerCounts, getExplorerCounts } from './explorer';

/**
 * Keeps the explorer's answers in step with the lichess token. It signs out
 * when the explorer refuses the account's token (401: the learner revoked it
 * on lichess, or it expired), so the finder goes back to Maia's estimates
 * and the lesson list stops asking, rather than failing at every position;
 * only a refusal of the token saved now arrives as one (`askCounts`). And
 * when an account is signed in, here or in another tab, it forgets the
 * answers that failed, whoever asked: the finder doesn't ask again for one by
 * itself, so this lets it ask with the new token. A question the explorer
 * dropped for a newer one (`Superseded`) it forgets at once, so whoever still
 * reads it asks again, which needs this manager listed before
 * `NetworkManager`.
 */
export class LichessTokens implements Manager {
  /** The explorer's failed answers by key, with what they asked. */
  private readonly failed = new Map<string, Parameters<typeof getExplorerCounts>>();

  middleware: Middleware = (controller) => (next) => (action) => {
    if (action.type !== actionTypes.SET_RESPONSE) return next(action);
    const superseded = action.error && action.response instanceof Superseded;
    if (
      action.error &&
      action.response instanceof ExplorerRefusal &&
      action.response.status === 401
    )
      void controller.fetch(signOutLichess);
    if (action.endpoint.schema === ExplorerCounts) {
      if (action.error && !superseded)
        this.failed.set(action.key, action.args as Parameters<typeof getExplorerCounts>);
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
    // The board may have come back to a question it left, sharing its request:
    // once the drop is in the store and its request settled (`NetworkManager`,
    // after this), whatever still reads it asks again.
    if (superseded)
      return next(action).then(() => controller.invalidate(action.endpoint, ...action.args));
    return next(action);
  };

  cleanup() {}
}
