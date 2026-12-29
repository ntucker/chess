import { useTheme } from '@reactive/silk-native';
import type { ComponentProps } from 'react';

import { chanceText, shareText } from '@/analysis/quality';
import { Icon } from '@/components/Icon';
import { Tip } from '@/components/Tip';
import type { Doubt } from '@/lesson/doubt';
import type { GuessBasis } from '@/lesson/rowShares';
import {
  type CountedShare,
  type GameCount,
  gameCountText,
  personCount,
  playedOnce,
} from '@/lesson/share';

/** In how many of a person's games they played a move: "8 of 9", or "8/9" where there is little room (`compact`). */
export const countText = ({ games, of }: GameCount, compact: boolean) =>
  compact ? `${games}/${of}` : `${games} of ${of}`;

/** Said of a move a person played once: it may not be their habit. */
export const PLAYED_ONCE = {
  // Short, since the count beside it says "1 of 9" and a phone's row is narrow.
  text: 'May not repeat it',
  tip: 'Played in only one of the games counted, so next time they may play something else',
  /** Of a chance whose every trap rests on such a move (`Trapped.once`). */
  chanceTip:
    'Each trap behind it rests on a move they played in only one of the games counted, so next time they may play something else',
} as const;

/** Said of a guessed move that a person plays more than others, by what tells so. */
export const GUESSED_HABIT = {
  similar: { text: 'From similar positions', short: 'Similar positions' },
  training: { text: 'Learned from their games', short: 'Learned' },
} as const satisfies Record<GuessBasis['from'], unknown>;

export const HABIT_ICON = 'analytics-outline' as const;

/** Why an opportunity is in doubt, as its mark says. */
export const DOUBT_TIPS: Readonly<Record<Doubt, string>> = {
  restsOnce:
    'Rests on a move they played in only one of the games counted, so next time they may play something else',
  playedOnce: PLAYED_ONCE.tip,
  passedOnce:
    'They played something else in the only game counted from there, so next time they may play into this',
};

/** `text`, read aloud with what a move played once means. */
export const spokenOnce = (text: string) => `${text}, ${PLAYED_ONCE.text.toLowerCase()}`;

/**
 * How often a move is played, as a row shows it: "36%" of a band's games, "3/9"
 * of a person's, or "3 of 9" where there is room for it, "~36%" where it is `guessed`.
 */
export function playedText(
  { guessed, ...played }: CountedShare & { readonly guessed?: true },
  compact = true,
): string | undefined {
  const count = personCount(played);
  if (count) return countText(count, compact);
  if (played.share === undefined) return undefined;
  return guessed ? guessText(played.share) : shareText(played.share);
}

/** A guess as a percentage: "~36%", but "<1%", which says as much already. */
export const guessText = (share: number) => chanceText(share).replace(/^(?!<)/, '~');

/** `playedText` as a screen reader says it: "36% of games", "3 of their 9 counted games". */
export function spokenGames(played: CountedShare): string | undefined {
  const count = personCount(played);
  if (count) return gameCountText(count);
  return played.share === undefined ? undefined : `${shareText(played.share)} of games`;
}

/** `spokenGames`, with what a move played once means. */
export function spokenPlayed(played: CountedShare): string | undefined {
  const text = spokenGames(played);
  return text && playedOnce(played) ? spokenOnce(text) : text;
}

/** The mark of a move `played` once by the person played against, its tooltip saying why; none for any other. */
export const OnceMark = ({ played }: { readonly played?: CountedShare }) =>
  played && playedOnce(played) ? <DoubtMark tip={PLAYED_ONCE.tip} /> : null;

/** How large `DoubtMark` is. */
const DOUBT_SIZE = 14;

/** The mark of what rests on a single game of a person's, `tip` saying what. */
export function DoubtMark({ tip }: { readonly tip: string }) {
  return (
    <Tip tip={tip}>
      <DoubtIcon size={DOUBT_SIZE} />
    </Tip>
  );
}

/** What marks what rests on a single game. */
export const DOUBT_ICON = 'help-circle-outline' as const;

/** `DoubtMark` for a caller with a tooltip of its own. */
export function DoubtIcon({ size, style }: Pick<ComponentProps<typeof Icon>, 'size' | 'style'>) {
  const { color } = useTheme().theme.semantic;
  return <Icon name={DOUBT_ICON} size={size} color={color.tones.accent.text} style={style} />;
}
