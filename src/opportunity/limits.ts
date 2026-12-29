/**
 * The floors and caps the finder walks by, in one place, so the report
 * (piece B of docs/plans/opportunities.md) can tune them. The cost floor is
 * not one of them: a mistake is a reply over `MISTAKE_LOSS`, the limit the
 * app labels by, so every opportunity's first move labels as a mistake or a
 * blunder.
 */
import { RARE_SHARE } from '@/lesson/select';

export interface Limits {
  /** A reply played under this share of the position's games is not screened. */
  readonly shareFloor: number;
  /**
   * The walk goes on only from positions at least this share of games reach,
   * counted along the move order it arrived by: the walk is best-first by one
   * path's reach, so it can't wait for the reach over every way in (`reachOf`)
   * that a find reports.
   */
  readonly reachFloor: number;
  /** The walk goes at most this many plies past where the finder opens. */
  readonly maxPlies: number;
  /** An expected score (0 to 1) at or above this is winning. */
  readonly winScore: number;
  /** Act III may end once the punishing side is this many points of material up, and winning. */
  readonly materialUp: number;
  /** Act III ends after at most this many of the punishing side's moves. */
  readonly payoffMoves: number;
  /** A find is kept where Act III ends with the punishing side's expected score at least this. */
  readonly keepScore: number;
  /** A gain is an estimate where the replies it measures cover under this share of the cue's games. */
  readonly estimateCoverage: number;
  /**
   * A mistake whose gain (expected score per game at the cue, `gainIfKnown`)
   * is under this is no find, unless the gain is an estimate: nearly everyone
   * finds its punishment, so knowing it is worth nothing.
   */
  readonly minGain: number;
  /** Set-ups: the punishing side's moves keep its score against best defence at this or more (its best move always counts). */
  readonly gambitFloor: number;
  /**
   * Set-ups: how many of Stockfish's top moves are the punishing side's
   * candidates. Its positions are searched for that many (`Answers.analysis`).
   */
  readonly ourMoves: number;
  /**
   * Set-ups: at the board, where the punishing side moves (every route's
   * first move), how many of Stockfish's top moves are its candidates; only
   * more than `ourMoves` changes anything. A search ranking that many names
   * them, and each is kept by the usual rule, judged by the board's own
   * sketch, or by a sketch after it where that doesn't list it.
   */
  readonly boardMoves: number;
  /**
   * Set-ups: how many of Patricia's top moves at the board, where the
   * punishing side moves, are its candidates too, judged as `boardMoves`'s
   * are: Patricia finds gambits Stockfish ranks low (London 5...Nc6 6.Qb3).
   * 0 for none.
   */
  readonly patriciaMoves: number;
  /**
   * Set-ups: at each of the punishing side's positions, how many of its
   * piece sacrifices, the best by a short search of them alone, are
   * candidates too, judged as `boardMoves`'s are: Stockfish ranks most below
   * its top moves, even one that few opponents answer well. 0 for none.
   */
  readonly sacrifices: number;
  /** Set-ups: a line still open after this many of the punishing side's moves past the entering move gains nothing. */
  readonly setupMoves: number;
  /** Set-ups: a line rarer than this, from the set-up, counts as open (not converted). */
  readonly lineFloor: number;
  /** Set-ups: a set-up is listed with a payoff over this. */
  readonly minPayoff: number;
  /**
   * Set-ups: the most positions the walk sketches, in its order; past it, it
   * asks for no more and reports itself cut short (`SetupResult.cut`). It
   * grows with the board's candidates past `ourMoves`: an estimate walks
   * nearest first, so each first move takes its share of every ply. The
   * positions past an added sacrifice (`sacrifices`) don't count here: they
   * have as many of their own.
   */
  readonly sketches: number;
}

/**
 * The least expected score (0 to 1) a gambit lesson's mistake may leave the
 * learner: about two pawns down. The Stafford's 5...Ne4 leaves 0.31. The
 * importer's engine check holds gambit lessons to it, and the set-up finder
 * holds our own moves on the way to a set-up to it (`Limits.gambitFloor`).
 */
export const GAMBIT_FLOOR = 0.3;

/**
 * How much better (in expected score, 0 to 1) another of our moves must do
 * on a set-up's lines than the guide's for the walk to play it there instead
 * (docs/plans/opportunities.md, Our moves): 5 points.
 */
export const GUIDE_MARGIN = 0.05;

export const LIMITS: Limits = {
  // The share under which the list calls a reply rare.
  shareFloor: RARE_SHARE,
  // Reach counts from the first move over every game, so a lesson's share
  // shrinks it: the whole Stafford is about 13% of 1.e4 e5 games. At 0.01 the
  // Stafford walk missed 8.Ke1 Qh4+ and 7.g3 Nxg3, both on its guide.
  reachFloor: 0.005,
  maxPlies: 24,
  // About 3.8 pawns on lichess's curve (`evaluationFromScore` in src/engine/uci.ts).
  winScore: 0.8,
  materialUp: 3,
  payoffMoves: 6,
  // Clearly better, short of winning.
  keepScore: 0.6,
  estimateCoverage: 0.5,
  // Only the recaptures nearly everyone finds (gain 0 in the Stafford; the
  // next gain up is 0.03). Not 0.05, the inaccuracy limit: gain measures only
  // the reply at the cue, so a trap whose hard move comes later gains little
  // there yet is real (6.Bc4 Bc5 7.O-O Nxf2 in the Stafford gains 0.04).
  minGain: 0.01,
  gambitFloor: GAMBIT_FLOOR,
  ourMoves: 3,
  boardMoves: 3,
  patriciaMoves: 0,
  sacrifices: 0,
  setupMoves: 10,
  lineFloor: 0.02,
  // The live list's floor: one point.
  minPayoff: 0.01,
  sketches: Infinity,
};

/**
 * The live set-up estimate's sketch budget (`Limits.sketches`), which
 * `useSetupFinder` owns: a run starts with this many (more where the board
 * has more candidates than `ourMoves`) and each "Search deeper" adds as many
 * again. From 6.Qa4 in the London, the top three set-ups
 * (6...Be7 7.Ba6, 6...Qd7 7.Bb5, 6...Bd6 7.Bg3 Ne4 8.Ba6) settle after 75
 * sketches, of 278 for all 6 plies; from 5...Nc6 all 6 plies took about 2,500
 * sketches and 12 minutes in a browser.
 */
export const LIVE_SETUP_SKETCHES = 100;

/**
 * The live set-up estimate's other limits: routes of at most 6 plies, and
 * wider candidates for the first move than the importer's, since in the
 * opening Stockfish's top moves are often within a point or two and its third
 * is near arbitrary: its top 5, and Patricia's top 5. A trial with both at
 * every one of our turns found London 5...Nc6 6.Qb3 (payoff 12.1 points,
 * about three times the best before; Stockfish ranks it 4th) and Italian
 * 3...Bc5 4.d4 (16.6; not in Stockfish's top 5), both first moves from the
 * board. Past the board it stays at the top 3: our candidates multiply the
 * positions to sketch, since our moves don't thin a route's reach, and with
 * the top 5 everywhere the first 300 sketches from the Italian board found 1
 * set-up, against 16 with the top 3. The two best sacrifices are tried at
 * every one of our turns, since few are worth trying: over 8 boards the
 * engine searched 19% longer, from 2% in quiet openings to 85% in a
 * middlegame full of sacrifices, and no set-up was lost. To be set again, with the budget, after timing
 * it on a phone (piece M).
 */
export const LIVE_SETUP_LIMITS: Partial<Limits> = {
  maxPlies: 6,
  boardMoves: 5,
  ourMoves: 3,
  patriciaMoves: 5,
  sacrifices: 2,
};
