/**
 * What the lesson shows on the board: guidance's choices (./guidance.ts) as
 * the board's shapes (src/board/drawing.ts), and the boards an idea plays
 * back through. Each idea type has a drawing of its own; a sequence of moves
 * draws its first moves and plays back the rest.
 */
import type { Board } from 'chessops/board';
import type { Chess } from 'chessops/chess';
import { makeBoardFen, makeFen } from 'chessops/fen';
import { SquareSet } from 'chessops/squareSet';
import {
  type Color,
  FILE_NAMES,
  type FileName,
  type Piece,
  type Square,
  type SquareName,
} from 'chessops/types';
import { makeSquare, opposite, parseSquare, parseUci } from 'chessops/util';

import { type Drawing, engineArrow, moveArrow, type Tone } from '@/board/drawing';
import { keyTurn, parsePositionKey, pieceAt, playLine, type Position } from '@/game/replay';
import { NO_PARTS } from '@/opportunity/trapParts';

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
import { type MarkedTrap, rowTrap, type ShownParts, shownTrap } from './trapMarks';
import {
  type GuideRowPreview,
  type LandedTrap,
  type OpportunityPreview,
  previewedOpportunity,
  type RoutePreview,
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
    ...(opportunity ? opportunityDrawings(opportunity, learner, guidance.trapsMarked) : []),
    ...candidateDrawings(guidance.drawnCandidates, opportunities, main),
    ...ideasDrawings(ideas, shown, learner),
    ...engineArrow(guidance.best),
    ...engineArrow(guidance.refutation),
    // An opportunity row's preview draws only its own moves, even at the trap's landing.
    ...(guidance.trap && !opportunity ? landedTrapDrawings(guidance.trap, shown) : []),
    ...(guidance.markedTrap ? trapDrawings(guidance.markedTrap, shown) : []),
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
 * or a guide row's line, with either the pieces its trap needs marked
 * (`rowTrap`, where `trapsMarked`) or, where that marks none, the set-up's
 * pieces labelled where it has an idea: the marks replace every label of the
 * row (Nathaniel, 2026-12-11).
 */
function opportunityDrawings(
  row: OpportunityPreview | RoutePreview,
  learner: Color,
  trapsMarked: boolean,
): Drawing[] {
  if (row.kind === 'route') return routeDrawings(row, learner);
  const trap = trapsMarked ? rowTrap(row) : NO_PARTS;
  const moves = row.kind === 'setup' ? setupDrawings(row, trap) : guideRowDrawings(row);
  const marks = partsMarks(trap);
  return [...moves, ...(marks.length ? marks : setupLabels(row, learner, moves))];
}

/**
 * The move just walked on the way to a set-up, in its side's tone (`toneOf`):
 * unnumbered, since 1 and 2 are the mistake and its answer there. None where
 * the walk skipped moves.
 */
const routeDrawings = ({ at, route, skips }: RoutePreview, learner: Color): Drawing[] =>
  skips ? [] : [moveArrow(route.at(-1)!, toneOf(opposite(keyTurn(at)), learner))];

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
 * bait and all. Example: with no trap's pieces marked, the Stafford's 5.d3
 * Bc5 labels the c5 bishop "→f2" and f2 "target".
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
  const mistake = row.kind === 'setup' ? row.mistake : row.mistake ? row.reply : undefined;
  if (!mistake) return undefined;
  const line = row.kind === 'guideRow' && row.led ? [row.led, mistake] : [mistake];
  const steps = Array.from(playLine(line, parsePositionKey(row.at)));
  // Short of the whole line, a move wasn't legal.
  const taken = steps.length > line.length ? steps.at(-1)!.move : undefined;
  return taken?.captured ? taken.to : undefined;
}

/**
 * A previewed set-up on its position, numbered as a trap's moves are: the
 * other side's mistake (1) in the danger tone, the learner's punishing reply
 * (2) in the main tone, and the mistaken side's king ringed as the target
 * where the punishment mates, unless its `trap` crosshairs it there.
 * Example: the Stafford's 5.d3 Bc5 draws 6.Bg5 and 6...Nxe4, and rings
 * White's king. None without a mistake.
 */
function setupDrawings({ at, mistake, reply, mates }: SetupPreview, trap: ShownParts): Drawing[] {
  if (!mistake) return [];
  const king = mates ? kingSquare(at) : undefined;
  const mated = king !== undefined && !trap.targets.includes(king) ? makeSquare(king) : undefined;
  return [...punishedMistake(mistake, reply, 'main'), ...(mated ? rings([mated], 'target') : [])];
}

/**
 * A mistake (1) in the danger tone and the reply that punishes it (2) in the
 * `replier` tone, its side's (`toneOf`), not the danger one: on the replier's
 * move red would read as their own mistake.
 */
const punishedMistake = (mistake: Uci, reply: Uci | undefined, replier: Tone): Drawing[] => [
  moveArrow(mistake, 'danger', 1),
  ...(reply === undefined ? [] : [moveArrow(reply, replier, 2)]),
];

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
  ];
}

/** The marks of `trap`'s pieces that stand on the board `shown` (`shownTrap`, `partsMarks`). */
export const trapDrawings = (trap: MarkedTrap, shown: PositionKey) =>
  partsMarks(shownTrap(trap, shown));

/**
 * The pieces a trap needs where the board shows them (`ShownParts`), where
 * the arrows say nothing: a crosshair on what the answer aims at, a plus on
 * the punishing side's pieces it needs, brackets on the other side's that
 * keep the king in. Example: the Stafford's 8.Qf3? Qh2# under 7...Qh4 marks
 * White's king on g1, the g4 knight and the f1 rook.
 */
function partsMarks({ targets, backers, boxers }: ShownParts): Drawing[] {
  const marks = (kind: 'crosshair' | 'plus' | 'brackets', tone: Tone, squares: readonly number[]) =>
    squares.map((square) => ({ kind, square: makeSquare(square), tone }));
  return [
    ...marks('crosshair', 'target', targets),
    ...marks(
      'brackets',
      'danger',
      boxers.map(({ square }) => square),
    ),
    ...marks('plus', 'main', backers),
  ];
}

/** The square of the king of the side to move at `key`. */
function kingSquare(key: PositionKey): Square | undefined {
  const { board, turn } = parsePositionKey(key)!;
  return board.kingOf(turn);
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
      return punishedMistake(
        idea.moves[0],
        idea.moves[1],
        toneOf(idea.learnerFalls ? opposite(learner) : learner, learner),
      );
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
  /** The position after `move` (the idea's own on the first frame); none on a plan's boards. */
  readonly key?: PositionKey;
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
      return Array.from(playLine(idea.moves, position.clone()), ({ pos, key, move }) => ({
        fen: makeFen(pos.toSetup()),
        turn: pos.turn,
        check: pos.isCheck(),
        move,
        key,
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
const rank = (side: Color, square: SquareName) => relativeRank(side, parseSquare(square));

const rings = (squares: readonly SquareName[], tone: Tone): Drawing[] =>
  squares.map((square) => ({ kind: 'ring', square, tone }));

/**
 * `squares` marked in `tone`: the empty ones tinted, and the occupied ones
 * ringed, since a square with a piece is never tinted.
 */
function marked(squares: readonly SquareName[], tone: Tone, board: Board): Drawing[] {
  const occupied = (square: SquareName) => board.has(parseSquare(square));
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
