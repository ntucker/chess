import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';

import { parsePgn } from 'chessops/pgn';

import { splitPgn, startedAt } from '@/import/game';
import { readGame } from '@/profile/load';
import { PLAYER_SPEEDS } from '@/profile/pretrained';
import type { ProfileGame, SiteAccount } from '@/profile/profile';

import type { PlayerToTrain } from './players';

/** Where the games stay between runs, so the next one asks the sites only for newer ones. */
const CACHE = '.cache/players/games';

const AGENT = 'opening-night-player-training';

/**
 * What `url` has, by curl, which asks again where a site says to wait. Through a file, which curl
 * starts anew each time it asks: in a pipe, what came before a break would stay before the rest.
 */
function curl(url: string, headers: readonly string[] = []) {
  const file = `${CACHE}/answer`;
  // A run that broke off may have left one, and curl writes none for an empty answer.
  rmSync(file, { force: true });
  execFileSync(
    'curl',
    [
      ...['-sS', '--fail', '--compressed', '-A', AGENT],
      ...['--retry', '8', '--retry-delay', '65', '--retry-all-errors'],
      ...headers.flatMap((header) => ['-H', header]),
      ...['--output', file, url],
    ],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  rmSync(file, { force: true });
  return text;
}

/** Asks `account`'s site for the games played since the last run. */
export function fetchGames({ site, name }: SiteAccount) {
  console.log(`${name} on ${site}`);
  if (site === 'lichess') fetchLichess(name);
  else fetchChesscom(name.toLowerCase());
}

const lichessFile = (name: string) => `${CACHE}/lichess/${name}.pgn`;
const chesscomFolder = (name: string) => `${CACHE}/chess.com/${name.toLowerCase()}`;

/** lichess gives at most 10,000 games at a time, so this asks until there are no newer and no older ones. */
function fetchLichess(name: string) {
  mkdirSync(`${CACHE}/lichess`, { recursive: true });
  const file = lichessFile(name);
  const page = (span: Record<string, string>) => {
    const params = new URLSearchParams({
      perfType: PLAYER_SPEEDS.join(),
      clocks: 'false',
      evals: 'false',
      ...span,
    });
    const pgn = curl(`https://lichess.org/api/games/user/${name}?${params}`, [
      'Accept: application/x-chess-pgn',
    ]).trim();
    if (pgn) appendFileSync(file, `${pgn}\n\n\n`);
    return startsIn(pgn);
  };
  const known = existsSync(file) ? startsIn(readFileSync(file, 'utf8')) : page({});
  if (!known.length) return;
  // Each span starts a second past what was asked for before; the site counts milliseconds.
  for (let newer = known; newer.length;) {
    newer = page({ since: `${(latest(newer) + 1) * 1000}`, sort: 'dateAsc' });
  }
  for (let older = known; older.length;) {
    older = page({ until: `${earliest(older) * 1000 - 1}` });
  }
}

// Not spread into Math.max: a function takes only so many arguments.
const latest = (times: readonly number[]) => times.reduce((a, b) => Math.max(a, b));
const earliest = (times: readonly number[]) => times.reduce((a, b) => Math.min(a, b));

/** When each game in `pgn` started, in seconds. */
const startsIn = (pgn: string) =>
  splitPgn(pgn.trim()).flatMap((text) => parsePgn(text).flatMap((game) => startedAt(game) ?? []));

function fetchChesscom(name: string) {
  const folder = chesscomFolder(name);
  mkdirSync(folder, { recursive: true });
  const { archives } = JSON.parse(
    curl(`https://api.chess.com/pub/player/${name}/games/archives`),
  ) as { archives: string[] };
  const fileOf = (month: string) => `${folder}/${month.slice(-7).replace('/', '-')}.pgn`;
  // The newest month there is may have got more games since.
  const newestMonth = monthsIn(folder).at(-1);
  for (const month of archives) {
    const file = fileOf(month);
    if (existsSync(file) && !file.endsWith(`/${newestMonth}`)) continue;
    writeFileSync(file, curl(`${month}/pgn`));
  }
}

/** The files of months' games in `folder`, in order. */
const monthsIn = (folder: string) =>
  readdirSync(folder)
    .filter((name) => name.endsWith('.pgn'))
    .sort();

function* pgnsOf({ site, name }: SiteAccount): Generator<string> {
  if (site === 'lichess') {
    const file = lichessFile(name);
    if (existsSync(file)) yield* splitPgn(readFileSync(file, 'utf8').trim());
    return;
  }
  const folder = chesscomFolder(name);
  for (const month of monthsIn(folder)) {
    yield* splitPgn(readFileSync(`${folder}/${month}`, 'utf8').trim());
  }
}

/** Every game of `player` that counts, the newest first. */
export const gamesOf = ({ accounts, speeds }: PlayerToTrain): ProfileGame[] =>
  accounts
    .flatMap((account) =>
      Array.from(pgnsOf(account), (pgn) => {
        const [parsed] = parsePgn(pgn);
        const at = parsed && startedAt(parsed);
        return at === undefined ? undefined : readGame(parsed, at, account, speeds);
      }),
    )
    .filter((game) => game !== undefined)
    .sort((a, b) => b.at - a.at);
