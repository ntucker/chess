import { Button, Inline, Stack, Text } from '@reactive/silk-native';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { Notation } from '@/components/Notation';
import { type Destination, PlaceLink } from '@/components/PlaceLink';
import { MaybeTip } from '@/components/Tip';
import { NEW_VERSION, NewVersionError } from '@/files/newVersion';
import { reload } from '@/files/reload';
import { narrowLength, narrowStyles, spokenOnly } from '@/theme/narrow';
import { NarrowOnly, useNarrowPart, useNarrowStyles } from '@/theme/Narrow';
import { fonts, typography } from '@/theme/theme';

export interface HeadlineProps {
  readonly eyebrow: string;
  readonly title: string;
  /** Why the title says what it does, in a tooltip on it: "A brief appearance." says why there's no verdict. */
  readonly titleTip?: string;
  readonly detail: string;
  /** The opponent `who` didn't answer with `error`, and `onRetry` asks it again. */
  readonly failure?: Failure;
  /**
   * The header names the line on a narrow page (Stage's `place`), so the headline
   * leaves its eyebrow out there.
   */
  readonly eyebrowInHeader?: boolean;
  /** The eyebrow names where the page is, and links to the screen listing the others (`PlaceLink`). */
  readonly eyebrowLink?: Destination;
  /**
   * What a narrow page draws of the headline, as one short line that
   * leaves its room to the panel below: the title run in before the detail
   * (`all`); the detail alone, when the title only says whose move it is,
   * which the name bars show (`detail`); or nothing, when the detail is how
   * to use the screen too, which the learner has seen, or the screen tells
   * it elsewhere or leaves it untold (`none`; a failure still draws the
   * detail). Without it, the narrow page draws the full
   * headline. Screen readers hear the full headline either way.
   */
  readonly news?: News;
  /** What the headline leads to, under it: "Review the game" when a game ends. */
  readonly action?: ReactNode;
  /**
   * Draws only a failure's line and the action, for a panel whose other
   * parts tell the rest: screen readers still hear the title and the detail
   * as they change. Taking no room when it draws nothing.
   */
  readonly quiet?: boolean;
}

export type News = 'all' | 'detail' | 'none';

/** A panel's headline, announced as it changes, with a retry when the opponent didn't answer. */
export function StatusHeadline({
  eyebrow,
  title,
  titleTip,
  detail,
  failure,
  eyebrowInHeader,
  eyebrowLink,
  news,
  action,
  quiet,
}: HeadlineProps) {
  const part = useNarrowPart();
  const styles = useNarrowStyles(STYLES);
  const label = (
    <PlaceLink to={eyebrowLink}>
      {(active) => <Eyebrow tone={active ? 'primary' : 'secondary'}>{eyebrow}</Eyebrow>}
    </PlaceLink>
  );
  // A failure's retry needs the detail beside it.
  const drawn = news === 'none' && failure ? 'detail' : news;
  const short = !quiet && (drawn === 'all' || drawn === 'detail');
  // Quiet, with nothing to draw, it takes no room.
  const unseen = quiet && !failure && !action;
  return (
    <Stack gap="2" {...part(drawn === 'none' && 'wide-only-spoken', unseen && spokenOnly)}>
      {/* With a short line drawn, a narrow page keeps the full headline for screen readers only; so does a quiet one. */}
      <Stack gap="2" {...part(short && 'wide-only-spoken', quiet && spokenOnly)}>
        {quiet ? null : eyebrowInHeader ? <View {...part('wide-only')}>{label}</View> : label}
        {/* The live region announces the title with its tip, and stays put while a tooltip comes and goes around it. */}
        <View accessibilityLiveRegion="polite">
          {/*
            Focus reaches the tip here even where a narrow page hides this title
            under its short line: that line is hidden from screen readers, so it
            takes no focus, and focus here shows the tooltip itself.
          */}
          <MaybeTip tip={quiet ? undefined : titleTip} focusable style={tipped.box}>
            <Text role="headingLg" accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
          </MaybeTip>
        </View>
        <Text role="bodySm" tone="secondary">
          <Notation>{detail}</Notation>
        </Text>
      </Stack>
      {short ? (
        // What the full headline says, so screen readers skip it, tip and all.
        <NarrowOnly aria-hidden>
          <MaybeTip tip={drawn === 'all' ? titleTip : undefined} style={tipped.box}>
            <Text role="bodySm" tone="secondary">
              {drawn === 'all' ? (
                <Text role="bodySm" tone="primary" style={styles.runIn}>
                  {`${title} `}
                </Text>
              ) : null}
              <Notation>{detail}</Notation>
            </Text>
          </MaybeTip>
        </NarrowOnly>
      ) : null}
      {failure ? <FailureLine {...failure} /> : null}
      {action}
    </Stack>
  );
}

interface Failure {
  readonly who: string;
  readonly error: Error;
  readonly onRetry: () => void;
}

function FailureLine(failure: Failure) {
  const { message, button } = describeFailure(failure);
  return (
    <Inline gap="3" align="center">
      <Text role="bodySm" tone="danger">
        {message}
      </Text>
      {button ? (
        <Button size="sm" variant="soft" tone="danger" onPress={button.onPress}>
          {button.label}
        </Button>
      ) : null}
    </Inline>
  );
}

/**
 * The opponent didn't answer, with a retry; or, when a newer deploy removed
 * the engine's file so asking again can't help, a reload, or what the app
 * needs when a reload can't help either.
 */
function describeFailure({ who, error, onRetry }: Failure): {
  message: string;
  button?: { label: string; onPress: () => void };
} {
  if (!(error instanceof NewVersionError))
    return { message: `${who} didn't answer.`, button: { label: 'Try again', onPress: onRetry } };
  if (error.needs) return { message: `${who} needs ${error.needs}.` };
  return { message: NEW_VERSION, button: { label: 'Reload', onPress: reload } };
}

/** The headline's size: its role's, smaller on a narrow page. */
const HEADLINE = typography.headingLg;
const TITLE_SIZE = narrowLength('headline-size', HEADLINE.size);

/** The run-in title's size: bodySm's, plus the serif's smaller x-height. */
const RUN_IN_SIZE = typography.bodySm.size + 2;

const STYLES = narrowStyles((px) => ({
  title: { fontSize: px(TITLE_SIZE), lineHeight: px(TITLE_SIZE.times(HEADLINE.lineHeight)) },
  // The display serif carries the hierarchy (theme.ts), a step up from the detail's size.
  runIn: { fontFamily: fonts.display, fontSize: RUN_IN_SIZE },
}));

const tipped = StyleSheet.create({ box: { alignSelf: 'flex-start' } });
