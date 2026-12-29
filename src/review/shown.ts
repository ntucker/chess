/**
 * What the review shows, worked out from the page's own state (`screen.ts`)
 * and what Stockfish has found so far (`Searches`): the board, the move card, the
 * graph, the scoresheet and the headline all read it. Pure, so the gallery
 * and the tests show a review from made-up searches as the page does from
 * the store's.
 */
import type { BookLabel, BookLabels } from '@/analysis/quality';
import { finalOnly } from '@/evaluation/evaluation';
import { captures } from '@/game/material';
import { analyze, type Color, placeDests, replay } from '@/game/replay';
import { bookMoves, type LessonStretch } from '@/lesson/guides';
import type { Lesson, Uci } from '@/lesson/lesson';
import { guideAt, isOpenings } from '@/lesson/openings';
import { bookMovesAt } from '@/lesson/select';

import { gameAccuracy } from './accuracy';
import { compareMove } from './comparison';
import { type JudgedLine, judgeLine, type Line, lineOf, type Searches, sideLineOf } from './line';
import { guideAnswer, hiddenAnswers, momentAt, type MomentOf } from './retry';
import { moments, nextMoment, tally } from './review';
import { offeredLine, type ReviewScreen, sideAt } from './screen';
import { gameTheory, learnerLeft } from './theory';

/** No book moves at a position. */
const NO_BOOK: ReadonlyMap<Uci, BookLabel> = new Map();

/** What `shownReview` reads. */
export interface ShownReviewOf<Guide extends LessonStretch = LessonStretch> {
  /** The game's moves, from the starting position. */
  readonly moves: readonly Uci[];
  /** The learner's side. */
  readonly learner: Color;
  /** Whether the game was played in Practice: only there does a mistake hide the other moves for a retry. */
  readonly practice: boolean;
  /** The guides the game is compared with, those it goes through and the openings before them, as the lesson's screen plays them (`playedGuides`): their moves are book. */
  readonly guides?: readonly Guide[];
  /** The guides the side line offered goes through; without them, those the game was in where it left. */
  readonly sideGuides?: readonly Guide[];
  /** The game's book moves where no `guides` say them. */
  readonly book?: BookLabels;
  /** Whether leaving the guide of `lesson` is a moment to retry (`learnerLeft`): the learner chose or studied it. */
  readonly studied?: (lesson: Lesson) => boolean;
  readonly screen: ReviewScreen;
  /** What Stockfish has found of the game, its side lines and the learner's tries. */
  readonly searches: Searches;
}

/** The review at `screen`: its `view`, but for the guide's list, which the lesson's hooks make (`useReview`). */
export function shownReview<Guide extends LessonStretch>({
  moves,
  learner,
  practice,
  guides = [],
  sideGuides: loadedGuides,
  book = [],
  studied = () => false,
  screen,
  searches,
}: ShownReviewOf<Guide>) {
  const { ply } = screen;
  // A side line leaves the game at `ply`: it never gets to the guides the game goes on in.
  const sideGuides = loadedGuides ?? guides.filter((guide) => guide.ply <= ply);
  const judge = (line: Line, through: readonly LessonStretch[], given: BookLabels) =>
    judgeLine(line, through.length ? bookMoves(through, line.moves, line.keys) : given, searches);
  const game = judge(lineOf(moves), guides, book);
  const offered = offeredLine(screen);
  // Its own moves aren't the ones `book` labels.
  const side = offered && judge(sideLineOf(moves, ply, offered), sideGuides, book.slice(0, ply));
  const at = side && sideAt(screen);
  /** The line whose move the board shows, the side line or the game, and that move's ply from the start. */
  const stepped = side && at !== undefined ? { line: side, ply: ply + at } : { line: game, ply };
  const guidesIn = (line: JudgedLine) => (line === side ? sideGuides : guides);
  // The openings are no guide to leave.
  const taught = guides.filter(({ lesson }) => !isOpenings(lesson));
  const theory = gameTheory(taught, game.moves, game.keys);
  const leftAt =
    theory && learnerLeft(theory, learner, game.book, (n) => studied(guideAt(taught, n)!.lesson));
  // The board's ply after each moment's move.
  const shownMoments = moments(game.judged, learner, leftAt).map((move) => move + 1);

  /** The guide's book moves where the move leading to `line.plies[target]` was played. */
  const bookBefore = (line: JudgedLine, target: number) => {
    const guide = guideAt(guidesIn(line), target - 1);
    return guide ? bookMovesAt(guide.lesson, line.keys[target - 1]) : NO_BOOK;
  };
  const triesAt = (target: number) =>
    (screen.tries.get(target) ?? []).map((uci) => [...game.lines[target - 1], uci]);
  /** The moment `view` shows, its answer `shown` already or not. */
  function momentOf(view: MomentOf['screen'], shown: boolean) {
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
        leftAt !== undefined && view.ply - 1 === leftAt
          ? // The learner left the guide the game was in there.
            guideAnswer(guideAt(guides, leftAt)!.lesson, game.lines[leftAt])
          : undefined,
      screen: view,
      answered: shown,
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
      .filter(
        (target) =>
          momentOf({ ...screen, ply: target, board: undefined }, screen.shown.has(target)).revealed,
      )
      .map((target) => game.keys[target - 1]),
  );
  const hiding = hiddenAnswers({
    game: game.input,
    moves: game.judged,
    keys: game.keys,
    learner,
    practice,
    leftAt,
    answered,
  });

  const moment = momentOf(screen, answered.has(game.keys[ply - 1]));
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
  /** The side line as the strip and the move card show it. */
  function sideShown(line: JudgedLine) {
    const played = line.judged
      .slice(ply)
      .map((move) => ({ ...move, san: line.plies[move.ply + 1].move!.san }));
    return {
      from: ply,
      /** Its moves, from its first, each with its name and how it's judged so far. */
      moves: played,
      at,
      /** The move the board shows, while on it. */
      shown:
        at === undefined
          ? undefined
          : { move: played[at - 1], comparison: compared(line, stepped.ply) },
    };
  }
  const accuracy = (color: Color) =>
    gameAccuracy(game.judged, game.final, game.book, color, game.failed);
  const view = {
    plies: game.plies,
    ply,
    /** Each move as judged so far: `moves[n]` leads to `plies[n + 1]`. */
    moves: game.judged,
    /** How far Stockfish's analysis of each position has got: `analyses[n]` is of `plies[n]`. */
    analyses: game.analyses,
    /** Whether the guide recommends each move. */
    book: game.book,
    pointed: screen.pointed,
    /** The position the board shows (`shownLine`), with what the board needs (`analyze`). */
    current,
    /** The moves to the position the board shows: the game's to `ply`, at a moment its retry's, or the side line's. */
    shownLine,
    /**
     * The line "Play on from here" starts from: to the position the board shows. None at the
     * game's start, on a retry, whose move is still to find, or where the game is over.
     */
    playOnFrom: retrying || current.result || !shownLine.length ? undefined : shownLine,
    /** The line Explore opens the board after: to the position shown. None on a retry, whose answer that board lists. */
    exploreFrom: retrying ? undefined : shownLine,
    /** What each side is up and has taken by the position the board shows (`captures`). */
    captures: captures(shownPlies, shownAt),
    /** The position the move card's moves are played from, which a row pointed at previews a move on, and `instead` plays them on. */
    pointedFrom,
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
    side: side && sideShown(side),
    /** The board's ply after each of the learner's moments, in game order. */
    moments: shownMoments,
    /** The ply Next moment shows: after the earliest moment not visited yet. */
    nextMoment: nextMoment(shownMoments, screen.visited),
    /** The moment shown: what retrying it shows (`momentAt`). */
    moment,
    /** Why the search after the latest try there gave up, when it did. */
    tryFailure: tryLines.length ? searches.error(tryLines.at(-1)!) : undefined,
    /** Until when the move the board shows, the game's or the side line's, keeps the other moves from its position hidden. */
    hidden:
      // The move to retry says so itself; any other move takes the reason of its position.
      moment.hidden === 'until retry'
        ? moment.hidden
        : hiding.positions.get(stepped.line.keys[stepped.ply - 1]),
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
    /** Why a search the label of the move the board shows needs gave up, when one did: it shows Try again. */
    failure: stepped.line.failure(stepped.ply),
    tally: { white: tally(game.judged, 'white'), black: tally(game.judged, 'black') },
    /** Each side's accuracy (`gameAccuracy`). */
    accuracy: { white: accuracy('white'), black: accuracy('black') },
  };
  return {
    /** What the panel and the board read. */
    view,
    // The rest is for the hook alone, to pick the next search and play moves.
    /** The game, and the side line offered (`offeredLine`) from the start of the game, as judged so far. */
    judged: { game, side },
    /** The line and the ply the move stepper is at. */
    stepped,
    /** The guide that move was played in; none where it was in none. */
    playedIn: guideAt(guidesIn(stepped.line), Math.max(stepped.ply - 1, 0)),
    /** The moves to the position after each of the moment's tries. */
    tryLines,
    /** The answers still hidden (`hiddenAnswers`). */
    hiding,
    /** The move the board shows and the position before it, where another may be played in its place. */
    boardMove,
  };
}

/** What the review shows (`shownReview`). */
export type ShownReview = ReturnType<typeof shownReview>['view'];
