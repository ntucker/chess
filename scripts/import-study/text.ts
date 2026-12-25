/**
 * Reading moves and verdicts out of the study's comment text. Move numbers in
 * the text are often off by one or two, so they only break ties and rule out
 * places far off (see line.ts).
 */
import { castlingSide, type Chess } from 'chessops/chess';
import type { Color, NormalMove } from 'chessops/types';
import { makeSquare, opposite, parseUci, squareFile } from 'chessops/util';

import { MOVE_NUMBER, NAMED_MOVE, WRITTEN_MOVE } from '@/game/notation';
import { colorName, sanToUci } from '@/game/replay';
import { MAX_NOTE_WORDS, type Evaluation, type Uci } from '@/lesson/lesson';

/** A move written in a comment, like `6...Nd7` or `...Nd7`. */
export interface NamedMove {
  readonly san: string;
  /** The ply its move number names, when it has one. */
  readonly ply?: number;
  /** Black for `...`, White for a number with one dot; unknown for bare SAN. */
  readonly side?: Color;
  /** The glyph written after it (`?`, `!?`), when it has one. */
  readonly glyph?: string;
}

const NUMBERED = new RegExp(String.raw`${NAMED_MOVE}([!?]*)`, 'g');

/** `text` with castling written in zeros (`9.0-0-0`), as Wikibooks' prose often has it, in letters (`9.O-O-O`). */
export const letterCastling = (text: string) =>
  text.replace(/(?<![\w-])0-0(?:-0)?(?![\w-])/g, (zeros) => zeros.replaceAll('0', 'O'));

/**
 * The moves written in `text`, in order. A bare SAN takes the side after the
 * previous move, so `6.Nf3 Bg4 7.h3` is White, Black, White. Castling must be
 * in letters, as a `StudyMove`'s comment already is (`letterCastling`).
 */
export function namedMoves(text: string): NamedMove[] {
  const moves: NamedMove[] = [];
  for (const match of text.matchAll(NUMBERED)) {
    const [, number, dots, bareDots, written, glyph] = match;
    const san = plainSan(written);
    const marked = glyph ? { glyph } : {};
    const previous = moves.at(-1);
    if (number) {
      const black = !!dots;
      moves.push({
        san,
        ply: plyOf(Number(number), black),
        side: black ? 'black' : 'white',
        ...marked,
      });
    } else if (bareDots) {
      moves.push({ san, side: 'black', ...marked });
    } else {
      moves.push({
        san,
        ply: previous?.ply && previous.ply + 1,
        side: previous?.side && opposite(previous.side),
        ...marked,
      });
    }
  }
  return moves;
}

/** The ply of move `number` by White, or by Black when `black`: 1.e4 is ply 1, 1...c6 ply 2. */
export const plyOf = (number: number, black: boolean) => 2 * number - (black ? 0 : 1);

/**
 * The ply, as text numbers it, of the move played from `pos`. It reads the position's own move
 * number, so it holds in a chapter that starts from a FEN, where a move's `ply` counts from 1.
 */
export const nextPly = (pos: Chess) => plyOf(pos.fullmoves, pos.turn === 'black');

/**
 * How many plies a written move number may be off: two moves. Farther, the text is about some
 * other place where the same moves happen to be legal.
 */
export const NUMBER_SLACK = 4;

/** `san` without check marks or glyphs, so it compares with the study's own moves. */
export const plainSan = (san: string) => san.replace(/[+#!?]+$/, '');

/** A word that is a move, numbered or not, with any glyph or punctuation after it. */
const MOVE_WORD = new RegExp(String.raw`^${WRITTEN_MOVE}[!?.,;:)]*$`);

/**
 * Where each sentence of `text` ends (the index after its punctuation). Chess
 * punctuation is not an end: a move number before its move (`4. Nf3`,
 * `15... Bxc6`), or a glyph on a move (`5.e6? fxe6`) unless a new sentence
 * starts after it (`Play Nf3! Black is stuck.`) and the move doesn't open its own.
 */
function sentenceEnds(text: string): number[] {
  const ends: number[] = [];
  for (const match of text.matchAll(/(\S*?)([.!?]+)(?=\s|$)/g)) {
    const [, word, marks] = match;
    const end = match.index + match[0].length;
    const next = text.slice(end).trimStart().split(/\s/, 1)[0];
    const nextIsMove = next.startsWith('...') || MOVE_WORD.test(next);
    const moveNumber = /^\d+$/.test(word) && marks.startsWith('.') && nextIsMove;
    // A move that opens its sentence (`Ng3!? White wants…`, `12. Nf3! Black…`) heads it; it doesn't end it.
    const opensSentence = text
      .slice(ends.at(-1) ?? 0, match.index)
      .split(/\s+/)
      .every(
        (before) => before === '' || /^(?:\d+\.*|\.\.\.)$/.test(before) || MOVE_WORD.test(before),
      );
    const newSentence = /^[A-Z]/.test(next) && !nextIsMove && !opensSentence;
    const glyph = !marks.includes('.') && MOVE_WORD.test(word) && !newSentence;
    if (!moveNumber && !glyph) ends.push(end);
  }
  return ends;
}

/** Where the sentence of `text` holding `index` starts: after the last sentence end or line break before it. */
export function sentenceStart(text: string, index: number): number {
  const ended = sentenceEnds(text).filter((end) => end <= index);
  return Math.max(ended.at(-1) ?? 0, text.lastIndexOf('\n', index) + 1);
}

/** A word that can sit between "the" and "dubious": "the objectively dubious", "a rather dubious". */
const ADVERB = String.raw`(?:\w+ly|very|rather|quite|more|most|somewhat)`;

/**
 * "dubious" as a word, with the determiner before it ("the", "a", "an" or "this", maybe with
 * adverbs between: "the objectively dubious", not "the knight is dubious") as group 1, and the next
 * word on its line, which may be a move (`5.Nxe5`, `5. Nxe5`).
 */
const DUBIOUS = new RegExp(
  String.raw`\b(?:(the|an?|this)[ \t]+(?:${ADVERB}[ \t]+){0,2})?dubious\b(?:[ \t]+(?:${MOVE_NUMBER})?\S+)?`,
  'gi',
);

/**
 * The moves `text` condemns, by a glyph or by the word "dubious":
 * - written with `?`, `??` or `?!`;
 * - called dubious: the move right after "the dubious" and the like (`DUBIOUS`: `the objectively
 *   dubious 5.Nxe5`), else the last move its sentence names before the word (`11. Nxg5 has a high
 *   winrate but is a dubious move`).
 *
 * `?!` counts here, unlike the mistakes a comment is asked to draw (`?` and `??`), since neither
 * it nor the word proves the move errs ("it looks dubious, but it is not"): only a line that
 * punishes it does (`lineAsTrap`).
 */
export function condemnedMoves(text: string): NamedMove[] {
  const marked = namedMoves(text).filter(({ glyph }) => glyph && /^\?[?!]?$/.test(glyph));
  const called = [...text.matchAll(DUBIOUS)].flatMap(({ index, 0: match, 1: determiner }) => {
    // Prefixes of the whole text, not the sentence alone, so a bare move keeps its number.
    const before = namedMoves(text.slice(0, index));
    if (determiner) {
      const through = namedMoves(text.slice(0, index + match.length));
      if (through.length > before.length) return [through.at(-1)!];
    }
    const inSentence = before.length > namedMoves(text.slice(0, sentenceStart(text, index))).length;
    return inSentence ? [before.at(-1)!] : [];
  });
  return [...marked, ...called];
}

/**
 * The moves of `named` that the side to move in `pos` plays next by their number, give or take
 * `slack` plies, in UCI. A bare move counts only when a numbered move before it places it
 * (`3.Nf3 e6?`), since a comment also names moves deeper in its lines.
 */
export function nextMoves(named: readonly NamedMove[], pos: Chess, slack = 0): Set<Uci> {
  const next = nextPly(pos);
  return new Set(
    named.flatMap(({ san, ply, side }) => {
      const placed = ply !== undefined && Math.abs(ply - next) <= slack && side === pos.turn;
      const uci = placed ? sanToUci(pos, san) : undefined;
      return uci ? [uci] : [];
    }),
  );
}

/**
 * The study chapter a comment was copied from, as its last words: "…, https://lichess.org/study/KHRUxEM1/Bj2dzMTU,
 * 2022.07.11".
 */
const CITATION = /https:\/\/lichess\.org\/study\/\w+\/\w+,?(?:\s+\d{4}\.\d\d\.\d\d)?$/;

const HAS_LETTER = /\p{L}/u;

/**
 * Whether `text` ends a sentence of prose: a word with a period ("…hit d4."), or with "!" or "?"
 * when the word is not a move. A chapter title can end in a move glyph ("…Nc3 dxe4! Variation
 * Line #7") or a bare "?" before its link, and neither is a sentence of its own.
 */
function endsProse(text: string): boolean {
  const word = text.slice(text.search(/\S*$/));
  return HAS_LETTER.test(word) && (word.endsWith('.') || !MOVE_WORD.test(word));
}

/**
 * `text`, a study comment, without the sentence that cites the chapter it was copied from: the
 * sentences of prose before it ("Black must hit d4. See https://lichess.org/study/…"), or nothing
 * when none ends before the link. Chapter headers have none ("Tarrasch Variation: - Theory B, …,
 * https://lichess.org/study/…"), so an unpunctuated lead-in goes with them.
 */
export function withoutCitation(text: string): string {
  const citation = CITATION.exec(text);
  if (!citation) return text;
  const before = text.slice(0, citation.index);
  const end = sentenceEnds(before).findLast((at) => endsProse(before.slice(0, at)));
  return before.slice(0, end ?? 0).trim();
}

// Studies write "winrate", "win rate" or "win-rate".
const WIN_RATE_WORD = String.raw`win[\s-]?rates?`;
const RATE_WORD = String.raw`\b(?:${WIN_RATE_WORD}|scor(?:e|es|ed|ing))\b`;
const PERCENT = String.raw`\d\s?%`;

// Every "score" word counts, since a comment asked with `WIN_RATES` only loses a win-rate claim;
// "successful" only after a word that makes it a record ("the most successful move").
const WIN_RATE_MENTION = new RegExp(
  String.raw`${RATE_WORD}|\b(?:most|very|immensely|incredibly|highly)\s+successful\b`,
  'i',
);

/**
 * Whether `text` still mentions a win rate once its numbers are gone ("Nxg5 has a high winrate but
 * is dubious", "it scores best in practice", "the most successful move"), which a note must not
 * repeat either (`WIN_RATES` in convert/prompt.ts).
 */
export const mentionsWinRate = (text: string) => WIN_RATE_MENTION.test(text);

// "usually … win" names a result only when nothing follows the win: "usually wins in practice" is a
// result, "usually wins the pawn back" is a move's point.
const RESULTS_CLAIM = new RegExp(
  [
    String.raw`\busually\b[^.!?]{0,40}\b(?:wins?|won)\b(?!\s+(?:at\s+least\s+)?(?:an?|the|some|material|back)\b)`,
    String.raw`\bgames\s+(?:I|we)(?:'ve|\s+have)\s+won\b`,
    String.raw`\bwins?\s+(?:the\s+)?majority\b`,
    String.raw`\bwins?\s+practically\b`,
  ].join('|'),
  'i',
);

/**
 * Whether `text` says how often a side wins, in words ("Most of the games I've won came from Ba6",
 * "Black usually wins in practice"), which a note must not repeat (`RESULT_CLAIMS` in convert/prompt.ts).
 */
export const claimsResults = (text: string) => RESULTS_CLAIM.test(text);

/**
 * A sentence that quotes a win rate. Studies give these without saying which games or ratings they
 * count, so a note must not repeat them as fact.
 */
const WIN_RATE = new RegExp(
  [
    `${PERCENT}.*${RATE_WORD}`, // "61% winrate for Black."
    `${RATE_WORD}.*${PERCENT}`, // "Black scores 54% here.", "The winrates jump from 47 to 55%."
    // "61 winrate", "60 percent win-rate": "percent" only right before the word, since beside
    // "scores" it also names ordinary numbers ("scores better with a 2 percent space edge").
    String.raw`\d\s+(?:percent\s+)?${WIN_RATE_WORD}\b`,
    String.raw`^\d+(?:\.\d+)?\s?%\W*$`, // a bare "49%."
    String.raw`\d\s?%\s?[wb]\b`, // "(40%w,40%=,20%b)."
  ].join('|'),
  'i',
);

/** Any rate or percentage, which a sentence cut down to its point must not keep. */
const RATE_OR_PERCENT = new RegExp(`${RATE_WORD}|${PERCENT}`, 'i');

/**
 * The clause that ends a sentence, or starts it, when it only adds a win rate to the sentence's
 * point: "Play 7.d6, which has a 65% winrate.", "A +3.6 edge and a 69% winrate.", "It's equal, but
 * White has the 61% winrate.", "Although h6 has a 100% winrate, I recommend Be6."
 */
const RATE_TAIL =
  /,?\s+(?:(?:which|that)\s+(?:has|scores)|(?:with|and)(?=\s+an?\s+\d)|but|although|though)\b[^,]*$/i;
const RATE_LEAD = /^(?:although|though)\s[^,]*,\s*/i;

const HAS_LETTER_OR_DIGIT = /[\p{L}\d]/u;

/**
 * `sentence` without the win rate it quotes (`WIN_RATE`): without the clause that adds it to the
 * sentence's point (`RATE_TAIL`, `RATE_LEAD`), or nothing when no such clause holds it.
 */
function withoutWinRate(sentence: string): string {
  if (!WIN_RATE.test(sentence)) return sentence;
  let point: string;
  const lead = RATE_LEAD.exec(sentence);
  if (lead && WIN_RATE.test(lead[0])) {
    const rest = sentence.slice(lead[0].length);
    point = rest.charAt(0).toUpperCase() + rest.slice(1);
  } else {
    const tail = RATE_TAIL.exec(sentence);
    if (!tail || !WIN_RATE.test(tail[0])) return '';
    const head = sentence.slice(0, tail.index);
    // A head that ends in its own mark keeps it: "Play Nc3!, which…" is "Play Nc3!", not "Nc3!.".
    point = /[.!?]$/.test(head) ? head : head + (/[.!?]+$/.exec(tail[0])?.[0] ?? '.');
  }
  return HAS_LETTER.test(point) && !RATE_OR_PERCENT.test(point) ? point : '';
}

/**
 * A line's sentences as kept: each without the win rate it quotes (`withoutWinRate`), and empty
 * when it is what is left of a sentence dropped before it: no letter or digit ("…used to it. ;)"),
 * or dots that start no Black move ("…for Black. ..." but not "…for Black. ... Qe2").
 */
function keptSentences(sentences: readonly string[]): string[] {
  let dropping = false;
  return sentences.map((sentence, i) => {
    const blackMove = /^\.+$/.test(sentence) && !!sentences[i + 1];
    const leftover = dropping && !HAS_LETTER_OR_DIGIT.test(sentence) && !blackMove;
    const kept = leftover ? '' : withoutWinRate(sentence);
    dropping = leftover || (!!sentence && !kept);
    return kept;
  });
}

/** `text`, a study comment, with each sentence as `keptSentences` keeps it. */
export function withoutWinRates(text: string): string {
  return text
    .split('\n')
    .flatMap((line) => {
      const starts = [0, ...sentenceEnds(line)];
      const sentences = starts.map((start, i) => line.slice(start, starts[i + 1]).trim());
      const kept = keptSentences(sentences);
      if (kept.every((sentence, i) => sentence === sentences[i])) return [line];
      const rest = kept.filter(Boolean).join(' ');
      return rest ? [rest] : [];
    })
    .join('\n');
}

/**
 * A study comment as the importer reads it, once, so every later reader sees the same text:
 * castling in letters, without its chapter citation or the win rates it quotes.
 */
export const readComment = (text: string) =>
  withoutWinRates(withoutCitation(letterCastling(text.trim())));

/**
 * `text` as a note's sentence: its first sentence, cut to the word limit.
 * A placeholder until the AI step rewrites it; the whole comment stays in
 * the note's `original`.
 */
export function shorten(text: string): string {
  const trimmed = text.trim();
  const sentence = trimmed.slice(0, sentenceEnds(trimmed)[0] ?? trimmed.length);
  const words = sentence.split(/\s+/).filter(Boolean);
  return words.length <= MAX_NOTE_WORDS
    ? words.join(' ')
    : `${words.slice(0, MAX_NOTE_WORDS).join(' ')}…`;
}

/**
 * `side` doing `phrase` (written for one side: "is losing", "drops a piece"),
 * spoken to the learner as "you": "Black is losing", or "you are losing".
 * Its conjugation only knows the verbs of the trap formats (is, gets, drops,
 * loses), not free text: "has" would become "ha".
 */
export function sideDoes(side: Color, learner: Color, phrase: string): string {
  if (side !== learner) return `${colorName(side)} ${phrase}`;
  return `you ${phrase.replace(/^is\b/, 'are').replace(/^(\w+)s\b/, '$1')}`;
}

/**
 * `uci`, played in `pos`, in words to open a sentence without notation:
 * "Taking on d4 with the knight", "Checking with the queen on a5", "Pushing
 * the pawn to c4", "Taking on d8 with the pawn and promoting to a queen,
 * giving check".
 */
export function moveInWords(pos: Chess, uci: Uci): string {
  const move = parseUci(uci) as NormalMove;
  const piece = pos.board.getRole(move.from)!;
  const square = makeSquare(move.to);
  const castles = castlingSide(pos, move);
  const capture =
    !castles &&
    (pos.board.occupied.has(move.to) ||
      (piece === 'pawn' && squareFile(move.to) !== squareFile(move.from)));
  const after = pos.clone();
  after.play(move);
  const mate = after.isCheckmate();
  const check = after.isCheck();
  if (check && !castles && !move.promotion && !capture) {
    return `${mate ? 'Mating' : 'Checking'} with the ${piece} on ${square}`;
  }
  const moved = castles
    ? `Castling ${castles === 'h' ? 'short' : 'long'}`
    : capture
      ? `Taking on ${square} with the ${piece}`
      : piece === 'pawn'
        ? `Pushing the pawn to ${square}`
        : `Moving the ${piece} to ${square}`;
  const promoted = move.promotion ? ` and promoting to a ${move.promotion}` : '';
  return `${moved}${promoted}${check ? `, giving ${mate ? 'mate' : 'check'}` : ''}`;
}

/** Who a verdict favors: the evaluation's direction. */
type Direction = 'equal' | Color;

export function direction(value: Evaluation): Direction {
  if (value === 'equal') return 'equal';
  return value.startsWith('white') ? 'white' : 'black';
}

const SIDE = String.raw`(White|Black|You|you)`;
/** "White is (up to two words, not "not") better": `words` is the last word's alternatives. */
const stands = (words: string) =>
  new RegExp(String.raw`\b${SIDE} (?:is|are|stands?) (?:(?!not\b)\w+ ){0,2}(?:${words})\b`, 'g');
const VERDICTS: readonly [RegExp, (side: Color) => Direction][] = [
  [stands('better|winning'), (side) => side],
  [stands('worse|losing|lost'), (side) => opposite(side)],
  [
    new RegExp(
      String.raw`\b${SIDE} keeps? (?:a|the) (?:small|slight) (?:edge|plus|advantage)\b`,
      'g',
    ),
    (side) => side,
  ],
  [new RegExp(String.raw`\bsmall ${SIDE} edge\b`, 'g'), (side) => side],
  [
    /\b(?:position|game|line|it) is (?:\w+ )?(?:equal|level|balanced)\b|\b(?:roughly|dead|about|completely) (?:equal|level)\b|\bequal position\b/g,
    () => 'equal',
  ],
];

/** The directions of the verdicts `text` states, reading "you" as `learner`. */
export function textVerdicts(text: string, learner: Color): Set<Direction> {
  const found = new Set<Direction>();
  for (const [pattern, judge] of VERDICTS) {
    for (const match of text.matchAll(pattern)) {
      const word = match[1]?.toLowerCase();
      const side: Color = word === 'you' ? learner : word === 'black' ? 'black' : 'white';
      found.add(judge(side));
    }
  }
  return found;
}
