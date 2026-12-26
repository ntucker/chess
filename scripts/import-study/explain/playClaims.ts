/**
 * What a note says about how often a move is played ("Black's most common
 * reply", "White usually answers with c3"), and whether lichess's counts,
 * which the app shows beside the moves, say otherwise. A study often counts
 * other games, or none.
 *
 * It reads only claims that rank one move of the position. It leaves alone:
 * - a move named in words ("usually takes your knight") and a comparison of
 *   two moves ("more popular than"), which it can't read;
 * - a share ("just 21% of the time");
 * - master games, which the counts are not of;
 * - "you usually", which says what the learner is told to play, and "the
 *   main move", which says what theory plays;
 * - "rare", which often speaks of the whole line, not of the move.
 */
import type { Chess } from 'chessops/chess';
import type { Color } from 'chessops/types';
import { parseSquare, roleToChar } from 'chessops/util';

import { NAMED_MOVE } from '@/game/notation';
import { positionKey, sanToUci } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { thinBy } from '@/lesson/share';
import { RATING_BANDS } from '@/lichess/explorer';

import { played } from '../lessonWalk';
import { bandAnswers, type Explorer, type ExplorerAnswer } from '../popularity';

/** A claim that one move is the `rank`th most played where it is played. */
export interface PlayClaim {
  readonly rank: number;
  /** The move as the note writes it; absent, with `to`, where it names none, so means the move it is on. */
  readonly san?: string;
  /** The square alone the move goes to, where the note names no piece: "retreating to a4". */
  readonly to?: string;
  /** The side the note says plays it. */
  readonly by?: Color;
}

/** Where a note is shown: on the position `pos`, or on the move `uci` played there. */
export interface NotePlace {
  readonly pos: Chess;
  readonly uci?: Uci;
}

/** A claim with the moves it can mean, each in the position it is played in: none where the move it names can't be played. */
export interface PlacedClaim {
  readonly rank: number;
  readonly readings: readonly Required<NotePlace>[];
}

/** The explorer's answers by position, one per rating band. */
export type PlayCounts = ReadonlyMap<PositionKey, readonly ExplorerAnswer[]>;

/** A move `clause` names, and where. */
interface Named {
  readonly move: Pick<PlayClaim, 'san' | 'to'>;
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
/** A rank among the moves, as an adjective: "second most common", "the usual reply" (but not "the usual setup", nor "a common reply"). */
const RANKED =
  /\b(?:(second|third)[ -])?most (?:common|popular|(?:commonly )?played)\b|(?<=\b(?:the|your) |'s )(usual|common|typical)(?= (?:move|reply|answer|choice|continuation|retreat|try)\b)/gi;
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
/** Between a rank and the move it names: "reply is", "reply, ", "plays". */
const LEADS_TO_MOVE = /^(?:[^,]*\bis| (?:plays|with)|[^,]*,) $/;
/** The first rank as an adverb, "plays g5 most often", where no other pattern reads it ("most commonly played", "White almost always"). */
const MOST_OFTEN =
  /\b(?:most often|most commonly(?! played)|(?<!\b(?:White|Black) )almost always(?! an?))\b/gi;
/** Between a move and an adverb that ranks it: "Qb6 is the move you'll almost always see". */
const IS_THE_MOVE = /^ is\b[^,]*$/;
/** An adverb ranks the move the note is on, where it names none: "play this most often", "almost always play this knight move". */
const THIS_MOVE = /\bthis$|^ plays? this\b/i;
const USUALLY = /\b(White|Black)(?: will)?(?: almost)? (?:usually|normally|always)\b/g;
/** How far after "usually" its move may stand, in characters: "usually answers by trading knights with". */
const USUALLY_REACH = 40;
/** After a move: another one with it, so the note speaks of a set-up or a choice: "Nf3, g3 and Bg2". */
const NOT_ALONE = new RegExp(String.raw`^(?:,| and| or| together with) ${NAMED_MOVE}`);

/** The claims `text` makes about how often one move is played. */
export function playClaims(text: string): PlayClaim[] {
  return text.split(/(?<=[.;:!?]) +/).flatMap((clause) => {
    if (MASTERS.test(clause)) return [];
    const moves = namedMoves(clause);
    return [
      ...rankedMoves(clause, moves),
      ...oftenMoves(clause, moves),
      ...usualMoves(clause, moves),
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
    const next = moves.find(({ start }) => start >= end && start - end < USUALLY_REACH);
    if (!next || NOT_ALONE.test(clause.slice(next.end))) return [];
    return [{ rank: 1, ...next.move, by: colorOf(match[1]) }];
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
  playClaims(text).map((claim) => ({ rank: claim.rank, readings: readingsOf(claim, place) }));

/** The moves `claim` can mean: the one the note is on, else another there or a reply to it. */
function readingsOf({ san, to, by }: PlayClaim, { pos, uci }: NotePlace): Required<NotePlace>[] {
  const own = uci && (!by || by === pos.turn) ? { pos, uci } : undefined;
  if (san === undefined) return own && (!to || own.uci.slice(2, 4) === to) ? [own] : [];
  if (own && (sanToUci(pos, san) === own.uci || namesLoosely(san, own))) return [own];
  return [pos, ...(uci ? [played(pos, uci)] : [])]
    .filter(({ turn }) => !by || by === turn)
    .flatMap((at) => {
      const move = sanToUci(at, san);
      return move ? [{ pos: at, uci: move }] : [];
    });
}

/** Whether `san` is `uci` without saying which piece of a kind goes: "Ne2" where both knights reach it. */
function namesLoosely(san: string, { pos, uci }: Required<NotePlace>): boolean {
  const piece = pos.board.getRole(parseSquare(uci.slice(0, 2))!)!;
  return san === roleToChar(piece).toUpperCase() + uci.slice(2, 4);
}

/** `explorer`'s answers in every rating band at each position `claims` can be about. */
export async function playCounts(
  claims: readonly PlacedClaim[],
  explorer: Explorer,
): Promise<PlayCounts> {
  const counts = new Map<PositionKey, readonly ExplorerAnswer[]>();
  for (const { pos } of claims.flatMap(({ readings }) => readings)) {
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
  const judged = claims.flatMap(({ rank, readings }) => {
    const bands = RATING_BANDS.flatMap((_, band) => {
      const measured = readings.flatMap(({ pos, uci }) => {
        const answer = counts.get(positionKey(pos))![band];
        return thinBy(answer.total) ? [] : [ranksAt(answer, uci, rank)];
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

/** Whether `uci` is the `rank`th most played move of `answer`, ties aside. */
function ranksAt({ counts }: ExplorerAnswer, uci: Uci, rank: number): boolean {
  const own = counts[uci];
  if (!own) return false;
  const clearlyMore = (games: number, fewer: number) => games > fewer * (1 + TIE);
  const all = Object.values(counts);
  const above = all.filter((games) => clearlyMore(games, own)).length;
  const below = all.filter((games) => clearlyMore(own, games)).length;
  return above < rank && rank <= all.length - below;
}
