import Ionicons from '@expo/vector-icons/Ionicons';
import { Button } from '@reactive/silk-native';

import { opensUrl } from '@/components/ExternalLink';
import { Tip } from '@/components/Tip';
import type { GameLinkTarget } from '@/game/origin';

/** The button by the scoresheet's title that opens an imported game's own page on its site. */
export function GameLink({ link }: { readonly link: GameLinkTarget }) {
  const label = `Game on ${link.site}`;
  return (
    <Tip tip={label}>
      <Button
        {...opensUrl(link.url)}
        size="sm"
        variant="outline"
        accessibilityRole="link"
        accessibilityLabel={label}
      >
        <Ionicons name="open-outline" size={16} />
      </Button>
    </Tip>
  );
}
