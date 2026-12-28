import { useTheme } from '@reactive/silk-native';

import { shareText } from '@/analysis/quality';
import { Icon } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import { type CountedShare, type GameCount, gameCountText, personCount } from '@/lesson/share';

/** In how many of a person's games they played a move: "8 of 9", or "8/9" where there is little room. */
export const countText = ({ games, of }: GameCount, compact = false) =>
  compact ? `${games}/${of}` : `${games} of ${of}`;

/** Said of a move a person played once: it may not be their habit. */
export const PLAYED_ONCE = {
  icon: 'help-circle-outline',
  // Short, since the count beside it says "1 of 9" and a phone's row is narrow.
  text: 'May not repeat it',
  tip: 'Played in only one of their games, so next time they may play something else',
} as const;

/** Said of a chance that rests on one game of a person's (`Trapped.once`). */
export const ONCE_TIP =
  'Counted from only one of their games, so next time they may play something else';

/** Whether the person played against played a move in one game only. */
export const playedOnce = (share: CountedShare) => personCount(share)?.games === 1;

/** How often a move is played, for a row with little room: "36%" of a band's games, "3/9" of a person's. */
export function playedText(played: CountedShare): string | undefined {
  const count = personCount(played);
  if (count) return countText(count, true);
  return played.share === undefined ? undefined : shareText(played.share);
}

/** `playedText` as a screen reader says it, with what a move played once means. */
export function spokenPlayed(played: CountedShare): string | undefined {
  const count = personCount(played);
  if (!count) return played.share === undefined ? undefined : `${shareText(played.share)} of games`;
  const text = gameCountText(count);
  return playedOnce(played) ? `${text}, ${PLAYED_ONCE.text.toLowerCase()}` : text;
}

/** The mark of a move `played` once by the person played against, its tooltip saying why; none for any other. */
export const OnceMark = ({ played }: { readonly played?: CountedShare }) =>
  played && playedOnce(played) ? <DoubtMark tip={PLAYED_ONCE.tip} /> : null;

/** The mark of what rests on a single game of a person's, `tip` saying what. */
export function DoubtMark({ tip }: { readonly tip: string }) {
  const { color } = useTheme().theme.semantic;
  return (
    <Tip tip={tip}>
      <Icon name={PLAYED_ONCE.icon} size={14} color={color.tones.accent.text} />
    </Tip>
  );
}
