/**
 * An opportunity in a lesson (piece E of docs/plans/opportunities.md): the
 * cue, where the side the learner plays answers the other side's marked
 * mistake, and the payoff after it. All of it is derived from the lesson and
 * the game's moves; what each mode shows of it is `guidance.ts`'s.
 */
import { type Color, keyTurn, playLine, readPositionKey } from '@/game/replay';

import { type GuidePages, playsAsBook, type PositionKey, type Uci } from './lesson';
import { followedMoves, mistakeLine } from './mistakes';
import type { ReplyChoice } from './opponent';
import { type GuideMoveOf, guideMoveAt } from './select';

/** A game's line, with the guides at each of its positions (`guidesAlong` in ./guides.ts). */
export interface GuidedLine {
  /** The learner's side. */
  readonly side: Color;
  readonly line: readonly Uci[];
  /** Its positions' keys (`lineKeys`). */
  readonly keys: readonly PositionKey[];
  /** `guides[n]` speak for `keys[n]` and the move played there. */
  readonly guides: readonly (readonly GuidePages[])[];
}

/** Move `n` of `guided`'s line as a guide there has it (`guideMoveAt`), undefined where none does. */
export const guidedMove = (
  { line, keys, guides }: GuidedLine,
  n: number,
): GuideMoveOf | undefined =>
  n < line.length ? guideMoveAt(guides[n], keys[n], line[n]) : undefined;

/**
 * A cue the line reached: the other side played a marked mistake, and the
 * learner's side is to punish it. Example: in the Stafford, after 5.d3 Bc5
 * 6.Bg5, the cue is the position before Black's 6...Nxe4.
 */
export interface ReachedCue {
  /** The guides at the position the mistake was played in. */
  readonly guides: readonly GuidePages[];
  /** How many moves of the line lead to the cue: the mistake is the line's move `ply - 1`. */
  readonly ply: number;
  /** The position the mistake was played in. */
  readonly before: PositionKey;
  /** The position after the mistake, where the learner answers it. */
  readonly key: PositionKey;
  /** The mistake, the punishing reply, then the payoff's moves (`mistakeLine`). */
  readonly line: readonly Uci[];
  /** How many moves of `line` the game plays, from the mistake on: at least 1. */
  readonly followed: number;
  /** The game's move at the cue, once played. */
  readonly tried?: Uci;
  /**
   * `tried` punishes the mistake: it is the line's reply, or a move the guide
   * books at the cue (the finder books every reply it accepts, except at a
   * mark the study already made), or an opened guide's move there
   * (`guided`). Where a clean Practice run can reach the cue, the line's
   * reply is booked too (`checkLesson`), so a found move keeps the run
   * clean; elsewhere the run is no longer clean anyway. False until a move
   * is tried; read it with `tried`.
   */
  readonly found: boolean;
  /**
   * Where `line`'s payoff was missed, once the answer is found: the index in
   * `line` of the learner's move that the game replaced by one the guide
   * doesn't book. Example: after the Berlin's 6.Bc4? Qa5+ 7.Nc3, 7...Qd8
   * misses 7...Qxe5, `line[3]`.
   */
  readonly missedPayoff?: number;
}

/**
 * The latest cue the line reached within its first `shownMoves` moves: a guide
 * move with a `mistake` marker played by the side the learner doesn't play.
 * It needs no note naming the mark, but its line needs the punishing
 * reply. A mistake of the learner's own side is a trap (`LandedTrap` in
 * src/lesson/view.ts), not a cue.
 */
export function lineCue(guided: GuidedLine, shownMoves: number): ReachedCue | undefined {
  const { side, line, keys, guides } = guided;
  const books = (n: number) => {
    const played = guidedMove(guided, n);
    return !!played && playsAsBook(played.move);
  };
  for (let n = shownMoves - 1; n >= 0; n--) {
    if (keyTurn(keys[n]) === side) continue;
    const played = guidedMove(guided, n);
    if (!played?.move.mistake) continue;
    const moves = mistakeLine(played.guide, keys[n], played.move);
    // A mark the guide gives no punishing reply has nothing to find.
    if (moves.length < 2) continue;
    const tried = line.at(n + 1);
    const followed = followedMoves(moves, line, n);
    // From the mistake on, the line's odd moves are the learner's: the answer, then the payoff's.
    // A payoff is missed when, past the answer, the learner played a move of their own in its
    // place (the game goes on there) that the guide doesn't book as just as good.
    const payoffTurn = followed >= 3 && followed % 2 === 1 && followed < moves.length;
    const missed = payoffTurn && n + followed < line.length && !books(n + followed);
    return {
      guides: guides[n],
      ply: n + 1,
      before: keys[n],
      key: keys[n + 1],
      line: moves,
      followed,
      tried,
      found: tried !== undefined && (tried === moves[1] || books(n + 1)),
      ...(missed && { missedPayoff: followed }),
    };
  }
  return undefined;
}

/**
 * The lesson opponent's choice through the payoff: at each position of the
 * cue's line, the line's move, so the payoff the learner plays is the one
 * the line teaches, whatever the opponent's band plays most there. Off the
 * line, the band's most played. Example: past 15...Qe7 16.Ng5 Qf6, where
 * the band's most played reply to 16.Ng5 is 16...Qxg5, it plays 16...Qf6.
 */
export function payoffReplies(cue: ReachedCue): ReplyChoice {
  const steps = Array.from(playLine(cue.line, readPositionKey(cue.before)));
  const next = new Map(cue.line.map((uci, n) => [steps[n].key, uci]));
  return (replies, keys) => {
    const uci = next.get(keys.at(-1)!);
    return replies.find(({ move }) => move.uci === uci) ?? replies[0];
  };
}

/**
 * Act III, the payoff, with the board `ply` moves in: still to come at the
 * cue, being played, played to the line's end, or none (the line ends at
 * the reply).
 */
export type PayoffStage = 'ahead' | 'playing' | 'done' | 'none';

/** The ply the game reaches along `cue`'s line: that of the last of its moves the game plays. */
export const followedTo = (cue: ReachedCue): number => cue.ply - 1 + cue.followed;

export function payoffAt(cue: ReachedCue, ply: number): PayoffStage {
  if (cue.line.length <= 2) return 'none';
  if (ply === cue.ply) return 'ahead';
  return ply >= cue.ply - 1 + cue.line.length ? 'done' : 'playing';
}

/**
 * The three acts of the cue the board is in, as Explore's headline tells
 * them beside every hint: I Setup (reached), II Your cue (`replied` once the
 * line's reply is played: a move off the line ends the acts), III Payoff.
 */
export interface Acts {
  readonly cue: ReachedCue;
  readonly replied: boolean;
  readonly payoff: PayoffStage;
}
