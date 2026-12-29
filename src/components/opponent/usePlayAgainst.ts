import { useController } from '@data-client/react';

import { levelFor, type MetPlayer } from '@/profile/profile';
import { getProfile } from '@/resources/profiles';
import { useSettingsDispatch } from '@/settings/SettingsProvider';

/**
 * Makes a player the one the opponent plays as from now on, adding them to
 * the people to practise against. The engine that plays where nothing tells
 * their move is the one nearest their `rating`, unless they were there
 * already, with a strength of their own.
 */
export function usePlayAgainst() {
  const ctrl = useController();
  const dispatch = useSettingsDispatch();
  return ({ id, rating }: MetPlayer) => {
    const level = rating ? levelFor(id.site, rating) : undefined;
    dispatch({ type: 'personAdded', id, level });
    // This tab may still hold them from before another removed them.
    void ctrl.fetch(getProfile, id);
  };
}
