import { Endpoint } from '@data-client/rest';

import type { LichessAccount } from '@/accounts/accounts';
import { type FollowedPlayer, lichessFollowing } from '@/lichess/following';
import { SiteFailure } from '@/sites/answer';

/** Who an account follows, or that its sign-in doesn't let the app ask. */
export type Following =
  | { readonly allowed: true; readonly players: readonly FollowedPlayer[] }
  | { readonly allowed: false };

/** lichess's refusals of a token: no longer good, and good but signed in before the app asked for this. */
const REFUSED = [401, 403];

/**
 * The players `account` follows on lichess, by name. Kept under the account's
 * token, so signing in again, which gives a new one, asks anew.
 *
 * ```ts
 * const following = useSuspense(getFollowing, lichess);
 * ```
 */
export const getFollowing = new Endpoint(
  async ({ token }: LichessAccount): Promise<Following> => {
    try {
      return { allowed: true, players: await lichessFollowing(token) };
    } catch (error) {
      if (error instanceof SiteFailure && error.status && REFUSED.includes(error.status))
        return { allowed: false };
      throw error;
    }
  },
  { name: 'getFollowing', key: ({ token }: LichessAccount) => `getFollowing ${token}` },
);
