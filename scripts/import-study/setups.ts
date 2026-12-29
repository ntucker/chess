/**
 * The set-up report: the set-ups (`findSetups`, src/opportunity/setups.ts)
 * from a position, ranked by score, as the Definition in
 * docs/plans/opportunities.md scores them. Usage: `USAGE` below.
 *
 * `--engines` searches on that many engines side by side (one per core);
 * `--setup-moves`, `--our-moves`, `--board-moves`, `--plies` (`maxPlies`), `--line-floor` and
 * `--sketches` override those limits. It shares the opportunities report's answer
 * stores under .cache/answers/. Each row links to its set-up in the live app.
 * `--estimate` measures set-ups as the live list does (`estimateSetups`), with
 * its limits (`LIVE_SETUP_LIMITS`) unless overridden, but without Patricia's
 * moves, since Node has no Patricia. It plays no lines out, so it refuses
 * `--setup-moves` and `--line-floor`.
 */
import { writeFileSync } from 'node:fs';

import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';

import { INACCURACY_LOSS, percent } from '@/analysis/quality';
import { siteUrl } from '@/files/basePath';
import { type Color, COLORS } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { RATING_GROUPS } from '@/lichess/explorer';
import { type Limits, LIMITS, LIVE_SETUP_LIMITS } from '@/opportunity/limits';
import { estimateSetups, findSetups, type SetupResult } from '@/opportunity/setups';
import { positionHref } from '@/review/address';

import { numberedAfter, readCommand, runScript, UsageError, write } from './cli';
import { FIND_BAND, positionHost, settleFind } from './finderHost';

const USAGE =
  'Usage: yarn setups --from "<moves>" --side white|black [--band 1400] [--engines 4] [--setup-moves 10] [--our-moves 3] [--board-moves 3] [--plies 24] [--line-floor 0.02] [--sketches N] [--top 30] [--estimate] [--out report.md]';

type ReportLimits = Pick<
  Limits,
  'setupMoves' | 'ourMoves' | 'boardMoves' | 'sacrifices' | 'maxPlies' | 'lineFloor' | 'sketches'
>;

const points = (score: number) => (score * 100).toFixed(1);

async function main() {
  const { flags } = readCommand({
    usage: USAGE,
    names: 0,
    flags: {
      from: 'moves',
      side: COLORS,
      band: RATING_GROUPS,
      engines: 'count',
      // Not a 'limit': positions can repeat, so without an end these two may never stop.
      'setup-moves': 'whole',
      plies: 'whole',
      'our-moves': 'count',
      'board-moves': 'count',
      'line-floor': 'share',
      sketches: 'limit',
      top: 'limit',
      estimate: 'nothing',
      out: 'path',
    },
  });
  const { from: line, side, band = FIND_BAND, engines, top = 30, estimate = false, out } = flags;
  if (line === undefined || !side) throw new UsageError(USAGE);
  if (estimate && (flags['setup-moves'] !== undefined || flags['line-floor'] !== undefined))
    throw new UsageError(
      `--estimate plays no lines out, so it takes no --setup-moves or --line-floor\n${USAGE}`,
    );
  const defaults = estimate ? { ...LIMITS, ...LIVE_SETUP_LIMITS } : LIMITS;
  const limits: ReportLimits = {
    setupMoves: flags['setup-moves'] ?? defaults.setupMoves,
    ourMoves: flags['our-moves'] ?? defaults.ourMoves,
    boardMoves: flags['board-moves'] ?? defaults.boardMoves,
    sacrifices: defaults.sacrifices,
    maxPlies: flags.plies ?? defaults.maxPlies,
    lineFloor: flags['line-floor'] ?? defaults.lineFloor,
    sketches: flags.sketches ?? defaults.sketches,
  };
  const start = Chess.default();
  const report = (result: SetupResult) =>
    setupReport(start, line, side, band, limits, result, top, estimate);
  const host = await positionHost({ from: 'lichess', band }, engines);
  const input = { start: makeFen(start.toSetup()), line, side, answers: host.answers, limits };
  try {
    const result = await settleFind(
      host,
      () => (estimate ? estimateSetups(input) : findSetups(input)),
      // Each round's set-ups so far, complete ones only, so a long run can be read before it ends.
      (found) => {
        if (out && found.requests.length) writeFileSync(`${out}.partial`, report(found));
      },
    );
    write(report(result), out);
  } finally {
    host.stop();
  }
}

function setupReport(
  start: Chess,
  line: readonly Uci[],
  side: Color,
  band: number,
  limits: ReportLimits,
  { setups, board }: SetupResult,
  top: number,
  estimate: boolean,
): string {
  const rows = setups.slice(0, top).map((setup, rank) => {
    const into = [...line, ...setup.line];
    const mistakes = setup.mistakes
      .map(
        ({ uci, share, cost }) =>
          `${numberedAfter(start, into, [uci])} ${percent(share)} −${points(cost)}`,
      )
      .join(', ');
    // Shown at the set-up, with its likeliest mistake one step ahead, so the app's opponent doesn't reply.
    const shown = [...into, ...setup.mistakes.slice(0, 1).map(({ uci }) => uci)];
    const link = `[board](${siteUrl(positionHref(shown, into.length, side))})`;
    return `| ${rank + 1} | ${numberedAfter(start, line, setup.line)} ${link} | ${percent(setup.reach)} | ${percent(setup.trapped)} | ${points(setup.gain)} | ${points(setup.payoff)} | ${(setup.score * 1000).toFixed(1)} | ${points(setup.before)} | ${points(setup.entering)} | ${mistakes} |`;
  });
  return [
    `# Set-ups for ${side} after ${numberedAfter(start, [], line) || 'the start'}`,
    '',
    `lichess ${band} band. Board ${board === undefined ? '?' : points(board)} points. Routes up to ${limits.maxPlies} plies${estimate ? '' : `; up to ${limits.setupMoves} of our moves past the entering move`}, our candidates from Stockfish's top ${limits.boardMoves} at the board and top ${limits.ourMoves} past it${limits.sacrifices ? `, and the best ${limits.sacrifices} piece sacrifices at each` : ''}: the best move, any giving away under ${points(INACCURACY_LOSS)} points, and piece sacrifices that keep ${points(LIMITS.gambitFloor)} or more against best defence${estimate ? ` (the app tries Patricia's top ${LIVE_SETUP_LIMITS.patriciaMoves} at the board too, which Node can't run)` : `, lines rarer than ${percent(limits.lineFloor)} count as open`}. ${setups.length} set-ups with a payoff over ${points(LIMITS.minPayoff)} points.`,
    '',
    `Route: from the board, ending with our entering move, with a link to the set-up position in Opening Night. Set up: the chance the opponent's moves lead there. ${estimate ? 'Estimated from sketches alone, as the live list is: no lines are played out. Trapped: the summed share of the likely mistakes.' : 'Trapped: the share of lines ending above the baseline.'} Gain: payoff ÷ trapped, in points. Payoff: points over the baseline, the higher of the board's score and the score before our entering move. Score: set up × payoff, in thousandths. Before: our best-play score before the entering move. Entering: what our entering move gives away beside the best. Likely mistakes: replies 5%+ that lose 10+ points.`,
    '',
    '| # | Route | Set up | Trapped | Gain | Payoff | Score | Before | Entering | Likely mistakes |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

runScript(main);
