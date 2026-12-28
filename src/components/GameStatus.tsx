import type { Href } from 'expo-router';

import { ReviewGameButton } from '@/components/ReviewLinks';
import { StatusHeadline } from '@/components/StatusHeadline';
import { endingHeadline, resultVerdict } from '@/game/ending';
import type { Color, Position } from '@/game/replay';
import { describeOpponent, type Opponent } from '@/opponent/opponent';

interface Props {
  readonly playerColor: Color;
  /** The latest position of the game. */
  readonly latest: Position;
  /** The ply on the board when it isn't the latest. */
  readonly viewing?: number;
  readonly total: number;
  /** The engine that plays on, and may not answer. */
  readonly opponent: Opponent;
  /** The person who plays their own moves before it does, and whose moves come next (`theirMoves`). */
  readonly person?: { readonly name: string; readonly whose: string };
  /** Who played the latest move, as the headline credits it, though another opponent may play on since. */
  readonly lastMover: string;
  readonly thinking: boolean;
  readonly error?: Error;
  readonly onRetry: () => void;
  /** The game's review, which the headline offers once the game ends. */
  readonly review: Href;
}

/** The headline of the panel: whose move it is, or how the game ended, with its review. */
export function GameStatus({ error, onRetry, review, ...game }: Props) {
  const ended = game.latest.result && game.viewing === undefined;
  return (
    <StatusHeadline
      {...describe(game)}
      failure={error && { who: describeOpponent(game.opponent).name, error, onRetry }}
      action={ended ? <ReviewGameButton href={review} /> : null}
    />
  );
}

type Game = Omit<Props, 'error' | 'onRetry' | 'review'>;

function describe({ viewing, total, ...game }: Game) {
  const { title, detail } = describeLatest(game);
  if (viewing === undefined) return { eyebrow: 'Now playing', title, detail };
  return {
    eyebrow:
      viewing === 0 ? 'Replaying · starting position' : `Replaying move ${viewing} of ${total}`,
    title,
    detail: 'Play a move here to try a different line, or skip ahead to the latest move.',
  };
}

function describeLatest({
  playerColor,
  latest,
  opponent,
  person,
  lastMover,
  thinking,
}: Omit<Game, 'viewing' | 'total'>) {
  const { result } = latest;
  const engine = describeOpponent(opponent);
  const { name } = person ?? engine;
  if (result) return endingHeadline(resultVerdict(result, playerColor), lastMover);
  if (latest.turn === playerColor)
    return {
      title: 'Your move.',
      detail: latest.move
        ? `${lastMover} played ${latest.move.san}.`
        : 'Drag a piece, or tap it and then its square.',
    };
  return {
    title: thinking ? `${name} is thinking…` : `${name}'s move.`,
    detail: person ? `${person.whose} ${engine.style}` : engine.style,
  };
}
