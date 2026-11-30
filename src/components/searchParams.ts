/** A search param as Expo Router reads it: absent, once, or repeated. */
export type Param = string | string[] | undefined;

/** A repeated parameter (`?side=black&side=white`) reads as its first. */
export const first = (value: Param) => (Array.isArray(value) ? value[0] : value);
