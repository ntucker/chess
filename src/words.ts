/** `n` with `noun`, plural unless one: "1 point", "3 points", "1,200 points". */
export const plural = (n: number, noun: string) =>
  `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;

/** `words` read as a list: "blitz, rapid and classical", or with `conjunction` "a, b or c". */
export const listed = (words: readonly string[], conjunction = 'and'): string =>
  words.length > 1
    ? `${words.slice(0, -1).join(', ')} ${conjunction} ${words.at(-1)}`
    : (words[0] ?? '');

/** `words` as they start a sentence or a label: "Rapid". */
export const capitalized = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
