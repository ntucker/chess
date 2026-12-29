import { Endpoint, Query } from '@data-client/rest';

import {
  accountNames,
  type Accounts,
  accountsText,
  type ChesscomAccount,
  type LichessAccount,
  parseAccounts,
} from '@/accounts/accounts';
import { readStorage, storageKey, writeStorage } from '@/context/storage';
import { fetchOk } from '@/files/fetchOk';
import { LICHESS, LICHESS_CLIENT_ID } from '@/lichess/oauth';
import { isPerson } from '@/settings/settings';

import { KeptEntity } from './keptEntity';
import { StorageSync } from './storageSync';

/** Where the accounts are saved (`accountsText`). */
const KEY = storageKey('accounts');

/** The accounts the device keeps (src/accounts/accounts.ts): one record, whatever is signed in. */
export class SavedAccounts extends KeptEntity {
  readonly lichess: LichessAccount | undefined = undefined;
  readonly chesscom: ChesscomAccount | undefined = undefined;

  pk() {
    return 'device';
  }

  static key = 'SavedAccounts';
}

const saved = (): Accounts => parseAccounts(readStorage(KEY) ?? '');

// Every field present, an absent account as undefined, so the store's copy
// loses an account the save no longer has.
const record = ({ lichess, chesscom }: Accounts) => ({ lichess, chesscom });

const save = (accounts: Accounts) => {
  writeStorage(KEY, accountsText(accounts));
  return record(accounts);
};

/**
 * The learner's accounts, read from the device. They change only by signing
 * in or out (`signInLichess`, `signOutLichess`), by naming the learner's
 * chess.com account (`saveChesscomName`, `rememberChesscomName`, `forgetChesscomName`), or by
 * another tab doing so (`AccountsSync`).
 *
 * ```ts
 * const { lichess } = useSuspense(getAccounts);
 * ```
 */
export const getAccounts = new Endpoint(async () => record(saved()), {
  schema: SavedAccounts,
  name: 'getAccounts',
  dataExpiryLength: Infinity,
});

/**
 * Whether a lichess account is signed in on the device: `getAccounts`, read
 * down to that.
 *
 * ```ts
 * const signedIn = useDLE(getLichessSignedIn).data;
 * ```
 */
export const getLichessSignedIn = getAccounts.extend({
  name: 'getLichessSignedIn',
  schema: new Query(SavedAccounts, ({ lichess }) => !!lichess),
});

/** What lichess's sign-in page answered: the code to trade for a token, and the PKCE proof. */
export interface LichessGrant {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
}

/**
 * Trades a sign-in's code for a token (OAuth with PKCE, which needs no
 * server), reads the account's name with it, and saves both on the device.
 *
 * ```ts
 * await ctrl.fetch(signInLichess, { code, codeVerifier, redirectUri });
 * ```
 */
export const signInLichess = new Endpoint(
  async ({ code, codeVerifier, redirectUri }: LichessGrant) => {
    const granted = await lichessJson<{ access_token: string }>('/api/token', {
      method: 'POST',
      // Said outright: Expo's fetch on the phone sends a URLSearchParams body with no
      // Content-Type, which a browser would add, and lichess then answers "grant_type required".
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        client_id: LICHESS_CLIENT_ID,
      }),
    });
    const token = granted.access_token;
    if (typeof token !== 'string') throw new Error('lichess answered without a token');
    const { username } = await lichessJson<{ username: string }>('/api/account', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (typeof username !== 'string') throw new Error('lichess answered without a name');
    return save({ ...saved(), lichess: { username, token } });
  },
  { schema: SavedAccounts, sideEffect: true, name: 'signInLichess' },
);

/**
 * Forgets the lichess account on the device, and asks lichess to revoke its
 * token without waiting for the answer. Signing out works offline too: then
 * the token stays valid on lichess until it expires, but the device no
 * longer has it.
 *
 * ```ts
 * await ctrl.fetch(signOutLichess);
 * ```
 */
export const signOutLichess = new Endpoint(
  async () => {
    const { lichess, ...rest } = saved();
    if (lichess) {
      void fetch(`${LICHESS}/api/token`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${lichess.token}` },
      }).catch(() => undefined);
    }
    return save(rest);
  },
  { schema: SavedAccounts, sideEffect: true, name: 'signOutLichess' },
);

/**
 * Saves `username` as the learner's chess.com name, or forgets it when blank.
 * chess.com needs no sign-in to serve a player's games, so a name is all it takes.
 *
 * ```ts
 * await ctrl.fetch(saveChesscomName, 'erik');
 * ```
 */
export const saveChesscomName = new Endpoint(
  async (username: string) => {
    const { chesscom: _, ...rest } = saved();
    const name = username.trim();
    return save(name ? { ...rest, chesscom: { username: name } } : rest);
  },
  { schema: SavedAccounts, sideEffect: true, name: 'saveChesscomName' },
);

/**
 * Forgets `username` as the learner's chess.com name. Another name stays: another tab may have
 * saved it since this one showed `username`.
 */
export const forgetChesscomName = new Endpoint(
  async (username: string) => {
    const accounts = saved();
    const { chesscom, ...rest } = accounts;
    const isSaved = accountNames({ chesscom }).some(
      isPerson({ site: 'chess.com', name: username }),
    );
    return isSaved ? save(rest) : record(accounts);
  },
  { schema: SavedAccounts, sideEffect: true, name: 'forgetChesscomName' },
);

/**
 * Keeps `username` as the learner's chess.com name unless one is kept already:
 * the first name that finds the learner's game is theirs.
 */
export const rememberChesscomName = new Endpoint(
  async (username: string) => {
    const accounts = saved();
    return accounts.chesscom ? record(accounts) : save({ ...accounts, chesscom: { username } });
  },
  { schema: SavedAccounts, sideEffect: true, name: 'rememberChesscomName' },
);

/** The lichess token saved on the device, if the learner signed in. */
export const lichessToken = () => saved().lichess?.token;

/** Takes in another tab signing in or out (`StorageSync`). */
export class AccountsSync extends StorageSync {
  constructor() {
    super(KEY, (controller) => controller.setResponse(getAccounts, record(saved())));
  }
}

/** lichess's answer at `path`, unchecked: the caller checks the fields it reads. */
async function lichessJson<T>(path: string, init: RequestInit): Promise<Partial<T>> {
  return (await (await fetchOk(`${LICHESS}${path}`, init)).json()) as Partial<T>;
}
