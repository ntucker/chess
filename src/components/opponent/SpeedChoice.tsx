import { CountMenu } from '@/components/CountMenu';
import type { IconName } from '@/components/Icon';
import { SPEED_ICON } from '@/components/speedIcon';
import { oneOf } from '@/context/storage';
import type { Speed } from '@/import/game';
import { gameNoun, gamesAt } from '@/profile/person';
import { PROFILE_SPEEDS } from '@/profile/profile';
import type { PersonProfile } from '@/resources/profiles';
import { useSettingsDispatch } from '@/settings/SettingsProvider';
import { capitalized, listed } from '@/words';

import { PersonAction } from './PersonAction';

/** Every pace, among the paces to choose from. */
const ALL = 'all';

/**
 * Which of a person's games count as how they play, those at one pace or
 * all: a button that shows the pace chosen, and opens the paces with how many
 * games are here at each. A pace they have no game at waits for one, unless it
 * is the one chosen.
 */
export function SpeedChoice({
  person,
  speed: chosen,
  onOpen,
}: {
  readonly person: PersonProfile;
  readonly speed: Speed | undefined;
  readonly onOpen: (() => void) | undefined;
}) {
  const dispatch = useSettingsDispatch();
  const { name, games } = person;
  return (
    <CountMenu<Speed | typeof ALL>
      label={`Which of ${name}'s games count`}
      noun="game"
      width={MENU_WIDTH}
      options={() => [
        { value: ALL, label: 'All formats', icon: ALL_ICON, count: games.length },
        ...PROFILE_SPEEDS.map((speed) => ({
          value: speed,
          label: capitalized(speed),
          icon: SPEED_ICON[speed],
          count: gamesAt(games, speed).length,
        })),
      ]}
      value={chosen ?? ALL}
      onChange={(value) =>
        dispatch({ type: 'speedChosen', id: person, speed: oneOf(PROFILE_SPEEDS, value) })
      }
    >
      {({ ref, expanded, toggle }) => (
        <PersonAction
          ref={ref}
          icon={chosen ? SPEED_ICON[chosen] : ALL_ICON}
          label={`Time format: ${chosen ?? 'all'}`}
          tip={
            chosen
              ? `Only ${name}'s ${gameNoun({ speed: chosen })}s count as moves they play. Guesses learn from all their games.`
              : `Count only ${name}'s ${listed(PROFILE_SPEEDS, 'or')} games.`
          }
          on={chosen !== undefined}
          expanded={expanded}
          onPress={() => {
            onOpen?.();
            toggle();
          }}
        />
      )}
    </CountMenu>
  );
}

const ALL_ICON = 'time-outline' satisfies IconName;

/** What its longest row needs, "All formats" with four figures. */
const MENU_WIDTH = 216;
