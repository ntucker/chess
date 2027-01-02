import { Popover, Separator } from '@reactive/silk-native';
import { type ComponentRef, type RefObject, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { CHOSEN_RADIO, focusIn } from '@/components/focusIn';
import { TipsUnder } from '@/components/Tip';
import type { Speed } from '@/import/game';
import { sitesWithout } from '@/profile/person';
import { isPretrained } from '@/profile/pretrained';
import { idOf } from '@/profile/profile';
import type { PersonProfile } from '@/resources/profiles';
import { FadingScroll, useFontScale } from '@/theme/Narrow';
import { listed } from '@/words';

import { MenuAction } from './MenuAction';
import { PersonAccounts } from './PersonAccounts';
import { useOlderGames, useRemoveTip } from './personActions';
import { PretrainedOn } from './Pretrained';
import { SpeedChoice } from './SpeedChoice';
import { TrainedOn, TrainingActions } from './Training';

interface Props {
  readonly person: PersonProfile;
  /** The time format whose games alone count. */
  readonly speed: Speed | undefined;
  readonly open: boolean;
  readonly onClose: () => void;
  /** What it opens from. */
  readonly anchor: RefObject<ComponentRef<typeof View> | null>;
  /** The learner wants to add an account of theirs on a site they have none on. */
  readonly onJoin: () => void;
  readonly onSplit: () => void;
  readonly onRemove: () => void;
}

/**
 * A person to practise against, over whatever shows them: what is known of
 * them, which of their games count, and what can be done with them. What it
 * starts that takes a while shows outside it (`TrainingProgress`), so it closes.
 */
export function PersonMenu({ open, onClose, anchor, ...content }: Props) {
  const fontScale = useFontScale();
  const menu = useRef<ComponentRef<typeof View>>(null);
  return (
    <Popover.Root open={open} onOpenChange={onClose} anchor={anchor}>
      <Popover.Content
        ref={menu}
        role="dialog"
        aria-label={`${content.person.name}'s games`}
        align="start"
        onOpenAutoFocus={(event) => {
          // Past the `TabEnd`, which Silk would find first.
          event.preventDefault();
          focusIn(menu.current, isPretrained(content.person) ? FIRST_CONTROL : CHOSEN_RADIO);
        }}
        style={[styles.menu, { width: WIDTH * fontScale }]}
      >
        <TabEnd onReach={onClose} />
        {/* A phone on its side has no room for all of it. */}
        <FadingScroll contentStyle={styles.content}>
          <TipsUnder value={menu}>
            {isPretrained(content.person) ? (
              <PretrainedContent {...content} onClose={onClose} />
            ) : (
              <Content {...content} onClose={onClose} />
            )}
          </TipsUnder>
        </FadingScroll>
        <TabEnd onReach={onClose} />
      </Popover.Content>
    </Popover.Root>
  );
}

/**
 * An end of the menu, for the Tab key on the web: the menu is drawn at the end
 * of the page, so Tab past it would leave the page. Closing it instead hands
 * the focus back to what it opened from. Every Silk popover has this gap; the fix belongs there.
 */
function TabEnd({ onReach }: { readonly onReach: () => void }) {
  if (process.env.EXPO_OS !== 'web') return null;
  return <View aria-hidden tabIndex={0} onFocus={onReach} style={styles.tabEnd} />;
}

function Content({
  person,
  speed,
  onClose,
  onJoin,
  onSplit,
  onRemove,
}: Omit<Props, 'open' | 'anchor'>) {
  const { name, accounts } = person;
  const older = useOlderGames(person);
  const missing = sitesWithout(person);
  const closing = (act: () => void) => () => {
    onClose();
    act();
  };
  return (
    <>
      <View style={styles.known}>
        <PersonAccounts person={person} speed={speed} marked />
        <TrainedOn person={person} />
      </View>
      <SpeedChoice person={person} speed={speed} />
      <View>
        <TrainingActions person={person} onClose={onClose} />
        <MenuAction
          icon="download-outline"
          tip={older.tip}
          onPress={older.load && closing(older.load)}
        >
          Load older games
        </MenuAction>
        {missing.length ? (
          <MenuAction
            icon="link-outline"
            label={`Add ${name}'s ${listed(missing)} account`}
            tip={`Add ${name}'s ${listed(missing)} account, so the games from both count.`}
            onPress={closing(onJoin)}
          >
            {`Add ${listed(missing)} account`}
          </MenuAction>
        ) : (
          <MenuAction
            icon="unlink-outline"
            label={`Split ${name}'s accounts`}
            tip={`Split into ${listed(accounts.map((id) => `${id.name} on ${id.site}`))}.`}
            onPress={closing(onSplit)}
          >
            Split accounts
          </MenuAction>
        )}
        <Separator style={styles.rule} />
        <RemoveAction person={person} onClose={onClose} onRemove={onRemove} />
      </View>
    </>
  );
}

/** For someone downloaded already trained, whose games and training come as they are. */
function PretrainedContent(props: Pick<Props, 'person' | 'onClose' | 'onRemove'>) {
  return (
    <>
      <View style={styles.known}>
        <PretrainedOn id={idOf(props.person)} />
      </View>
      <Separator style={styles.rule} />
      <RemoveAction {...props} />
    </>
  );
}

function RemoveAction({
  person,
  onClose,
  onRemove,
}: Pick<Props, 'person' | 'onClose' | 'onRemove'>) {
  const tip = useRemoveTip(person);
  return (
    <MenuAction
      icon="trash-outline"
      label={`Remove ${person.name}`}
      tip={tip}
      onPress={() => {
        onClose();
        onRemove();
      }}
    >
      Remove
    </MenuAction>
  );
}

/** Finds the first thing to press in a menu without radios: an account's link, or Remove. */
const FIRST_CONTROL = 'a, button, [role="button"]';

/** What the four paces need side by side. */
const WIDTH = 284;

const styles = StyleSheet.create({
  menu: { padding: 0 },
  // The foot's is in place of the pane's room for its fade (`FadingScroll`).
  content: { padding: 6, paddingBottom: 6, gap: 6 },
  tabEnd: { position: 'absolute' },
  known: { paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  // Silk's is as wide as what holds it, margins aside.
  rule: { width: 'auto', marginVertical: 4, marginHorizontal: 10 },
});
