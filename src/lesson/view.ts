/**
 * The facts the lesson screen shows about the position on the board: where
 * it stands in the guide, its candidate moves, the notes for the idea card,
 * which moves were guide moves, a trap the line fell into and a cue it
 * reached (`lessonView`);
 * and what the learner's pointer previews (`preview`): a candidate, an
 * opportunity's set-up, or a row of an opened opportunity's guide. Facts and
 * the preview rule only: what a mode or switch hides is ./guidance.ts.
 *
 * `lessonView` replays the line, so the screen memoizes it on its inputs;
 * `preview` is cheap enough to run as the pointer moves.
 */
import type { SquareName } from 'chessops/types';

import type { Drag } from '@/board/pointer';
import { dropMove, keyTurn, sanAt, shownMove } from '@/game/replay';
import { bandRatings } from '@/lichess/explorer';
import type { MaiaRating } from '@/maia/ratings';
import type { Opponent } from '@/opponent/opponent';
import type { LiveShares } from '@/opportunity/walk';
import type { GuessedMoves } from '@/profile/habits';
import { gamesIn, playedAt } from '@/profile/moves';
import type { NamedPerson, PersonGames } from '@/profile/person';

import { type LinePlace, linePlace } from './cleanRun';
import { facingAfter, facingAt, type FacingGuides, type FacingMove, facingMoves } from './facing';
import type { FacingPart } from './facingPart';
import { type GuidedLine, lineCue, type ReachedCue } from './cue';
import { type GameGuides, guideAlone, guidesAfter, guidesAlong, type GuideSource } from './guides';
import type { GuidePages, Idea, Lesson, PositionKey, Uci } from './lesson';
import { type BoardNote, boardNote, followedMoves, type Trap } from './mistakes';
import { namedMoves, type Names, namesAny, nextMoves } from './named';
import { isDrawn, playedLastElsewhere } from './otherOrder';
import {
  type Candidate,
  candidatesAgainst,
  explorerBand,
  guideMove,
  likelyMoves,
  lineKeys,
  lineVariation,
  type TheirReplies,
  type VariationOf,
} from './select';

/**
 * A note where it stands, as the board shows it (`boardNote`): `after` is
 * the note's position, or the position after the note's move, where its
 * ideas hold; `before` is the position the move was played in, absent for a
 * position's own note.
 */
export interface NotePlace {
  /** The guide it is from, which places the moves it names (`noteParts`). */
  readonly lesson: GuidePages;
  readonly note: BoardNote;
  readonly after: PositionKey;
  /** Where the move this note is on was played from; none on a note about its position. */
  readonly before?: PositionKey;
  /**
   * What leads its words where the move it is on isn't the one just played: on
   * an earlier card's note (`GiveawayNote`; none at the start), "On 4.Bxc6";
   * on one written for another order (`playedLastElsewhere`), "If 2…d5 came last".
   */
  readonly lead?: string;
}

/** A note to show, and what it gives away. */
export interface ShownNote extends NotePlace {
  /** The moves it names or draws, either side's, and the squares it names (`namedMoves`). */
  readonly names: Names;
  /**
   * It names a move the learner's side plays next from `after` (`nextMoves`),
   * which Practice tests, so Practice holds it until that move is played. On
   * `LessonView.card`, where a note of the position before shows as news of
   * the learner's move, it is tested at the card's position instead.
   * Example: the Berlin's note on 4.Bxc6, "retake with dxc6"; after 1.e4 c5
   * 2.Nf3 d6 3.Bc4, the note warning that 3...Bg4 loses to Bxf7+.
   */
  readonly givesAway: boolean;
}

/** A note of an earlier Practice card (`practiceCard`) that gave a move away there (`ShownNote.givesAway`). */
export interface GiveawayNote extends ShownNote {
  /** The card it was on: the position after `ply` moves. */
  readonly ply: number;
  /**
   * Whether it names the learner's next moves at each ply from its card (index
   * 0) to the board. Example: the Berlin's note on 4.Bxc6, "retake with dxc6",
   * names them until 4...dxc6: `[true, false]` there.
   */
  readonly holds: readonly boolean[];
}

/**
 * A trap the line fell into: its tempting move and the punishing reply are
 * played. The rest of its sequence is only played back.
 */
export interface LandedTrap {
  readonly trap: Trap;
  /** The note that holds the trap, for its card. The tempting move is played in its `after`. */
  readonly note: NotePlace;
  /** Where in the line the tempting move is: `line[ply]`. */
  readonly ply: number;
  /** The position after the punishing reply, where the trap lands. */
  readonly landed: PositionKey;
  /** How many of its moves the line plays, from the tempting move on; the line leaves it after them. */
  readonly movesPlayed: number;
}

export interface LessonViewInput {
  /** The lesson the page names at the board's position. */
  readonly lesson: Lesson;
  /** The guides the game of `line` goes through, `lesson` the one shown here (`shownLesson`): `lesson`'s alone unless given. */
  readonly through?: GameGuides;
  /** Every move played, in UCI. */
  readonly line: readonly Uci[];
  /** How many moves of `line` the board shows. */
  readonly ply: number;
  /** Who plays the opponent: picks the popularity band. */
  readonly opponent: Opponent;
}

/**
 * What the person played against plays in a position, as its rows compare it with players at their
 * level: counted in their games, or guessed; or what the Maia that plays on for them does.
 */
export type TheirMoves = TheirGames | TheirGuesses | MaiaPlaysOn;

/** Whose moves are compared, and with whom. */
interface Compared extends NamedPerson {
  /** The ratings of the players at their level that their moves are compared with: the lichess band's, "1800–1999", or Maia's, "about 1800". */
  readonly rated: string;
}

/** A person's games from a position: whose, how many, and the players at their level to compare them with. */
export interface TheirGames extends Compared {
  readonly games: number;
  /** How often players at their level play each move there, as asked for beside the guide's own counts (`useLevelShares`). */
  readonly level?: LiveShares;
}

/** How likely a person is to play each move where none of their games is (`Guess`); `guesses` is empty while they are worked out. */
export interface TheirGuesses extends Compared, GuessedMoves {}

/** The Maia that plays for a person past where their moves are guessed: its moves, not theirs. */
export interface MaiaPlaysOn {
  /** What a list calls it: "Maia 1900". */
  readonly name: string;
  /** How likely it finds each move. */
  readonly estimates: LiveShares;
}

export interface LessonView {
  /** The guides the game goes through. */
  readonly through: GameGuides;
  /** What each guide at the board's position says of it (`guidesAt`). */
  readonly guides: readonly GuideSource[];
  /** The position on the board. */
  readonly key: PositionKey;
  /** How many moves of the line the board shows. */
  readonly ply: number;
  /** Every move played, in UCI. */
  readonly line: readonly Uci[];
  readonly learnerToMove: boolean;
  /** Where the board's position stands in the guide of the lesson the page names (see `linePlace`). */
  readonly place: LinePlace;
  /** The latest ply, up to the board, whose position ends a guide line. */
  readonly lineEnd?: number;
  /** The variation the board is in, the opening itself first (see `lineVariation`). */
  readonly variation: readonly VariationOf[];
  /** The guides' moves, rare ones last (`Candidate.rare`), after those `theirs` count; the list is `Guidance.candidates`. */
  readonly candidates: readonly Candidate[];
  /** Whose games the candidates' shares count, or whose moves they guess or estimate, on the opponent's turn against a person. */
  readonly theirs?: TheirMoves;
  /** The idea card's notes: the move that led here, then the position (`cardPlaces`). */
  readonly notes: readonly ShownNote[];
  /**
   * The idea card's `notes` of the position the move that led here was played
   * in: the move into it, then its own. A trap whose mistake led here is among them.
   */
  readonly playedFrom: readonly ShownNote[];
  /**
   * Practice's idea card after the learner's move (`practiceCard`); on the
   * learner's turn only the move's notes, as the position's are the next card's.
   */
  readonly card: readonly ShownNote[];
  /** The notes of Practice's cards before the board's that gave a move away there. */
  readonly gaveAway: readonly GiveawayNote[];
  /** The latest trap the line fell into, up to the board (see `landedTrap`). */
  readonly trap?: LandedTrap;
  /** The latest cue the line reached, up to the board (see `lineCue`). */
  readonly cue?: ReachedCue;
  /** The notes on `cue`'s mistake, which Practice holds while they would name the answer. */
  readonly cueNotes: readonly ShownNote[];
  /** The key of each position of the line: index `n` is the position after `n` moves. */
  readonly keys: readonly PositionKey[];
  /** What the other side's guides say of the position (`withFacing`), told apart from all the above. */
  readonly facing?: Facing;
}

/** What the other side's guides say of a position. */
export interface Facing {
  readonly guides: FacingGuides;
  /** What they say of each move they have, the view's candidates or not. */
  readonly moves: ReadonlyMap<Uci, readonly FacingMove[]>;
  /** Their notes for the idea card, after `LessonView.notes`: none in the same words as one of those. */
  readonly notes: readonly ShownNote[];
}

/**
 * `view` with what the other side's guides say there (`facing`); `view` itself while the
 * learner picks an opening. Where they say nothing it is empty, since a move previewed from there
 * can still enter one. It changes nothing else of the view.
 */
export function withFacing(view: LessonView, guides: FacingGuides | undefined): LessonView {
  const { key, ply, line, keys } = view;
  if (!guides || view.through.path.steps[ply].picking) return view;
  const here = facingAt(guides, ply);
  const before = facingAt(guides, ply - 1);
  const notes =
    ply === 0 ? [] : facingNotes(before, here, line.slice(0, ply), keys[ply - 1], key, view.notes);
  return { ...view, facing: { guides, moves: facingMoves(here, key), notes } };
}

/** The other side's notes for the idea card at `after` (`cardPlaces`), but for those in the words of one of `own`. */
function facingNotes(
  movers: readonly FacingPart[],
  parts: readonly FacingPart[],
  line: readonly Uci[],
  before: PositionKey,
  after: PositionKey,
  own: readonly ShownNote[],
): ShownNote[] {
  return cardPlaces([...new Set([...movers, ...parts])], parts, line, before, after)
    .filter(({ note }) => !own.some((shown) => shown.note.text === note.text))
    .map((place) => shownNote(place, NO_GUIDES));
}
/** Practice, which holds what gives a move away, never shows these notes. */
const NO_GUIDES: readonly GuidePages[] = [];

/**
 * `view`, the guide's, with the moves `profile` played on the board first
 * among the candidates (a list then puts them `underHeadings`), each beside
 * how often players at their level play it (`level` or the guide's share:
 * `atLevel`), or where they have no game, with the moves they are likely to
 * play first (`guessed`), or while those are worked out, the guide's in its
 * own order. Where Maia plays on for them (`estimated`), its likely moves are listed, unless the
 * guide has moves there. `view` itself on the learner's turn, or where none of these tells.
 */
export function againstPerson(
  view: LessonView,
  opponent: Opponent,
  { name, speed, games }: PersonGames,
  {
    level,
    guessed,
    estimated,
  }: {
    readonly level?: LiveShares;
    readonly guessed?: GuessedMoves;
    readonly estimated?: { readonly rating: MaiaRating; readonly shares: LiveShares['shares'] };
  } = {},
): LessonView {
  if (view.learnerToMove) return view;
  const against = (replies: TheirReplies, theirs: TheirMoves): LessonView => ({
    ...view,
    candidates: candidatesAgainst(opponent, view.guides, view.key, replies),
    theirs,
  });
  const played = playedAt(games, view.key);
  if (played.length) {
    const rated = bandRatings(explorerBand(opponent));
    return against({ played, level }, { name, speed, games: gamesIn(played), rated, level });
  }
  if (estimated && !view.candidates.length) {
    const { rating, shares } = estimated;
    const estimates: LiveShares = { shares, source: { from: 'maia', rating } };
    return {
      ...view,
      candidates: likelyMoves(view.key, estimates),
      theirs: { name: `Maia ${rating}`, estimates },
    };
  }
  if (!guessed) return view;
  const theirs = { ...guessed, name, speed, rated: `about ${guessed.rating}` };
  if (guessed.guesses.length) return against(guessed, theirs);
  // Until the guesses are in, the rows wait for them: another share there would pass for theirs.
  return { ...view, theirs };
}

/** The view of the guides alone; against a person, `againstPerson` adds theirs. */
export function lessonView({
  lesson,
  line,
  through = guideAlone(lesson, line),
  ply,
  opponent,
}: LessonViewInput): LessonView {
  const keys = lineKeys(line);
  const key = keys[ply];
  const { side } = lesson;
  const guides = guidesAlong(through, ply);
  const guided: GuidedLine = { side, line, keys, guides };
  // Where a position only other guides have stands isn't this lesson's to say.
  const places = keys
    .slice(0, ply + 1)
    .map((at, n) =>
      guides[n].some(({ id }) => id === lesson.id) ? linePlace(lesson, at) : undefined,
    );
  const lineEnd = places.lastIndexOf('end');
  const cue = lineCue(guided, ply);
  const notes = arrivalNotes(guided, ply);
  const playedFrom = ply === 0 ? [] : arrivalNotes(guided, ply - 1);
  const learnerToMove = keyTurn(key) === side;
  return {
    through,
    guides: guides[ply],
    key,
    ply,
    line,
    learnerToMove,
    place: places[ply] ?? 'beyond',
    lineEnd: lineEnd === -1 ? undefined : lineEnd,
    variation: lineVariation(
      lesson,
      keys.filter((_, n) => places[n]),
    ),
    candidates: candidatesAgainst(opponent, guides[ply], key),
    notes,
    playedFrom,
    card: practiceCard(guided, ply, notes, playedFrom),
    gaveAway: giveawayNotes(guided, ply),
    trap: landedTrap(guided, ply),
    cue,
    cueNotes: cue
      ? eachOnce(movePlaces(cue.guides, cue.line[0], cue.before, cue.key)).map((place) =>
          shownNote(place, guides[cue.ply]),
        )
      : [],
    keys,
  };
}

/**
 * What the learner points at: a row of the candidate list, a piece dragged
 * over a square, or a row of the opportunity list or of an opened
 * opportunity's guide, which carries what it previews.
 */
export type Pointer =
  | { readonly at: 'row'; readonly uci: Uci }
  | ({ readonly at: 'drag' } & Drag<SquareName>)
  | { readonly at: 'opportunity'; readonly preview: OpportunityPreview };

/**
 * A candidate move shown before it is played. `slide`: the board shows the
 * position after it (the piece slides there, leaving a ghost); otherwise the
 * board stays put, under the piece being dragged.
 */
export interface CandidatePreview {
  readonly kind: 'candidate';
  readonly candidate: Candidate;
  readonly slide: boolean;
  /** The move's notes, then those of the position it leads to. */
  readonly notes: readonly ShownNote[];
}

/**
 * An opportunity's set-up shown before the game gets there: the board shows
 * `at`, where the other side can make the mistake, once it has walked there
 * from the game's position (`routeWalk.ts`), with the mistake and the
 * learner's punishing reply drawn. Example: the Stafford's 5.d3 Bc5 shows the position after 5...Bc5,
 * with 6.Bg5 and 6...Nxe4 drawn on it.
 */
export interface SetupPreview {
  readonly kind: 'setup';
  /** The position the mistake is played in. */
  readonly at: PositionKey;
  /** The moves from the board's position to `at`, which the board walks there (`routeWalk.ts`): none where its line doesn't go through the board's. */
  readonly route?: readonly Uci[];
  /** The other side's mistake there: the likeliest, where several are. None at a saved set-up whose measure found none. */
  readonly mistake?: Uci;
  /** The learner's reply that punishes it, where known. */
  readonly reply?: Uci;
  /** The punishment ends in mate. */
  readonly mates: boolean;
  /** The set-up's idea drawings (`SetupMeasure.idea`), whose pieces the preview labels. */
  readonly ideas?: readonly Idea[];
}

/**
 * A row of an opened opportunity's guide shown before the game gets there:
 * the board shows `at`, the position before the row's last three moves,
 * sliding there from the game's, with those moves drawn at once and
 * numbered: the learner's move that led to the row (dashed), the opponent's
 * reply (its square ringed where it is a mistake), and the learner's answer.
 * Example: under the Stafford's 5.d3 Bc5, the row "6.Bg5? Nxe4!" shows the
 * position after 5.d3, with 5...Bc5, 6.Bg5 and 6...Nxe4 drawn on it.
 */
export interface GuideRowPreview {
  readonly kind: 'guideRow';
  readonly at: PositionKey;
  /** The learner's move before the reply, where the line has one. */
  readonly led?: Uci;
  /**
   * The opponent's move: the row's reply, or for "Get there" the move before
   * the entering move. None where the entering move is the game's first.
   */
  readonly reply?: Uci;
  /** The reply is a mistake. */
  readonly mistake: boolean;
  /** The learner's move after the reply, where the line goes on. */
  readonly answer?: Uci;
  /**
   * The set-up's idea drawings, whose pieces the preview labels: only on a
   * reply to the set-up itself, drawn just before the entering move, since a
   * deeper row's board has moved on from the pieces they name; never on an
   * answered mistake, whose preview marks its trap's pieces instead.
   */
  readonly ideas?: readonly Idea[];
  /**
   * A board of a mistake row's trap family, which its chip steps through
   * (`RowFamily`): the row's id and the board's place among them. The board
   * cuts to it rather than sliding.
   */
  readonly step?: { readonly row: string; readonly index: number };
}

/** What an opportunity's row previews: a list row its set-up, a guide row its last moves. */
export type OpportunityPreview = SetupPreview | GuideRowPreview;

/** A board on the way from the game's to a list row's set-up (`routeWalk.ts`). */
export interface RoutePreview {
  readonly kind: 'route';
  readonly at: PositionKey;
  /** The moves to it from the board's position, at least one. */
  readonly route: readonly Uci[];
  /** The last of them, which the board plays there. None where it cuts there instead: the board shown before was further off, or on another line. */
  readonly move?: Uci;
}

export type Preview = CandidatePreview | OpportunityPreview | RoutePreview;

/**
 * The position a preview shows on the board, if it shows one: a sliding
 * candidate's, after its move, or an opportunity row's, or one on the way there.
 */
export const previewedKey = (preview: Preview | undefined): PositionKey | undefined =>
  previewedOpportunity(preview)?.at ?? slidCandidate(preview)?.next;

/** The position the board shows: a preview's (`previewedKey`), or the game's `key`. */
export const shownKey = (key: PositionKey, preview?: Preview): PositionKey =>
  previewedKey(preview) ?? key;

/** The candidate a preview shows, sliding or under a dragged piece; none for a set-up. */
export const previewedCandidate = (preview: Preview | undefined): Candidate | undefined =>
  preview?.kind === 'candidate' ? preview.candidate : undefined;

/** The candidate a sliding preview shows played, if any. */
export const slidCandidate = (preview: Preview | undefined): Candidate | undefined =>
  preview?.kind === 'candidate' && preview.slide ? preview.candidate : undefined;

/** The set-up a list row's preview shows, if it shows one. */
export const previewedSetup = (preview: Preview | undefined): SetupPreview | undefined =>
  preview?.kind === 'setup' ? preview : undefined;

/** The board a preview shows on the way to a list row's set-up, if it is on the way. */
export const previewedRoute = (preview: Preview | undefined): RoutePreview | undefined =>
  preview?.kind === 'route' ? preview : undefined;

/** The guide row a preview shows, if it shows one. */
export const previewedGuideRow = (preview: Preview | undefined): GuideRowPreview | undefined =>
  preview?.kind === 'guideRow' ? preview : undefined;

/** What an opportunity row's preview shows, a list row's (or a board on the way to it) or a guide row's, if it shows one. */
export const previewedOpportunity = (
  preview: Preview | undefined,
): OpportunityPreview | RoutePreview | undefined =>
  preview?.kind === 'candidate' ? undefined : preview;

/**
 * What `pointer` previews in `view`: an opportunity row what it carries, or a
 * candidate among the guide's and the rows `added` beside them: Stockfish's top
 * moves, those that serve an opportunity and the other side's guides'. A row previews its move,
 * sliding, rare or not. A piece dragged over a square previews its candidate
 * landing there, rare ones too, without sliding, since the piece itself is
 * there. Example: after 1.e4, dragging the c7 pawn over c6 previews 1...c6;
 * over c4, nothing.
 */
export function preview(
  view: LessonView,
  pointer: Pointer,
  added: readonly Candidate[] = [],
): Preview | undefined {
  if (pointer.at === 'opportunity') return pointer.preview;
  const found = pointed(view.key, [...view.candidates, ...added], pointer);
  if (!found) return undefined;
  const { move, next } = found.candidate;
  return { kind: 'candidate', ...found, notes: previewNotes(view, move.uci, next) };
}

function pointed(
  key: PositionKey,
  candidates: readonly Candidate[],
  pointer: Exclude<Pointer, { at: 'opportunity' }>,
) {
  if (pointer.at === 'row') {
    const candidate = candidates.find(({ move }) => move.uci === pointer.uci);
    return candidate && { candidate, slide: true };
  }
  if (!pointer.to) return undefined;
  const uci = dropMove(key, pointer.from, pointer.to);
  const candidate = uci && candidates.find(({ move }) => move.uci === uci);
  return candidate && { candidate, slide: false };
}

/** The idea card once `uci` is played from the board's position to `after`, the other side's notes after the guides'. */
function previewNotes(
  { through, guides, key, line, ply, facing }: LessonView,
  uci: Uci,
  after: PositionKey,
): ShownNote[] {
  const next = guidesAfter(through, ply, after);
  const played = [...line.slice(0, ply), uci];
  const notes = cardPlaces(guides, next, played, key, after).map((place) => shownNote(place, next));
  if (!facing) return notes;
  const { guides: others } = facing;
  const movers = facingAt(others, ply);
  const parts = facingAfter(others, ply, after);
  return [...notes, ...facingNotes(movers, parts, played, key, after, notes)];
}

/**
 * The idea card's notes at `after`, a position of `guides`, which `line` leads to with its last
 * move, from `before`: those on that move of each of the guides there (`movers`), then those that
 * draw something on a move each of `guides` plays last there in another order
 * (`playedLastElsewhere`), unless its note on the move drew something, then theirs on the position.
 * Two guides' same words show once.
 */
function cardPlaces(
  movers: readonly GuidePages[],
  guides: readonly GuidePages[],
  line: readonly Uci[],
  before: PositionKey,
  after: PositionKey,
): NotePlace[] {
  const played = movePlaces(movers, line.at(-1)!, before, after);
  const drew = new Set(played.flatMap(({ lesson, note }) => (isDrawn(note) ? [lesson.id] : [])));
  const others = guides.filter(({ id }) => !drew.has(id));
  return eachOnce([
    ...played,
    ...others.flatMap((guide) => otherOrderPlaces(guide, line, after)),
    ...positionPlaces(guides, after),
  ]);
}

/** `places` without those whose words an earlier one has. */
const eachOnce = (places: readonly NotePlace[]) =>
  places.filter(
    ({ note, lead }, n) =>
      places.findIndex((place) => place.note.text === note.text && place.lead === lead) === n,
  );

function otherOrderPlaces(
  guide: GuidePages,
  line: readonly Uci[],
  after: PositionKey,
): NotePlace[] {
  const earlier = playedLastElsewhere(guide, line, after);
  if (!earlier) return [];
  const { move, before } = earlier;
  // Its words are true of the order they were written for: in this one, "White recaptures" may not be.
  const lead = `If ${shownMove(sanAt(before, move.uci), line.length)} came last`;
  return movePlaces([guide], move.uci, before, after)
    .filter(({ note }) => isDrawn(note))
    .map((place) => ({ ...place, lead }));
}

/** Each of `guides`' notes on `uci`, played from `before` to `after`. */
const movePlaces = (
  guides: readonly GuidePages[],
  uci: Uci,
  before: PositionKey,
  after: PositionKey,
): NotePlace[] =>
  guides.flatMap((lesson) =>
    (guideMove(lesson, before, uci)?.notes ?? []).map((note) => ({
      lesson,
      note: boardNote(lesson, note, after),
      before,
      after,
    })),
  );

/** Each of `guides`' notes on the position `key`. */
const positionPlaces = (guides: readonly GuidePages[], key: PositionKey): NotePlace[] =>
  guides.flatMap((lesson) =>
    (lesson.positions[key]?.notes ?? []).map((note) => ({
      lesson,
      note: boardNote(lesson, note, key),
      after: key,
    })),
  );

/**
 * `place` with what it gives away at `at`, a position of `guides`: its own,
 * unless a later card shows it (`practiceCard`). Only notes that may
 * show need it, as it reads their text.
 */
function shownNote(place: NotePlace, guides: readonly GuidePages[], at = place.after): ShownNote {
  const names = namedMoves(place);
  return { ...place, names, givesAway: namesNext(names, guides, at) };
}

/** Whether `names` names a move the learner's side plays next from `at` in one of `guides`. */
const namesNext = (names: Names, guides: readonly GuidePages[], at: PositionKey) =>
  guides.some((guide) => namesAny(names, nextMoves(guide, at)));

/** The idea card after `ply` moves (`arrivalPlaces`). */
const arrivalNotes = (guided: GuidedLine, ply: number): ShownNote[] =>
  arrivalPlaces(guided, ply).map((place) => shownNote(place, guided.guides[ply]));

/**
 * The notes of Practice's idea card after `ply` moves, from the card's notes
 * (`arrived`) and those of the position the move into it was played in
 * (`playedFrom`), each `givesAway` tested there: the move into it, then,
 * with the other side to move, the learner's position's own notes, as news
 * of the learner's move, then its own. On the learner's turn its own notes
 * are the next card's.
 */
function practiceCard(
  { side, guides, keys }: GuidedLine,
  ply: number,
  arrived: readonly ShownNote[],
  playedFrom: readonly ShownNote[],
): ShownNote[] {
  const key = keys[ply];
  const moveNotes = arrived.filter((shown) => !isPositionNote(shown));
  if (keyTurn(key) === side) return moveNotes;
  const playedIn = playedFrom
    .filter(isPositionNote)
    .map((shown) => shownNote(shown, guides[ply], key));
  return [...moveNotes, ...playedIn, ...arrived.filter(isPositionNote)];
}

/**
 * `LessonView.gaveAway`: each Practice card's notes before `ply` that gave a
 * move away, and when that stopped (`holds`, whose last entry is the board's).
 */
function giveawayNotes(guided: GuidedLine, ply: number): GiveawayNote[] {
  const { guides, line, keys } = guided;
  const arrivals = keys.slice(0, ply).map((_, at) => arrivalNotes(guided, at));
  return arrivals.flatMap((arrived, at) =>
    practiceCard(guided, at, arrived, arrivals[at - 1] ?? [])
      .filter(({ givesAway }) => givesAway)
      .map((shown) => ({
        ...shown,
        ply: at,
        ...(at > 0 && {
          lead: shown.lead ?? `On ${shownMove(sanAt(keys[at - 1], line[at - 1]), at)}`,
        }),
        holds: keys
          .slice(at, ply + 1)
          .map((later, n) => namesNext(shown.names, guides[at + n], later)),
      })),
  );
}

/** Whether `shown` is about its position, not the move into it. */
export function isPositionNote({ before }: NotePlace): boolean {
  return before === undefined;
}

/** The idea card's notes after `ply` moves (`cardPlaces`). */
const arrivalPlaces = ({ guides, line, keys }: GuidedLine, ply: number): NotePlace[] =>
  ply === 0
    ? positionPlaces(guides[0], keys[0])
    : cardPlaces(guides[ply - 1], guides[ply], line.slice(0, ply), keys[ply - 1], keys[ply]);

/**
 * A trap lands once its first two moves are played, the tempting move and
 * the punishing reply; a one-move trap at its only move.
 */
const LANDING_MOVES = 2;

/**
 * The latest trap the line fell into within its first `shownMoves` moves (see
 * `LandedTrap`). A trap belongs to the position its idea is checked in, so
 * this reads the notes about each position on the line: its own, and those
 * of the move played into it. Each marked move starts one line, so at most
 * one trap there matches the line, though two notes may name it.
 */
function landedTrap(guided: GuidedLine, shownMoves: number): LandedTrap | undefined {
  const { line, keys } = guided;
  for (let ply = shownMoves - 1; ply >= 0; ply--) {
    for (const note of arrivalPlaces(guided, ply)) {
      if (note.after !== keys[ply]) continue;
      for (const trap of note.note.ideas ?? []) {
        if (trap.type !== 'trap') continue;
        // A one-move trap lands at its only move.
        const landing = Math.min(LANDING_MOVES, trap.moves.length);
        if (ply + landing > shownMoves) continue;
        const matched = followedMoves(trap.moves, line, ply);
        if (matched >= landing)
          return { trap, note, ply, landed: keys[ply + landing], movesPlayed: matched };
      }
    }
  }
  return undefined;
}
