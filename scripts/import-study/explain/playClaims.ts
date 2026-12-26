/**
 * What a note says about how often a move is played ("Black's most common
 * reply", "White usually answers with c3"), and whether lichess's counts,
 * which the app shows beside the moves, say otherwise. A study often counts
 * other games, or none.
 *
 * It reads claims that rank one move of the position, and those that compare
 * two it names ("less popular than a6"). It leaves alone:
 * - a move named in words ("usually castles", "the English Attack"), except a
 *   capture a side usually makes ("usually takes your knight");
 * - a share ("just 21% of the time");
 * - master games, which the counts are not of;
 * - "you usually", which says what the learner is told to play, and "the
 *   main move", which says what theory plays;
 * - "rare", which often speaks of the whole line, not of the move.
 */
import type { Chess } from 'chessops/chess';
import type { Color, NormalMove, Role } from 'chessops/types';
import { makeUci, parseSquare, parseUci, roleToChar } from 'chessops/util';

import { NAMED_MOVE } from '@/game/notation';
import { legalMoves, positionKey, sanToUci, takenRole } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { thinBy } from '@/lesson/share';
import { RATING_BANDS } from '@/lichess/explorer';

import { played } from '../lessonWalk';
import { bandAnswers, type Explorer, type ExplorerAnswer } from '../popularity';

/** A move as a note names it: with no field where it names none, so means the move it is on. */
export interface MoveName {
  /** The move in notation. */
  readonly san?: string;
  /** The square alone the move goes to, where the note names no piece: "retreating to a4". */
  readonly to?: string;
  /** A capture in words: "takes your knight", "takes on e4 with the bishop". */
  readonly takes?: Capture;
}

/** What a note says of a capture. */
interface Capture {
  readonly piece?: Role;
  readonly on?: string;
  readonly with?: Role;
}

/** A claim about how often a move is played where it is played. */
export type PlayClaim = MoveName & {
  /** The side the note says plays it. */
  readonly by?: Color;
} & (
    | {
        /** It is the `rank`th most played. */
        readonly rank: number;
      }
    | {
        /** It is played more than this one. */
        readonly than: MoveName;
      }
  );

/** Where a note is shown: on the position `pos`, or on the move `uci` played there. */
export interface NotePlace {
  readonly pos: Chess;
  readonly uci?: Uci;
}

/** A move played in a position. */
type Play = Required<NotePlace>;

/** A move a claim can mean, and whether the claim holds for it by the counts of its position. */
export interface Reading extends Play {
  readonly holds: (answer: ExplorerAnswer) => boolean;
}

/** The readings of one claim: none where a move it names can't be played. */
export type PlacedClaim = readonly Reading[];

/** The explorer's answers by position, one per rating band. */
export type PlayCounts = ReadonlyMap<PositionKey, readonly ExplorerAnswer[]>;

/** A move `clause` names, and where. */
interface Named {
  readonly move: MoveName;
  readonly start: number;
  readonly end: number;
}

const MASTERS = /\bmasters?\b|\bhigh level\b|\btop players\b/i;
const NAMED = new RegExp(NAMED_MOVE, 'g');
/** Words before a move or square that make it something else than the move the claim is about. */
const ASIDE_BEFORE = /\b(?:after|against|on|of|defends|attacks|hits)\s+(?:(?:the|your)\s+)?$/i;
/** Words after a square that make it a piece's: "the d4 pawn". */
const ASIDE_AFTER = /^ (?:pawn|knight|bishop|rook|queen|king|square)\b/i;
/** Before a square: the piece that goes there, "the knight to c6". */
const TO_SQUARE = /\b(?:(pawn|knight|bishop|rook|queen|king) )?to $/i;
const PIECES: Readonly<Record<string, string>> = {
  pawn: '',
  knight: 'N',
  bishop: 'B',
  rook: 'R',
  queen: 'Q',
  king: 'K',
};
/**
 * A rank among the moves, as an adjective: "second most common", "the usual
 * reply" (but not "the usual setup", nor "a common reply"), and "the more
 * popular choice", which is of the moves there are to choose from.
 */
const RANKED =
  /\b(?:(second|third)[ -])?most (?:common|popular|(?:commonly )?played)\b|(?<=\b(?:the|your) |'s )(?:(usual|common|typical)|more (?:common|popular|commonly played))(?= (?:move|reply|answer|choice|continuation|retreat|try)\b(?! than\b))/gi;
/** Another word for the first rank, right before its move: "the common g5" (but not "your usual e6", which is the learner's habit). */
const RANKED_NEXT =
  /(?:\bthe|\b(White|Black)'s) (?:usual|common|typical|more (?:common|popular|commonly played)) $/i;
const RANKS: Readonly<Record<string, number>> = { second: 2, third: 3 };
/** Before a rank: another move has it, "less sharp than the usual move", "not the typical answer". */
const NOT_THIS = /(?:\b(?:than|not)|n't)(?: the)?$/i;
const WHOSE = /\b(White|Black)'s(?: \w+ and)?$/;
/** After "most common": a thing that is no single move of the position, "mistake", "plan" or any plural. */
const NO_ONE_MOVE = /^ (?:mistake|plan|idea|set-?up|\w{3,}s)\b/i;
/** Before "usual", where the note names no move: it ranks the move it is on only as "This is the usual reply". */
const THIS_IS = /(?:^|\b(?:this|which) is )(?:the|your|White's|Black's)$/i;
/** Before a rank, where the note names no move: another action than the move it is on. */
const OTHER_ACTION = /\bbut \w+ing\b/i;
/** Between a rank and the move it names: "reply is", "reply, ", "plays", or nothing. */
const LEADS_TO_MOVE = /^(?:[^,]*\bis| (?:plays|with)|[^,]*,)? $/;
/** The first rank as an adverb, "plays g5 most often", where no other pattern reads it ("most commonly played", "White almost always"). */
const MOST_OFTEN =
  /(?<!\b(?:White|Black)(?: will)? )\b(?:most often|most commonly(?! played)|almost always(?! an?))\b/gi;
/** Between a move and an adverb that ranks it: "Qb6 is the move you'll almost always see". */
const IS_THE_MOVE = /^ is\b[^,]*$/;
/** An adverb ranks the move the note is on, where it names none: "play this most often", "almost always play this knight move". */
const THIS_MOVE = /\bthis$|^ plays? this\b/i;
const USUALLY =
  /\b(White|Black)(?: will)?(?: almost)? (?:usually|normally|always|most often|most commonly)\b/g;
/** How far after "usually" its move may stand, in characters: "usually answers by trading knights with". */
const USUALLY_REACH = 40;
/** After a move: another one with it, so the note speaks of a set-up or a choice: "Nf3, g3 and Bg2". */
const NOT_ALONE = new RegExp(String.raw`^(?:,| and| or| together with) ${NAMED_MOVE}`);
/** Right after "usually": a capture in words, "takes the d4 pawn", "takes on e4 with the bishop". */
const TAKES =
  /^(?: just)? (?:(?:re)?captures?|takes?|grabs?)(?: (?:your|the|another|an?)(?: free)?(?: ([a-h][1-8]))? (pawn|knight|bishop|rook|queen))?(?: on ([a-h][1-8]))?(?: with the (pawn|knight|bishop|rook|queen|king))?(?![\w'])/;
/** Before a move another is compared with: "is more popular than", "a less common choice than". */
const COMPARED =
  /\b(more|less) (?:common|popular|often|(?:commonly )?played)(?: \w+)? than (?:the )?$/i;
/** From the move a comparison is of to it: "is slightly", ", which is", ", a". */
const COMPARES = /^(?:(?:, which)? is(?: played)?|,)(?: \w+ly)?(?: an?| the)? $/i;
/** Before a comparison in a clause that names no move but the other: it is of the move the note is on. */
const THIS_COMPARES = /(?:^|, |\b(?:this|which) is (?:played )?)(?:\w+ly )?(?:an? |the )?$/i;

/** The claims `text` makes about how often a move is played. */
export function playClaims(text: string): PlayClaim[] {
  return text.split(/(?<=[.;:!?]) +/).flatMap((clause) => {
    if (MASTERS.test(clause)) return [];
    const moves = namedMoves(clause);
    return [
      ...rankedMoves(clause, moves),
      ...nextRankedMoves(clause, moves),
      ...oftenMoves(clause, moves),
      ...usualMoves(clause, moves),
      ...comparedMoves(clause, moves),
    ];
  });
}

/** The moves `clause` names that a claim of it can be about. */
const namedMoves = (clause: string): Named[] =>
  [...clause.matchAll(NAMED)].flatMap((match) => {
    const [words, , , , san] = match;
    const start = match.index;
    const end = start + words.length;
    const before = clause.slice(0, start);
    if (ASIDE_BEFORE.test(before) || ASIDE_AFTER.test(clause.slice(end))) return [];
    return [{ move: moveTo(before, san), start, end }];
  });

/** The move that `san` names after the words `before`, which may give its piece: "the knight to c6". */
function moveTo(before: string, san: string): Named['move'] {
  const goes = TO_SQUARE.exec(before);
  if (!goes || parseSquare(san) === undefined) return { san };
  return goes[1] ? { san: PIECES[goes[1].toLowerCase()] + san } : { to: san };
}

/** The claims of `clause` that give a move a rank: "the second most common reply". */
const rankedMoves = (clause: string, moves: readonly Named[]): PlayClaim[] =>
  [...clause.matchAll(RANKED)].flatMap((match): PlayClaim[] => {
    const [words, place, usual] = match;
    const before = clause.slice(0, match.index).trimEnd();
    const end = match.index + words.length;
    if (NOT_THIS.test(before) || (!usual && NO_ONE_MOVE.test(clause.slice(end)))) return [];
    const whose = WHOSE.exec(before);
    const claim = {
      rank: place ? RANKS[place.toLowerCase()] : 1,
      ...(whose && { by: colorOf(whose[1]) }),
    };
    const named =
      moveAfter(clause, end, moves) ?? moves.findLast((move) => move.end <= match.index);
    if (named) return [{ ...claim, ...named.move }];
    return OTHER_ACTION.test(before) || (usual && !THIS_IS.test(before)) ? [] : [claim];
  });

/** The claims of `clause` that rank the move right after them: "the common g5". */
const nextRankedMoves = (clause: string, moves: readonly Named[]): PlayClaim[] =>
  moves.flatMap(({ move, start, end }): PlayClaim[] => {
    const ranked = RANKED_NEXT.exec(clause.slice(0, start));
    if (!ranked || NOT_ALONE.test(clause.slice(end))) return [];
    if (NOT_THIS.test(clause.slice(0, ranked.index).trimEnd())) return [];
    return [{ rank: 1, ...move, ...(ranked[1] && { by: colorOf(ranked[1]) }) }];
  });

/** The claims of `clause` that a move is played most often. */
const oftenMoves = (clause: string, moves: readonly Named[]): PlayClaim[] =>
  [...clause.matchAll(MOST_OFTEN)].flatMap((match): PlayClaim[] => {
    const before = clause.slice(0, match.index).trimEnd();
    const end = match.index + match[0].length;
    const named =
      moveAfter(clause, end, moves) ??
      moves.findLast((move) => IS_THE_MOVE.test(before.slice(move.end)));
    if (named) return [{ rank: 1, ...named.move }];
    return THIS_MOVE.test(before) || THIS_MOVE.test(clause.slice(end)) ? [{ rank: 1 }] : [];
  });

/** The claims of `clause` that a side usually plays a move. */
const usualMoves = (clause: string, moves: readonly Named[]): PlayClaim[] =>
  [...clause.matchAll(USUALLY)].flatMap((match): PlayClaim[] => {
    const end = match.index + match[0].length;
    const takes = captureIn(clause.slice(end));
    if (takes) return [{ rank: 1, takes, by: colorOf(match[1]) }];
    const next = moves.find(({ start }) => start >= end && start - end < USUALLY_REACH);
    if (!next || NOT_ALONE.test(clause.slice(next.end))) return [];
    return [{ rank: 1, ...next.move, by: colorOf(match[1]) }];
  });

/** The capture `words` start with, where they say more of it than "takes". */
function captureIn(words: string): Capture | undefined {
  const [, pieceOn, piece, on = pieceOn, taker] = TAKES.exec(words) ?? [];
  if (!piece && !on && !taker) return undefined;
  return {
    ...(piece && { piece: piece as Role }),
    ...(on && { on }),
    ...(taker && { with: taker as Role }),
  };
}

/** The claims of `clause` that one move is played more than another. */
const comparedMoves = (clause: string, moves: readonly Named[]): PlayClaim[] =>
  moves.flatMap((other, n): PlayClaim[] => {
    const compared = COMPARED.exec(clause.slice(0, other.start));
    if (!compared) return [];
    const before = clause.slice(0, compared.index);
    const last = moves[n - 1];
    if (!(last ? COMPARES.test(before.slice(last.end)) : THIS_COMPARES.test(before))) return [];
    const move = last?.move ?? {};
    return [
      compared[1].toLowerCase() === 'more'
        ? { ...move, than: other.move }
        : { ...other.move, than: move },
    ];
  });

/** The move of `moves` that the rank ending at `end` in `clause` leads to. */
const moveAfter = (clause: string, end: number, moves: readonly Named[]) =>
  moves.find((move) => {
    if (move.start < end) return false;
    const between = clause.slice(end, move.start);
    // After a comma the move is the rank's only where another mark closes it: "reply, Qh4, is".
    return (
      LEADS_TO_MOVE.test(between) &&
      (!between.includes(',') || /^(?:[,.;!]|$)/.test(clause.slice(move.end)))
    );
  });

const colorOf = (name: string): Color => (name === 'White' ? 'white' : 'black');

/** The claims of the note `text` shown at `place`, with the moves they can mean. */
export const placedClaims = (text: string, place: NotePlace): PlacedClaim[] =>
  playClaims(text).map((claim) =>
    playsOf(claim, place, claim.by).flatMap((play): Reading[] => {
      if ('rank' in claim) {
        return [{ ...play, holds: (answer) => ranksAt(answer, play.uci, claim.rank) }];
      }
      return playsOf(claim.than, place)
        .filter(({ pos }) => positionKey(pos) === positionKey(play.pos))
        .map(({ uci }) => ({
          ...play,
          holds: (answer) => playedMore(answer, play.uci, uci),
        }));
    }),
  );

/** The moves `name` can mean at `place`, played by `by`: the one the note is on, else another there or a reply to it. */
function playsOf(name: MoveName, { pos, uci }: NotePlace, by?: Color): Play[] {
  const own = uci && (!by || by === pos.turn) ? { pos, uci } : undefined;
  if (own && isNamed(name, own)) return [own];
  return [pos, ...(uci ? [played(pos, uci)] : [])]
    .filter(({ turn }) => !by || by === turn)
    .flatMap((at) => movesNamed(name, at).map((move) => ({ pos: at, uci: move })));
}

/** Whether `name` can mean `play`. */
function isNamed({ san, to, takes }: MoveName, play: Play): boolean {
  if (san !== undefined) return sanToUci(play.pos, san) === play.uci || namesLoosely(san, play);
  if (takes) return isCapture(takes, play.pos, parseUci(play.uci) as NormalMove);
  return !to || play.uci.slice(2, 4) === to;
}

/** The moves `name` gives in `pos` without the note's own to go by. */
function movesNamed({ san, takes }: MoveName, pos: Chess): Uci[] {
  if (takes)
    return legalMoves(pos)
      .filter((move) => isCapture(takes, pos, move))
      .map(makeUci);
  const move = san && sanToUci(pos, san);
  return move ? [move] : [];
}

/** Whether `move` is a capture as `takes` says. */
function isCapture(takes: Capture, pos: Chess, move: NormalMove): boolean {
  const taken = takenRole(pos, move);
  return (
    taken !== undefined &&
    (!takes.piece || taken === takes.piece) &&
    (!takes.on || move.to === parseSquare(takes.on)) &&
    (!takes.with || pos.board.getRole(move.from) === takes.with)
  );
}

/** Whether `san` is `uci` without saying which piece of a kind goes: "Ne2" where both knights reach it. */
function namesLoosely(san: string, { pos, uci }: Play): boolean {
  const piece = pos.board.getRole(parseSquare(uci.slice(0, 2))!)!;
  return san === roleToChar(piece).toUpperCase() + uci.slice(2, 4);
}

/** `explorer`'s answers in every rating band at each position `claims` can be about. */
export async function playCounts(
  claims: readonly PlacedClaim[],
  explorer: Explorer,
): Promise<PlayCounts> {
  const counts = new Map<PositionKey, readonly ExplorerAnswer[]>();
  for (const { pos } of claims.flat()) {
    const key = positionKey(pos);
    if (!counts.has(key)) counts.set(key, await bandAnswers(explorer, key));
  }
  return counts;
}

/**
 * Whether `counts` contradict one of `claims`: in most rating bands with
 * enough games, since a learner picks the band and few claims hold in all of
 * them. Undefined where no band has enough games to judge any of them.
 */
export function misstatesPlay(
  claims: readonly PlacedClaim[],
  counts: PlayCounts,
): boolean | undefined {
  const judged = claims.flatMap((readings) => {
    const bands = RATING_BANDS.flatMap((_, band) => {
      const measured = readings.flatMap(({ pos, holds }) => {
        const answer = counts.get(positionKey(pos))![band];
        return thinBy(answer.total) ? [] : [holds(answer)];
      });
      return measured.length > 0 ? [measured.includes(true)] : [];
    });
    if (bands.length === 0) return [];
    return [bands.filter((holds) => !holds).length > bands.length / 2];
  });
  return judged.length > 0 ? judged.includes(true) : undefined;
}

/** Moves whose games differ by no more than this share of the fewer count as tied: a learner sees no difference. */
const TIE = 0.1;
const clearlyMore = (games: number, fewer: number) => games > fewer * (1 + TIE);

/** Whether `uci` is the `rank`th most played move of `answer`, ties aside. */
function ranksAt({ counts }: ExplorerAnswer, uci: Uci, rank: number): boolean {
  const own = counts[uci];
  if (!own) return false;
  const all = Object.values(counts);
  const above = all.filter((games) => clearlyMore(games, own)).length;
  const below = all.filter((games) => clearlyMore(own, games)).length;
  return above < rank && rank <= all.length - below;
}

/** Whether `answer` lets a note say `uci` is played more than `than`: they may tie. */
const playedMore = ({ counts }: ExplorerAnswer, uci: Uci, than: Uci): boolean =>
  !clearlyMore(counts[than] ?? 0, counts[uci] ?? 0);
