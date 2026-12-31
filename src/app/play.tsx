import { useController } from '@data-client/react';
import { Button, Inline, Separator, Stack } from '@reactive/silk-native';

import { engineArrow, lastMoveBadge } from '@/board/drawing';
import { EvaluationEngineChoice } from '@/components/EvaluationEngineChoice';
import { useLabelled } from '@/components/Eyebrow';
import { GameStatus } from '@/components/GameStatus';
import { LessonLink } from '@/components/LessonLink';
import { OpponentChoice } from '@/components/OpponentChoice';
import { describePerson } from '@/components/opponent/words';
import { OpponentPicker, useOpponentDownload } from '@/components/OpponentPicker';
import { ScoresheetReview } from '@/components/ReviewLinks';
import { Scoresheet, ScoresheetTitle } from '@/components/Scoresheet';
import { BoardColumn, Stage } from '@/components/Stage';
import { useBackToReview } from '@/components/useBackToReview';
import { usePlayAddress } from '@/components/usePlayAddress';
import { type Color, colorName, opposite } from '@/game/replay';
import { useGame, useShownLine } from '@/game/useGame';
import { describeOpponent } from '@/opponent/opponent';
import { useKnownOpponent, useOpponent } from '@/opponent/useOpponent';
import { profileOpponent } from '@/profile/opponent';
import { personGuesses } from '@/resources/guesses';
import { gameOpponent, useWarmOpponent } from '@/resources/opponent';
import { usePlayedPerson } from '@/resources/profiles';
import { useTrained } from '@/resources/training';
import { reviewHref } from '@/review/address';
import { useSettings } from '@/settings/SettingsProvider';
import { Icon } from '@/components/Icon';

/**
 * A free game against the opponent of the settings, from its address
 * (`usePlayAddress`): at the start, or the review's "Play on from here". A
 * person chosen there plays their own moves first, then likely ones (`profileOpponent`).
 */
export default function PlayScreen() {
  const ctrl = useController();
  const { profile: chosen, evaluationEngine } = useSettings();
  const opponent = useOpponent();
  const known = useKnownOpponent();
  const trained = useTrained(chosen);
  const profile = usePlayedPerson(chosen);
  const opponentDownload = useOpponentDownload();
  const labelled = useLabelled();
  const { store, side: playerColor, setSide: setPlayerColor } = usePlayAddress();
  const back = useBackToReview();
  useWarmOpponent(known);
  const engine = gameOpponent(ctrl, known);
  const game = useGame(
    store,
    profile ? profileOpponent(profile, personGuesses(ctrl, profile.whole), engine) : engine,
    {
      side: playerColor,
      judge: evaluationEngine,
    },
  );
  const { moves, ply, current, thinking, goto } = game;
  const rivalColor = opposite(playerColor);
  const shownLine = useShownLine(store);
  const person =
    profile &&
    describePerson(profile, rivalColor, shownLine, opponent, game.lastInPlaceOf, trained);
  const { name, lead } = person ?? describeOpponent(opponent);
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
          lastMover={game.lastMover}
          rival={{
            name,
            detail: `${colorName(rivalColor)} · ${lead.toLowerCase()}`,
            // Beside a name, a phone has no room for the words of a guess.
            narrowDetail: person?.marker || undefined,
            detailControl: <OpponentPicker rated={person?.rated} />,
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
              ...engineArrow(current.turn === playerColor ? undefined : game.refutation),
            ],
            check: current.check,
            onMove: game.move,
          }}
          // Until the player's first move there is nothing to lose, so the
          // discs swap sides; afterwards, a new game keeps the side.
          onSwap={game.started ? undefined : () => newGame(rivalColor)}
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
            person={person}
            lastMover={game.lastMover}
            thinking={thinking}
            error={game.error}
            onRetry={game.retry}
            review={review}
          />
          <Separator />
          <Inline>
            <Button onPress={() => newGame(playerColor)}>
              <Icon name="refresh" size={15} /> New game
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
            <LessonLink />
          </Stack>
        </Stack>
      }
    />
  );
}
