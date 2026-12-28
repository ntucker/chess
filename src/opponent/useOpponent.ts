import { useController } from '@data-client/react';

import { profileLevel } from '@/profile/profile';
import { setProfileLevel, useProfile } from '@/resources/profiles';
import { useSettings, useSettingsDispatch } from '@/settings/SettingsProvider';

import type { Opponent } from './opponent';

/**
 * Who the learner plays: the person chosen, if any, whose own moves come
 * first, and `opponent`, whose strength is everyone's who plays: that
 * person's where they have no game, else the one the learner set. Read it here rather
 * than from the settings, whose `opponent` is only the latter.
 */
export function useOpponent() {
  const { opponent, profile: id } = useSettings();
  const profile = useProfile(id);
  return { profile, opponent: (profile && profileLevel(profile)) ?? opponent };
}

/**
 * Sets the strength `useOpponent` reads: the chosen person's, or the
 * learner's own, so each comes back when it is chosen again.
 */
export function useChooseOpponent() {
  const ctrl = useController();
  const dispatch = useSettingsDispatch();
  const profile = useProfile(useSettings().profile);
  return (opponent: Opponent) => {
    if (!profile) return dispatch({ type: 'chosen', choice: { opponent } });
    const { site, name } = profile;
    void ctrl.fetch(setProfileLevel, { site, name }, opponent);
  };
}

/** What a strength is for with a person chosen: they play their own moves first. */
export const BEYOND_THEIR_GAMES = 'Where they have no game';
