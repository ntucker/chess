/**
 * What the lesson shows on the board: guidance's choices (./guidance.ts) as
 * the board's shapes (src/board/drawing.ts), and the boards an idea plays
 * back through. Each idea type draws as the tech plan's section 7 says; a
 * sequence of moves draws its first moves and plays back the rest.
 */
import type { Board } from 'chessops/board';
import type { Chess } from 'chessops/chess';
import { makeBoardFen, makeFen } from 'chessops/fen';
import { SquareSet } from 'chessops/squareSet';
import { type Color, FILE_NAMES, type FileName, type Piece, type SquareName } from 'chessops/types';
import { makeSquare, opposite, parseSquare, parseUci } from 'chessops/util';

import { type Drawing, moveArrow, refutationArrow, type Tone } from '@/board/drawing';
import { parsePositionKey, pieceAt, playLine, type Position } from '@/game/replay';
import { trapParts } from '@/opportunity/trapParts';

import type { Guidance, PlayedBack } from './guidance';
import type {
  Idea,
  Imbalance,
  PositionKey,
  Purpose,
  Structure,
  StructureFeature,
  Uci,
} from './lesson';
import type { BoardIdea } from './mistakes';
import { relativeRank, spaceSquares } from './pawns';
import { planBoards } from './plan';
import { type Candidate, mainCandidate } from './select';
import {
  type GuideRowPreview,
  type LandedTrap,
  type OpportunityPreview,
  previewedOpportunity,
  type SetupPreview,
  slidCandidate,
} from './view';

/**
 * The board's drawings for `guidance` while the board shows `shown`, for a
 * learner playing `learner`: the candidates and ideas guidance draws (ideas
 * only on the position they are about), a glow where a sliding preview's
 * piece lands (the board draws its slide), a previewed opportunity row's
 * moves, Stockfish's best move, the reply that punishes the learner's
 * mistake, and a trap fallen into (none over an opportunity row's preview).
 */
export function lessonDrawings(guidance: Guidance, shown: PositionKey, learner: Color): Drawing[] {
  const { main, opportunities, preview } = guidance;
  const ideas = guidance.drawn.filter(({ at }) => at === shown).map(({ idea }) => idea);
  const slid = slidCandidate(preview);
  const opportunity = previewedOpportunity(preview);
  return [
    ...(slid
      ? [glow(slid.to, candidateTone(slid, slid === main, opportunities.has(slid.move.uci)))]
      : []),
    ...(opportunity ? opportunityDrawings(opportunity, learner) : []),
    ...candidateDrawings(guidance.drawnCandidates, opportunities, main),
    ...ideasDrawings(ideas, shown, learner),
    ...bestDrawings(guidance.best),
    ...refutationArrow(guidance.refutation),
    // An opportunity row's preview draws only its own moves, even at the trap's landing.
    ...(guidance.trap && !opportunity ? landedTrapDrawings(guidance.trap, shown) : []),
  ];
}

/**
 * `ideas`' drawings on the position `shown`, parsed only when there are some,
 * since this runs as the pointer moves.
 */
function ideasDrawings(ideas: readonly BoardIdea[], shown: PositionKey, learner: Color): Drawing[] {
  if (!ideas.length) return [];
  const position = parsePositionKey(shown)!;
  return ideas.flatMap((idea) => ideaDrawings(idea, position, learner));
}

/**
 * A previewed opportunity row's moves on its position, a list row's set-up
 * or a guide row's line, with the set-up's pieces labelled where it has an idea.
 */
function opportunityDrawings(row: OpportunityPreview, learner: Color): Drawing[] {
  const moves = row.kind === 'setup' ? setupDrawings(row) : guideRowDrawings(row);
  return [...moves, ...setupLabels(row, learner, moves)];
}

/**
 * What a piece with a purpose does, as its label says it in a square's
 * width: "→f2" where it aims at f2, else its relation's verb.
 */
const purposeLabel = ({ relation, targets }: Purpose): string => {
  switch (relation) {
    case 'attacks':
    case 'aims':
    case 'controls':
      // Several targets don't fit a square: the first, and an ellipsis.
      return `→${targets[0]}${targets.length > 1 ? '…' : ''}`;
    case 'checks':
      return 'check';
    case 'defends':
      return 'guards';
    case 'pins':
    case 'blocks':
      return relation;
  }
};

/**
 * Labels on the pieces that make a previewed set-up work, from its idea's
 * drawings (`SetupMeasure.idea`): a piece with a purpose, a plan's route or a
 * threat says what it does ("→f2"); what a purpose bears on against the other
 * side, a pressure's target and a plan's goals are the "target"; and the
 * learner's piece the opponent's mistake takes is the "bait". One label a
 * square, the bait's first, and none of the idea's where one of `moves`
 * lands, whose number sits there. Only a set-up with an idea is labelled,
 * bait and all. Example: the Stafford's 5.d3 Bc5 labels the c5 bishop "→f2"
 * and f2 "target".
 */
function setupLabels(
  row: OpportunityPreview,
  learner: Color,
  moves: readonly Drawing[],
): Drawing[] {
  const ideas = row.ideas ?? [];
  if (!ideas.length) return [];
  const landings = new Set(
    moves.flatMap((drawing) => (drawing.kind === 'arrow' ? [drawing.to] : [])),
  );
  const labels = new Map<SquareName, { text: string; tone: Tone }>();
  const label = (square: SquareName, text: string, tone: Tone) => {
    if (!labels.has(square) && !landings.has(square)) labels.set(square, { text, tone });
  };
  // The bait is where the mistake lands, so it alone shares a square with a move's number.
  const bait = baitSquare(row);
  if (bait) labels.set(bait, { text: 'bait', tone: 'danger' });
  // What a piece does before what it is a target of, whatever the ideas' order.
  for (const idea of ideas) {
    if (idea.type === 'purpose') label(idea.from, purposeLabel(idea), ideaTone(idea, learner));
    else if (idea.type === 'plan')
      for (const { from, to } of idea.routes) label(from, `→${to}`, ideaTone(idea, learner));
    else if (idea.type === 'threat') {
      const move = parseUci(idea.move);
      if (move && 'from' in move)
        label(makeSquare(move.from), `→${makeSquare(move.to)}`, ideaTone(idea, learner));
    }
  }
  for (const square of ideas.flatMap(targetsOf)) label(square, 'target', 'target');
  return [...labels].map(([square, { text, tone }]) => ({ kind: 'label', square, text, tone }));
}

/** The squares `idea` bears on against the other side: never a piece it guards or shields. */
function targetsOf(idea: Idea): readonly SquareName[] {
  switch (idea.type) {
    case 'purpose':
      return idea.relation === 'defends' || idea.relation === 'blocks' ? [] : idea.targets;
    case 'pressure':
      return [idea.target];
    case 'plan':
      return idea.goals ?? [];
    default:
      return [];
  }
}

/**
 * Where the previewed mistake lands if it takes the learner's piece: on a
 * guide row, played after the learner's move that led there. Anything the
 * opponent takes is the learner's.
 */
function baitSquare(row: OpportunityPreview): SquareName | undefined {
  const line =
    row.kind === 'setup'
      ? [row.mistake]
      : row.mistake && row.reply
        ? [...(row.led ? [row.led] : []), row.reply]
        : [];
  if (!line.length) return undefined;
  const steps = Array.from(playLine(line, parsePositionKey(row.at)!));
  // Short of the whole line, a move wasn't legal.
  const taken = steps.length > line.length ? steps.at(-1)!.move : undefined;
  return taken?.captured ? (taken.to as SquareName) : undefined;
}

/**
 * A previewed set-up on its position, numbered as a trap's moves are: the
 * other side's mistake (1) in the danger tone, the learner's punishing reply
 * (2) in the main tone, and the mistaken side's king ringed as the target
 * where the punishment mates. Example: the Stafford's 5.d3 Bc5 draws 6.Bg5
 * and 6...Nxe4, and rings White's king.
 */
function setupDrawings({ at, mistake, reply, mates }: SetupPreview): Drawing[] {
  const mated = mates ? kingSquare(at) : undefined;
  return [
    moveArrow(mistake, 'danger', 1),
    ...(reply ? [moveArrow(reply, 'main', 2)] : []),
    ...(mated ? rings([mated], 'target') : []),
  ];
}

/**
 * A previewed guide row's last moves on the position before them, at once,
 * numbered 1 to 3 even where one is missing: 1 the learner's move that led
 * there, dashed in the plan tone, since the board doesn't show it played
 * yet; 2 the opponent's reply, in the danger tone where it is a mistake, its
 * square ringed, else as an alternative; 3 the learner's answer, in the main
 * tone. Example: the
 * Stafford's 6.Bg5? Nxe4! under 5.d3 Bc5 draws 1 Bc5 dashed, 2 Bg5 and a
 * ring on g5, 3 Nxe4.
 */
function guideRowDrawings(row: GuideRowPreview): Drawing[] {
  const { led, reply, mistake, answer } = row;
  const theirs = reply ? moveArrow(reply, mistake ? 'danger' : 'other', 2) : undefined;
  return [
    ...(led ? [{ ...moveArrow(led, 'plan', 1), dashed: true }] : []),
    ...(theirs ? [theirs] : []),
    ...(answer ? [moveArrow(answer, 'main', 3)] : []),
    ...(theirs && mistake ? rings([theirs.to], 'danger') : []),
    ...(mistake ? partsDrawings(row) : []),
  ];
}

/**
 * The pieces a "?" row's trap needs (`trapParts`), on the board its preview
 * shows, only where the arrows say nothing: a crosshair on what the answer
 * aims at, a plus on the learner's pieces it needs, brackets on the
 * opponent's that keep the king in. A piece the row's arrows move, or one
 * the board shows elsewhere (a castling rook), has no mark. Example: the
 * Stafford's 8.Qf3? Qh2# under 7...Qh4 marks White's king on g1, the g4
 * knight and the f1 rook. Kept per preview, since the board asks as the
 * pointer moves.
 */
function partsDrawings(row: GuideRowPreview): readonly Drawing[] {
  let drawn = rowParts.get(row);
  if (!drawn) rowParts.set(row, (drawn = readPartsDrawings(row)));
  return drawn;
}

const rowParts = new WeakMap<GuideRowPreview, readonly Drawing[]>();

function readPartsDrawings({ at, led, reply, answer }: GuideRowPreview): Drawing[] {
  if (!reply || !answer) return [];
  const shown = parsePositionKey(at)!;
  const line = led ? [led, reply] : [reply];
  const steps = Array.from(playLine(line, shown.clone()), ({ pos }) => pos);
  // Short of the whole line, a move wasn't legal.
  if (steps.length <= line.length) return [];
  const after = steps.at(-1)!;
  const moved = new Set(line.map((uci) => uci.slice(2, 4)));
  const stands = (square: number) => {
    const there = after.board.get(square);
    const before = shown.board.get(square);
    return (
      !moved.has(makeSquare(square)) &&
      there?.role === before?.role &&
      there?.color === before?.color
    );
  };
  const { targets, backers, boxers } = trapParts(after, answer);
  const mark = (kind: 'crosshair' | 'plus' | 'brackets', tone: Tone) => (square: number) =>
    stands(square) ? [{ kind, square: makeSquare(square), tone }] : [];
  return [
    ...targets.flatMap(mark('crosshair', 'target')),
    ...boxers.flatMap(({ square }) => mark('brackets', 'danger')(square)),
    ...backers.flatMap(mark('plus', 'main')),
  ];
}

/** The square of the king of the side to move at `key`. */
function kingSquare(key: PositionKey): SquareName | undefined {
  const { board, turn } = parsePositionKey(key)!;
  const square = board.kingOf(turn);
  return square === undefined ? undefined : makeSquare(square);
}

/**
 * A candidate's tone, on the board and its list row: the danger tone for an
 * opportunity (`Guidance.opportunities`), else the main one's, an
 * alternative's, or Stockfish's for its top moves.
 */
export function candidateTone(candidate: Candidate, isMain: boolean, opportunity: boolean): Tone {
  if (opportunity) return 'danger';
  if (candidate.engine) return 'engine';
  return isMain ? 'main' : 'other';
}

const glow = (square: SquareName, tone: Tone): Drawing => ({ kind: 'glow', square, tone });

/**
 * Each candidate's piece lit, with an arrow to where it goes, in its tone
 * (`candidateTone`): `main` (see `mainCandidate`) in the main tone, the rest
 * as alternatives.
 */
export function candidateDrawings(
  candidates: readonly Candidate[],
  opportunities: ReadonlySet<Uci>,
  main = mainCandidate(candidates),
): Drawing[] {
  const draw = (candidate: Candidate): Drawing[] => {
    const tone = candidateTone(
      candidate,
      candidate === main,
      opportunities.has(candidate.move.uci),
    );
    return [
      glow(candidate.from, tone),
      { kind: 'arrow', from: candidate.from, to: candidate.to, tone },
    ];
  };
  // The main move last, so its glow wins where two candidates move one piece.
  return [
    ...candidates.filter((c) => c !== main).flatMap(draw),
    ...candidates.filter((c) => c === main).flatMap(draw),
  ];
}

/**
 * Whether `idea` draws on the board at all (`ideaDrawings`): an evaluation
 * and a material imbalance are only words.
 */
export const drawsOnBoard = (idea: BoardIdea) =>
  idea.type !== 'evaluation' && !(idea.type === 'imbalance' && idea.kind === 'material');

/**
 * What `idea` draws in `position`, the position it is checked in. A side's
 * own pieces and squares are drawn in the main tone when it is `learner`'s
 * side and as the other side's otherwise, so both sides' features in one note
 * stay apart.
 */
export function ideaDrawings(idea: BoardIdea, position: Chess, learner: Color): Drawing[] {
  const tone = ideaTone(idea, learner);
  switch (idea.type) {
    case 'purpose':
      return [
        { kind: 'glow', square: idea.from, tone },
        ...idea.targets.flatMap((target): Drawing[] => [
          { kind: 'arrow', from: idea.from, to: target, tone },
          { kind: 'ring', square: target, tone: 'target' },
        ]),
      ];
    case 'pressure': {
      const defending = toneOf(opposite(idea.side), learner);
      return [
        ...idea.attackers.map((square): Drawing => ({ kind: 'glow', square, tone })),
        ...idea.defenders.map((square): Drawing => ({ kind: 'glow', square, tone: defending })),
        { kind: 'ring', square: idea.target, tone: 'target' },
        {
          kind: 'label',
          square: idea.target,
          text: `${idea.attackers.length} v ${idea.defenders.length}`,
          tone: 'target',
        },
      ];
    }
    case 'plan': {
      const numbered = idea.routes.length > 1;
      return [
        ...idea.routes.map(({ from, to }, n): Drawing => ({
          kind: 'arrow',
          from,
          to,
          tone,
          dashed: true,
          step: numbered ? n + 1 : undefined,
        })),
        ...(idea.goals ?? []).map((square): Drawing => ({ kind: 'ring', square, tone: 'target' })),
      ];
    }
    case 'threat':
      return [
        moveArrow(idea.move, tone),
        ...(idea.answer === undefined ? [] : [moveArrow(idea.answer, 'main')]),
      ];
    case 'trap':
      // The tempting move and the reply that punishes it; the rest plays back.
      return idea.moves.slice(0, 2).map((uci, n) => moveArrow(uci, tone, n + 1));
    case 'line':
      return [moveArrow(idea.moves[0], tone)];
    case 'structure':
      return structureDrawings(idea, position.board, tone);
    case 'imbalance':
      return imbalanceDrawings(idea, position.board, tone);
    case 'evaluation':
      return [];
  }
}

/** A side's tone: the main one for `learner`'s, the other for its opponent's. */
const toneOf = (side: Color, learner: Color): Tone => (side === learner ? 'main' : 'other');

/** The tone an idea's drawings lead with; the idea card's dot matches it. */
export function ideaTone(idea: BoardIdea, learner: Color): Tone {
  switch (idea.type) {
    case 'plan':
      return 'plan';
    case 'threat':
    case 'trap':
      return 'danger';
    case 'pressure':
    case 'structure':
    case 'imbalance':
      return toneOf(idea.side, learner);
    case 'purpose':
    case 'line':
    case 'evaluation':
      return 'main';
  }
}

/**
 * One board of an idea's playback, shaped like the game's own boards
 * (`Position`) so the board shows either the same way. A plan's boards
 * aren't games: the FEN is only the pieces, the plan's side is to move
 * throughout, and it is never in check.
 */
export interface PlaybackFrame extends Pick<Position, 'fen' | 'turn' | 'check'> {
  /** The move that led here; absent on the first frame. */
  readonly move?: Pick<NonNullable<Position['move']>, 'from' | 'to'>;
}

/**
 * The boards `idea` steps through from `position`, the position it is
 * checked in: a plan's routes, a line's or trap's moves.
 */
export function ideaPlayback(idea: PlayedBack, position: Chess): PlaybackFrame[] {
  switch (idea.type) {
    case 'plan':
      return planBoards(position, idea).map((board, n) => ({
        fen: makeBoardFen(board),
        turn: idea.side,
        check: false,
        move: idea.routes[n - 1],
      }));
    case 'line':
    case 'trap':
      return Array.from(playLine(idea.moves, position.clone()), ({ pos, move }) => ({
        fen: makeFen(pos.toSetup()),
        turn: pos.turn,
        check: pos.isCheck(),
        move,
      }));
  }
}

const squaresOf = (set: SquareSet): SquareName[] => [...set].map(makeSquare);

/**
 * A structure's features over its pawns: every piece but the pawns fades.
 * Weaknesses (isolated, backward and doubled pawns, holes, a chain's base)
 * are targets; the rest are drawn in the side's `tone`.
 */
function structureDrawings({ side, features }: Structure, board: Board, tone: Tone): Drawing[] {
  const feature = (f: StructureFeature): Drawing[] => {
    switch (f.kind) {
      case 'isolatedPawn':
      case 'backwardPawn':
        return rings(f.squares, 'target');
      case 'passedPawn':
        return rings(f.squares, tone);
      case 'pawnChain': {
        // Base first: the rearmost pawn, which the chain rests on.
        const chain = [...f.squares].sort((a, b) => rank(side, a) - rank(side, b));
        return [{ kind: 'line', squares: chain, tone }, ...rings(chain.slice(0, 1), 'target')];
      }
      case 'weakSquare':
        return marked(f.squares, 'target', board);
      case 'outpost':
        return marked(f.squares, tone, board);
      case 'doubledPawns':
        return rings(filePawns(board, side, f.files), 'target');
      case 'pawnMajority':
        return rings(filePawns(board, side, f.files), tone);
      case 'openFile':
      case 'halfOpenFile':
        // Only the empty squares: the file's pieces aren't part of it.
        return tint(squaresOf(fileSquares(f.files).diff(board.occupied)), tone);
      case 'pawnBreak':
        return [moveArrow(f.move, tone)];
    }
  };
  return [{ kind: 'fade', except: squaresOf(board.pawn) }, ...features.flatMap(feature)];
}

/**
 * An imbalance's pieces or squares: both bishops lit, or the side's space
 * (`spaceSquares`, the squares the checker counts) marked. Material draws
 * nothing, since the player bars already show who is ahead.
 */
function imbalanceDrawings({ side, kind }: Imbalance, board: Board, tone: Tone): Drawing[] {
  switch (kind) {
    case 'bishopPair':
      return squaresOf(board.pieces(side, 'bishop')).map((square) => ({
        kind: 'glow',
        square,
        tone,
      }));
    case 'space':
      return marked(squaresOf(spaceSquares(board, side)), tone, board);
    case 'material':
      return [];
  }
}

/** How far up the board `square` is from `side`'s back rank, 0 to 7. */
const rank = (side: Color, square: SquareName) => relativeRank(side, parseSquare(square)!);

const rings = (squares: readonly SquareName[], tone: Tone): Drawing[] =>
  squares.map((square) => ({ kind: 'ring', square, tone }));

/**
 * `squares` marked in `tone`: the empty ones tinted, and the occupied ones
 * ringed, since a square with a piece is never tinted.
 */
function marked(squares: readonly SquareName[], tone: Tone, board: Board): Drawing[] {
  const occupied = (square: SquareName) => board.has(parseSquare(square)!);
  return [
    ...tint(
      squares.filter((square) => !occupied(square)),
      tone,
    ),
    ...rings(squares.filter(occupied), tone),
  ];
}

const tint = (squares: SquareName[], tone: Tone): Drawing[] =>
  squares.length ? [{ kind: 'tint', squares, tone }] : [];

const fileSquares = (files: readonly FileName[]) =>
  files.reduce(
    (set, file) => set.union(SquareSet.fromFile(FILE_NAMES.indexOf(file))),
    SquareSet.empty(),
  );

/** `side`'s pawns on `files`. */
const filePawns = (board: Board, side: Color, files: readonly FileName[]) =>
  squaresOf(board.pieces(side, 'pawn').intersect(fileSquares(files)));

/** Stockfish's best move, where guidance marks it (see `Guidance.best`). */
const bestDrawings = (best: Uci | undefined): Drawing[] =>
  best ? [moveArrow(best, 'engine')] : [];

/**
 * A trap the line fell into, while the board shows where it landed: the
 * tempting move as a danger arrow, with a ghost of its piece where it stood.
 */
function landedTrapDrawings({ trap, note, landed }: LandedTrap, shown: PositionKey): Drawing[] {
  if (landed !== shown) return [];
  const tempting = moveArrow(trap.moves[0], 'danger');
  const piece = pieceAt(note.after, tempting.from)!;
  return [ghost(tempting.from, piece), tempting];
}

/** A faint `piece` on `square`, where it stood before moving. */
const ghost = (square: SquareName, { role, color }: Piece): Drawing => ({
  kind: 'ghost',
  square,
  piece: { role, color },
});
