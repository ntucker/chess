import { useController, useDLE } from '@data-client/react';
import { Stack } from '@reactive/silk-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Eyebrow } from '@/components/Eyebrow';
import { focusIn } from '@/components/focusIn';
import { buttonOverlap, HeaderButton } from '@/components/HeaderButton';
import { InnerScroll } from '@/components/InnerScroll';
import { Tip } from '@/components/Tip';
import { GAME_SITES } from '@/game/origin';
import { hasMouse } from '@/pointing';
import { hasAccount, sitesOf, sitesWithout } from '@/profile/person';
import {
  idOf,
  levelFor,
  type MetPlayer,
  type ProfileId,
  profileKey,
  profileRating,
} from '@/profile/profile';
import { getAccounts } from '@/resources/accounts';
import { takeInProfile, usePerson } from '@/resources/profiles';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { lineHeightOf } from '@/theme/theme';
import { touchTarget } from '@/theme/touch';
import { listed } from '@/words';

import { Followed } from './Followed';
import { CHIP_GAP, PersonChip, PersonChips, useChipHeight } from './PersonChips';
import { ProfileGamesLine } from './ProfileGamesLine';
import { ProfileSearch } from './ProfileSearch';
import { TrainingLine } from './TrainingLine';
import { usePlayAgainst } from './usePlayAgainst';

interface Props {
  /**
   * What holds this mustn't close by itself from here on: the search opens,
   * where a name takes typing, or closes, or the paces open over it.
   */
  readonly onHold?: () => void;
}

/**
 * Who the opponent plays as: anyone, or a person from lichess or chess.com
 * whose games the device keeps, and a search to add one, by name or from those
 * the learner follows on lichess. Under the choice, what is known of the person
 * chosen, whose account on the other site the same search adds.
 */
export function ProfileChoice({ onHold }: Props) {
  const { profile: chosen, people: known } = useSettings();
  const ctrl = useController();
  const dispatch = useSettingsDispatch();
  const playAgainst = usePlayAgainst();
  // Whoever was chosen as this opened comes first, in view; a choice made here moves nobody.
  const whose = chosen && profileKey(chosen);
  const [first] = useState(whose);
  const isFirst = (person: ProfileId) => Number(profileKey(person) === first);
  const people = [...known].sort((a, b) => isFirst(b) - isFirst(a));
  const person = usePerson(chosen);
  // What the search is for: another person, or another account of the one chosen, while they can get one.
  const [search, setSearch] = useState<'person' | 'account'>();
  const joining =
    search === 'account' && chosen && sitesWithout(chosen).length ? chosen : undefined;
  const searching = search === 'person' || !!joining;
  const chipHeight = useChipHeight();
  const { lichess } = useDLE(getAccounts).data ?? {};

  const chips = useRef<ComponentRef<typeof View>>(null);
  // What had the focus went away: a row found, or a button beside the games.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    focusIn(chips.current, '[aria-checked="true"]');
  }, [whose, searching]);

  const choose = (id: ProfileId | undefined) => {
    setSearch(undefined);
    dispatch({ type: 'chosen', choice: { profile: id } });
  };
  const add = (player: MetPlayer) => {
    refocus.current = true;
    setSearch(undefined);
    if (joining) {
      dispatch({ type: 'accountJoined', id: joining, account: player.id });
      void takeInProfile(ctrl, player.id);
    } else {
      playAgainst(player);
    }
  };
  const openSearch = (what: typeof search) => {
    onHold?.();
    setSearch(what);
  };
  return (
    <Stack gap="2">
      <View style={styles.heading}>
        <Eyebrow style={styles.title} numberOfLines={2}>
          {joining ? `${joining.name}'s ${listed(sitesWithout(joining))} account` : 'Who you play'}
        </Eyebrow>
        <Tip tip="Practise against a lichess or chess.com player: the opponent makes the moves they play.">
          <HeaderButton
            icon={searching ? 'close' : 'search'}
            iconSize={SEARCH_ICON}
            style={styles.button}
            accessibilityRole="button"
            accessibilityLabel={
              searching ? `Stop adding ${joining ? 'an account' : 'a player'}` : 'Add a player'
            }
            onPress={() => openSearch(searching ? undefined : 'person')}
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
          {people.map((one) => (
            <PersonChip
              key={profileKey(one)}
              sites={sitesOf(one)}
              chosen={profileKey(one) === whose}
              onPress={() => choose(idOf(one))}
            >
              {one.name}
            </PersonChip>
          ))}
        </PersonChips>
      </InnerScroll>
      {joining ? (
        <ProfileSearch
          // Starts anew, from the new name, when another tab chooses someone else.
          key={`account ${whose}`}
          sites={sitesWithout(joining)}
          label={`${joining.name}'s ${listed(sitesWithout(joining))} name`}
          // Many have the same name on both, and a phone's keyboard would cover who has it.
          initial={joining.name}
          autoFocus={hasMouse()}
          pick={`Count as ${joining.name}:`}
          onFound={add}
        />
      ) : searching ? (
        <ProfileSearch
          key="person"
          sites={GAME_SITES}
          label="Player to practise against"
          // The people followed are there to pick, and a phone's keyboard would cover them.
          autoFocus={!lichess || hasMouse()}
          pick="Practise against"
          people={(typed) => (
            <Followed
              account={lichess}
              typed={typed}
              isKnown={(name) => people.some(hasAccount({ site: 'lichess', name }))}
              onFound={(name, rating) => add({ id: { site: 'lichess', name }, rating })}
            />
          )}
          onFound={add}
        />
      ) : person ? (
        <ProfileGamesLine
          key={profileKey(person)}
          person={person}
          against={{
            speed: chosen?.speed,
            onChoosing: onHold,
            onJoin: () => {
              refocus.current = !hasMouse();
              openSearch('account');
            },
            onSplit: () => {
              const levels = person.accounts.map((account) => [
                profileKey(account),
                levelFor(account.site, profileRating(account.games)),
              ]);
              dispatch({ type: 'accountsSplit', id: person, levels: Object.fromEntries(levels) });
            },
          }}
          onRemove={() => {
            refocus.current = true;
            // Their games go with them, unless they are the learner's own too (`ProfileLoader`).
            dispatch({ type: 'personRemoved', id: person });
          }}
        />
      ) : null}
      {/* Shows the training that runs, to stop it, whoever is chosen or searched for. */}
      <TrainingLine person={searching ? undefined : person} />
    </Stack>
  );
}

const SEARCH_ICON = 18;
/**
 * Keeps the controls right above it clear of its search, whose room for a finger
 * reaches up beside them. With a mouse there is none, and this keeps nothing clear.
 */
export const CLEAR_OF_SEARCH = {
  marginRight: buttonOverlap(SEARCH_ICON),
  paddingRight: touchTarget,
} as const;

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // With the Stack's gap, room for the button to reach down to the people.
    marginBottom: 8,
  },
  title: { flexShrink: 1, minWidth: 0 },
  button: {
    minWidth: touchTarget,
    minHeight: touchTarget,
    // It takes a line of the heading's text, so that is what the heading is spaced by.
    marginVertical: buttonOverlap(lineHeightOf('caption')),
    marginRight: buttonOverlap(SEARCH_ICON),
  },
});
