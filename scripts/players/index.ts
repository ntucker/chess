// Makes the players the app offers already trained (src/profile/pretrained.ts), in public/players/:
// `yarn pretrain` all of players.ts, or `yarn pretrain eric-rosen hikaru-blitz` those. AGENTS.md
// here says what it needs and how long it takes.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

import { parsePlayers, playerFile, playersText, type PretrainedPlayer } from '@/profile/pretrained';
import type { ProfileGame } from '@/profile/profile';

import { fetchGames, gamesOf } from './games';
import { PLAYERS, type PlayerToTrain } from './players';

const OUT = 'public/players';
const INDEX = `${OUT}/index.json`;
const WORK = '.cache/players/work';
const PYTHON = process.env.PYTHON ?? 'python3';

/** The Maia they all start from: the strongest, as they all are stronger still. */
const RATING = 1900;
/** How many of their newest games come along, whose moves they play where those have been: some 300 bytes each. */
const GAMES_KEPT = 5000;

const asked = process.argv.slice(2);
const unknown = asked.filter((id) => !PLAYERS.some((player) => player.id === id));
if (unknown.length) throw new Error(`Not in players.ts: ${unknown.join(', ')}`);
mkdirSync(WORK, { recursive: true });
mkdirSync(OUT, { recursive: true });
for (const player of PLAYERS) {
  if (!asked.length || asked.includes(player.id)) await make(player);
}

async function make(player: PlayerToTrain) {
  player.accounts.forEach(fetchGames);
  const games = gamesOf(player);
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
function publish({ id, name, accounts }: PlayerToTrain, games: ProfileGame[], network: Uint8Array) {
  // Read now: training takes an hour, and another run may have added someone.
  const players = existsSync(INDEX) ? parsePlayers(readFileSync(INDEX, 'utf8')) : [];
  const before = players.find((one) => one.name === name);
  const version = (before?.version ?? 0) + 1;
  const file = `pretrained-${id}-${version}`;
  const bytes = playerFile(games.slice(0, GAMES_KEPT), network);
  writeFileSync(`${OUT}/${file}.bin`, bytes);
  const now: PretrainedPlayer = {
    name,
    version,
    date: new Date().toISOString().slice(0, 10),
    file,
    bytes: bytes.length,
    games: games.length,
    rating: RATING,
    accounts,
  };
  const all = [...players.filter((one) => one !== before), now];
  const placeOf = (one: PretrainedPlayer) =>
    PLAYERS.findIndex((player) => player.name === one.name);
  writeFileSync(INDEX, playersText(all.sort((a, b) => placeOf(a) - placeOf(b))));
  if (before) rmSync(`${OUT}/${before.file}.bin`, { force: true });
  console.log(`${name}: version ${version}, ${(bytes.length / 1e6).toFixed(1)} MB`);
}
