import { ReviewGameButton } from '@/components/ReviewLinks';
import { type News, StatusHeadline } from '@/components/StatusHeadline';

import type { LessonScreenModel } from '../useLessonScreen';

/**
 * The lesson's headline, with "Review the game" under it once the game
 * ends, drawing `news` of it on a phone (`headlineNews`), or `quiet`, only
 * a failure and that offer, beside the board.
 */
export function LessonHeadline({
  model: { headline, review },
  news,
  quiet,
}: {
  readonly model: Pick<LessonScreenModel, 'headline' | 'review'>;
  readonly news?: News;
  readonly quiet?: boolean;
}) {
  return (
    <StatusHeadline
      {...headline}
      eyebrowInHeader
      action={review.offered ? <ReviewGameButton href={review.button.href} /> : null}
      news={news}
      quiet={quiet}
    />
  );
}
