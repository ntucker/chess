import { useController, useDLE } from '@data-client/react';
import { a11yState, Pressable, Spinner, Stack, Text, useTheme } from '@reactive/silk-native';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { ScrollView, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { HeaderButton } from '@/components/HeaderButton';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import {
  GAMES_STEP,
  MOST_GAMES,
  type ProfileGame,
  type ProfileId,
  profileKey,
  profileRating,
} from '@/profile/profile';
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

const WEB = process.env.EXPO_OS === 'web';

interface Props {
  /** A name is about to be typed, so what holds this mustn't close by itself. */
  readonly onType?: () => void;
  readonly style?: StyleProp<ViewStyle>;
}

/**
 * Who the opponent plays as: anyone, or a person from lichess or chess.com
 * whose games the device keeps, and a search to add one. Under the choice,
 * what is known of the person chosen.
 */
export function ProfileChoice({ onType, style }: Props) {
  const { profile: chosen } = useSettings();
  const dispatch = useSettingsDispatch();
  // Whoever was chosen as this opened comes first, in view; a choice made here moves nobody.
  const [first] = useState(chosen && profileKey(chosen));
  const isFirst = (person: ProfileId) => Number(profileKey(person) === first);
  const profiles = [...(useDLE(getProfiles).data ?? [])].sort((a, b) => isFirst(b) - isFirst(a));
  const profile = useProfile(chosen);
  const [searching, setSearching] = useState(false);

  const people = useRef<ComponentRef<typeof View>>(null);
  // Choosing took away what had the focus: a row found, or the button that removed them.
  const refocus = useRef(false);
  const whose = profile && profileKey(profile);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    if (WEB) focusChosen(people.current);
  }, [whose]);

  const choose = (id: ProfileId | undefined) => {
    setSearching(false);
    dispatch({ type: 'chosen', choice: { profile: id } });
  };
  return (
    <Stack gap="2" style={style}>
      <View style={styles.heading}>
        <Eyebrow>Who you play</Eyebrow>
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
      <ScrollView nestedScrollEnabled style={styles.peopleBox}>
        <View
          ref={people}
          accessibilityRole="radiogroup"
          accessibilityLabel="Who you play"
          style={styles.people}
        >
          <Chip chosen={!profile} onPress={() => choose(undefined)}>
            Anyone
          </Chip>
          {profiles.map((person) => (
            <Chip
              key={profileKey(person)}
              chosen={profileKey(person) === whose}
              onPress={() => choose({ site: person.site, name: person.name })}
              mark={<SiteMark site={person.site} />}
            >
              {person.name}
            </Chip>
          ))}
        </View>
      </ScrollView>
      {searching ? (
        <ProfileSearch
          onFound={(id) => {
            refocus.current = true;
            choose(id);
          }}
        />
      ) : profile ? (
        <ProfileGamesLine
          key={profileKey(profile)}
          profile={profile}
          onRemove={() => {
            refocus.current = true;
            choose(undefined);
          }}
        />
      ) : null}
    </Stack>
  );
}

/** Focuses the chosen one of `people`, a page's element. */
const focusChosen = (people: unknown) =>
  (people as HTMLElement | null)?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();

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
  const full = complete || games.length >= MOST_GAMES;
  return (
    <View>
      <View style={styles.line}>
        <Tip tip={gamesTip(games)} style={styles.count}>
          <Text role="label" tone="secondary" numberOfLines={1}>
            {complete && !games.length
              ? 'No blitz, rapid or classical games'
              : [rating, plural(games.length, 'game')].filter(Boolean).join(' · ')}
          </Text>
          <InfoMark size={14} />
        </Tip>
        {loading ? <Spinner size="sm" tone="accent" label={`Loading ${name}'s games`} /> : null}
        <View style={styles.actions}>
          <Tip
            tip={
              complete
                ? 'Every game they have is here.'
                : full
                  ? `Their newest ${MOST_GAMES} games are here, the most the app keeps.`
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
              hitSlop={TOUCH_SLOP}
              onPress={() => void ctrl.fetch(wantMoreGames, { site, name })}
            />
          </Tip>
          <Tip tip={`Remove ${name} and their games from this device.`}>
            <HeaderButton
              icon="trash-outline"
              iconSize={18}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${name}`}
              hitSlop={TOUCH_SLOP}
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

function gamesTip(games: readonly ProfileGame[]) {
  const rating = profileRating(games);
  const white = games.filter(({ side }) => side === 'white').length;
  const counts = `${white} as White and ${games.length - white} as Black, blitz, rapid and classical.`;
  return rating ? `Rated ${rating} in their latest game. ${counts}` : counts;
}

/** Brings a phone's 28 px button to the 44 px a finger needs. */
const TOUCH_SLOP = 8;
/** A chip's height, and the space between two. */
const CHIP = { height: 34, gap: 8 };

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // Two rows of people and half of the next, which says there are more; then it scrolls.
  peopleBox: { flexGrow: 0, maxHeight: 2.5 * CHIP.height + 2 * CHIP.gap },
  people: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: CHIP.gap },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    minHeight: CHIP.height,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  // Apart enough that a finger's reach of one stays off the other.
  actions: { flexDirection: 'row', gap: 2 * TOUCH_SLOP, marginLeft: 'auto' },
});
