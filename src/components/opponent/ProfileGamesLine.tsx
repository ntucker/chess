import { StyleSheet, View } from 'react-native';

import type { PersonProfile } from '@/resources/profiles';
import { useFontScale } from '@/theme/Narrow';
import { TOUCH_TARGET, touchOverlap } from '@/theme/touch';

import { LoadFailures, PersonAccounts } from './PersonAccounts';
import { ACTION_ICON, ACTION_WIDTH, PersonAction } from './PersonAction';
import { useOlderGames, useRemoveTip } from './personActions';

/**
 * What is known of one of the learner's own names (`PersonAccounts`), with
 * more games to load, and a way to forget them. Someone to practise against
 * has a menu instead (`PersonMenu`).
 */
export function ProfileGamesLine({
  person,
  onRemove,
}: {
  readonly person: PersonProfile;
  readonly onRemove: () => void;
}) {
  const older = useOlderGames(person);
  const removeTip = useRemoveTip(person);
  const fontScale = useFontScale();
  return (
    <View>
      <View style={styles.line}>
        <View style={[styles.accounts, { flexBasis: ACCOUNT_WIDTH * fontScale }]}>
          <PersonAccounts person={person} />
        </View>
        <View style={styles.actions}>
          <PersonAction
            icon="download-outline"
            label="Load older games"
            tip={older.tip}
            disabled={!older.load}
            onPress={() => older.load?.()}
          />
          <PersonAction
            icon="trash-outline"
            label={`Remove ${person.name}`}
            tip={removeTip}
            onPress={onRemove}
          />
        </View>
      </View>
      <LoadFailures person={person} />
    </View>
  );
}

/** What the account's line needs, "2000 · 2000 games" included: where there is less, the buttons go under it. */
const ACCOUNT_WIDTH = 160;
/** The line's least height. */
const LINE = 36;
/** How many buttons are beside the account. */
const ACTIONS = 2;

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, minHeight: LINE },
  accounts: { flex: 1, minWidth: 0 },
  actions: {
    flexDirection: 'row',
    marginLeft: 'auto',
    // Before the account does, whose own share of the room is 1.
    flexGrow: 1000,
    flexBasis: ACTIONS * ACTION_WIDTH,
    maxWidth: ACTIONS * TOUCH_TARGET,
    marginVertical: touchOverlap(LINE),
    // Half a button on and half an icon back, which ends the last icon where the line ends.
    transform: [{ translateX: `${100 / (2 * ACTIONS)}%` }, { translateX: -ACTION_ICON / 2 }],
  },
});
