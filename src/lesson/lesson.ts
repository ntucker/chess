/**
 * The lesson file: everything Opening Night teaches about one opening, as one
 * static JSON file per opening (assets/lessons/<id>.lesson), read through `getLesson`.
 * `checkLesson` (./check.ts) tests every file; the importer
 * (scripts/import-study) runs it too, so a lesson that imports can't fail
 * in the app.
 *
 * The opening is one move tree keyed by position, never a list of fixed
 * lines: a position reached by two move orders is one entry, and its notes
 * apply however the learner got there. What the board can tell (which piece
 * stands on a square, whose turn it is, a move's SAN) is never stored.
 */
import type { Color, FileName, SquareName } from 'chessops/types';

/**
 * The format this code reads. A file with another number is refused.
 * 2: ideas lost `at: 'before'`; each holds in its note's position, or after its move.
 * 3: `source` became `sources`, since one lesson can draw on several, each with its license.
 * 4: a trap idea became a reference to a marked move (`MistakeIdea`, `LessonMove.mistake`).
 */
export const LESSON_FORMAT = 4;

/**
 * A move in UCI, like `g1f3`, with castling written as the king's two-square
 * move (`e1g1`), as `lineMove` in src/game/replay.ts records it.
 */
export type Uci = string;

/**
 * `I` is what a note can draw: a shipped lesson's `Idea`s, or the importer's
 * wider set before it turns traps into marked moves.
 */
export interface Lesson<I = Idea> {
  readonly format: typeof LESSON_FORMAT;
  /** Stable id, like `caro-kann`: what progress and links refer to. */
  readonly id: string;
  /** The opening's name, as the picker shows it. */
  readonly title: string;
  /** The side the learner plays: the study's side. */
  readonly side: Color;
  /**
   * The lesson of its side whose tree in the opening list holds this one: a
   * broader lesson whose guide reaches where this one's lines part from the
   * others (the Italian Game, for the Evans Gambit). Absent for an opening
   * the list shows on its own.
   */
  readonly branchOf?: string;
  /** Where the lesson starts, as a full FEN (usually the initial position). */
  readonly start: string;
  /** Where the content comes from, for credit: at least one, the main source first. */
  readonly sources: readonly LessonSource[];
  /** What `LessonMove.games` counts; absent when no move has counts. */
  readonly popularity?: Popularity;
  /** Exactly one variation has no parent: the opening itself. */
  readonly variations: Readonly<Record<VariationId, Variation>>;
  readonly positions: Readonly<Record<PositionKey, LessonPosition<I>>>;
  /**
   * It is read by a learner of the other side (./facing.ts), so the learner's traps in it are the
   * other side's mistakes. Only a lesson's part for them has it (./facingPart.ts), never a lesson file.
   */
  readonly facing?: true;
  /**
   * What an opened guide's walk (`guideWalk`, `sourceWalk`) is. Only a walk
   * has one, never a lesson file.
   */
  readonly walk?: {
    /**
     * The lesson it was cut from: the walk keeps a position's notes but only
     * the moves on its lines, so a `MistakeIdea` of its notes may name a mark
     * only this lesson's tree holds.
     */
    readonly of: Lesson;
    /**
     * Names its lines: a found set-up's walks in two lessons share one, so a
     * Practice run goes on where the learner's answer picks the lesson.
     */
    readonly id: string;
  };
}

/**
 * What a guide says position by position: its moves, notes and names. A lesson has it whole, and
 * its side's shared file has it at the positions several guides have moves for, and just around
 * them (./shared.ts); its part for the other side has it where a game of theirs gets to
 * (./facingPart.ts). Whatever reads this reads either; what follows a guide's lines takes a
 * `Lesson`, since it would take the end of the file's part for the end of a line.
 */
export type GuidePages<I = Idea> = Pick<
  Lesson<I>,
  'id' | 'title' | 'side' | 'variations' | 'popularity' | 'positions' | 'walk' | 'facing'
>;

export interface LessonSource {
  readonly title: string;
  readonly author: string;
  readonly url: string;
  /**
   * The license the source's text comes under, when it has one. Text adapted
   * from a share-alike source (Wikibooks: CC BY-SA 4.0) stays under it, so its
   * credit must name it.
   */
  readonly license?: License;
  /** A video, which notes taken from it link into (`Note.watch`). */
  readonly video?: true;
}

/**
 * Whether `url` is on `domain` or one of its subdomains: `en.wikibooks.org` is
 * on `wikibooks.org`. The app runs it too: Expo installs a WHATWG `URL` on
 * native (expo/src/winter/runtime.native.ts), so `hostname` is there.
 */
export const onDomain = ({ hostname }: URL, domain: string) =>
  hostname === domain || hostname.endsWith(`.${domain}`);

export interface License {
  /** Its short name, like `CC BY-SA 4.0`. */
  readonly name: string;
  readonly url: string;
}

/** The lichess opening explorer query behind `LessonMove.games`, and where the shares came from. */
export interface Popularity extends PopularitySources {
  /**
   * The explorer's rating bands, as each band's lowest rating, ascending
   * (like `[1000, 1200, 1400]`). The app maps the learner's setting onto them.
   */
  readonly ratingBands: readonly number[];
  /** The time controls counted, like `['blitz', 'rapid']`. */
  readonly speeds: readonly string[];
}

/** Where a lesson's shares came from: lichess's counts, and Maia's estimates where they are thin. */
export interface PopularitySources {
  /** When lichess gave the counts the import read, as ISO dates; absent when it read none. */
  readonly answered?: { readonly from: string; readonly to: string };
  /**
   * The explorer questions (one position in one band) the import found no
   * answer to: those count no games, and Maia estimates there. Past them the
   * import asks nothing, so more may be missing; 0 once the stats step
   * (`yarn stats`) has asked lichess everything the import reads.
   */
  readonly unanswered: number;
  /** The Maia network, by the rating it was trained on, that estimates each of `ratingBands` (`LessonMove.estimate`). */
  readonly maia: readonly number[];
}

/**
 * Which of `ratingBands` (`Popularity.ratingBands`, the entries of
 * `LessonMove.games`) counts for an opponent of `rating`: the highest band
 * starting at or below it (1500 reads the 1400 band), or the lowest band for a
 * rating below them all. An engine passes its estimated rating.
 */
export function ratingBandIndex(ratingBands: readonly number[], rating: number): number {
  const index = ratingBands.findLastIndex((band) => band <= rating);
  return Math.max(index, 0);
}

/** `data` as a lesson, refusing a file written in another format. */
export function readLesson(data: unknown): Lesson {
  const format = (data as { format?: unknown } | null)?.format;
  if (format !== LESSON_FORMAT) {
    throw new Error(`Lesson format ${String(format)} is not ${LESSON_FORMAT}; update the app`);
  }
  // Trusted beyond the format: checkLesson tests every shipped file.
  return data as Lesson;
}

/** A variation's id, like `advance-c5`. */
export type VariationId = string;

/** A named subtree of the opening, like "Advance Variation". */
export interface Variation {
  /**
   * A name that stands alone: a sub-line's starts with its group's, as in
   * "Advance Variation: Tal Variation". Where the group shows too, the app
   * drops it (`nameWithin` in select.ts).
   */
  readonly name: string;
  /** The variation this one branches from; absent for the opening itself. */
  readonly parent?: VariationId;
}

/** A position's FEN without the move counters, so transpositions meet (`positionKey`). */
export type PositionKey = string;

export interface LessonPosition<I = Idea> {
  /**
   * The variation this position belongs to: the idea card's subtitle. Where
   * the study reaches one position in several chapters, the first chapter's.
   */
  readonly variation: VariationId;
  /**
   * The guide's moves here for the side to move (the candidate moves), book
   * moves first, then in study order. A move whose resulting position has no
   * entry in `Lesson.positions` ends its line there. The importer writes no
   * entry for a line's last position (a study's comment there is a note on
   * the move into it) unless notes about the position itself land there, and
   * then this is empty.
   */
  readonly moves: readonly LessonMove<I>[];
  /** What is worth knowing about this position however it was reached. */
  readonly notes?: readonly Note<I>[];
  /**
   * How many lichess games reached this position, one count per entry of
   * `Lesson.popularity.ratingBands`, in the same order: the explorer's own
   * total, which counts moves the guide doesn't list. Absent means not
   * measured, not zero.
   */
  readonly games?: readonly number[];
  /**
   * The games here are one person's, the same in every band (`personLesson`). Never in a lesson's file.
   * Copied wherever `games` is, or a few games read as too thin to count.
   */
  readonly byPerson?: true;
  /**
   * White's expected score here (0 to 1) under best play, by Stockfish's full
   * search: what a set-up's payoff counts from, at the set-up, before its
   * entering move and at the board (`SetupScores` in
   * src/opportunity/setups.ts), which are for the side that set it up, so
   * `1 - bestPlay` for Black (`scoreFor`). Absent means not searched.
   */
  readonly bestPlay?: number;
  /**
   * This position is a set-up for the side that just moved
   * (docs/plans/opportunities.md, Definition): a reply its opponent plays
   * often here is a mistake, marked on that move. How its lines end in each
   * rating band, so transpositions share it and both colors' lessons read it.
   */
  readonly setup?: SetupMeasure;
}

/**
 * How a set-up's lines end, for the side that set it up: the share that
 * reach a concrete advantage or the game's end (`won`), their mean score
 * (`score`, 0 where none do), and on the other lines, the mean of what that
 * side's own moves after the set-up give away beside the best (`cost`). The
 * other lines' share is `1 - won`. `setupPayoff` (src/opportunity/setups.ts)
 * turns one band's into a payoff from any board.
 */
export interface SetupEnds<T = number> {
  readonly won: T;
  readonly score: T;
  readonly cost: T;
}

/** A set-up's ends as a lesson stores them: one value per entry of `Lesson.popularity.ratingBands` in each field. */
export interface SetupMeasure extends SetupEnds<readonly number[]> {
  /**
   * The lines from the set-up as the importer walks them (`Setup.lines` in
   * src/opportunity/setups.ts), each rating band's walk merged: the
   * opportunity guide's tree (docs/plans/opportunity-guide.md). They are not
   * the guide's moves, so the lesson's candidate list, clean runs, opponent
   * and marks don't read them, and they stay inside the set-up rather than in
   * `positions`, since the walk's own extent (where it cut a line) is part of
   * what they say, up to an answer that reaches another set-up storing lines:
   * they end there, and readers go on with that set-up's own (`setupTree`).
   * Past the set-up the guide shows only the parts that lead to a trap, and
   * an opened guide's walk (`guideWalk`) plays its rows, taking their counts
   * from here; a saved or found set-up's walk (`sourceWalk`) reads none.
   */
  readonly lines?: SetupNode;
  /** One person's games count on its lines (`personLesson`), and in its `won`. Never in a lesson's file. */
  readonly byPerson?: true;
  /**
   * What the opportunity guide calls the set-up, in a few plain words (at most
   * `MAX_SETUP_NAME_WORDS`), like "Pin that backfires". Written by the
   * importer's AI with `idea` (scripts/import-study/explain/setups.ts).
   */
  readonly name?: string;
  /** Who wrote `name`, where that isn't who wrote `idea`: another writer did, or there is no idea. */
  readonly namedBy?: AiWriter;
  /**
   * Why the set-up works: the trap it lays and the pieces that make it work,
   * drawn as its `ideas`, checked on the set-up's board like a move's note. A
   * `generated` note, since no guide explains the set-up.
   */
  readonly idea?: Note;
}

export const MAX_SETUP_NAME_WORDS = 5;

/**
 * A position on a set-up's lines. Whose turn it is the board tells: the side
 * to move at the set-up errs, the other punishes. Example: the Stafford's
 * 5.d3 Bc5 holds White's replies 6.Be2, 6.Bg5 (a mistake, with its cost) and
 * more, each followed by the one move Black's lines play there.
 */
export interface SetupNode {
  /**
   * The erring side's turn: the replies the walk played that some band plays
   * `RARE_SHARE` or more of its games at a position it doesn't find thin, the
   * most played first, and the set-up's best defence (`isBestDefence`). The punishing side's: the one move the lines play, or
   * none where the line stops.
   */
  readonly moves: readonly SetupMove[];
  /** The games reaching this position (`LessonPosition.games`): on the erring side's turn only, always. */
  readonly games?: readonly number[];
  /** The games here are one person's (`LessonPosition.byPerson`). */
  readonly byPerson?: true;
  /**
   * The side to move has a forced mate (`mate`) or another concrete advantage
   * (`won`), which its move, where listed, takes. Only on the punishing
   * side's turn. Absent: the board tells (checkmate, the game over), else the
   * line is open.
   */
  readonly end?: 'mate' | 'won';
  /**
   * White's best-play score here (`LessonPosition.bestPlay`): only after the
   * set-up's best defence, the first move of its full search, which is how a
   * reader tells that defence.
   */
  readonly bestPlay?: number;
}

/** A move on a set-up's lines. */
export interface SetupMove {
  readonly uci: Uci;
  /** Its games (`LessonMove.games`): the erring side's moves only, always; the punishing side's never carry counts. */
  readonly games?: readonly number[];
  /**
   * Maia's share of it in each band (the network nearest the band's ratings,
   * `maiaForBand`), on an erring position fewer than `MIN_GAMES` of some
   * band's games reach: such a band's share (`bandShare`) reads it, since a
   * share of so few games says nothing.
   */
  readonly estimate?: readonly number[];
  /** What it gives away (`Mistake.cost`), where it is a mistake: the erring side's moves only. */
  readonly cost?: number;
  /** The position after it; absent where the line stops with it. */
  readonly then?: SetupNode;
}

/**
 * Whether `move`, a reply at a set-up, is its best defence: the one after
 * which its lines hold `bestPlay`.
 */
export const isBestDefence = (move: SetupMove) => move.then?.bestPlay !== undefined;

/** Whether a clean run accepts the learner's `move`: a book move, or an opened guide's (`guided`). */
export const playsAsBook = (move: LessonMove) => move.book === true || move.guided === true;

/** `measure`'s ends in the rating band at index `band`. */
export const bandEnds = ({ won, score, cost }: SetupMeasure, band: number): SetupEnds => ({
  won: won[band],
  score: score[band],
  cost: cost[band],
});

/** `side`'s best-play score at `position` (`LessonPosition.bestPlay` is White's), where searched. */
export const bestPlayFor = (
  position: Pick<LessonPosition, 'bestPlay'> | undefined,
  side: Color,
): number | undefined => {
  const white = position?.bestPlay;
  return white === undefined || side === 'white' ? white : 1 - white;
};

/** `lesson`'s positions with each move as `edit` makes it. */
export function mapMoves(
  lesson: GuidePages,
  edit: (move: LessonMove, key: PositionKey) => LessonMove,
): Record<PositionKey, LessonPosition> {
  return Object.fromEntries(
    Object.entries(lesson.positions).map(([key, entry]) => [
      key,
      { ...entry, moves: entry.moves.map((move) => edit(move, key)) },
    ]),
  );
}

export interface LessonMove<I = Idea> {
  readonly uci: Uci;
  /**
   * The guide recommends this move, or the importer picked it where the guide recommends none.
   * Only the learner's moves are book moves.
   */
  readonly book?: boolean;
  /**
   * The book move comes from an opportunity (docs/plans/opportunities.md),
   * not the guide: the finder's tree writer added or booked it
   * (`writeFinds` in ./finds.ts), on the way to a cue or punishing it. It
   * plays as any book move does, and is labelled as an opportunity's move
   * so the learner can tell it from the guide's line. Only on book moves.
   */
  readonly found?: boolean;
  /**
   * An opened opportunity's guide plays this learner's move where the book
   * plays another or none (`guideWalk`, `sourceWalk`): a run inside that opportunity plays
   * it as a book move does, and it is labelled an opportunity's. Only an
   * opportunity's walk has one, never a lesson file.
   */
  readonly guided?: boolean;
  /** How the study rates this move among the good ones (a "choice guide"). */
  readonly risk?: Risk;
  /**
   * How many lichess games played this move here, one count per entry of
   * `Lesson.popularity.ratingBands`, in the same order. Absent means not
   * measured, not zero.
   */
  readonly games?: readonly number[];
  /**
   * Maia's share of it in each band (`maiaForBand`), on a position fewer than
   * `MIN_GAMES` of some band's games reach (`LessonPosition.games`): such a
   * band's share (`bandShare`) reads it, since a share of so few games says
   * nothing.
   */
  readonly estimate?: readonly number[];
  /**
   * Its share of the games where it is played, by the one source that
   * measured a saved or found set-up (`SavedSetup.source`), in place of
   * `games`, since sources never mix: only that set-up's walk has one
   * (`sourceWalk`), never a lesson file.
   */
  readonly share?: number;
  /** What this move does: shown when it is previewed or played. */
  readonly notes?: readonly Note<I>[];
  /** This move is a mistake the other side can punish: a trap for the side that plays it. */
  readonly mistake?: Mistake;
}

/**
 * A marked mistake: the move it marks, then its stored `line` or else the
 * guide's moves after it (`mistakeLine` in ./mistakes.ts), are the line where
 * the other side punishes it. Read by the side that plays it, a trap; by the
 * other, an opportunity. Each field is absent until measured: a trap migrated
 * from a guide has only its verdict, and its `line` where the guide would
 * play another.
 */
export interface Mistake {
  /**
   * How much the move gives away: the mover's expected score (0 to 1) before
   * it, less after it, by Stockfish's full search. At least `MISTAKE_LOSS`
   * (src/analysis/quality.ts), except on a trap a study drew (one with a
   * `verdict`): a practical trap can give away less than a mistake.
   */
  readonly cost?: number;
  /**
   * What knowing the punishment is worth, one value per entry of
   * `Lesson.popularity.ratingBands` (`gainIfKnown` in src/opportunity/gain.ts).
   */
  readonly gain?: readonly number[];
  /** A short title for the list of opportunities. */
  readonly name?: string;
  /**
   * The guide's verdict on the line's last position, or Stockfish's where the
   * guide's was two steps off and Stockfish still finds the trap
   * (scripts/import-study/engineCheck.ts). `losesMaterial`: the side that
   * errs ends at least two points worse off, or mated.
   */
  readonly verdict?: Evaluation | 'losesMaterial';
  /**
   * The moves of the line after this one, each a guide move at its position,
   * stored only where the guide's choice rule (`guideOrder` in ./mistakes.ts)
   * from this move would play another line, or go on past its end; absent,
   * the line is that rule's. Example: in White's lesson, a marked 15...Qe7 with
   * the line 16.Ng5 Qf6 17.Qh7#, where Black's most played reply to 16.Ng5 is 16...Qxg5.
   */
  readonly line?: readonly Uci[];
}

export const RISKS = ['safe', 'balanced', 'sharp'] as const;
export type Risk = (typeof RISKS)[number];

/** One study comment, rewritten (or a book move's idea, `generated`): a short sentence and what can be drawn. */
export interface Note<I = Idea> {
  /** The sentence shown, at most `MAX_NOTE_WORDS` words, in plain language. */
  readonly text: string;
  /** The study's own words, shown behind "more". */
  readonly original?: string;
  /**
   * Written by the importer's AI where no guide explains a book move
   * (scripts/import-study/explain), so no study author stands behind it.
   * The app says so; such a note has no `original`.
   */
  readonly generated?: true;
  /**
   * The AI model that wrote the text and chose its ideas (the importer's own
   * ideas on the same move may join them, and a text reworded over a wrong
   * claim keeps the ideas it had), on every note an AI step of the
   * importer wrote: a rewritten comment, or a `generated` note. The app
   * credits it on a `generated` note only, since a rewritten comment is the
   * study's analysis. Absent on notes no model wrote, and on ones corrected
   * by a model nobody recorded.
   */
  readonly model?: AiModel;
  /** The effort `model` was set to; absent where the importer didn't set or keep it. */
  readonly effort?: AiEffort;
  /** What the board draws; none means the note is text only. */
  readonly ideas?: readonly I[];
  /** Where a video among the lesson's sources explains what the note says. */
  readonly watch?: VideoMoment;
}

export const MAX_NOTE_WORDS = 20;

/** A moment in a video the lesson credits. */
export interface VideoMoment {
  /** The video: the `url` of one of `Lesson.sources` that is a `video`. */
  readonly video: string;
  /** Seconds from its start. */
  readonly at: number;
}

/** A link that starts `video` at `at`, by YouTube's `t` parameter (check.ts holds video sources to one YouTube video with no start of its own). */
export function momentUrl({ video, at }: VideoMoment): string {
  const url = new URL(video);
  url.searchParams.set('t', `${at}s`);
  return url.href;
}

/** `seconds` as a video player shows it: 312 is "5:12", 3725 is "1:02:05". */
export function clockTime(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * The AI models the importer asks (scripts/import-study/convert/ask.ts),
 * each with the name the app credits. Add a new model here before importing
 * with it; keep an old one while any lesson file still cites it.
 */
export const AI_MODELS = {
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-opus-5-5': 'Claude Opus 5.5',
  'claude-fable-5-2': 'Claude Fable 5.2',
  'claude-opus-5-6': 'Claude Opus 5.6',
  'gpt-6.3-astra': 'GPT-6.3 Astra',
} as const;
export type AiModel = keyof typeof AI_MODELS;

/** How hard a model can be set to think, by the names Claude's and Codex's command lines share. */
export const AI_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];

/** Who writes with AI, and what a note credits (`Note.model`, `Note.effort`). */
export interface AiWriter {
  readonly model: AiModel;
  /** Its command line's default when absent. */
  readonly effort?: AiEffort;
}

/**
 * The AI the app credits `note` to: only a note it wrote from nothing, since a
 * rewritten study comment is the study's analysis, so its model stays in the
 * data only.
 */
export const creditedWriter = ({
  generated,
  model,
  effort,
}: Note<unknown>): AiWriter | undefined => (generated && model ? { model, effort } : undefined);

/** What a note shows: something drawn on the board, only an evaluation badge, or text alone. */
export type NoteShows = 'drawn' | 'badge' | 'text';

export const noteShows = <I extends { readonly type: string }>(
  ideas: readonly I[] = [],
): NoteShows =>
  ideas.some((idea) => idea.type !== 'evaluation') ? 'drawn' : ideas.length > 0 ? 'badge' : 'text';

/**
 * Something the board can draw. An idea in a position's notes is checked in
 * that position, and one in a move's notes in the position after the move.
 */
export type Idea =
  Purpose | Pressure | Plan | Threat | MistakeIdea | Line | Structure | Imbalance | EvaluationIdea;

/** What one piece does to its targets. The piece is the one on `from`. */
export interface Purpose {
  readonly type: 'purpose';
  readonly from: SquareName;
  readonly relation: Relation;
  readonly targets: readonly SquareName[];
}

/**
 * - `attacks`: an enemy piece stands on the target, and the piece attacks it.
 * - `defends`: a friendly piece stands on the target, and the piece attacks it.
 * - `controls`: the piece attacks the target square, whatever is on it.
 * - `checks`: the target is the enemy king, and the piece attacks it.
 * - `pins`: the piece is a line piece attacking an enemy piece on the target,
 *   and the next piece behind it is that side's king or worth more.
 * - `blocks`: the piece shields the target from an enemy line piece, or stands
 *   right in front of an enemy pawn on the target.
 * - `aims`: the piece is a line piece whose line reaches the target once the
 *   pieces between are gone, and at least one piece is between ("x-ray").
 */
export const RELATIONS = [
  'attacks',
  'defends',
  'controls',
  'checks',
  'pins',
  'blocks',
  'aims',
] as const;
export type Relation = (typeof RELATIONS)[number];

/**
 * Several pieces of `side` bearing on one target, against its defenders.
 * Pieces lined up behind each other on one line (a battery) all count.
 */
export interface Pressure {
  readonly type: 'pressure';
  readonly side: Color;
  readonly target: SquareName;
  /** Every piece of `side` bearing on the target: at least two. */
  readonly attackers: readonly SquareName[];
  /** Every piece of the other side bearing on the target. */
  readonly defenders: readonly SquareName[];
}

/**
 * Moves one side wants, in order, ignoring the other side's replies. Routes
 * are applied one after another on one board; the other side's pieces stay.
 */
export interface Plan {
  readonly type: 'plan';
  readonly side: Color;
  readonly routes: readonly Route[];
  /** Squares the plan aims for: each a route's end or attacked from one. */
  readonly goals?: readonly SquareName[];
}

export interface Route {
  readonly from: SquareName;
  readonly to: SquareName;
  /**
   * At most how many of its own moves the piece needs, 1 to 4 (default 1). It
   * may capture only on `to`. A king route of two squares from its starting
   * square is castling.
   */
  readonly moves?: number;
}

/**
 * What `side` does next if it is ignored. When `side` is not to move, the
 * threat is read as if the other side passed.
 */
export interface Threat {
  readonly type: 'threat';
  readonly side: Color;
  readonly move: Uci;
  /**
   * The study's move for the other side against the threat: played now when
   * that side is to move (prevention), or after the threat when `side` is to
   * move (reply). Only its legality is checked, so show it as advice.
   */
  readonly answer?: Uci;
}

/**
 * A trap the note warns of: `move`, the side to move's marked mistake
 * (`LessonMove.mistake`), which the guide lists here. The marker and the
 * guide's moves after it hold the rest (`mistakeLine` in ./mistakes.ts).
 */
export interface MistakeIdea {
  readonly type: 'mistake';
  readonly move: Uci;
}

/** A short line with both sides' moves that is not a trap, and its verdict. */
export interface Line {
  readonly type: 'line';
  readonly moves: readonly Uci[];
  readonly verdict: Evaluation;
}

/** Pawn-structure features of `side`'s pawns (or files half-open for it). */
export interface Structure {
  readonly type: 'structure';
  readonly side: Color;
  readonly features: readonly StructureFeature[];
}

/** The features that name squares, and those that name files. */
export const SQUARE_FEATURES = [
  'isolatedPawn',
  'backwardPawn',
  'passedPawn',
  'pawnChain',
  'weakSquare',
  'outpost',
] as const;
export const FILE_FEATURES = ['doubledPawns', 'openFile', 'halfOpenFile', 'pawnMajority'] as const;
export type FileFeature = (typeof FILE_FEATURES)[number];

/** The rules for each kind are in ./pawns.ts. */
export type StructureFeature =
  | {
      readonly kind: (typeof SQUARE_FEATURES)[number];
      readonly squares: readonly SquareName[];
    }
  | {
      readonly kind: FileFeature;
      readonly files: readonly FileName[];
    }
  /** A pawn move that strikes at an enemy pawn. */
  | { readonly kind: 'pawnBreak'; readonly move: Uci };

/**
 * An imbalance in `side`'s favor: both bishops against fewer, more material,
 * or more space (more squares in the opponent's half its pawns attack, see
 * `spaceSquares` in ./pawns.ts).
 */
export interface Imbalance {
  readonly type: 'imbalance';
  readonly side: Color;
  readonly kind: ImbalanceKind;
}

export const IMBALANCE_KINDS = ['bishopPair', 'material', 'space'] as const;
export type ImbalanceKind = (typeof IMBALANCE_KINDS)[number];

/** Who is better, as the study judges it. */
export interface EvaluationIdea {
  readonly type: 'evaluation';
  readonly value: Evaluation;
}

/** The study's evaluation glyphs: = ⩲ ± +- ⩱ ∓ -+. */
export const EVALUATIONS = [
  'equal',
  'whiteSlightly',
  'whiteClearly',
  'whiteWinning',
  'blackSlightly',
  'blackClearly',
  'blackWinning',
] as const;
export type Evaluation = (typeof EVALUATIONS)[number];
