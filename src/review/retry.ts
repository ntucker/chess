/**
 * Retrying a moment. In a game played in Practice, at the learner's move
 * worth another go, the review hides Stockfish's moves until a try beats
 * the move or Show best shows the answer; any other game's review shows
 * everything at once. Example: after 7...Qxb2, a blunder, Retry puts the
 * board back one move; the try 7...Nc6 is Stockfish's best, so it passes and
 * the moves show.
 * Pure, like the rest of the review: worked out from the page's state
 * (`screen.ts`), the moves and the final analyses in the store.
 */
import { type BookLabel, engineVerdict, type ReviewQuality } from '@/analysis/quality';
import type { FinalAnalysis, MoveChange } from '@/evaluation/evaluation';
import { type Color, lastStep, parsePosition, playMove } from '@/game/replay';
import type { Lesson, PositionKey, Uci } from '@/lesson/lesson';
import { variationHref } from '@/lesson/openings';
import { bookLabel, guideMoveVariation, lineKeys } from '@/lesson/select';

import { isFine, labelInstead, lostBy, type ReviewInput, type ReviewMove } from './review';
import type { ReviewScreen } from './screen';

/** A try at a moment, labelled as it would be played in place of the game's move (`labelInstead`), or why it isn't yet. */
export type Try = { readonly uci: Uci; readonly san: string } & (
  | {
      /** The position it reaches is still being searched (`waiting`), or the search gave up. */
      readonly status: 'waiting' | 'failed';
    }
  | {
      readonly status: 'judged';
      readonly quality: ReviewQuality;
      /** The expected score it gives away beside Stockfish's best (`lostBy`); none for a book move. */
      readonly loss?: number;
      /** How it changes the position for the learner beside Stockfish's best, where that's known. */
      readonly change?: MoveChange;
      /** Whether it beats the game's move: see `passes`. */
      readonly passed: boolean;
    }
);

/**
 * What a moment hides until a try passes or Show best: the guide's move at
 * the move that left it, else Stockfish's best.
 */
export interface Answer {
  readonly uci: Uci;
  readonly san: string;
  readonly quality: BookLabel | 'best';
  /** At the guide's move: what the lesson says it does, and where "Practice this line" opens it. */
  readonly guide?: GuideAnswer;
}

/** The guide's move where the learner left it, as the lesson holds it. */
export interface GuideAnswer {
  readonly uci: Uci;
  /** The guide's own move (`book`), or one an opportunity's line adds (`opportunity`). */
  readonly quality: BookLabel;
  /** The lesson's idea note for the move, if it has one. */
  readonly note?: string;
  /** Where "Practice this line" opens the lesson: at the variation the move leads into. */
  readonly practice: ReturnType<typeof variationHref>;
}

/** The guide's first book move in the position after `line`, as the answer where the learner left the guide there. */
export function guideAnswer(lesson: Lesson, line: readonly Uci[]): GuideAnswer | undefined {
  const key = lineKeys(line).at(-1)!;
  const position = lesson.positions[key];
  const first = position?.moves.find(bookLabel);
  return (
    first && {
      uci: first.uci,
      quality: bookLabel(first)!,
      note: first.notes?.[0]?.text,
      // A book move is only found at an entry, so `position` is one.
      practice: variationHref(
        lesson.id,
        guideMoveVariation(lesson, position, lastStep([...line, first.uci]).key),
      ),
    }
  );
}

/**
 * Whose move an answer labelled `quality` is, to go before "move": the
 * guide's, an opportunity's, or Stockfish's best, in the middle of a sentence
 * (`within`) or at its start.
 */
export const ANSWER_OWNERS = {
  book: { within: "the guide's", start: "The guide's" },
  opportunity: { within: "an opportunity's", start: "An opportunity's" },
  best: { within: "Stockfish's", start: "Stockfish's" },
} as const satisfies Record<Answer['quality'], { within: string; start: string }>;

/** What a moment shows: everything the panel, the board and the actions need to retry it. */
export interface Moment {
  /** Whether the game was played in Practice: the only review with Retry and Show best, where a moment hides its answer. */
  readonly practice: boolean;
  /** Whether Retry does something: at a move to retry in Practice, while the board isn't already waiting for a try. */
  readonly canRetry: boolean;
  /** The answer at a move to retry, once the position before it is searched: Show best's in Practice, shown at once elsewhere. */
  readonly answer?: Answer;
  /**
   * At the learner's move, whether a try has passed, its answer was shown (`answered`)
   * or the game wasn't Practice: the comparison shows, and Show best is disabled.
   */
  readonly revealed: boolean;
  /** Until when Stockfish's moves stay hidden: at the learner's move, none once revealed (`hiddenUntil`). */
  readonly hidden?: HiddenUntil;
  /** The tries at this moment, oldest first. */
  readonly tries: readonly Try[];
  /** The first try waiting for its search, which goes before the review's own. */
  readonly searching?: number;
  /** What the board shows (`ReviewScreen.board`): `game` for the game's move, `side` for a side line. */
  readonly board: Exclude<NonNullable<ReviewScreen['board']>, object> | 'game' | 'side';
  /** The move the board shows played in place of the game's: the latest try, or the answer. */
  readonly shownMove?: Uci;
  /** The label badged on the board's last move: the game's move's, the try's or the answer's; none during a retry. */
  readonly badge?: ReviewQuality;
  /**
   * The game's move, drawn as a danger arrow beside a revealed try or answer,
   * while its piece still stands where it moved from: not after a try with the same piece.
   */
  readonly arrow?: Uci;
  /**
   * Once revealed, the line "Play on from here" starts from: the game's moves
   * before this one, then in its place the try or answer the board shows,
   * else the latest try that passed, else the answer.
   */
  readonly playOn?: readonly Uci[];
}

/** What `momentAt` reads. */
export interface MomentOf {
  /** The game, as the review judges it: its positions, their final analyses and the rest. */
  readonly game: ReviewInput;
  /** The moves as judged (`reviewMoves`). */
  readonly moves: readonly ReviewMove[];
  readonly learner: Color;
  /** Whether the game was played in Practice: only there does a moment hide its answer for a retry. */
  readonly practice: boolean;
  /** The ply of the move where the learner left the guide (`learnerLeft`). */
  readonly leftAt?: number;
  /** The guide's book moves in the position before the move shown, with their labels: a try among them passes. */
  readonly book: ReadonlyMap<Uci, BookLabel>;
  /** At the move where the learner left the guide, the guide's move there. */
  readonly guide?: GuideAnswer;
  readonly screen: Pick<ReviewScreen, 'ply' | 'tries' | 'board'>;
  /** Whether the answer in the position before the move has been shown, here or at another move from there. */
  readonly answered: boolean;
  /** The final analysis of the position after each try at `screen.ply`, where the store has one. */
  readonly tryAnalyses: readonly (FinalAnalysis | undefined)[];
  /** Whether the search after each try gave up. */
  readonly tryFailed: readonly boolean[];
}

/**
 * The moment at `screen.ply`: whether it can be retried, its tries judged,
 * its answer, and whether Stockfish's moves are hidden. A move that was fine
 * (best, good, book) or was the opponent's shows its comparison at once and
 * has nothing to retry, as does every move of a game not played in Practice.
 */
export function momentAt({
  game,
  moves,
  learner,
  practice,
  leftAt,
  book,
  guide,
  screen,
  answered,
  tryAnalyses,
  tryFailed,
}: MomentOf): Moment {
  const { ply } = screen;
  const move = ply > 0 ? moves[ply - 1] : undefined;
  const { plies } = game;
  const before = ply > 0 ? game.analyses[ply - 1] : undefined;
  const board = screen.board ?? 'game';
  // The side line has nothing to retry: its moves are the learner's own.
  if (typeof board === 'object') return { ...NOTHING, practice, board: 'side' };
  if (!move || move.mover !== learner) {
    return { ...NOTHING, practice, board, badge: move?.quality };
  }
  const sanOf = (uci: Uci) => playMove(parsePosition(plies[ply - 1].fen)!, uci)?.san ?? uci;
  /** `uci` played in place of the game's move, labelled as anywhere else it shows (`labelInstead`). */
  const instead = (uci: Uci, after?: FinalAnalysis) =>
    labelInstead(game, ply - 1, { uci, book: book.get(uci), after });
  const tries = (screen.tries.get(ply) ?? []).map((uci, n): Try => {
    const san = sanOf(uci);
    const after = tryAnalyses[n];
    const label = instead(uci, after);
    if (label.quality === undefined) {
      // Its search gave up, or it can't be played there.
      const failed = tryFailed[n] || label.status === 'failed';
      return { uci, san, status: failed ? 'failed' : 'waiting' };
    }
    return {
      uci,
      san,
      status: 'judged',
      quality: label.quality,
      loss: lostBy(label),
      // A book move's label needs no search, but its line can say how it scores.
      change: before && engineVerdict(before, after, uci, learner, learner)?.change,
      passed:
        label.status === 'book' ||
        (label.status === 'judged' && passes(label.quality, label.after, move)),
    };
  });
  const retryable = retries(move, leftAt);
  const best = before?.lines[0].uci;
  const answerUci = guide?.uci ?? best;
  const answer: Answer | undefined =
    retryable && before && answerUci
      ? { uci: answerUci, san: sanOf(answerUci), quality: guide?.quality ?? 'best', guide }
      : undefined;
  const passed = tries.filter((tried) => tried.status === 'judged' && tried.passed);
  const revealed = !practice || answered || passed.length > 0;
  const latest = tries.at(-1);
  const onBoard =
    board === 'try' && latest
      ? { uci: latest.uci, quality: latest.status === 'judged' ? latest.quality : undefined }
      : board === 'answer'
        ? answer && { uci: answer.uci, quality: instead(answer.uci).quality }
        : undefined;
  const searching = tries.findIndex(({ status }) => status === 'waiting');
  const shownPasses =
    onBoard && (board === 'answer' || passed.some(({ uci }) => uci === onBoard.uci));
  const correction = revealed
    ? shownPasses
      ? onBoard.uci
      : (passed.at(-1)?.uci ?? answer?.uci)
    : undefined;
  return {
    practice,
    canRetry: practice && !!answer && board !== 'retry',
    answer,
    revealed,
    hidden: hiddenUntil(move, { learner, leftAt, before, revealed }),
    tries,
    searching: searching === -1 ? undefined : searching,
    board,
    shownMove: onBoard?.uci,
    badge: board === 'game' ? move.quality : onBoard?.quality,
    arrow: onBoard && revealed ? arrowBeside(plies[ply].move?.uci, onBoard.uci) : undefined,
    playOn:
      correction === undefined
        ? undefined
        : [...plies.slice(1, ply).flatMap(({ move }) => (move ? [move.uci] : [])), correction],
  };
}

/** The game's move `game` as an arrow beside `played`, unless `played` moved its piece away. */
const arrowBeside = (game: Uci | undefined, played: Uci) =>
  game && game.slice(0, 2) !== played.slice(0, 2) ? game : undefined;

/**
 * Until when the move shown keeps the other moves from its position hidden: until a retry of it
 * passes or Show best (`until retry`), until that is done at the game's move they'd give the answer
 * to (`until found`), or until the game's move is judged.
 */
export type HiddenUntil = 'until retry' | 'until found' | 'until judged';

/**
 * Until when the game's `move` hides the other moves from its position: none for the opponent's,
 * a fine one, or once the answer there is `revealed`, as it always is outside Practice. `before`
 * is that position's final analysis.
 */
function hiddenUntil(
  move: ReviewMove,
  {
    learner,
    leftAt,
    before,
    revealed,
  }: {
    readonly learner: Color;
    readonly leftAt: number | undefined;
    readonly before: FinalAnalysis | undefined;
    readonly revealed: boolean;
  },
): HiddenUntil | undefined {
  if (revealed || move.mover !== learner) return undefined;
  // A move not judged yet may turn out one to retry.
  if (!retries(move, leftAt)) return move.status === 'waiting' ? 'until judged' : undefined;
  return before ? 'until retry' : 'until judged';
}

/** The answers a game still hides. */
export interface HiddenAnswers {
  /**
   * The positions whose answer a move of the game still hides, each with until when for any other
   * move played from there: a side line's that comes to it another way, or the game's own. The
   * retry is at the move that hides it, not there, so none reads `until retry`.
   */
  readonly positions: ReadonlyMap<PositionKey, HiddenUntil>;
  /** The plies of the moves to retry whose answer is still hidden. */
  readonly toRetry: ReadonlySet<number>;
}

/** The answers the game still hides. `keys` are its positions', so an answer shown once is shown wherever its position comes back. */
export function hiddenAnswers({
  game,
  moves,
  keys,
  learner,
  practice,
  leftAt,
  answered,
}: Pick<MomentOf, 'game' | 'moves' | 'learner' | 'practice' | 'leftAt'> & {
  readonly keys: readonly PositionKey[];
  /** The positions whose answer has been shown, at any move of the game from there. */
  readonly answered: ReadonlySet<PositionKey>;
}): HiddenAnswers {
  const positions = new Map<PositionKey, HiddenUntil>();
  const toRetry = new Set<number>();
  for (const move of moves) {
    const key = keys[move.ply];
    const until = hiddenUntil(move, {
      learner,
      leftAt,
      before: game.analyses[move.ply],
      revealed: !practice || answered.has(key),
    });
    if (until === 'until retry') {
      positions.set(key, 'until found');
      toRetry.add(move.ply);
    } else if (until && !positions.has(key)) {
      // Not over `until found`: judging this move wouldn't show an answer a retry still hides.
      positions.set(key, until);
    }
  }
  return { positions, toRetry };
}

/** A moment with nothing to retry. */
const NOTHING = { canRetry: false, revealed: false, tries: [] } as const;

/** Whether the learner's `move` is worth retrying: one that isn't `isFine`, or the move that left the guide. */
const retries = (move: ReviewMove, leftAt: number | undefined) =>
  move.ply === leftAt || (move.status === 'judged' && !isFine(move.quality));

/**
 * Whether a try labelled `quality`, scoring `score` (the learner's expected
 * score, 0 to 1), beats the game's `move`: it's best or good, and better
 * than the move was. (`momentAt` passes the guide's move, labelled book, without asking.)
 */
const passes = (quality: ReviewQuality, score: number, move: ReviewMove) =>
  isFine(quality) && move.status === 'judged' && score > move.after;
