/**
 * The work of others the app ships, each with its license (`/licenses`).
 * Every one here is in every copy of the app; a component the app stops
 * shipping leaves this list, and one it starts shipping joins it.
 *
 * Each license's text is its own file, copied into `assets/licenses/<id>.json`
 * by `yarn licenses` (scripts/make-licenses.ts); `notices.test.ts` fails until
 * the copies match their files.
 */

export interface Notice<Id extends string = NoticeId> {
  /** Names its copied text, `assets/licenses/<id>.json`. */
  readonly id: Id;
  readonly name: string;
  /** What it does in the app, as a learner sees it. */
  readonly role: string;
  /** Who made it, as its license or project credits them. */
  readonly by: string;
  /** Its project's home page. */
  readonly url: string;
  /** Its license's short name. */
  readonly license: string;
  /** Its license file, from the repository's root: the text the app shows. */
  readonly file: string;
}

const GROUPS = [
  {
    title: 'Engines',
    notices: [
      {
        id: 'stockfish',
        name: 'Stockfish',
        role: 'Judges each position and plays the strongest opponents',
        by: 'The Stockfish developers; stockfish.js by Nathan Rugg',
        url: 'https://stockfishchess.org',
        license: 'GPL-3.0',
        file: 'assets/stockfish/LICENSE',
      },
      {
        id: 'patricia',
        name: 'Patricia',
        role: 'Plays the aggressive opponents',
        by: 'Adam Kulju',
        url: 'https://github.com/Adam-Kulju/Patricia',
        license: 'MIT',
        file: 'assets/patricia/LICENSE',
      },
      {
        id: 'maia',
        name: 'Maia',
        role: 'Plays like people of each rating',
        by: 'The CSSLab at the University of Toronto',
        url: 'https://github.com/CSSLab/maia-chess',
        license: 'GPL-3.0',
        file: 'assets/maia/LICENSE',
      },
    ],
  },
  {
    title: 'Board',
    notices: [
      {
        id: 'celtic',
        name: 'Celtic pieces',
        role: 'The pieces on every board and in move names',
        by: 'Maurizio Monge',
        url: 'https://github.com/lichess-org/lila/tree/master/public/piece/celtic',
        license: 'MIT',
        file: 'assets/pieces/LICENSE',
      },
      {
        id: 'chessground',
        name: 'Chessground',
        role: 'Draws the board and moves its pieces',
        by: 'The Lichess team',
        url: 'https://github.com/lichess-org/chessground',
        license: 'GPL-3.0',
        file: 'node_modules/@lichess-org/chessground/LICENSE',
      },
      {
        id: 'chessops',
        name: 'chessops',
        role: 'Knows the rules of chess',
        by: 'Niklas Fiekas',
        url: 'https://github.com/niklasf/chessops',
        license: 'GPL-3.0',
        file: 'node_modules/chessops/LICENSE.txt',
      },
    ],
  },
  {
    title: 'Fonts',
    notices: [
      {
        id: 'dm-serif-display',
        name: 'DM Serif Display',
        role: 'Headlines',
        by: 'Colophon Foundry, from Source Serif by Adobe',
        url: 'https://fonts.google.com/specimen/DM+Serif+Display',
        license: 'OFL-1.1',
        file: 'node_modules/@expo-google-fonts/dm-serif-display/LICENSE_FONT',
      },
      {
        id: 'instrument-sans',
        name: 'Instrument Sans',
        role: 'Text',
        by: 'The Instrument Sans Project Authors',
        url: 'https://fonts.google.com/specimen/Instrument+Sans',
        license: 'OFL-1.1',
        file: 'node_modules/@expo-google-fonts/instrument-sans/LICENSE_FONT',
      },
      {
        id: 'dm-mono',
        name: 'DM Mono',
        role: 'Moves and numbers',
        by: 'The DM Mono Project Authors',
        url: 'https://fonts.google.com/specimen/DM+Mono',
        license: 'OFL-1.1',
        file: 'node_modules/@expo-google-fonts/dm-mono/LICENSE_FONT',
      },
      {
        id: 'ionicons',
        name: 'Ionicons',
        role: 'Icons',
        by: 'Ionic; packaged by Joel Arvidsson and 650 Industries',
        url: 'https://ionic.io/ionicons',
        license: 'MIT',
        file: 'node_modules/@expo/vector-icons/LICENSE',
      },
    ],
  },
] as const satisfies readonly NoticeGroup<string>[];

export type NoticeId = (typeof GROUPS)[number]['notices'][number]['id'];

export interface NoticeGroup<Id extends string = NoticeId> {
  readonly title: string;
  readonly notices: readonly Notice<Id>[];
}

/** The notices under their headings, in the order the page lists them. */
export const NOTICE_GROUPS: readonly NoticeGroup[] = GROUPS;

/**
 * A license's text as paragraphs to show on any width: its hard line breaks
 * joined, its blank lines kept as paragraph breaks, a heading in capitals
 * that starts a paragraph set apart, and its rules of dashes or equals signs
 * dropped.
 *
 * ```ts
 * licenseParagraphs('MIT License\n\nPermission is hereby granted,\nfree of charge')
 * // ['MIT License', 'Permission is hereby granted, free of charge']
 * ```
 */
export const licenseParagraphs = (text: string): string[] =>
  text
    .split(/\n\s*\n/)
    .flatMap((block) => {
      const lines = block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !/^[-=_*]{3,}$/.test(line));
      const heading = lines.length > 1 && /^[A-Z][A-Z &]+$/.test(lines[0]);
      return heading ? [lines[0], lines.slice(1).join(' ')] : [lines.join(' ')];
    })
    .map((paragraph) => paragraph.replace(/\s+/g, ' '))
    .filter(Boolean);
