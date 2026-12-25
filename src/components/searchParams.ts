import { useLocalSearchParams } from 'expo-router';

/** Search params as Expo Router reads them: each absent, once, or repeated. */
export type RawParams<Name extends string> = { readonly [N in Name]?: string | string[] };

/**
 * The params `names` names, and no others: one that is repeated
 * (`?side=black&side=white`) reads as its first.
 */
export const firstParams = <Name extends string>(names: readonly Name[], params: RawParams<Name>) =>
  Object.fromEntries(
    names.map((name) => {
      const value: string | string[] | undefined = params[name];
      return [name, Array.isArray(value) ? value[0] : value];
    }),
  ) as { readonly [N in Name]?: string };

/** The route's search params `names` names (`firstParams`): the one way a page reads its address's. */
export const useFirstParams = <Name extends string>(names: readonly Name[]) =>
  firstParams(names, useLocalSearchParams());
