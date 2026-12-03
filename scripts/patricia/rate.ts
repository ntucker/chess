// Measures the rating of Patricia's opponent steps (PATRICIA_STEPS in
// src/opponent/opponent.ts): each node limit plays native Patricia,
// searching the way the app does (appSearch.ts), against Stockfish held to
// a `UCI_Elo`, at the time control that setting was calibrated at (60+0.6s).
// A short first match picks the `UCI_Elo` nearest the step's strength, and a
// longer one against it measures the step.
//
//   tsx scripts/patricia/rate.ts --fastchess <bin> --stockfish <bin> \
//     --patricia <bin> --book 8moves_v3.pgn [--concurrency 4] [--games 200] \
//     [--out patricia-ratings] [nodes ...]
//
// <nodes> defaults to every step's limit. The binaries:
// - Patricia: native, from the commit and patch `yarn patricia` builds
//   (scripts/build-patricia.mjs, scripts/patricia/browser.patch), with
//   `make` in its engine/ folder; the patch's clock fix matters, since
//   appSearch.ts searches with no clock.
// - Stockfish, built from source with its default network.
// - fastchess (https://github.com/Disservin/fastchess), and the opening
//   book 8moves_v3.pgn from https://github.com/official-stockfish/books.
//
// Each step prints its score, its rating on Stockfish's engine-list scale
// with a 95% interval, and that rating on the app's human scale
// (humanRating). Games go to <out>/<nodes>-<elo>.pgn, results to
// <out>/results.jsonl.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { humanRating, PATRICIA_STEPS } from '@/opponent/opponent';

/** The `UCI_Elo` range Stockfish accepts. */
const LOWEST_ELO = 1320;
const HIGHEST_ELO = 3190;
/** Games in the first match, which only picks the `UCI_Elo` to measure against. */
const PILOT_GAMES = 20;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fastchess: { type: 'string' },
    stockfish: { type: 'string' },
    patricia: { type: 'string' },
    book: { type: 'string' },
    concurrency: { type: 'string', default: String(Math.max(1, cpus().length - 1)) },
    games: { type: 'string', default: '200' },
    out: { type: 'string', default: 'patricia-ratings' },
  },
});
if (!values.fastchess || !values.stockfish || !values.patricia || !values.book)
  throw new Error('Needs --fastchess, --stockfish, --patricia and --book (see the header)');
const fastchess = resolve(values.fastchess);
const stockfish = resolve(values.stockfish);
const patricia = resolve(values.patricia);
const book = resolve(values.book);
const steps = positionals.length
  ? positionals.map(Number)
  : Object.values(PATRICIA_STEPS).map(({ nodes }) => nodes);
const badStep = steps.find((nodes) => !Number.isInteger(nodes) || nodes <= 0);
if (badStep !== undefined)
  throw new Error(`A node limit must be a whole number above 0: ${badStep}`);
const out = resolve(values.out);
mkdirSync(out, { recursive: true });

/** Patricia's wins, draws and losses. */
interface Tally {
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
}

/** Plays `games` games of Patricia at `nodes` against Stockfish at `elo`, half with each color. */
function match(nodes: number, elo: number, games: number): Tally {
  const pgn = join(out, `${nodes}-${elo}.pgn`);
  const tc = 'tc=60+0.6';
  execFileSync(
    fastchess,
    [
      ...['-engine', 'name=patricia', `cmd=${process.execPath}`, tc],
      `args=--import tsx ${resolve('scripts/patricia/appSearch.ts')} ${patricia} ${nodes}`,
      `dir=${process.cwd()}`,
      ...['-engine', 'name=stockfish', `cmd=${stockfish}`, tc],
      ...['option.UCI_LimitStrength=true', `option.UCI_Elo=${elo}`, 'option.Threads=1'],
      ...['-openings', `file=${book}`, 'format=pgn', 'order=random'],
      ...['-repeat', '-rounds', String(Math.ceil(games / 2)), '-games', '2'],
      ...['-concurrency', values.concurrency, '-recover'],
      ...['-draw', 'movenumber=40', 'movecount=8', 'score=10'],
      ...['-resign', 'movecount=3', 'score=600', 'twosided=true'],
      ...['-pgnout', `file=${pgn}`, 'append=false'],
    ],
    // fastchess writes its config.json where it runs.
    { stdio: 'inherit', cwd: out },
  );
  return tally(readFileSync(pgn, 'utf8'));
}

/** Patricia's results in a PGN file of the match's games. */
function tally(pgn: string): Tally {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  for (const game of pgn.split(/\n(?=\[Event )/)) {
    const result = /\[Result "([^"]+)"\]/.exec(game)?.[1];
    const patriciaWinResult = /\[White "patricia"\]/.test(game) ? '1-0' : '0-1';
    if (result === '1/2-1/2') draws++;
    else if (result === patriciaWinResult) wins++;
    else if (result === '1-0' || result === '0-1') losses++;
  }
  return { wins, draws, losses };
}

/** How many points above its opponent a player scoring `score` (0 to 1) is rated. */
const eloDifference = (score: number) => -400 * Math.log10(1 / score - 1);

/** The rating difference `tally` shows, with a 95% interval from the spread of its games' results. */
function measure({ wins, draws, losses }: Tally) {
  const games = wins + draws + losses;
  if (!games) throw new Error('The match finished no games');
  // Half a game short of a clean sweep at most, so a sweep still gives a finite estimate.
  const score = Math.min(Math.max((wins + draws / 2) / games, 0.5 / games), 1 - 0.5 / games);
  const variance =
    (wins * (1 - score) ** 2 + draws * (0.5 - score) ** 2 + losses * score ** 2) / games;
  const margin = 1.96 * Math.sqrt(variance / games);
  const boundDifference = (s: number) => eloDifference(Math.min(Math.max(s, 0.001), 0.999));
  return {
    score,
    difference: eloDifference(score),
    lowDifference: boundDifference(score - margin),
    highDifference: boundDifference(score + margin),
  };
}

const nearestElo = (elo: number) =>
  Math.min(HIGHEST_ELO, Math.max(LOWEST_ELO, Math.round(elo / 10) * 10));

/** A first guess at a step's engine-list rating: +250 per doubling from 2600 at 8,000 nodes (#292's first matches). */
const guess = (nodes: number) => nearestElo(2600 + 250 * Math.log2(nodes / 8000));

for (const nodes of steps) {
  const pilotElo = guess(nodes);
  const elo = nearestElo(pilotElo + measure(match(nodes, pilotElo, PILOT_GAMES)).difference);
  const result = match(nodes, elo, Number(values.games));
  const { score, difference, lowDifference, highDifference } = measure(result);
  const rating = Math.round(elo + difference);
  const record = {
    nodes,
    elo,
    ...result,
    score: Number(score.toFixed(3)),
    rating,
    interval: [Math.round(elo + lowDifference), Math.round(elo + highDifference)],
    human: Math.round(humanRating(rating)),
  };
  appendFileSync(join(out, 'results.jsonl'), `${JSON.stringify(record)}\n`);
  console.log(record);
}
