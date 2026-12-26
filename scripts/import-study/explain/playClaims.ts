/**
 * What a note says about how often a move is played ("Black's most common
 * reply", "White usually answers with c3"), and whether lichess's counts,
 * which the app shows beside the moves, say otherwise. A study often counts
 * other games, or none.
 *
 * It reads only claims that rank one move. It can't read one that names its
 * move in words ("usually takes your knight") or compares two moves ("more
 * popular than"), and it leaves claims about master games alone, since the
 * counts are not of masters.
 */
import type { Chess } from 'chessops/chess';

import { MOVE_END, MOVE_START, SAN } from '@/game/notation';
import { positionKey, sanToUci } from '@/game/replay';
import type { PositionKey, Uci } from '@/lesson/lesson';
import { MIN_GAMES } from '@/lesson/share';
import { RATING_BANDS } from '@/lichess/explorer';

import type { Explorer, ExplorerAnswer } from '../popularity';

/** A claim that one move is the `rank`th most played where it is played. */
export interface PlayClaim {
  readonly rank: number;
  /** The move as the note writes it; absent where it says "this", the move the note is on. */
  readonly san?: string;
}

/** Where a note's claims can be about: a named move may be played in any of these positions. */
export interface ClaimPlaces {
  readonly positions: readonly Chess[];
  /** The move the note is on, if any, and the position it is played in. */
  readonly own?: Reading;
}

/** A move a claim can mean, in the position it is played in. */
interface Reading {
  readonly pos: Chess;
  readonly uci: Uci;
}

/** The explorer's answers by position, one per rating band. */
export type PlayCounts = ReadonlyMap<PositionKey, readonly ExplorerAnswer[]>;

const MASTERS = /\bmasters?\b|\bhigh level\b|\btop players\b/i;
const NAMED = new RegExp(String.raw`${MOVE_START}(?:\.\.\.)?(${SAN})${MOVE_END}`, 'g');
/** Words before a move or square that make it something else than the move the claim is about. */
const ASIDE =
  /\b(?:after|than|over|on|against|from|of|at|reply to|answer to|reaches|guards|defends|protects|attacks|hits|eyes|controls)\s+(?:the\s+|your\s+)?$/i;
const MOST =
  /\b(?:(second|third)[ -])?most (?:(common|popular|played|usual)|(?:often|commonly|frequently))\b/gi;
const RANKS: Readonly<Record<string, number>> = { second: 2, third: 3 };
/** After "most common": a thing that is no single move of the position. */
const NO_ONE_MOVE =
  /^(?:,? \w+)? (?:mistakes?|blunders?|errors?|moves|replies|lines|defen[cs]es)\b/i;
/** Between "most common" and the move it names: "reply is", "reply, ", "plays", "reply: ". */
const LEADS_TO_MOVE = /^(?:[^,:]*\bis| (?:plays?|with|by)|[^,:]*[,:]) (?:the )?$/;
const USUALLY =
  /\b(?:White|Black)(?: will)?(?: almost)? (?:usually|normally|always)\b|\busual \w+ is\b/gi;
/** How far after "usually" its move may stand, in characters: "usually answers by developing with". */
const USUALLY_REACH = 30;

/** The claims `text` makes about how often one move is played. */
export function playClaims(text: string): PlayClaim[] {
  return text.split(/(?<=[.;:!?]) +/).flatMap((clause) => {
    if (MASTERS.test(clause)) return [];
    const moves = [...clause.matchAll(NAMED)]
      .map(({ 0: { length }, 1: san, index }) => ({ san, start: index, end: index + length }))
      .filter(({ start }) => !ASIDE.test(clause.slice(0, start)));
    const ranked = [...clause.matchAll(MOST)].flatMap((match): PlayClaim[] => {
      const [words, place, adjective] = match;
      const end = match.index + words.length;
      if (NO_ONE_MOVE.test(clause.slice(end))) return [];
      const rank = place ? RANKS[place.toLowerCase()] : 1;
      const next = moves.find(({ start }) => start >= end);
      // After a comma the move is the claim's only where another mark closes it: "reply, Qh4, is".
      const named =
        next &&
        LEADS_TO_MOVE.test(clause.slice(end, next.start)) &&
        (!clause.slice(end, next.start).includes(',') ||
          /^(?:[,.;!]|$)/.test(clause.slice(next.end)))
          ? next
          : moves.findLast((move) => move.end <= match.index);
      if (named) return [{ rank, san: named.san }];
      // "Most often" says what is played often only with the move named, or as "plays this most often".
      return adjective || /\bthis $/i.test(clause.slice(0, match.index)) ? [{ rank }] : [];
    });
    const usual = [...clause.matchAll(USUALLY)].flatMap((match): PlayClaim[] => {
      const end = match.index + match[0].length;
      const next = moves.find(({ start }) => start >= end && start - end < USUALLY_REACH);
      return next ? [{ rank: 1, san: next.san }] : [];
    });
    return [...ranked, ...usual];
  });
}

/** `explorer`'s answers in every rating band at each of `positions`, once per position. */
export async function playCounts(
  positions: Iterable<Chess>,
  explorer: Explorer,
): Promise<PlayCounts> {
  const counts = new Map<PositionKey, readonly ExplorerAnswer[]>();
  for (const pos of positions) {
    const key = positionKey(pos);
    if (counts.has(key)) continue;
    const answers: ExplorerAnswer[] = [];
    for (const band of RATING_BANDS) answers.push(await explorer(key, band));
    counts.set(key, answers);
  }
  return counts;
}

/**
 * Whether `text` claims a move is played more or less than `counts` say, in
 * most rating bands with `MIN_GAMES` there: a learner picks the band, and one
 * whose top two moves are nearly even is no reason to drop a claim.
 */
export const misstatesPlay = (text: string, places: ClaimPlaces, counts: PlayCounts): boolean =>
  playClaims(text).some((claim) => {
    const readings = readingsOf(claim, places);
    const bands = RATING_BANDS.flatMap((_, band) => {
      const measured = readings.flatMap(({ pos, uci }) => {
        const answer = counts.get(positionKey(pos))?.[band];
        return answer && answer.total >= MIN_GAMES ? [rankIn(answer, uci)] : [];
      });
      return measured.length > 0 ? [measured.includes(claim.rank)] : [];
    });
    return bands.filter((holds) => !holds).length > bands.length / 2;
  });

/** The moves a claim can mean: none where its words name no move that can be played. */
function readingsOf({ san }: PlayClaim, { positions, own }: ClaimPlaces): Reading[] {
  if (san === undefined) return own ? [own] : [];
  const readings = positions.flatMap((pos) => {
    const uci = sanToUci(pos, san);
    return uci ? [{ pos, uci }] : [];
  });
  if (readings.length > 0) return readings;
  // "Retreating to a5 is the most common choice" names the note's own move by its square.
  return own && own.uci.slice(2, 4) === san ? [own] : [];
}

/** `uci`'s place among the moves `answer` counts: 1 for the most played, and for one as often played as it. */
const rankIn = ({ counts }: ExplorerAnswer, uci: Uci): number =>
  1 + Object.values(counts).filter((games) => games > (counts[uci] ?? 0)).length;
