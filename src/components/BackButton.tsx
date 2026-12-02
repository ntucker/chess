import { HeaderButton } from '@/components/HeaderButton';
import { useBack } from '@/components/navigation';
import type { Destination } from '@/components/PlaceLink';

/** A step back that a page takes itself, such as through its own history entries. */
export interface BackStep {
  /** What a screen reader says, such as "Back to the game before". */
  readonly label: string;
  readonly onPress: () => void;
}

/**
 * A back chevron in the header: a step the page takes itself (`BackStep`),
 * or back to the page underneath (`Destination`), which kept its state (a
 * stack keeps the pages under the top one mounted), or to `href` when there
 * is none, such as after a reload. `label` is what a screen reader says,
 * such as "Back to the board".
 */
export function BackButton(back: Destination | BackStep) {
  return 'onPress' in back ? <Chevron {...back} /> : <PageBack {...back} />;
}

function PageBack({ href, label }: Destination) {
  return <Chevron label={label} onPress={useBack(href)} />;
}

function Chevron({ label, onPress }: BackStep) {
  return (
    <HeaderButton
      icon="chevron-back"
      iconSize={22}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
    />
  );
}
