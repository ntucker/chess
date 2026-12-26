/**
 * What a note says about how often a move is played ("Black's most common
 * reply", "White usually answers with c3"), and whether lichess's counts,
 * which the app shows beside the moves, say otherwise. A study often counts
 * other games, or none.
 *
 * It reads only claims that rank one move of the position. It leaves alone:
 * - a move named in words ("usually takes your knight") and a comparison of
 *   two moves ("more popular than"), which it can't read;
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
  /** The move as the note writes it; absent where it names none, so means the move it is on. */
  readonly san?: string;
  /** The side the note says plays it. */
  readonly by?: Color;
}

/** Where a note is shown: on the position `pos`, or on the move `uci` played there. */
export interface NotePlace {
  readonly pos: Chess;
  readonly uci?: Uci;
}

/** A claim with the moves it can mean, each in the position it is played in: none where it names no move of either. */
export interface PlacedClaim {
  readonly rank: number;
  readonly readings: readonly Required<NotePlace>[];
}

/** The explorer's answers by position, one per rating band. */
export type PlayCounts = ReadonlyMap<PositionKey, readonly ExplorerAnswer[]>;

interface Named {
  readonly san: string;
  readonly start: number;
  readonly end: number;
}

const MASTERS = /\bmasters?\b|\bhigh level\b|\btop players\b/i;
const NAMED = new RegExp(NAMED_MOVE, 'g');
/** Words before a move or square that make it something else than the move the claim is about. */
const ASIDE = /\b(?:after|than|against|on|of|defends|attacks|hits)\s+(?:the\s+|your\s+)?$/i;
/** A rank among the moves: "second most common", "most often", "the usual reply" (but not "the usual setup"). */
const RANKED =
  /\b(?:(second|third)[ -])?(?:most (?:(common|popular|played)|(?:often|commonly))|(usual)(?= (?:move|reply|answer|choice|continuation|retreat|try)\b))\b/gi;
const RANKS: Readonly<Record<string, number>> = { second: 2, third: 3 };
/** Before a rank: another move than the one ranked, "less sharp than the usual move". */
const COMPARED = /\b(?:than|instead of) (?:the |your )?$/i;
const WHOSE = /\b(White|Black)'s (?:\w+ and )?$/;
/** After "most common": a thing that is no single move of the position. */
const NO_ONE_MOVE = /^ (?:mistakes?|moves|replies|lines|plays)\b/i;
/** Before "usual", where the note names no move: it ranks the move it is on only as "This is the usual reply". */
const THIS_IS = /^(?:This is )?(?:the|your|White's|Black's) $/i;
/** Before a rank, where the note names no move: another action than the move it is on. */
const OTHER_ACTION = /\bbut \w+ing\b/i;
/** Between a rank and the move it names: "reply is", "reply, ", "plays", "reply: ". */
const LEADS_TO_MOVE = /^(?:[^,:]*\bis| (?:plays|with)|[^,:]*[,:]) $/;
const USUALLY = /\b(White|Black)(?: will)?(?: almost)? (?:usually|normally|always)\b/g;
/** How far after "usually" its move may stand, in characters: "usually answers by developing with". */
const USUALLY_REACH = 30;
/** After a move: another one with it, so the note speaks of a set-up: "Nf3, g3 and Bg2". */
const SET_UP = new RegExp(String.raw`^(?:,| and| together with) ${NAMED_MOVE}`);

/** The claims `text` makes about how often one move is played. */
export function playClaims(text: string): PlayClaim[] {
  return text.split(/(?<=[.;:!?]) +/).flatMap((clause) => {
    if (MASTERS.test(clause)) return [];
    const moves = [...clause.matchAll(NAMED)]
      .map((match) => ({
        san: match[4],
        start: match.index,
        end: match.index + match[0].length,
      }))
      .filter(({ start }) => !ASIDE.test(clause.slice(0, start)));
    return [...rankedMoves(clause, moves), ...usualMoves(clause, moves)];
  });
}

/** The claims of `clause` that give a move a rank: "the second most common reply". */
function rankedMoves(clause: string, moves: readonly Named[]): PlayClaim[] {
  return [...clause.matchAll(RANKED)].flatMap((match): PlayClaim[] => {
    const [words, place, adjective, usual] = match;
    const before = clause.slice(0, match.index);
    const end = match.index + words.length;
    if (COMPARED.test(before) || (adjective && NO_ONE_MOVE.test(clause.slice(end)))) return [];
    const rank = place ? RANKS[place.toLowerCase()] : 1;
    const whose = WHOSE.exec(before);
    const by = whose ? { by: colorOf(whose[1]) } : {};
    const named =
      moves.find((move) => move.start >= end && leadsTo(clause, end, move)) ??
      moves.findLast((move) => move.end <= match.index);
    if (named) return [{ rank, san: named.san, ...by }];
    // "Most often" says what is played often only with the move named, or as "plays this most often".
    if (OTHER_ACTION.test(before)) return [];
    const meansOwn = usual ? THIS_IS.test(before) : adjective || /\bthis $/i.test(before);
    return meansOwn ? [{ rank, ...by }] : [];
  });
}

/** The claims of `clause` that a side usually plays a move. */
const usualMoves = (clause: string, moves: readonly Named[]) =>
  [...clause.matchAll(USUALLY)].flatMap((match): PlayClaim[] => {
    const end = match.index + match[0].length;
    const next = moves.find(({ start }) => start >= end && start - end < USUALLY_REACH);
    if (!next || SET_UP.test(clause.slice(next.end))) return [];
    return [{ rank: 1, san: next.san, by: colorOf(match[1]) }];
  });

const colorOf = (name: string): Color => (name === 'White' ? 'white' : 'black');

/** Whether the rank ending at `end` in `clause` is `move`'s, which stands after it. */
function leadsTo(clause: string, end: number, move: Named): boolean {
  const between = clause.slice(end, move.start);
  // After a comma the move is the rank's only where another mark closes it: "reply, Qh4, is".
  return (
    LEADS_TO_MOVE.test(between) &&
    (!between.includes(',') || /^(?:[,.;!]|$)/.test(clause.slice(move.end)))
  );
}

/** The claims of the note `text` shown at `place`, with the moves they can mean. */
export const placedClaims = (text: string, place: NotePlace): PlacedClaim[] =>
  playClaims(text).map((claim) => ({ rank: claim.rank, readings: readingsOf(claim, place) }));

/** The moves `claim` can mean: the one the note is on, another there, or a reply to it. */
function readingsOf({ san, by }: PlayClaim, { pos, uci }: NotePlace): Required<NotePlace>[] {
  const own = uci && (!by || by === pos.turn) ? { pos, uci } : undefined;
  const lands = own?.uci.slice(2, 4);
  // A square alone names the note's own move there: "Retreating to a4 is the most common choice".
  if (san === undefined || san === lands) return own ? [own] : [];
  const readings = [pos, ...(uci ? [played(pos, uci)] : [])]
    .filter(({ turn }) => !by || by === turn)
    .flatMap((at) => {
      const move = sanToUci(at, san);
      return move ? [{ pos: at, uci: move }] : [];
    });
  if (readings.length > 0 || !own || !lands) return readings;
  // A study writes "Ne2" where both knights reach it.
  const piece = pos.board.getRole(parseSquare(own.uci.slice(0, 2))!);
  return san.includes(lands) && san[0] === roleToChar(piece!).toUpperCase() ? [own] : [];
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

/** Moves whose games differ by less than this share count as tied: a learner sees no difference. */
const TIE = 0.1;

/** Whether `uci` is the `rank`th most played move of `answer`, ties aside. */
function ranksAt({ counts }: ExplorerAnswer, uci: Uci, rank: number): boolean {
  const own = counts[uci] ?? 0;
  const { [uci]: _own, ...others } = counts;
  const atLeast = (games: number) => Object.values(others).filter((other) => other > games).length;
  return atLeast(own * (1 + TIE)) < rank && rank <= atLeast(own * (1 - TIE)) + 1;
}
