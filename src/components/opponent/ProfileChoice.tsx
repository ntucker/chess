import { useDLE } from '@data-client/react';
import { Stack } from '@reactive/silk-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { focusIn } from '@/components/focusIn';
import { HeaderButton } from '@/components/HeaderButton';
import { InnerScroll } from '@/components/InnerScroll';
import { Tip } from '@/components/Tip';
import { hasMouse } from '@/pointing';
import { type MetPlayer, type ProfileId, profileKey } from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { useProfile } from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { touchTarget } from '@/theme/touch';

import { Followed } from './Followed';
import { CHIP_GAP, PersonChip, PersonChips, useChipHeight } from './PersonChips';
import { ProfileGamesLine } from './ProfileGamesLine';
import { ProfileSearch } from './ProfileSearch';
import { usePlayAgainst } from './usePlayAgainst';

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
  const dispatch = useSettingsDispatch();
  const playAgainst = usePlayAgainst();
  // Whoever was chosen as this opened comes first, in view; a choice made here moves nobody.
  const whose = chosen && profileKey(chosen);
  const [first] = useState(whose);
  const isFirst = (person: ProfileId) => Number(profileKey(person) === first);
  const people = [...known].sort((a, b) => isFirst(b) - isFirst(a));
  const profile = useProfile(chosen);
  const [searching, setSearching] = useState(false);
  const chipHeight = useChipHeight();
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
  const add = (player: MetPlayer) => {
    refocus.current = true;
    setSearching(false);
    playAgainst(player);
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
        // Two rows of people and half of the next, which says there are more.
        maxHeight={2.5 * chipHeight + 2 * CHIP_GAP}
      >
        <PersonChips ref={chips} label="Who you play">
          <PersonChip chosen={!whose} onPress={() => choose(undefined)}>
            Anyone
          </PersonChip>
          {people.map((person) => (
            <PersonChip
              key={profileKey(person)}
              site={person.site}
              chosen={profileKey(person) === whose}
              onPress={() => choose({ site: person.site, name: person.name })}
            >
              {person.name}
            </PersonChip>
          ))}
        </PersonChips>
      </InnerScroll>
      {searching ? (
        <ProfileSearch
          placeholder="Their lichess or chess.com name"
          label="Player to practise against"
          pick="Practise against"
          // The people followed are there to pick, and a phone's keyboard would cover them.
          autoFocus={!lichess || hasMouse()}
          people={(typed) => (
            <Followed
              account={lichess}
              typed={typed}
              isKnown={(name) => people.some(isPerson({ site: 'lichess', name }))}
              onFound={(name, rating) => add({ id: { site: 'lichess', name }, rating })}
            />
          )}
          onFound={add}
        />
      ) : profile ? (
        <ProfileGamesLine
          key={profileKey(profile)}
          profile={profile}
          onRemove={() => {
            refocus.current = true;
            // Their games go with them (`ProfileLoader`).
            dispatch({ type: 'personRemoved', id: { site: profile.site, name: profile.name } });
          }}
        />
      ) : null}
    </Stack>
  );
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: { minWidth: touchTarget, minHeight: touchTarget },
});
