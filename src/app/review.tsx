import { useLocalSearchParams } from 'expo-router';

import { ReviewPage } from '@/components/review/ReviewPage';
import type { ReviewAddress } from '@/review/address';

type Param = string | string[] | undefined;

/** A repeated parameter (`?side=black&side=white`) reads as its first. */
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

/**
 * A finished game reviewed move by move, at `/review?moves=…&side=…&lesson=…&ply=…`;
 * a game played elsewhere adds `&white=…&black=…&from=…` (`ReviewAddress`).
 */
export default function ReviewRoute() {
  const params = useLocalSearchParams<Record<keyof ReviewAddress, Param>>();
  const address = Object.fromEntries(
    Object.entries(params).map(([name, value]) => [name, first(value)]),
  ) as ReviewAddress;
  return <ReviewPage {...address} />;
}
