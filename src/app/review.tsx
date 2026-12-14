import { useLocalSearchParams } from 'expo-router';

import { ReviewPage } from '@/components/review/ReviewPage';
import { first, type Param } from '@/components/searchParams';
import type { ReviewAddress } from '@/review/address';

/**
 * A finished game reviewed move by move, at `/review?moves=…&side=…&lesson=…&ply=…&mode=…`;
 * a game played elsewhere adds `&white=…&black=…&from=…&result=…` (`ReviewAddress`).
 */
export default function ReviewRoute() {
  const { moves, side, lesson, ply, mode, white, black, from, result } =
    useLocalSearchParams<Record<keyof ReviewAddress, Param>>();
  return (
    <ReviewPage
      moves={first(moves)}
      side={first(side)}
      lesson={first(lesson)}
      ply={first(ply)}
      mode={first(mode)}
      white={first(white)}
      black={first(black)}
      from={first(from)}
      result={first(result)}
    />
  );
}
