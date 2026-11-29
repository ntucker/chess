/**
 * The set-up report: the set-ups (`findSetups`, src/opportunity/setups.ts)
 * from a position, ranked by score, as the Definition in
 * docs/plans/opportunities.md scores them.
 *
 *   yarn setups --from "<moves>" --side white|black [--band 1400] [--engines 4]
 *     [--setup-moves 10] [--our-moves 3] [--plies 24] [--line-floor 0.02] [--top 30] [--out report.md]
 *
 * `--engines` searches on that many engines side by side (one per core);
 * `--setup-moves`, `--our-moves`, `--plies` (`maxPlies`) and `--line-floor` override those limits. It
 * shares the opportunities report's answers in .cache/opportunities/.
 */
import { writeFileSync } from 'node:fs';

import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';

import { percent } from '@/analysis/quality';
import { type Color, COLORS, lineSans, numberedLine, parseMoves } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { LIMITS } from '@/opportunity/limits';
import { findSetups, type SetupResult } from '@/opportunity/setups';

import { FIND_BAND, positionHost, settle } from './finderHost';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
/** The live app, whose start page opens at a shared position (`positionHref`, src/review/address.ts). */
const SITE = 'https://ntucker.github.io/chess/';
const points = (score: number) => (score * 100).toFixed(1);

async function main() {
  const moves = flag('from');
  const side = COLORS.find((color) => color === flag('side'));
  if (moves === undefined || !side) {
    console.error(
      'Usage: yarn setups --from "<moves>" --side white|black [--band 1400] [--engines 4] [--setup-moves 10] [--our-moves 3] [--plies 24] [--line-floor 0.02] [--top 30] [--out report.md]',
    );
    process.exit(1);
  }
  const band = Number(flag('band') ?? FIND_BAND);
  const limits = {
    setupMoves: Number(flag('setup-moves') ?? LIMITS.setupMoves),
    ourMoves: Number(flag('our-moves') ?? LIMITS.ourMoves),
    maxPlies: Number(flag('plies') ?? LIMITS.maxPlies),
    lineFloor: Number(flag('line-floor') ?? LIMITS.lineFloor),
  };
  const top = Number(flag('top') ?? 30);
  const start = Chess.default();
  const line = parseMoves(moves, start);
  const host = await positionHost({ from: 'lichess', band }, Number(flag('engines') ?? 1));
  const input = { start: makeFen(start.toSetup()), line, side, answers: host.answers, limits };
  try {
    const result = await settle(
      host,
      (ask) => {
        const found = findSetups(input);
        found.requests.forEach(ask);
        // Each round's set-ups so far, complete ones only, so a long run can be read before it ends.
        const out = flag('out');
        if (out && found.requests.length)
          writeFileSync(`${out}.partial`, setupReport(start, line, side, band, limits, found, top));
        return found;
      },
      (round, missing) => console.error(`round ${round}: ${missing} answers to get`),
    );
    const report = setupReport(start, line, side, band, limits, result, top);
    const out = flag('out');
    if (out) writeFileSync(out, report);
    else console.log(report);
  } finally {
    host.stop();
  }
}

function setupReport(
  start: Chess,
  line: readonly Uci[],
  side: Color,
  band: number,
  limits: { setupMoves: number; ourMoves: number; maxPlies: number; lineFloor: number },
  { setups, board }: SetupResult,
  top: number,
): string {
  const numbered = (moves: readonly Uci[], from: readonly Uci[] = line) =>
    numberedLine(lineSans([...from, ...moves], start).slice(from.length), from.length + 1);
  const rows = setups.slice(0, top).map((setup, rank) => {
    const into = [...line, ...setup.line];
    const mistakes = setup.mistakes
      .map(({ uci, share, cost }) => `${numbered([uci], into)} ${percent(share)} −${points(cost)}`)
      .join(', ');
    // Shown at the set-up, with its likeliest mistake one step ahead, so the app's opponent doesn't reply.
    const shown = [...into, ...setup.mistakes.slice(0, 1).map(({ uci }) => uci)];
    const link = `[board](${SITE}?moves=${encodeURIComponent(shown.join(' '))}&ply=${into.length}&side=${side})`;
    return `| ${rank + 1} | ${numbered(setup.line)} ${link} | ${percent(setup.reach)} | ${percent(setup.trapped)} | ${points(setup.gain)} | ${points(setup.payoff)} | ${(setup.score * 1000).toFixed(1)} | ${points(setup.before)} | ${points(setup.entering)} | ${mistakes} |`;
  });
  return [
    `# Set-ups for ${side} after ${numbered(line, []) || 'the start'}`,
    '',
    `lichess ${band} band. Board ${board === undefined ? '?' : points(board)} points. Routes up to ${limits.maxPlies} plies; up to ${limits.setupMoves} of our moves past the entering move, Stockfish's top ${limits.ourMoves} as our candidates (at ${points(LIMITS.gambitFloor)} or more against best defence), lines rarer than ${percent(limits.lineFloor)} count as open. ${setups.length} set-ups with a payoff over ${points(LIMITS.minPayoff)} points.`,
    '',
    "Route: from the board, ending with our entering move, with a link to the set-up position in Opening Night. Set up: the chance the opponent's moves lead there. Trapped: the share of lines ending above the baseline (the higher of the board's score and the score before our entering move). Gain: payoff ÷ trapped, in points. Payoff: points over the baseline. Score: set up × payoff, in thousandths. Before: our best-play score before the entering move. Entering: what our entering move gives away beside the best. Likely mistakes: replies 5%+ that lose 10+ points.",
    '',
    '| # | Route | Set up | Trapped | Gain | Payoff | Score | Before | Entering | Likely mistakes |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
