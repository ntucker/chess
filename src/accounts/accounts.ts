// The learner's accounts on other sites, as the device keeps them
// (src/resources/accounts.ts). Signing in to lichess lets the app ask
// lichess's opening explorer, which refuses requests without a token, and who
// the learner follows; a chess.com name, which needs no sign-in, finds the
// learner's chess.com games.

import { isObject, parseStoredObject } from '@/context/storage';
import type { SiteAccount } from '@/profile/profile';
import { isPerson } from '@/settings/settings';

/** A lichess account the learner signed in to. */
export interface LichessAccount {
  readonly username: string;
  /** The OAuth token the sign-in gave: with `LICHESS_SCOPES`, or none if it was given before the app asked for any. */
  readonly token: string;
}

/** The learner's name on chess.com, which serves anyone's games without a sign-in. */
export interface ChesscomAccount {
  readonly username: string;
}

export interface Accounts {
  readonly lichess?: LichessAccount;
  readonly chesscom?: ChesscomAccount;
}

/** The learner's name on each site they have an account of. */
export const accountNames = ({ lichess, chesscom }: Accounts): readonly SiteAccount[] => [
  ...(lichess ? [{ site: 'lichess', name: lichess.username } as const] : []),
  ...(chesscom ? [{ site: 'chess.com', name: chesscom.username } as const] : []),
];

/** The learner's names, each once: those they typed (`Settings.mine`), then their accounts'. */
export function ownNames(mine: readonly SiteAccount[], accounts: Accounts): readonly SiteAccount[] {
  const names = [...mine, ...accountNames(accounts)];
  return names.filter((id, n) => names.findIndex(isPerson(id)) === n);
}

/** The shape `accountsText` writes; a save in another version reads as no accounts. */
const VERSION = 1;

/** `accounts` as the text the device keeps. */
export const accountsText = (accounts: Accounts) =>
  JSON.stringify({ version: VERSION, ...accounts });

/**
 * The accounts saved as `text` (`accountsText`). A save in another version,
 * or an account missing a field, reads as no account, so the learner signs
 * in again rather than the app sending a damaged token.
 */
export function parseAccounts(text: string): Accounts {
  const saved = parseStoredObject(text);
  if (saved.version !== VERSION) return {};
  const { lichess, chesscom } = saved;
  return {
    ...(isObject(lichess) &&
      typeof lichess.username === 'string' &&
      typeof lichess.token === 'string' && {
        lichess: { username: lichess.username, token: lichess.token },
      }),
    ...(isObject(chesscom) &&
      typeof chesscom.username === 'string' && { chesscom: { username: chesscom.username } }),
  };
}
