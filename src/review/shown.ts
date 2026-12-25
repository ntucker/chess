/**
 * What the review shows, worked out from the page's own state (`screen.ts`)
 * and the game as judged so far (`line.ts`): the board, the move card, the
 * graph, the scoresheet and the headline all read it. Pure, so the gallery
 * and the tests show a review from made-up searches as the page does from
 * the store's.
 */
import type { BookLabel } from '@/analysis/quality';
import { finalOnly } from '@/evaluation/evaluation';
import { captures } from '@/game/material';
import { analyze, type Color, placeDests, replay } from '@/game/replay';
import type { Lesson, Uci } from '@/lesson/lesson';
import { bookMovesAt } from '@/lesson/select';

import { gameAccuracy } from './accuracy';
import { compareMove } from './comparison';
import type { JudgedLine, Searches } from './line';
import { guideAnswer, hiddenElsewhere, hiddenUntil, momentAt, type MomentOf } from './retry';
import { moments, nextMoment, tally } from './review';
import { type ReviewScreen, sideAt } from './screen';
import { learnerLeft, type Theory } from './theory';

/** No book moves at a position. */
const NO_BOOK: ReadonlyMap<Uci, BookLabel> = new Map();

/** What `shownReview` reads. */
export interface ShownReviewOf {
  readonly game: JudgedLine;
  /** The side line offered (`offeredLine`), from the start of the game. */
  readonly side?: JudgedLine;
  /** The learner's side. */
  readonly learner: Color;
  /** Whether the game was played in Practice: only there does a mistake hide the other moves for a retry. */
  readonly practice: boolean;
  /** The lesson whose guide the game is compared with, as its screen plays it (`playedLesson`). */
  readonly lesson?: Lesson;
  /** The game against that guide (`gameTheory`). */
  readonly theory?: Theory;
  /** Whether leaving that guide is a moment to retry (`learnerLeft`): the learner chose or studied its lesson. */
  readonly studied?: boolean;
  readonly screen: ReviewScreen;
  /** What the store has of the positions the learner's tries reach. */
  readonly searches: Searches;
}

/** What the review shows at `screen`, but for the guide's list, which the lesson's hooks make (`useReview`). */
export function shownReview({
  game,
  side,
  learner,
  practice,
  lesson,
  theory,
  studied,
  screen,
  searches,
}: ShownReviewOf) {
  const { ply } = screen;
  const at = side && sideAt(screen);
  /** The line whose move the board shows, the side line or the game, and that move's ply from the start. */
  const stepped = side && at !== undefined ? { line: side, ply: ply + at } : { line: game, ply };
  const leftAt = theory && studied ? learnerLeft(theory, learner, game.book) : undefined;
  // The board's ply after each moment's move.
  const shownMoments = moments(game.judged, learner, leftAt).map((move) => move + 1);

  /** The guide's book moves where the move leading to `line.plies[target]` was played. */
  const bookBefore = (line: JudgedLine, target: number) =>
    lesson && target > 0 ? bookMovesAt(lesson, line.keys[target - 1]) : NO_BOOK;
  const triesAt = (target: number) =>
    (screen.tries.get(target) ?? []).map((uci) => [...game.lines[target - 1], uci]);
  /** The moment `view` shows. */
  function momentOf(view: MomentOf['screen']) {
    const tried = triesAt(view.ply);
    return momentAt({
      game: game.input,
      moves: game.judged,
      learner,
      practice,
      leftAt,
      book: bookBefore(game, view.ply),
      // The guide's move is the answer only where the learner left it.
      guide:
        lesson && leftAt !== undefined && view.ply - 1 === leftAt
          ? guideAnswer(lesson, game.lines[leftAt])
          : undefined,
      screen: view,
      tryAnalyses: tried.map((line) => finalOnly(searches.analysis(line))),
      tryFailed: tried.map((line) => !!searches.error(line)),
    });
  }

  /**
   * The positions whose answer has been shown, by Show best or a try that passed at a move from
   * there. Each counts for the position: a game that comes back to it shows the answer there too.
   */
  const answered = new Set(
    [...screen.shown, ...screen.tries.keys()]
      .filter((target) => momentOf({ ...screen, ply: target, board: undefined }).revealed)
      .map((target) => game.keys[target - 1]),
  );
  /** Until when each move of the game hides the other moves from its position. */
  const hiding = game.judged.map((move, n) =>
    hiddenUntil(move, {
      learner,
      leftAt,
      before: game.final[n],
      revealed: !practice || answered.has(game.keys[n]),
    }),
  );
  /**
   * The positions whose answer a move of the game still hides, each with until when for any other
   * move played from there: a side line's that comes to it another way, or the game's own.
   */
  const hiddenIn = new Map(
    hiding.flatMap((until, n) => (until ? [[game.keys[n], hiddenElsewhere(until)] as const] : [])),
  );

  const moment = momentOf({
    ...screen,
    shown: answered.has(game.keys[ply - 1]) ? new Set(screen.shown).add(ply) : screen.shown,
  });
  const tryLines = triesAt(ply);

  // The line the board shows and the positions along it: the side line's, at a moment the one
  // before its move and what's played there (its retry's), or the game's to `ply`.
  const retrying = moment.board === 'retry';
  const retried = moment.shownMove && [...game.lines[ply - 1], moment.shownMove];
  const [shownLine, shownPlies] = retried
    ? [retried, replay(retried)]
    : [stepped.line.lines[retrying ? ply - 1 : stepped.ply], stepped.line.plies];
  // The board's position in them. A shown move that isn't legal there stops the replay short
  // of it, and the board shows the last position reached.
  const shownAt = Math.min(shownLine.length, shownPlies.length - 1);
  const current = analyze(shownPlies[shownAt]);

  // The position the move card's moves are played from: before the board's move.
  const pointedFrom = stepped.line.plies[stepped.ply - 1]?.fen;
  // What the side that played the board's move may play in its place; none on a retry, whose
  // board is already back before the move, or before the game's first move.
  const boardMove =
    retrying || pointedFrom === undefined || !current.move
      ? undefined
      : { before: pointedFrom, move: current.move };
  const placed = boardMove && placeDests(boardMove.before, current.fen, boardMove.move);

  /** The move leading to `line.plies[target]` beside Stockfish's top moves there. */
  const compared = (line: JudgedLine, target: number) =>
    compareMove(line.input, target, learner, bookBefore(line, target));
  const accuracy = (color: Color) =>
    gameAccuracy(game.judged, game.final, game.book, color, game.failed);
  return {
    plies: game.plies,
    ply,
    /** Each move as judged so far: `moves[n]` leads to `plies[n + 1]`. */
    moves: game.judged,
    /** How far Stockfish's analysis of each position has got: `analyses[n]` is of `plies[n]`. */
    analyses: game.analyses,
    /** Whether the guide recommends each move. */
    book: game.book,
    pointed: screen.pointed,
    visited: screen.visited,
    dwelt: screen.dwelt,
    stepped,
    /** The position the board shows (`shownLine`), with what the board needs (`analyze`). */
    current,
    /** The moves to the position the board shows: the game's to `ply`, at a moment its retry's, or the side line's. */
    shownLine,
    /** What each side is up and has taken by the position the board shows (`captures`). */
    captures: captures(shownPlies, shownAt),
    /** The position the move card's moves are played from, which a row pointed at previews a move on, and `instead` plays them on. */
    pointedFrom,
    /** The move the board shows and the position before it, where another may be played in its place. */
    boardMove,
    /**
     * Who may drag on the board, and where: on a retry, the learner; else the side to move, and
     * the side that played the board's move, another in its place (`placeDests`).
     */
    drag: {
      movableColor: retrying ? learner : placed ? ('both' as const) : current.turn,
      dests: { ...current.dests, ...placed },
    },
    /**
     * The learner's side line, while the board shows it or the game's
     * position it left (`from`): each of its moves judged, and while on it,
     * the move shown (`at`, from 1).
     */
    side: side && {
      from: ply,
      /** Its moves, from its first, each with its name and how it's judged so far. */
      moves: side.judged
        .slice(ply)
        .map((move) => ({ ...move, san: side.plies[move.ply + 1].move!.san })),
      at,
      /** The move the board shows, while on it. */
      shown:
        at === undefined
          ? undefined
          : {
              move: side.judged[stepped.ply - 1],
              san: side.plies[stepped.ply].move!.san,
              comparison: compared(side, stepped.ply),
            },
    },
    /** The board's ply after each of the learner's moments, in game order. */
    moments: shownMoments,
    /** The ply Next moment shows: after the earliest moment not visited yet. */
    nextMoment: nextMoment(shownMoments, screen.visited),
    /** The moment shown: what retrying it shows (`momentAt`). */
    moment,
    /** The moves to the position after each of its tries. */
    tryLines,
    /** Why the search after the latest try there gave up, when it did. */
    tryFailure: tryLines.length ? searches.error(tryLines.at(-1)!) : undefined,
    /** Until when the move the board shows, the game's or the side line's, keeps the other moves from its position hidden. */
    hidden: moment.hidden ?? hiddenIn.get(stepped.line.keys[stepped.ply - 1]),
    /** The positions whose answer is still hidden. */
    hiddenKeys: [...hiddenIn.keys()],
    /** Whether the game's next move from `target` is a moment to retry whose answer is still hidden. */
    hiddenNextAt: (target: number) => hiding[target] === 'until retry',
    /** The game's move shown beside Stockfish's top moves there (`compareMove`); none at the start. */
    comparison: ply > 0 ? compared(game, ply) : undefined,
    /**
     * The game against the lesson's guide: where it stopped following it
     * (`gameTheory`) and the move shown's `GuideStep` (none at the start).
     * None without a guide to compare with.
     */
    theory: theory && {
      departure: theory.departure,
      step: ply > 0 ? theory.steps[ply - 1] : undefined,
    },
    /**
     * Why a search the label of the move leading to position `target` of the
     * line `stepped` needs gave up, when one did: that move shows Try again.
     */
    failure: stepped.line.failure,
    tally: { white: tally(game.judged, 'white'), black: tally(game.judged, 'black') },
    /** Each side's accuracy (`gameAccuracy`). */
    accuracy: { white: accuracy('white'), black: accuracy('black') },
  };
}

/** What the review shows (`shownReview`). */
export type ShownReview = ReturnType<typeof shownReview>;
