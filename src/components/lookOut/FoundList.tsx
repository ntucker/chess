import { Button, Stack, Text } from '@reactive/silk-native';
import { type ReactNode, useState } from 'react';

import type { Failure } from '@/profile/failure';
import { touchTarget } from '@/theme/touch';

import { Unfinished } from './Unfinished';
import { Working } from './Working';

/** How many cards show at first, and are added at a time: a player of 2,000 games has some 70, too many boards for a phone to draw. */
const PAGE = 10;

/** What a search over the learner's games has found so far, `children`, and under it what is left, what failed, or that there is none. */
export function FoundList({
  working,
  unfinished,
  failed,
  none,
  children,
}: {
  /** What is still being worked out, if anything. */
  readonly working: Parameters<typeof Working>[0] | undefined;
  /** Says that the list is not whole, where something `failed`. */
  readonly unfinished: string;
  readonly failed: readonly Failure[];
  /** Says that the whole search found nothing. */
  readonly none: string;
  readonly children: readonly ReactNode[];
}) {
  const [most, setMost] = useState(PAGE);
  const more = Math.min(PAGE, children.length - most);
  return (
    <Stack gap="4">
      {children.slice(0, most)}
      {more > 0 ? (
        <Button
          variant="outline"
          onPress={() => setMost(most + PAGE)}
          style={{ minHeight: touchTarget, borderRadius: 999 }}
        >
          {`Show ${more} more`}
        </Button>
      ) : null}
      {working ? (
        <Working {...working} />
      ) : failed.length ? (
        <Unfinished text={unfinished} failed={failed} />
      ) : children.length ? null : (
        <Text role="body" tone="secondary">
          {none}
        </Text>
      )}
    </Stack>
  );
}
