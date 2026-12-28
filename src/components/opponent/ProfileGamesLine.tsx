import { useController } from '@data-client/react';
import { Spinner, Text } from '@reactive/silk-native';
import { StyleSheet, View } from 'react-native';

import { HeaderButton } from '@/components/HeaderButton';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { InfoMark, Tip } from '@/components/Tip';
import {
  GAMES_STEP,
  MOST_GAMES,
  PROFILE_SPEEDS,
  type ProfileGame,
  profileRating,
} from '@/profile/profile';
import { type Profile, useProfileLoading, wantMoreGames } from '@/resources/profiles';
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
          <Tip tip={`Remove ${name} and their games from this device.`}>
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
