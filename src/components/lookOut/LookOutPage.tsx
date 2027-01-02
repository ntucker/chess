import { useController, useDLE } from '@data-client/react';
import { Stack } from '@reactive/silk-native';
import { type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { accountNames, ownNames } from '@/accounts/accounts';
import { BrowserOnly } from '@/components/BrowserOnly';
import { Eyebrow } from '@/components/Eyebrow';
import { buttonOverlap, HeaderButton } from '@/components/HeaderButton';
import { PersonChip, PersonChips } from '@/components/opponent/PersonChips';
import { ProfileGamesLine } from '@/components/opponent/ProfileGamesLine';
import { ProfileSearch } from '@/components/opponent/ProfileSearch';
import { Page } from '@/components/Page';
import { textColumn } from '@/components/PageIntro';
import { Tip } from '@/components/Tip';
import { GAME_SITES } from '@/game/origin';
import { hasAccount } from '@/profile/person';
import { hasWanted, idOf, type ProfileId, profileKey, type SiteAccount } from '@/profile/profile';
import { useCostlyMoves } from '@/profile/useCostlyMoves';
import { forgetChesscomName, getAccounts, rememberChesscomName } from '@/resources/accounts';
import {
  forgetAccount,
  type Profile,
  takeInProfile,
  usePerson,
  useProfileLoading,
} from '@/resources/profiles';
import { isPerson } from '@/settings/settings';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';
import { touchTarget } from '@/theme/touch';

import { CostlyMoves } from './CostlyMoves';
import { OwnTraps } from './OwnTraps';
import { WeakOpenings } from './WeakOpenings';
import { Working } from './Working';

/**
 * What to look out for (/look-out): what the learner's own lichess or
 * chess.com games show, the moves they keep playing that cost them, the
 * openings they score below their level in, and the traps their moves allow.
 * `name` is one they typed on Import.
 */
export function LookOutPage({ name }: { readonly name?: string }) {
  return (
    <Page
      title="What to look out for · Opening Night"
      header={{
        place: { name: 'What to look out for' },
        placeBesideName: true,
        back: { href: '/import', label: 'Back to Import' },
      }}
      maxWidth={PAGE_MAX}
    >
      <View style={styles.content}>
        <BrowserOnly fallback={null}>
          <LookOut key={name} name={name} />
        </BrowserOnly>
      </View>
    </Page>
  );
}

/** Whose games, and what they show (exported for its test). */
export function LookOut({ name }: { readonly name?: string }) {
  const { mine, people } = useSettings();
  const dispatch = useSettingsDispatch();
  const ctrl = useController();
  const accounts = useDLE(getAccounts).data;
  // Whether they look for a name; until they say, whether `name` is new here.
  const [looking, setLooking] = useState<boolean>();
  // Held while the page is open: the next visit starts from the first of `names`.
  const [picked, setPicked] = useState<ProfileId>();
  // The lichess account loads its games as the page opens, so taking them away holds only until then.
  const [removed, setRemoved] = useState<ProfileId>();

  const names = accounts ? ownNames(mine, accounts) : [];
  const left = names.filter((id) => !(removed && isPerson(removed)(id)));
  // `name` until they pick one, taken as theirs on whichever site they are known by it.
  const typed = left.find((id) => id.name.toLowerCase() === name?.toLowerCase());
  const chosen = (picked && left.find(isPerson(picked))) ?? typed ?? left[0];
  const person = usePerson(chosen);
  if (!accounts) return null;

  const choose = (id: ProfileId) => {
    setLooking(false);
    setPicked(id);
    if (removed && isPerson(removed)(id)) setRemoved(undefined);
    void takeInProfile(ctrl, id);
  };
  /** Keeps a name they typed in one place, so taking it away there is enough: with their accounts if it is one or can be. */
  const keep = async (id: SiteAccount) => {
    // Asked of the device, since another tab may have changed the accounts this one shows.
    const kept = await (id.site === 'chess.com'
      ? ctrl.fetch(rememberChesscomName, id.name)
      : ctrl.fetch(getAccounts));
    if (accountNames(kept).some(isPerson(id))) return;
    const others = mine.filter((other) => !isPerson(id)(other));
    dispatch({ type: 'chosen', choice: { mine: [id, ...others] } });
  };
  const remove = (id: ProfileId) => {
    const others = mine.filter((other) => !isPerson(id)(other));
    if (others.length < mine.length) dispatch({ type: 'chosen', choice: { mine: others } });
    if (!accountNames(accounts).some(isPerson(id))) return;
    // Their games go with a name (`ProfileLoader`), and chess.com's account is no more than one.
    if (id.site === 'chess.com') return void ctrl.fetch(forgetChesscomName, id.name);
    // They stay signed in to lichess, so its games are taken here, unless they also play against them.
    setRemoved(id);
    if (!people.some(hasAccount(id))) void forgetAccount(ctrl, id);
  };
  const searching = looking ?? (name !== undefined && !picked && !typed);
  const picking = searching || !chosen;
  return (
    <>
      <Stack gap="2" style={styles.whose}>
        <View style={styles.heading}>
          <View style={styles.names}>
            <PersonChips label="Whose games">
              {names.map((id) => (
                <PersonChip
                  key={profileKey(id)}
                  sites={[id.site]}
                  chosen={id === chosen}
                  onPress={() => choose(id)}
                >
                  {id.name}
                </PersonChip>
              ))}
            </PersonChips>
          </View>
          {chosen ? (
            <Tip tip="Look at the games of another of your names, on lichess or chess.com.">
              <HeaderButton
                icon={searching ? 'close' : 'search'}
                iconSize={SEARCH_ICON}
                style={styles.button}
                accessibilityRole="button"
                accessibilityLabel={searching ? 'Stop looking for a name' : 'Look for another name'}
                onPress={() => setLooking(!searching)}
              />
            </Tip>
          ) : null}
        </View>
        {picking ? (
          <ProfileSearch
            sites={GAME_SITES}
            placeholder="Your lichess or chess.com name"
            label="Your name"
            pick="Look at the games of"
            initial={name}
            // A name typed already has its answers below, which a phone's keyboard would cover.
            autoFocus={!name}
            // Chosen once kept, so another name's games never show meanwhile.
            onFound={({ id }) => void keep(id).then(() => choose(id))}
          />
        ) : person ? (
          <ProfileGamesLine
            key={profileKey(person)}
            person={person}
            onRemove={() => remove(idOf(person))}
          />
        ) : null}
      </Stack>
      {!picking && person?.games.length ? (
        // Each name of theirs is one account.
        <Findings key={profileKey(person)} profile={person.accounts[0]} />
      ) : null}
    </>
  );
}

/** What the games show. */
function Findings({ profile }: { readonly profile: Profile }) {
  const { games } = profile;
  // `ProfileGamesLine` says why it failed, with a way to try again.
  const { loading } = useProfileLoading(profile);
  // The lists wait for every game asked for, since each game can change their counts and order,
  // and keep the last ones while older games load. Stockfish starts with those here.
  const [whole, setWhole] = useState<Profile['games']>();
  // Traps take seconds to find, so they wait for games played since the last visit too.
  const [newest, setNewest] = useState<Profile>();
  if (hasWanted(profile)) {
    if (whole !== games) setWhole(games);
    if (!loading && newest !== profile) setNewest(profile);
  }
  const found = useCostlyMoves(whole ?? games, !!whole);
  const waiting = (
    <Working
      label="Loading your games"
      text="Once your games are here"
      tip="This list counts all the games asked for."
      stuck={!loading}
    />
  );
  return (
    <View style={styles.lists}>
      {/* Where the two stack, the moves go last, since Stockfish adds to them for minutes. */}
      <Stack gap="6" style={styles.list}>
        <List heading="Openings you score below your level in">
          {whole ? <WeakOpenings games={whole} /> : waiting}
        </List>
        <List heading="Traps opponents could set for you">
          {newest ? <OwnTraps profile={newest} /> : waiting}
        </List>
      </Stack>
      <View style={styles.list}>
        <List heading="Moves you keep playing that cost you">
          {whole ? <CostlyMoves {...found} /> : waiting}
        </List>
      </View>
    </View>
  );
}

function List({ heading, children }: { readonly heading: string; readonly children: ReactNode }) {
  return (
    <Stack gap="3">
      <View role="heading" aria-level={2}>
        <Eyebrow>{heading}</Eyebrow>
      </View>
      {children}
    </Stack>
  );
}

/** The page's width at most: Import's. */
const PAGE_MAX = 1120;
/** How narrow a list gets before the two stack. */
const LIST_MIN = 440;
const SEARCH_ICON = 18;

const styles = StyleSheet.create({
  content: { ...textColumn, maxWidth: PAGE_MAX, gap: 28 },
  whose: { width: '100%', maxWidth: 520 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // Reversed: side by side, the moves that cost them are on the left.
  lists: { flexDirection: 'row-reverse', flexWrap: 'wrap', columnGap: 48, rowGap: 32 },
  list: { flexGrow: 1, flexShrink: 1, flexBasis: LIST_MIN, minWidth: 0 },
  names: { flex: 1, minWidth: 0 },
  button: {
    minWidth: touchTarget,
    minHeight: touchTarget,
    marginRight: buttonOverlap(SEARCH_ICON),
  },
});
