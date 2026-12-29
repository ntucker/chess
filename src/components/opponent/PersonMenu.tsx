import { Popover, useTheme } from '@reactive/silk-native';
import type { ComponentRef, RefObject } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Speed } from '@/import/game';
import { sitesWithout } from '@/profile/person';
import type { PersonProfile } from '@/resources/profiles';
import { FadingScroll, useFontScale } from '@/theme/Narrow';
import { listed } from '@/words';

import { MenuAction } from './MenuAction';
import { PersonAccounts } from './PersonAccounts';
import { useOlderGames, useRemoveTip } from './personActions';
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
  return (
    <Popover.Root open={open} onOpenChange={onClose} anchor={anchor}>
      <Popover.Content
        role="dialog"
        aria-label={`${content.person.name}'s games`}
        align="start"
        style={[styles.menu, { width: WIDTH * fontScale }]}
      >
        {/* A phone on its side has no room for all of it. */}
        <FadingScroll contentStyle={styles.content}>
          <Content {...content} onClose={onClose} />
        </FadingScroll>
      </Popover.Content>
    </Popover.Root>
  );
}

function Content({
  person,
  speed,
  onClose,
  onJoin,
  onSplit,
  onRemove,
}: Omit<Props, 'open' | 'anchor'>) {
  const { color } = useTheme().theme.semantic;
  const { name, accounts } = person;
  const older = useOlderGames(person);
  const removeTip = useRemoveTip(person);
  const missing = sitesWithout(person);
  const closing = (act: () => void) => () => {
    onClose();
    act();
  };
  return (
    <>
      <View style={styles.known}>
        <PersonAccounts person={person} speed={speed} />
        <TrainedOn person={person} />
      </View>
      <SpeedChoice person={person} speed={speed} />
      <View>
        <TrainingActions person={person} onStart={onClose} />
        <MenuAction icon="download-outline" tip={older.tip} onPress={older.load}>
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
        <View style={[styles.rule, { backgroundColor: color.borderSubtle }]} />
        <MenuAction
          icon="trash-outline"
          label={`Remove ${name}`}
          tip={removeTip}
          onPress={closing(onRemove)}
        >
          Remove
        </MenuAction>
      </View>
    </>
  );
}

/** What the four paces need side by side. */
const WIDTH = 284;

const styles = StyleSheet.create({
  menu: { padding: 0 },
  content: { padding: 6, paddingBottom: 6, gap: 6 },
  known: { paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 4, marginHorizontal: 10 },
});
