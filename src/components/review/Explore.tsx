import { Button } from '@reactive/silk-native';
import type { Href } from 'expo-router';
import type { ComponentProps } from 'react';

import { Icon } from '@/components/Icon';
import { usePushUnlessNavigating } from '@/components/navigation';
import { Tip } from '@/components/Tip';

/**
 * Explore: the openings page over the review, at the position the review
 * shows (`exploreHref`), where any move can be tried and the opportunity
 * search runs; Back returns. Disabled without an `href`, while a retry
 * waits for its move.
 */
export function Explore({
  href,
  compact,
  size,
  box,
  style,
}: {
  readonly href?: Href;
  /** Draws only its icon; screen readers hear its name either way. */
  readonly compact?: boolean;
  /** The box the button fills. */
  readonly box?: ComponentProps<typeof Tip>['style'];
} & Pick<ComponentProps<typeof Button>, 'size' | 'style'>) {
  const push = usePushUnlessNavigating();
  return (
    <Tip
      tip={
        href
          ? 'Opens this position on the board, to try any move and search for opportunities. Back returns to the review.'
          : 'Play this move first; then you can explore from it.'
      }
      focusable={!href}
      style={box}
    >
      <Button
        variant="outline"
        size={size}
        disabled={!href}
        onPress={() => href && push(href)}
        accessibilityLabel="Explore"
        style={style}
      >
        {/* The Opportunities tab's icon there. */}
        <Icon name="sparkles" size={16} />
        {compact ? null : ' Explore'}
      </Button>
    </Tip>
  );
}
