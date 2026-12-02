import { useController } from '@data-client/react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, Inline, Separator, Stack } from '@reactive/silk-native';
import { useIsFocused } from 'expo-router';

import { lastMoveBadge, refutationArrow } from '@/board/drawing';
import { EvaluationEngineChoice } from '@/components/EvaluationEngineChoice';
import { useLabelled } from '@/components/Eyebrow';
import { FootnoteLink } from '@/components/FootnoteLink';
import { GameStatus } from '@/components/GameStatus';
import { OpponentChoice } from '@/components/OpponentChoice';
import { OpponentPicker, useOpponentDownload } from '@/components/OpponentPicker';
import { ScoresheetReview } from '@/components/ReviewLinks';
import { Scoresheet, ScoresheetTitle } from '@/components/Scoresheet';
import { BoardColumn, Stage } from '@/components/Stage';
import { useBackToReview } from '@/components/useBackToReview';
import { usePlayAddress } from '@/components/usePlayAddress';
import { type Color, colorName, opposite } from '@/game/replay';
import { useGame } from '@/game/useGame';
import { describeOpponent } from '@/opponent/opponent';
import { gameOpponent, opponentOfId, useWarmOpponent } from '@/resources/opponent';
import { reviewHref } from '@/review/address';
import { useSettings } from '@/settings/SettingsProvider';

/**
 * A free game against the opponent of the settings, from its address
 * (`usePlayAddress`): at the start, or the review's "Play on from here".
 */
export default function PlayScreen() {
  const ctrl = useController();
  const { opponent, evaluationEngine } = useSettings();
  const described = describeOpponent(opponent);
  const opponentDownload = useOpponentDownload();
  const labelled = useLabelled();
  const { store, side: playerColor, setSide: setPlayerColor } = usePlayAddress();
  const active = useIsFocused();
  const back = useBackToReview();
  useWarmOpponent(opponent, active);
  const game = useGame(store, gameOpponent(ctrl, opponent), {
    side: playerColor,
    active,
    judge: evaluationEngine,
  });
  const { moves, ply, current, thinking, goto } = game;
  // The opponent that played the latest move, though the learner may have picked another since.
  const latestBy = opponentOfId(game.playedBy.at(-1));
  const lastMover = latestBy
    ? describeOpponent(latestBy).name
    : colorName(opposite(game.latest.turn));
  // Not `game`, which changes every move, so `newGame` and the header's restart don't either.
  const restart = game.newGame;
  const review = reviewHref(moves, playerColor);

  const newGame = (side: Color) => {
    setPlayerColor(side);
    restart();
  };

  return (
    <Stage
      title="Free play · Opening Night"
      header={{ back, onRestart: () => newGame(playerColor) }}
      board={
        <BoardColumn
          game={game}
          lastMover={lastMover}
          rival={{
            name: described.name,
            detail: `${colorName(opposite(playerColor))} · ${described.lead.toLowerCase()}`,
            detailControl: <OpponentPicker />,
            download: opponentDownload,
          }}
          board={{
            fen: current.fen,
            orientation: playerColor,
            turnColor: current.turn,
            movableColor: game.canMove ? playerColor : undefined,
            dests: current.dests,
            lastMove: current.move ? [current.move.from, current.move.to] : undefined,
            drawings: [
              ...lastMoveBadge(current.move?.to, game.quality),
              // Only the player's mistakes: after the opponent's it would give the move away.
              ...refutationArrow(current.turn === playerColor ? undefined : game.refutation),
            ],
            check: current.check,
            onMove: game.move,
          }}
          // Until the player's first move there is nothing to lose, so the
          // discs swap sides; afterwards, a new game keeps the side.
          onSwap={game.started ? undefined : () => newGame(opposite(playerColor))}
        />
      }
      program={
        <Stack gap="5">
          <GameStatus
            playerColor={playerColor}
            latest={game.latest}
            viewing={game.atLatest ? undefined : ply}
            total={moves.length}
            opponent={opponent}
            lastMover={lastMover}
            thinking={thinking}
            error={game.error}
            onRetry={game.retry}
            review={review}
          />
          <Separator />
          <Inline>
            <Button onPress={() => newGame(playerColor)}>
              <Ionicons name="refresh" size={15} /> New game
            </Button>
          </Inline>
          <Separator />
          <Stack style={labelled}>
            <Inline align="center" justify="between" wrap="nowrap">
              <ScoresheetTitle />
              <ScoresheetReview href={review} started={moves.length > 0} resigns={game.toMove} />
            </Inline>
            <Scoresheet plies={game.plies} marks={game.qualities} ply={ply} onGoto={goto} />
          </Stack>
          <Stack gap="1">
            <OpponentChoice />
            <EvaluationEngineChoice />
            <FootnoteLink href="/" back>
              Back to the lesson
            </FootnoteLink>
          </Stack>
        </Stack>
      }
    />
  );
}
