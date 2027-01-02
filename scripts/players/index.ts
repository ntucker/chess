// Makes the players the app offers already trained (src/profile/pretrained.ts), in public/players/:
// `yarn pretrain` all of players.ts who have enough new games, or `yarn pretrain eric-rosen hikaru-blitz` those. AGENTS.md
// here says what it needs and how long it takes.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

import {
  FILE_START,
  parsePlayers,
  playerGamesText,
  PLAYERS_FORMAT,
  playersText,
  type PretrainedPlayer,
} from '@/profile/pretrained';
import type { ProfileGame } from '@/profile/profile';

import { fetchGames, gamesOf } from './games';
import { PLAYERS, type PlayerToTrain } from './players';

const OUT = `public/players/${PLAYERS_FORMAT}`;
const INDEX = `${OUT}/index.json`;
const WORK = '.cache/players/work';
const PYTHON = process.env.PYTHON ?? 'python3';

/** The Maia they all start from: the strongest, as they all are stronger still. */
const RATING = 1900;
/** How many of their newest games come along, whose moves they play where those have been: some 300 bytes each. */
const GAMES_KEPT = 5000;
/** How many times the games of the version before make another worth its training and its download, unless asked for by name. */
const WORTH_IT = 1.05;

async function main() {
  const asked = process.argv.slice(2);
  const unknown = asked.filter((id) => !PLAYERS.some((player) => player.id === id));
  if (unknown.length) throw new Error(`Not in players.ts: ${unknown.join(', ')}`);
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });
  for (const { id, name } of PLAYERS) {
    const changed = listed().find((one) => (one.name === name) !== isVersionOf(id)(one));
    if (changed)
      throw new Error(
        `players.ts changes the name or id of ${changed.name}, whom devices know by both`,
      );
  }
  const making = PLAYERS.filter(({ id }) => !asked.length || asked.includes(id));
  // Two players may share accounts.
  new Set(making.flatMap(({ accounts }) => accounts)).forEach(fetchGames);
  for (const player of making) {
    const games = gamesOf(player);
    const learned = listed().find(isVersionOf(player.id))?.games ?? 0;
    if (!asked.length && games.length < WORTH_IT * learned) {
      console.log(`${player.name}: ${games.length} games, after ${learned}: not enough new ones`);
      continue;
    }
    await make(player, games);
  }
}

/** The players on offer now. Throws rather than lose what `parsePlayers` leaves out. */
function listed() {
  if (!existsSync(INDEX)) return [];
  const text = readFileSync(INDEX, 'utf8');
  const players = parsePlayers(text);
  if (playersText(players) !== text) throw new Error(`${INDEX} has what the app can't read`);
  return players;
}

const fileOf = (id: string, version: number) => `${FILE_START}${id}-${version}`;

/** Whether a player on offer is a version of the one `id` names. */
const isVersionOf =
  (id: string) =>
  ({ file, version }: PretrainedPlayer) =>
    file === fileOf(id, version);

async function make(player: PlayerToTrain, games: ProfileGame[]) {
  const positions = `${WORK}/${player.id}.positions`;
  await writePositions(games, positions);
  const network = `${WORK}/${player.id}.bin`;
  console.log(`${player.name}: training on ${games.length} games`);
  execFileSync(
    PYTHON,
    ['scripts/players/train.py', `assets/maia/maia-${RATING}.bin`, network, positions],
    { stdio: 'inherit' },
  );
  rmSync(positions);
  publish(player, games, readFileSync(network));
}

/** Writes what train.py learns from, each core a part of `games`. */
async function writePositions(games: readonly ProfileGame[], out: string) {
  const list = `${out}.json`;
  writeFileSync(
    list,
    JSON.stringify(games.map(({ side, moves, later }) => ({ side, moves: [...moves, ...later] }))),
  );
  const parts = Array.from({ length: availableParallelism() }, (_, part) => `${out}.${part}`);
  await Promise.all(
    parts.map(async (file, part) => {
      const args = ['scripts/players/positions.ts', list, String(part), String(parts.length), file];
      const [code] = await once(spawn('tsx', args, { stdio: 'inherit' }), 'exit');
      if (code !== 0) throw new Error(`positions.ts ended with ${code}`);
    }),
  );
  // Each holds whole records, so they follow one another.
  execFileSync('sh', ['-c', 'out="$1"; shift; cat "$@" > "$out"', 'sh', out, ...parts]);
  for (const file of [list, ...parts]) rmSync(file);
}

/** Puts `player` among those to download, in the place of their version before. */
function publish(player: PlayerToTrain, games: ProfileGame[], network: Uint8Array) {
  const { id, name, accounts } = player;
  // Read now: training takes an hour, and another run may have added someone.
  const players = listed();
  const before = players.find(isVersionOf(id));
  const version = (before?.version ?? 0) + 1;
  const file = fileOf(id, version);
  const openings = Buffer.from(playerGamesText(games.slice(0, GAMES_KEPT)));
  const bytes = network.length + openings.length;
  writeFileSync(`${OUT}/${file}.bin`, network);
  writeFileSync(`${OUT}/${file}-games.json`, openings);
  const now: PretrainedPlayer = {
    name,
    version,
    date: new Date().toISOString().slice(0, 10),
    file,
    bytes,
    games: games.length,
    rating: RATING,
    accounts,
  };
  const all = [...players.filter((one) => one !== before), now];
  const placeOf = (one: PretrainedPlayer) =>
    PLAYERS.findIndex((player) => player.name === one.name);
  writeFileSync(INDEX, playersText(all.sort((a, b) => placeOf(a) - placeOf(b))));
  if (before) {
    rmSync(`${OUT}/${before.file}.bin`);
    rmSync(`${OUT}/${before.file}-games.json`);
  }
  console.log(`${name}: version ${version}, ${(bytes / 1e6).toFixed(1)} MB`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
