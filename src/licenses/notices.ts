/**
 * The work of others the app ships, each with its license (`/licenses`).
 * Every one here is in every copy of the app; a component the app stops
 * shipping leaves this list, and one it starts shipping joins it.
 *
 * Each license's text is its own `files`, which `yarn licenses` copies into
 * `assets/licenses/<id>.json` (scripts/make-licenses.ts), so the app can load
 * it when asked for; `notices.test.ts` fails until the copies match.
 */

export interface Notice {
  /** Names its copied text, `assets/licenses/<id>.json`. */
  readonly id: string;
  readonly name: string;
  /** What it does in the app, as a learner sees it. */
  readonly role: string;
  /** Who made it, as its license or project credits them. */
  readonly by: string;
  /** Its project's home page. */
  readonly url: string;
  /** Its license's short name. */
  readonly license: string;
  /** Its license files, from the repository's root: the text the app shows, one after another. */
  readonly files: readonly string[];
  /** Loads its copied text. Metro needs a literal path in each `import()`. */
  readonly text: () => Promise<{ default: string }>;
}

export interface NoticeGroup {
  readonly title: string;
  readonly notices: readonly Notice[];
}

/** The notices under their headings, in the order the page lists them. */
export const NOTICE_GROUPS: readonly NoticeGroup[] = [
  {
    title: 'Engines',
    notices: [
      {
        id: 'stockfish',
        name: 'Stockfish',
        role: 'Judges each position and plays the strongest opponents',
        by: 'The Stockfish developers; stockfish.js by Nathan Rugg',
        url: 'https://github.com/nmrugg/stockfish.js',
        license: 'GPL-3.0',
        files: ['assets/stockfish/LICENSE'],
        text: () => import('@/assets/licenses/stockfish.json'),
      },
      {
        id: 'patricia',
        name: 'Patricia',
        role: 'Plays the aggressive opponents',
        by: 'Adam Kulju',
        url: 'https://github.com/Adam-Kulju/Patricia',
        license: 'MIT',
        files: ['assets/patricia/LICENSE'],
        text: () => import('@/assets/licenses/patricia.json'),
      },
      {
        id: 'maia',
        name: 'Maia',
        role: 'Plays like people of each rating, and, trained further, like the players to download',
        by: 'The CSSLab at the University of Toronto',
        url: 'https://github.com/CSSLab/maia-chess',
        license: 'GPL-3.0',
        files: ['assets/maia/LICENSE'],
        text: () => import('@/assets/licenses/maia.json'),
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
        files: ['assets/pieces/LICENSE'],
        text: () => import('@/assets/licenses/celtic.json'),
      },
      {
        id: 'chessground',
        name: 'Chessground',
        role: 'Draws the board and moves its pieces',
        by: 'The Lichess team',
        url: 'https://github.com/lichess-org/chessground',
        license: 'GPL-3.0',
        files: ['node_modules/@lichess-org/chessground/LICENSE'],
        text: () => import('@/assets/licenses/chessground.json'),
      },
      {
        id: 'chessops',
        name: 'chessops',
        role: 'Knows the rules of chess',
        by: 'Niklas Fiekas',
        url: 'https://github.com/niklasf/chessops',
        license: 'GPL-3.0',
        files: ['node_modules/chessops/LICENSE.txt'],
        text: () => import('@/assets/licenses/chessops.json'),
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
        files: ['node_modules/@expo-google-fonts/dm-serif-display/LICENSE_FONT'],
        text: () => import('@/assets/licenses/dm-serif-display.json'),
      },
      {
        id: 'instrument-sans',
        name: 'Instrument Sans',
        role: 'Text',
        by: 'The Instrument Sans Project Authors',
        url: 'https://fonts.google.com/specimen/Instrument+Sans',
        license: 'OFL-1.1',
        files: ['node_modules/@expo-google-fonts/instrument-sans/LICENSE_FONT'],
        text: () => import('@/assets/licenses/instrument-sans.json'),
      },
      {
        id: 'dm-mono',
        name: 'DM Mono',
        role: 'Moves and numbers',
        by: 'The DM Mono Project Authors',
        url: 'https://fonts.google.com/specimen/DM+Mono',
        license: 'OFL-1.1',
        files: ['node_modules/@expo-google-fonts/dm-mono/LICENSE_FONT'],
        text: () => import('@/assets/licenses/dm-mono.json'),
      },
      {
        id: 'ionicons',
        name: 'Ionicons',
        role: 'Icons',
        by: 'Ionic; packaged by Joel Arvidsson and 650 Industries',
        url: 'https://ionic.io/ionicons',
        license: 'MIT',
        files: ['assets/fonts/Ionicons.LICENSE', 'node_modules/@expo/vector-icons/LICENSE'],
        text: () => import('@/assets/licenses/ionicons.json'),
      },
    ],
  },
];
