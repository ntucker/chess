import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';

import { parsePgn } from 'chessops/pgn';

import { splitPgn, startedAt } from '@/import/game';
import { readGame } from '@/profile/load';
import type { ProfileGame, SiteAccount } from '@/profile/profile';

import type { PlayerToTrain } from './players';

/** Where the games stay between runs, so the next one asks the sites only for newer ones. */
const CACHE = '.cache/players/games';

const AGENT = 'opening-night-player-training';

/** curl, as it writes a body of hundreds of megabytes down as it comes, and asks again where a site says to wait. */
const curl = (url: string, headers: readonly string[] = []) =>
  execFileSync(
    'curl',
    [
      ...['-sS', '--fail', '--compressed', '-A', AGENT],
      ...['--retry', '8', '--retry-delay', '65', '--retry-all-errors'],
      ...headers.flatMap((header) => ['-H', header]),
      url,
    ],
    { encoding: 'utf8', maxBuffer: 2 ** 30 - 1, stdio: ['ignore', 'pipe', 'inherit'] },
  );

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
      perfType: 'bullet,blitz,rapid,classical',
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
  let starts = existsSync(file) ? startsIn(readFileSync(file, 'utf8')) : page({});
  if (!starts.length) return;
  let newest = starts.reduce((most, at) => Math.max(most, at));
  let oldest = starts.reduce((least, at) => Math.min(least, at));
  // The times are in milliseconds, each of these seconds having been asked for already.
  while ((starts = page({ since: `${(newest + 1) * 1000}`, sort: 'dateAsc' })).length) {
    newest = starts.reduce((most, at) => Math.max(most, at));
  }
  while ((starts = page({ until: `${oldest * 1000 - 1}` })).length) {
    oldest = starts.reduce((least, at) => Math.min(least, at));
  }
}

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
  const latest = monthsIn(folder).at(-1);
  for (const month of archives) {
    const file = fileOf(month);
    if (existsSync(file) && !file.endsWith(`/${latest}`)) continue;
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
    yield* splitPgn(readFileSync(lichessFile(name), 'utf8').trim());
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
