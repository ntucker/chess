import { LookOutPage } from '@/components/lookOut/LookOutPage';
import { useFirstParams } from '@/components/searchParams';

/** What the learner's own games say to look out for, at `/look-out`; `?name=` is theirs, typed on Import. */
export default function LookOutRoute() {
  const { name } = useFirstParams(['name']);
  return <LookOutPage name={name || undefined} />;
}
