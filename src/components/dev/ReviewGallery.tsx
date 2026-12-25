import { Surface, Text } from '@reactive/silk-native';
import { Link } from 'expo-router';
import { useReducer } from 'react';
import { StyleSheet, View } from 'react-native';

import { evaluationFromScore } from '@/engine/uci';
import type { FinalAnalysis } from '@/evaluation/evaluation';
import { ReviewPanel } from '@/components/review/ReviewPanel';
import { type ReviewView, sideNames } from '@/components/review/reviewView';
import { legalMoveCounts, replay } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';
import { reviewHref } from '@/review/address';
import { compareMove } from '@/review/comparison';
import { movesGivenUp } from '@/review/refine';
import { hiddenUntil, momentAt } from '@/review/retry';
import { gameAccuracy } from '@/review/accuracy';
import { moments, reviewMoves, tally } from '@/review/review';
import { type ReviewScreen, reviewedGame, reviewReducer, startReview } from '@/review/screen';

import { DevCard, DevPage, devStyles } from './DevPage';

/**
 * Each state of the review's panel, side by side, on one game: a Caro-Kann
 * Advance where Black leaves the guide with 7...Qxb2, a blunder. The app
 * doesn't link here.
 */
export function ReviewGallery() {
  return (
    <DevPage
      title="Game review"
      intro="The review's panel in each state it can be in, for one Caro-Kann game where Black blunders with 7...Qxb2. Step through each with its scoresheet; point at a move card's rows."
    >
      <Link href={reviewHref(LINE, 'black', 'caro-kann', { mode: 'practice' })}>
        <Text role="body" tone="accent">
          {"Open this game's review, searched for real"}
        </Text>
      </Link>
      <View style={devStyles.grid}>
        {STATES.map((state) => (
          <StateCard key={state.title} {...state} />
        ))}
      </View>
    </DevPage>
  );
}

/** The game: the guide's moves to 5...c5, then 6.Be3 Qb6 7.Nc3 Qxb2. */
const LINE: Uci[] = [
  'e2e4',
  'c7c6',
  'd2d4',
  'd7d5',
  'e4e5',
  'c8f5',
  'g1f3',
  'e7e6',
  'f1e2',
  'c6c5',
  'c1e3',
  'd8b6',
  'b1c3',
  'b6b2',
];
const PLIES = replay(LINE);
/** The first ten moves are the guide's. */
const BOOK = LINE.map((_, n) => (n < 10 ? ('book' as const) : undefined));
const LEGAL = legalMoveCounts(PLIES);
const GIVEN_UP = movesGivenUp(PLIES);

/** A final analysis of lines (move, White's advantage in pawns), best first. */
const analysis = (...lines: [Uci, number][]): FinalAnalysis => ({
  lines: lines.map(([uci, pawns]) => ({
    uci,
    evaluation: evaluationFromScore({ kind: 'cp', value: pawns * 100 }, 0),
  })),
  depth: 18,
  final: true,
});

/** Stockfish's analyses of the positions after the guide's moves, by ply. */
const SEARCHED: Readonly<Record<number, FinalAnalysis>> = {
  10: analysis(['c2c3', 0.4], ['c1e3', 0.3], ['e1g1', 0.2]),
  11: analysis(['d8b6', 0.3], ['b8c6', 0.4], ['c5d4', 0.5]),
  12: analysis(['b1c3', 0.4], ['b2b3', 0.3], ['d1c1', 0.2]),
  13: analysis(['b8c6', 0.3], ['c5c4', 0.5], ['g8e7', 0.6]),
  14: analysis(['c3b5', 3.6], ['e3d2', 1.2], ['e1g1', 0.9]),
};

/** Stockfish's analyses after the tries it didn't list, by try: 7...a6 lets White win the queen. */
const TRIED: Readonly<Record<Uci, FinalAnalysis>> = { a7a6: analysis(['c3a4', 2.5]) };

interface State {
  readonly title: string;
  readonly sentence: string;
  /** The plies whose analyses have come in. */
  readonly searched: readonly number[];
  /** Plies whose search gave up. */
  readonly failed?: readonly number[];
  /** Where the card starts. */
  readonly ply: number;
  /** The retries there: the tries at 7...Qxb2, and what the board shows. */
  readonly retried?: Pick<ReviewScreen, 'tries' | 'shown' | 'board'>;
  /** Black's accuracy, made up: this game is too short for a real one. */
  readonly accuracy?: number;
  /** Whether the game was played in Practice, where a mistake hides its answer for a retry; it was, unless said. */
  readonly practice?: boolean;
}

const STATES: readonly State[] = [
  {
    title: 'Coming in',
    sentence: 'The start, while Stockfish still checks the last moves.',
    searched: [10, 11],
    ply: 0,
  },
  {
    title: 'A move still waiting',
    sentence: '7...Qxb2 before the search after it lands: no label, and a dashed ring.',
    searched: [10, 11, 12, 13],
    ply: 14,
  },
  {
    title: 'A blunder',
    sentence: "7...Qxb2 judged, beside Stockfish's top moves from the position before it.",
    searched: [10, 11, 12, 13, 14],
    ply: 14,
  },
  {
    title: 'Outside Practice',
    sentence:
      "7...Qxb2 in a game played in Explore: Stockfish's moves show at once, with no Retry or Show best.",
    searched: [10, 11, 12, 13, 14],
    ply: 14,
    practice: false,
  },
  {
    title: 'Retry first',
    sentence:
      "After a retry that missed with 7...a6: Stockfish's moves stay hidden until a try passes or Show best.",
    searched: [10, 11, 12, 13, 14],
    ply: 14,
    retried: { tries: new Map([[14, ['a7a6']]]), shown: new Set(), board: 'try' },
  },
  {
    title: 'A retry that passed',
    sentence:
      "7...Nc6, Stockfish's best, on the second try: the moves show, and Show best is done.",
    searched: [10, 11, 12, 13, 14],
    ply: 14,
    retried: { tries: new Map([[14, ['a7a6', 'b8c6']]]), shown: new Set(), board: 'try' },
  },
  {
    title: 'Show best',
    sentence: "Show best pressed at 7...Qxb2: Stockfish's move on the board, and the moves shown.",
    searched: [10, 11, 12, 13, 14],
    ply: 14,
    retried: { tries: new Map(), shown: new Set([14]), board: 'answer' },
  },
  {
    title: 'A search that gave up',
    sentence: 'Stockfish stopped on the position after 7...Qxb2: Try again searches it again.',
    searched: [10, 11, 12, 13],
    failed: [14],
    ply: 14,
  },
  {
    title: 'Checked',
    sentence:
      "The start once every move is checked: Black's 7 moves are too few for a verdict, and the tally.",
    searched: [10, 11, 12, 13, 14],
    ply: 0,
  },
  {
    title: 'A verdict',
    sentence: 'The start as a longer game would show it, with an accuracy of 81: Warm applause.',
    searched: [10, 11, 12, 13, 14],
    ply: 0,
    accuracy: 81,
  },
];

function StateCard({
  title,
  sentence,
  searched,
  failed = [],
  ply,
  retried,
  accuracy,
  practice = true,
}: State) {
  const game = reviewedGame('black', LINE);
  const [screen, dispatch] = useReducer(reviewReducer, { ...startReview(game), ...retried, ply });
  const analyses = PLIES.map((_, n) => (searched.includes(n) ? SEARCHED[n] : undefined));
  const lost = new Set(failed);
  const input = {
    plies: PLIES,
    book: BOOK,
    legal: LEGAL,
    analyses,
    failed: lost,
    givenUp: GIVEN_UP,
  };
  const moves = reviewMoves(input);
  const moment = momentAt({
    game: input,
    moves,
    learner: 'black',
    practice,
    book: new Map(),
    screen,
    tryAnalyses: (screen.tries.get(screen.ply) ?? []).map((uci) => TRIED[uci]),
    tryFailed: [],
  });
  const review: ReviewView = {
    plies: PLIES,
    ply: screen.ply,
    moves,
    analyses,
    book: BOOK,
    moments: moments(moves, 'black').map((move) => move + 1),
    pointed: screen.pointed,
    nextMoment: undefined,
    moment,
    hidden: hiddenUntil(moment),
    comparison: screen.ply > 0 ? compareMove(input, screen.ply, 'black', new Map()) : undefined,
    goto: (target) => dispatch({ type: 'goto', ply: target }),
    point: (uci) => dispatch({ type: 'point', uci }),
    retry: () => dispatch({ type: 'retry' }),
    showAnswer: () => dispatch({ type: 'show answer' }),
    side: undefined,
    toSide: () => {},
    instead: () => {},
    showRare: () => {},
    shownLine: LINE.slice(0, screen.ply),
    tryFailure: undefined,
    searchTriesAgain: () => {},
    tryAgain: () => {},
    failure: () => (failed.length ? new Error('Stockfish stopped') : undefined),
    tally: { white: tally(moves, 'white'), black: tally(moves, 'black') },
    accuracy: {
      white: gameAccuracy(moves, analyses, BOOK, 'white', lost),
      black: accuracy ?? gameAccuracy(moves, analyses, BOOK, 'black', lost),
    },
  };
  return (
    <DevCard title={title} sentence={sentence} style={styles.card}>
      <Surface elevation="raised" radius="md" border="subtle" style={styles.panel}>
        <ReviewPanel
          names={sideNames('black')}
          eyebrow="Review · Caro-Kann"
          learner="black"
          review={review}
          lesson="caro-kann"
        />
      </Surface>
    </DevCard>
  );
}

const styles = StyleSheet.create({
  // As wide as the panel beside a board.
  card: { flexBasis: 340, maxWidth: 400 },
  panel: { padding: 20 },
});
