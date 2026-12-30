import { type ComponentRef, useRef } from 'react';
import { View } from 'react-native';

import { PillChoice } from '@/components/PillChoice';
import { chooseByKey } from '@/components/radioKeys';
import { oneOf } from '@/context/storage';
import type { Speed } from '@/import/game';
import { gameNoun, gamesAt } from '@/profile/person';
import { PROFILE_SPEEDS } from '@/profile/profile';
import type { PersonProfile } from '@/resources/profiles';
import { useSettingsDispatch } from '@/settings/SettingsProvider';
import { capitalized, plural } from '@/words';

/** Every pace, among the paces to choose from. */
const ALL = 'all';

/**
 * Which of a person's games count as how they play, those at one pace or
 * all. A pace they have no game at waits for one, unless it is the one chosen.
 */
export function SpeedChoice({
  person,
  speed: chosen,
}: {
  readonly person: PersonProfile;
  readonly speed: Speed | undefined;
}) {
  const dispatch = useSettingsDispatch();
  const group = useRef<ComponentRef<typeof View>>(null);
  const { name, games } = person;
  return (
    <View ref={group} onKeyDown={(event) => chooseByKey(event, group.current)}>
      <PillChoice
        label={`Which of ${name}'s games count`}
        options={[
          {
            value: ALL,
            label: 'All',
            spoken: `All, ${plural(games.length, 'game')}`,
            tip: games.length
              ? `All ${plural(games.length, 'game')} count as moves ${name} plays.`
              : `${name} has no games here.`,
          },
          ...PROFILE_SPEEDS.map((speed) => {
            const noun = gameNoun({ speed });
            const count = gamesAt(games, speed).length;
            return {
              value: speed,
              label: capitalized(speed),
              spoken: `${capitalized(speed)}, ${plural(count, 'game')}`,
              tip: count
                ? `Count only ${name}'s ${plural(count, noun)} as moves they play. Guesses learn from all their games.`
                : `${name} has no ${noun}s here.`,
              disabled: !count && speed !== chosen,
            };
          }),
        ]}
        value={chosen ?? ALL}
        onChange={(value) =>
          dispatch({ type: 'speedChosen', id: person, speed: oneOf(PROFILE_SPEEDS, value) })
        }
      />
    </View>
  );
}
