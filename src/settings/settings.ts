import { isObject, oneOf, parseStoredObject, storageKey } from '@/context/storage';
import { EVALUATION_ENGINES, type EvaluationEngine } from '@/evaluation/evaluation';
import { type Color, COLORS } from '@/game/replay';
import { type Opponent, savedOpponent } from '@/opponent/opponent';
import type { Speed } from '@/import/game';
import { hasAccount, parsePersonId, type PersonChoice, withoutAccount } from '@/profile/person';
import {
  idOf,
  parseProfileId,
  parseSiteAccount,
  PROFILE_SPEEDS,
  type ProfileId,
  profileKey,
  type SiteAccount,
} from '@/profile/profile';

/** The key the settings are saved under. */
export const SETTINGS_KEY = storageKey('settings');

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

const NOTATION_STYLES = ['icons', 'letters'] as const;
export type NotationStyle = (typeof NOTATION_STYLES)[number];

/** Someone the learner practises against, by which of their games, and who plays where they have no game. No two share an account. */
export interface Person extends PersonChoice {
  readonly level: Opponent;
}

/** What the learner chose, remembered on the device as one object. */
export interface Settings {
  /**
   * Who plays the other side: a step on the ladder of `Opponent`. While a
   * person plays (`profile`), who plays where they have no game, which each
   * person has their own of. A network trained on them leaves it unused, so
   * whatever asks who plays reads `src/opponent/useOpponent.ts` instead.
   */
  readonly opponent: Opponent;
  /**
   * The one of `people` whose moves the opponent plays; undefined is nobody in
   * particular. Kept as the account that names them, and read with the others
   * they have now and the games that count (`settingsNow`).
   */
  readonly profile: PersonChoice | undefined;
  /** The people the learner practises against, the last added first. */
  readonly people: readonly Person[];
  /** The names the learner typed as their own, whose games show what to look out for, the last first; their accounts' come besides. */
  readonly mine: readonly SiteAccount[];
  /** Who judges positions for the evaluation bar. */
  readonly evaluationEngine: EvaluationEngine;
  /** In a lesson, the opponent replies by itself (auto play); off, the learner picks its move. */
  readonly auto: boolean;
  /**
   * In a lesson's Explore, the next moves' arrows and Stockfish's best are
   * drawn before the learner points at one, the move just played's label is
   * badged on its piece, and the reply that punishes a mistake is drawn.
   */
  readonly showMoves: boolean;
  /** In a lesson, a trap's moves are drawn before the learner can fall in. */
  readonly showTraps: boolean;
  /** The side whose openings the start position lists: the side of the lesson last played. */
  readonly side: Color;
  /** Light or dark colors, or the device's light or dark setting. */
  readonly theme: Theme;
  /** How a move's name shows its piece: as an icon (♞f3) or a letter (Nf3). */
  readonly notation: NotationStyle;
}

/** The settings before the learner chooses, which the pre-rendered page shows. */
export const DEFAULT_SETTINGS: Settings = {
  // Maia at club level.
  opponent: 1500,
  profile: undefined,
  people: [],
  mine: [],
  evaluationEngine: 'stockfish',
  auto: true,
  showMoves: true,
  // Off, the learner can fall into a trap and see it explained.
  showTraps: false,
  // Most lessons are defences.
  side: 'black',
  theme: 'system',
  notation: 'icons',
};

export type SettingsAction =
  /** The remembered settings, read as the app starts or another tab saves them. */
  | { readonly type: 'loaded'; readonly settings: Settings }
  /** The learner chose new values for some settings. */
  | { readonly type: 'chosen'; readonly choice: Partial<Omit<Settings, 'people'>> }
  /**
   * The learner found a person to play, who plays from now on: at `level`, or
   * the learner's own opponent where nothing says how strong they are. One
   * they have already, by any account, stays as set. With `waits`, whoever
   * plays now goes on: the learner has moved on since asking for this one.
   */
  | {
      readonly type: 'personAdded';
      readonly id: ProfileId;
      readonly level: Opponent | undefined;
      readonly waits?: boolean;
    }
  | { readonly type: 'personRemoved'; readonly id: ProfileId }
  /** Only the person `id`'s games at `speed` count from now on, or all of them without. */
  | { readonly type: 'speedChosen'; readonly id: ProfileId; readonly speed: Speed | undefined }
  /** `account` is another of the person `id`'s, who plays from now on: whoever else had it has it no more. */
  | { readonly type: 'accountJoined'; readonly id: ProfileId; readonly account: ProfileId }
  /**
   * The person `id`'s accounts are different people's after all: each is one,
   * the one that names them as set, and each other at its level in `levels`
   * (by `profileKey`), or theirs where nothing says how strong it is.
   */
  | {
      readonly type: 'accountsSplit';
      readonly id: ProfileId;
      readonly levels: Readonly<Record<string, Opponent | undefined>>;
    };

export function settingsReducer(settings: Settings, action: SettingsAction): Settings {
  switch (action.type) {
    case 'loaded':
      return action.settings;
    case 'chosen':
      return choose(settings, action.choice);
    case 'personAdded': {
      const { id, level = settings.opponent, waits } = action;
      const known = settings.people.find(hasAccount(id));
      return {
        ...settings,
        people: known ? settings.people : [{ ...id, level }, ...settings.people],
        profile: waits ? settings.profile : known ? idOf(known) : id,
      };
    }
    case 'personRemoved': {
      const isGone = isPerson(action.id);
      return {
        ...settings,
        people: settings.people.filter((person) => !isGone(person)),
        profile: settings.profile && isGone(settings.profile) ? undefined : settings.profile,
      };
    }
    case 'speedChosen': {
      const isTheirs = isPerson(action.id);
      return {
        ...settings,
        people: settings.people.map((person) =>
          isTheirs(person) ? { ...person, speed: action.speed } : person,
        ),
      };
    }
    case 'accountJoined': {
      const { id, account } = action;
      const person = settings.people.find(isPerson(id));
      if (!person || hasAccount(account)(person)) return settings;
      return {
        ...settings,
        people: settings.people.flatMap((one) => {
          if (one === person) return { ...person, also: [...(person.also ?? []), account] };
          if (!hasAccount(account)(one)) return one;
          const left = withoutAccount(one, account);
          return left ? { ...one, also: undefined, ...left } : [];
        }),
        profile: idOf(person),
      };
    }
    case 'accountsSplit':
      return {
        ...settings,
        people: settings.people.flatMap((person) =>
          isPerson(action.id)(person)
            ? [
                { ...person, also: undefined },
                ...(person.also ?? []).map((id) => ({
                  ...id,
                  level: action.levels[profileKey(id)] ?? person.level,
                })),
              ]
            : person,
        ),
      };
  }
}

/** `settings` with `choice`, whose opponent is for the person who plays, if one does. */
function choose(settings: Settings, { opponent, ...choice }: Partial<Settings>): Settings {
  const next = { ...settings, ...choice };
  if (opponent === undefined) return next;
  const { profile, people } = next;
  if (!profile) return { ...next, opponent };
  const isChosen = isPerson(profile);
  return {
    ...next,
    people: people.map((person) => (isChosen(person) ? { ...person, level: opponent } : person)),
  };
}

/**
 * The settings as the app reads them, from `settings` as they are kept, whose
 * `opponent` is the one for nobody in particular, so it is back when no person
 * plays, and whose `profile` only names the person.
 */
export function settingsNow(settings: Settings): Settings {
  const { profile, people } = settings;
  const person = profile && people.find(isPerson(profile));
  return person ? { ...settings, opponent: person.level, profile: person } : settings;
}

/** Whether a person is `a`: named by the same account. */
export const isPerson = (a: ProfileId) => (b: ProfileId) => profileKey(a) === profileKey(b);

/** Settings as saved: any field may be missing or hold anything. */
type StoredSettings = Partial<Record<keyof Settings, unknown>>;

/** The settings saved as `text` (JSON), read as settingsFrom does. */
export const parseSettings = (text: string) => settingsFrom(parseStoredObject(text));

const BOOLEANS = [true, false] as const;

/**
 * The settings in `stored`. A value that is missing, or no longer one of its
 * choices, reads as its default, so a setting added or removed later keeps
 * the rest.
 */
export function settingsFrom(stored: StoredSettings): Settings {
  const people = Array.isArray(stored.people) ? stored.people.flatMap(personFrom) : [];
  const profile = parseProfileId(stored.profile);
  return {
    opponent: savedOpponent(stored.opponent) ?? DEFAULT_SETTINGS.opponent,
    profile: profile && people.some(isPerson(profile)) ? profile : undefined,
    people,
    mine: Array.isArray(stored.mine) ? stored.mine.flatMap((id) => parseSiteAccount(id) ?? []) : [],
    evaluationEngine:
      oneOf(EVALUATION_ENGINES, stored.evaluationEngine) ?? DEFAULT_SETTINGS.evaluationEngine,
    auto: oneOf(BOOLEANS, stored.auto) ?? DEFAULT_SETTINGS.auto,
    showMoves: oneOf(BOOLEANS, stored.showMoves) ?? DEFAULT_SETTINGS.showMoves,
    showTraps: oneOf(BOOLEANS, stored.showTraps) ?? DEFAULT_SETTINGS.showTraps,
    side: oneOf(COLORS, stored.side) ?? DEFAULT_SETTINGS.side,
    theme: oneOf(THEMES, stored.theme) ?? DEFAULT_SETTINGS.theme,
    notation: oneOf(NOTATION_STYLES, stored.notation) ?? DEFAULT_SETTINGS.notation,
  };
}

/** The person saved as `stored`, or nobody where it is damaged. */
function personFrom(stored: unknown): Person[] {
  const id = parsePersonId(stored);
  if (!id || !isObject(stored)) return [];
  const level = savedOpponent(stored.level) ?? DEFAULT_SETTINGS.opponent;
  return [{ ...id, level, speed: oneOf(PROFILE_SPEEDS, stored.speed) }];
}
