import type { Speed } from '@/import/game';
import { PLAYER_SPEEDS } from '@/profile/pretrained';
import type { SiteAccount } from '@/profile/profile';

/** A player the app offers already trained (src/profile/pretrained.ts). */
export interface PlayerToTrain {
  /** Names their files: letters, digits and dashes. */
  readonly id: string;
  /** What the app calls them. Devices know them by it, so it never changes. */
  readonly name: string;
  /** The paces of the games learned from and played. */
  readonly speeds: readonly Speed[];
  readonly accounts: readonly SiteAccount[];
}

/**
 * Both sites give a title only to whoever proves it is theirs, so a titled account under the
 * person's name is the person's. `gmhikaruontwitch` and `sanitationengineer` ("Authorized Speed Run
 * Account") are on chess.com's own list of grandmasters
 * (https://api.chess.com/pub/titled/GM), like `hikaru`. lichess links its GM `TSMFTXH` to
 * twitch.tv/gmhikaru. Left out, as they have next to no games: his titled `hikarunakamura` and
 * `gmnakamuracyborg`.
 */
const HIKARU: readonly SiteAccount[] = [
  { site: 'chess.com', name: 'Hikaru' },
  { site: 'chess.com', name: 'GMHikaruOnTwitch' },
  { site: 'chess.com', name: 'SanitationEngineer' },
  { site: 'lichess', name: 'TSMFTXH' },
];

/** Add an account only with what proves whose it is: many carry a famous name that isn't theirs. */
export const PLAYERS: readonly PlayerToTrain[] = [
  { id: 'hikaru-blitz', name: 'Hikaru (blitz)', speeds: ['blitz'], accounts: HIKARU },
  { id: 'hikaru-bullet', name: 'Hikaru (bullet)', speeds: ['bullet'], accounts: HIKARU },
  {
    id: 'eric-rosen',
    name: 'Eric Rosen',
    speeds: PLAYER_SPEEDS,
    // Both have the IM title; the lichess profile links his channels. An untitled `ericrosen` on
    // chess.com, closed, and `kojak21` prove nothing.
    accounts: [
      { site: 'lichess', name: 'EricRosen' },
      { site: 'chess.com', name: 'IMRosen' },
    ],
  },
  {
    id: 'andrea-botez',
    name: 'Andrea Botez',
    speeds: PLAYER_SPEEDS,
    // She has no title. Wikidata (Q109528137) cites chess.com's page about her for her account, then
    // `mobamba604`, and when it was opened, 2015-07-08, which is when this one was: she renamed it.
    // Today's `mobamba604` was opened in 2020 by someone else. Nothing shows a lichess account to be
    // hers: `Andrea-Botez` there proves nothing, and plays far above her.
    accounts: [{ site: 'chess.com', name: 'supersecret12345' }],
  },
  {
    id: 'daniel-naroditsky',
    name: 'Daniel Naroditsky',
    speeds: PLAYER_SPEEDS,
    // All have the GM title. Wikipedia cites lichess's blog for `RebeccaHarris`. His untitled
    // speedrun accounts (`ohmylands`, `senseidanya`, `hebeccararis`) are left out: neither site
    // confirms them, and he played down to teach there.
    accounts: [
      { site: 'chess.com', name: 'DanielNaroditsky' },
      { site: 'lichess', name: 'RebeccaHarris' },
      { site: 'lichess', name: 'DanielNaroditsky' },
    ],
  },
];
