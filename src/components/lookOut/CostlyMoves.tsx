import { Text, useTheme } from '@reactive/silk-native';
import { Text as InlineText } from 'react-native';

import { percent } from '@/analysis/quality';
import { Notation } from '@/components/Notation';
import { lastStep, sanAt } from '@/game/replay';
import { REPEATED } from '@/profile/lookOut';
import type { LookOutMove, useCostlyMoves } from '@/profile/useCostlyMoves';
import { plural } from '@/words';

import { FoundList } from './FoundList';
import { LookOutCard } from './LookOutCard';

/** How often a move counts as one they keep playing, in words. */
const OFTEN = `${REPEATED} or more games`;

/** The moves the learner keeps playing that cost them, as Stockfish finds them one by one. */
export function CostlyMoves({ moves, repeats, left, failed }: ReturnType<typeof useCostlyMoves>) {
  return (
    <FoundList
      working={
        left
          ? {
              label: 'Checking your moves',
              text: `${plural(left, 'move')} left to check`,
              tip: `Stockfish checks each move you played in ${OFTEN}. What it finds is kept on this device.`,
            }
          : undefined
      }
      unfinished="Some of your moves could not be checked."
      failed={failed}
      none={
        repeats
          ? `None of the moves you played in ${OFTEN} costs you enough to look out for.`
          : `No move yet that you played in ${OFTEN}.`
      }
    >
      {moves.map((move) => (
        <CostlyMoveCard key={move.id} move={move} />
      ))}
    </FoundList>
  );
}

/** One such move: what it costs, and what to play instead. */
function CostlyMoveCard({ move }: { readonly move: LookOutMove }) {
  const { line, side, uci, instead, lesson, games, of, before, loss } = move;
  const { tones } = useTheme().theme.semantic.color;
  return (
    <LookOutCard
      line={line}
      side={side}
      mistake={uci}
      instead={instead}
      lesson={lesson}
      beside={
        <Text role="label" tone="secondary">
          {`${games} of your ${plural(of, 'game')}`}
        </Text>
      }
    >
      <Text role="label">
        {`Winning chances ${percent(before)} → `}
        <InlineText style={{ color: tones.danger.text }}>{percent(before - loss)}</InlineText>
      </Text>
      <Text role="label" tone="secondary">
        {'Play '}
        <InlineText style={{ color: tones.success.text }}>
          <Notation>{sanAt(lastStep(line).key, instead)}</Notation>
        </InlineText>
        {' instead'}
      </Text>
    </LookOutCard>
  );
}
