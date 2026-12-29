import { useController, useDLE } from '@data-client/react';
import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { accountNames, ownNames } from '@/accounts/accounts';
import { HeaderButton } from '@/components/HeaderButton';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { InfoMark, Tip } from '@/components/Tip';
import {
  GAMES_STEP,
  MOST_GAMES,
  PROFILE_SPEEDS,
  type ProfileGame,
  type ProfileId,
  profileRating,
} from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { type Profile, useProfileLoading, wantMoreGames } from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings } from '@/settings/SettingsProvider';
import { touchTarget } from '@/theme/touch';
import { listed, plural } from '@/words';

/**
 * What is known of a person: their rating and how many of their games are
 * here, which it loads while it shows, with more to load, and a way to forget them.
 */
export function ProfileGamesLine({
  profile,
  onRemove,
}: {
  readonly profile: Profile;
  readonly onRemove: () => void;
}) {
  const ctrl = useController();
  const { site, name, games, complete } = profile;
  const { loading, error, retry } = useProfileLoading(profile);
  const removeTip = useRemoveTip(profile);
  const rating = profileRating(games);
  const full = complete || games.length >= MOST_GAMES;
  return (
    <View>
      <View style={styles.line}>
        <Tip tip={gamesTip(games)} style={styles.count}>
          <Text role="label" tone="secondary" numberOfLines={1}>
            {complete && !games.length
              ? `No ${listed(PROFILE_SPEEDS, 'or')} games`
              : [rating, plural(games.length, 'game')].filter(Boolean).join(' · ')}
          </Text>
          <InfoMark size={14} />
        </Tip>
        {loading ? <Spinner size="sm" tone="accent" label={`Loading ${name}'s games`} /> : null}
        <View style={styles.actions}>
          <Tip
            tip={
              complete
                ? `Every game of ${name}'s is here.`
                : full
                  ? `The newest ${MOST_GAMES} of ${name}'s games are here, the most the app keeps.`
                  : `Load ${GAMES_STEP} older games.`
            }
            focusable={full || loading}
          >
            <HeaderButton
              icon="download-outline"
              iconSize={18}
              accessibilityRole="button"
              accessibilityLabel="Load older games"
              disabled={full || loading}
              style={styles.button}
              onPress={() => void ctrl.fetch(wantMoreGames, { site, name })}
            />
          </Tip>
          <Tip tip={removeTip}>
            <HeaderButton
              icon="trash-outline"
              iconSize={18}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${name}`}
              style={styles.button}
              onPress={onRemove}
            />
          </Tip>
        </View>
      </View>
      {error ? <LookupFailure site={site} error={error} retry={retry} /> : null}
    </View>
  );
}

/** What removing `id` does: their games go with them, unless something still needs them (`ProfileLoader`). */
function useRemoveTip(id: ProfileId) {
  const { people, mine } = useSettings();
  const accounts = useDLE(getAccounts).data ?? {};
  const isThem = isPerson(id);
  const { name } = id;
  if (ownNames(mine, accounts).some(isThem)) {
    if (people.some(isThem))
      return `Remove ${name} here. The games stay on this device, since ${name} is both you and someone you practise against.`;
    if (id.site === 'lichess' && accountNames(accounts).some(isThem))
      return `Remove ${name}'s games from this device. While you are signed in, they load again the next time you open this page.`;
  }
  return `Remove ${name} and their games from this device.`;
}

function gamesTip(games: readonly ProfileGame[]) {
  const rating = profileRating(games);
  const white = games.filter(({ side }) => side === 'white').length;
  const counts = `${white} as White and ${games.length - white} as Black, ${listed(PROFILE_SPEEDS)}.`;
  return rating ? `Rated ${rating} in their latest game. ${counts}` : counts;
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  actions: { flexDirection: 'row', marginLeft: 'auto' },
  button: { minWidth: touchTarget, minHeight: touchTarget },
});
