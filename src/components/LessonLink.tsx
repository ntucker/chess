import { FootnoteLink } from '@/components/FootnoteLink';
import { useGoHome } from '@/components/navigation';

/** Free play's link back to the lesson as the learner left it: past the review it was played on from, say. */
export function LessonLink() {
  const goHome = useGoHome();
  return (
    <FootnoteLink href="/" go={goHome}>
      Back to the lesson
    </FootnoteLink>
  );
}
