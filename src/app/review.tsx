import { ReviewPage } from '@/components/review/ReviewPage';
import { useFirstParams } from '@/components/searchParams';
import { REVIEW_PARAMS } from '@/review/address';

/**
 * A finished game reviewed move by move, at `/review?moves=…&side=…&lesson=…&ply=…&mode=…`;
 * a game played elsewhere adds `&white=…&black=…&from=…&result=…` (`REVIEW_PARAMS`).
 */
export default function ReviewRoute() {
  return <ReviewPage {...useFirstParams(REVIEW_PARAMS)} />;
}
