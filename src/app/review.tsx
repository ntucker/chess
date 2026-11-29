import { useLocalSearchParams } from 'expo-router';

import { ReviewPage } from '@/components/review/ReviewPage';
import type { ReviewAddress } from '@/review/address';

type Param = string | string[] | undefined;

/** A repeated parameter (`?side=black&side=white`) reads as its first. */
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

/**
 * A finished game reviewed move by move, at `/review?moves=…&side=…&lesson=…&ply=…`;
 * a game played elsewhere adds `&white=…&black=…&from=…&result=…` (`ReviewAddress`).
 */
export default function ReviewRoute() {
  const { moves, side, lesson, ply, white, black, from, result } =
    useLocalSearchParams<Record<keyof ReviewAddress, Param>>();
  return (
    <ReviewPage
      moves={first(moves)}
      side={first(side)}
      lesson={first(lesson)}
      ply={first(ply)}
      white={first(white)}
      black={first(black)}
      from={first(from)}
      result={first(result)}
    />
  );
}
