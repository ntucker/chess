import { useController, useDLE } from '@data-client/react';
import { a11yState, Pressable, Spinner, Stack, Text, useTheme } from '@reactive/silk-native';
import { type ReactNode, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { HeaderButton } from '@/components/HeaderButton';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import { GAMES_STEP, levelFor, type ProfileId, profileKey, profileRating } from '@/profile/profile';
import {
  getProfiles,
  type Profile,
  removeProfile,
  useProfile,
  useProfileLoading,
  wantMoreGames,
} from '@/resources/profiles';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { plural } from '@/words';

import { ProfileSearch } from './ProfileSearch';

interface Props {
  /** A name is about to be typed, so what holds this mustn't close by itself. */
  readonly onType?: () => void;
  readonly style?: StyleProp<ViewStyle>;
}

/**
 * Who the opponent plays as: anyone, or a person from lichess or chess.com
 * whose games the device keeps, and a search to add one. Under the choice,
 * what is known of the person chosen. Choosing a person sets the opponent's
 * strength near theirs, which plays where they have no game.
 */
export function ProfileChoice({ onType, style }: Props) {
  const { profile: chosen } = useSettings();
  const dispatch = useSettingsDispatch();
  const profiles = useDLE(getProfiles).data ?? [];
  const profile = useProfile(chosen);
  const [searching, setSearching] = useState(false);

  const choose = (id: ProfileId | undefined, rating?: number) => {
    setSearching(false);
    dispatch({
      type: 'chosen',
      choice: { profile: id, ...(id && rating && { opponent: levelFor(id.site, rating) }) },
    });
  };
  return (
    <Stack gap="2" style={style}>
      <Eyebrow>Who you play</Eyebrow>
      <View accessibilityRole="radiogroup" accessibilityLabel="Who you play" style={styles.people}>
        <Chip chosen={!profile} onPress={() => choose(undefined)}>
          Anyone
        </Chip>
        {profiles.map((person) => (
          <Chip
            key={profileKey(person)}
            chosen={person === profile}
            onPress={() =>
              choose({ site: person.site, name: person.name }, profileRating(person.games))
            }
            mark={<SiteMark site={person.site} />}
          >
            {person.name}
          </Chip>
        ))}
        <Tip tip="Practise against a lichess or chess.com player: the opponent makes the moves they play.">
          <HeaderButton
            icon={searching ? 'close' : 'search'}
            iconSize={18}
            accessibilityRole="button"
            accessibilityLabel={searching ? 'Stop adding a player' : 'Add a player'}
            onPress={() => {
              onType?.();
              setSearching(!searching);
            }}
          />
        </Tip>
      </View>
      {searching ? (
        <ProfileSearch onFound={choose} />
      ) : profile ? (
        <ProfileGamesLine
          key={profileKey(profile)}
          profile={profile}
          onRemove={() => choose(undefined)}
        />
      ) : null}
    </Stack>
  );
}

/** One of the people to choose from, as a pill, outlined in the accent while chosen. */
function Chip({
  chosen,
  onPress,
  mark,
  children,
}: {
  readonly chosen: boolean;
  readonly onPress: () => void;
  /** Drawn before the name. */
  readonly mark?: ReactNode;
  readonly children: string;
}) {
  const { color } = useTheme().theme.semantic;
  const { accent, neutral } = color.tones;
  return (
    <Pressable
      accessibilityRole="radio"
      {...a11yState({ checked: chosen })}
      onPress={onPress}
      style={({ hovered, pressed }) => [
        styles.chip,
        {
          borderColor: chosen ? accent.solid : neutral.border,
          backgroundColor: chosen
            ? accent.subtle
            : hovered || pressed
              ? neutral.subtle
              : 'transparent',
        },
      ]}
    >
      {mark}
      <Text role="label" tone={chosen ? 'primary' : 'secondary'} numberOfLines={1}>
        {children}
      </Text>
    </Pressable>
  );
}

/** Their rating and how many of their games are here, with more to load, and a way to forget them. */
function ProfileGamesLine({
  profile,
  onRemove,
}: {
  readonly profile: Profile;
  /** They are being forgotten: nobody plays as them any more. */
  readonly onRemove: () => void;
}) {
  const ctrl = useController();
  const { site, name, games, complete } = profile;
  const { loading, error, retry } = useProfileLoading(profile);
  const rating = profileRating(games);
  const asWhite = games.filter(({ side }) => side === 'white').length;
  return (
    <View>
      <View style={styles.line}>
        <Tip tip={gamesTip(asWhite, games.length - asWhite)} style={styles.count}>
          <Text role="label" tone="secondary" numberOfLines={1}>
            {[rating, plural(games.length, 'game')].filter(Boolean).join(' · ')}
          </Text>
          <InfoMark size={14} />
        </Tip>
        {loading ? <Spinner size="sm" tone="accent" label={`Loading ${name}'s games`} /> : null}
        <View style={styles.actions}>
          <Tip
            tip={complete ? 'Every game they have is here.' : `Load ${GAMES_STEP} older games.`}
            focusable={complete || loading}
          >
            <HeaderButton
              icon="download-outline"
              iconSize={18}
              accessibilityRole="button"
              accessibilityLabel="Load older games"
              disabled={complete || loading}
              onPress={() => void ctrl.fetch(wantMoreGames, { site, name })}
            />
          </Tip>
          <Tip tip={`Remove ${name} and their games from this device.`}>
            <HeaderButton
              icon="trash-outline"
              iconSize={18}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${name}`}
              onPress={() => {
                onRemove();
                void ctrl.fetch(removeProfile, { site, name });
              }}
            />
          </Tip>
        </View>
      </View>
      {error ? <LookupFailure site={site} error={error} retry={retry} /> : null}
    </View>
  );
}

const gamesTip = (white: number, black: number) =>
  `${white} as White and ${black} as Black: blitz, rapid and classical, the newest first.`;

const styles = StyleSheet.create({
  people: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  actions: { flexDirection: 'row', marginLeft: 'auto' },
});
