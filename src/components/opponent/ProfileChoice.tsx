import { useController, useDLE } from '@data-client/react';
import { a11yState, Pressable, Spinner, Stack, Text, useTheme } from '@reactive/silk-native';
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { focusIn } from '@/components/focusIn';
import { HeaderButton } from '@/components/HeaderButton';
import { InnerScroll } from '@/components/InnerScroll';
import { LookupFailure } from '@/components/sites/SiteAnswer';
import { SiteMark } from '@/components/sites/SiteMark';
import { InfoMark, Tip } from '@/components/Tip';
import { hasMouse } from '@/pointing';
import {
  GAMES_STEP,
  levelFor,
  MOST_GAMES,
  PROFILE_SPEEDS,
  type ProfileGame,
  type ProfileId,
  profileKey,
  profileRating,
} from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import {
  forgetProfile,
  getProfile,
  type Profile,
  useProfile,
  useProfileLoading,
  wantMoreGames,
} from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { useFontScale } from '@/theme/Narrow';
import { touchTarget } from '@/theme/touch';
import { listed, plural } from '@/words';

import { Followed } from './Followed';
import { ProfileSearch } from './ProfileSearch';

interface Props {
  /** The search opens, where a name takes typing, or closes: what holds this mustn't close by itself. */
  readonly onSearch?: () => void;
  readonly style?: StyleProp<ViewStyle>;
}

/**
 * Who the opponent plays as: anyone, or a person from lichess or chess.com
 * whose games the device keeps, and a search to add one, by name or from those
 * the learner follows on lichess. Under the choice, what is known of the person
 * chosen.
 */
export function ProfileChoice({ onSearch, style }: Props) {
  const { profile: chosen, people: known } = useSettings();
  const ctrl = useController();
  const dispatch = useSettingsDispatch();
  // Whoever was chosen as this opened comes first, in view; a choice made here moves nobody.
  const whose = chosen && profileKey(chosen);
  const [first] = useState(whose);
  const isFirst = (person: ProfileId) => Number(profileKey(person) === first);
  const people = [...known].sort((a, b) => isFirst(b) - isFirst(a));
  const profile = useProfile(chosen);
  const [searching, setSearching] = useState(false);
  const chipHeight = Math.max(CHIP.height, CHIP.line * useFontScale() + 2 * CHIP.border);
  const { lichess } = useDLE(getAccounts).data ?? {};

  const chips = useRef<ComponentRef<typeof View>>(null);
  // Choosing took away what had the focus: a row found, or the button that removed them.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    focusIn(chips.current, '[aria-checked="true"]');
  }, [whose, searching]);

  const choose = (id: ProfileId | undefined) => {
    setSearching(false);
    dispatch({ type: 'chosen', choice: { profile: id } });
  };
  const add = (id: ProfileId, rating: number | undefined) => {
    refocus.current = true;
    setSearching(false);
    const level = rating ? levelFor(id.site, rating) : undefined;
    dispatch({ type: 'personAdded', id, level });
    // This tab may still hold them from before another removed them.
    void ctrl.fetch(getProfile, id);
  };
  return (
    <Stack gap="2" style={style}>
      <View style={styles.heading}>
        <Eyebrow>Who you play</Eyebrow>
        <Tip tip="Practise against a lichess or chess.com player: the opponent makes the moves they play.">
          <HeaderButton
            icon={searching ? 'close' : 'search'}
            iconSize={18}
            style={styles.button}
            accessibilityRole="button"
            accessibilityLabel={searching ? 'Stop adding a player' : 'Add a player'}
            onPress={() => {
              onSearch?.();
              setSearching(!searching);
            }}
          />
        </Tip>
      </View>
      <InnerScroll
        // Two rows of people and half of the next, which says there are more; then it scrolls.
        style={[styles.peopleBox, { maxHeight: 2.5 * chipHeight + 2 * CHIP.gap }]}
      >
        <View
          ref={chips}
          accessibilityRole="radiogroup"
          accessibilityLabel="Who you play"
          style={styles.people}
        >
          <Chip chosen={!whose} onPress={() => choose(undefined)}>
            Anyone
          </Chip>
          {people.map((person) => (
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
      </InnerScroll>
      {searching ? (
        <ProfileSearch
          // The people followed are there to pick, and a phone's keyboard would cover them.
          autoFocus={!lichess || hasMouse()}
          people={(typed) => (
            <Followed
              account={lichess}
              typed={typed}
              isKnown={(name) => people.some(isPerson({ site: 'lichess', name }))}
              onFound={(name, rating) => add({ site: 'lichess', name }, rating)}
            />
          )}
          onFound={add}
        />
      ) : profile ? (
        <ProfileGamesLine
          key={profileKey(profile)}
          profile={profile}
          onRemove={() => {
            const { site, name } = profile;
            refocus.current = true;
            dispatch({ type: 'personRemoved', id: { site, name } });
            void ctrl.fetch(forgetProfile, { site, name });
          }}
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

/** A chip's height, that of its line of text, and the space between two chips. */
const CHIP = { height: 34, line: 17, gap: 8, border: 1.5 };

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  peopleBox: { flexGrow: 0 },
  people: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: CHIP.gap },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    minHeight: CHIP.height,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: CHIP.border,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  actions: { flexDirection: 'row', marginLeft: 'auto' },
  button: { minWidth: touchTarget, minHeight: touchTarget },
});
