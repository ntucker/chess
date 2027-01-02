This is Opening Night, an Expo app for learning chess openings by playing them. Read `GOALS.md` before you design a feature or choose between approaches: it says what the app is for and which platforms it targets.

## Project

A folder's own `AGENTS.md` covers work in it and below: read it before planning work there.

- `src/app/` Expo Router screens: every file there is a route (except `+html.tsx`, the web page's document, and `+native-intent.tsx`, which rewrites the addresses the phone opens the app with) and `_layout.tsx` files define navigators, so components, hooks and helpers live outside it.
- `src/lichess/` signing in with lichess, asking its explorer and fetching games.
- The web app is a static export (`web.output: "static"`), deployed to GitHub Pages by `.github/workflows/web.yml`; `app.config.ts` sets the base path from `PAGES_BASE_PATH`. Same-repo pull requests get an unminified preview under `pr-preview/pr-<number>/` (README.md, "Web deploys"). There is no server: don't add API routes.
- The web build pre-renders HTML, so nothing may read the window size or color scheme during the first render. Nor may it read data with `useSuspense`: Data Client fetches in an effect, so the export waits forever. Nor may it draw anything from the address's search params, which the export doesn't have. Pre-render the page frame and read data and search params in children of `<BrowserOnly>` (`src/components/BrowserOnly.tsx`), or gate a hook outside it on `useInBrowser()` (`usePlayAddress.ts`). Keep Expo Router's `asyncRoutes` off in `app.json`: a screen whose file loads on its first visit opens blank. A file a page loads late (a lesson, Maia's worker) is gone once enough deploys have replaced the page's build: its loader turns the failure into a `NewVersionError` when the site serves a newer build (`src/files/newVersion.ts`), which the screen shows with a reload (`src/components/NewVersion.tsx`; the root layout's `ErrorBoundary` shows any other error a screen throws).
- On the web every theme color is a CSS variable that the page's head sets before the first paint (`src/app/+html.tsx`, `src/theme/schemeCss.ts`), so outside `src/theme/` never compute with a theme color (no `rgba()` or alpha suffix on one) or branch on `colorScheme`: a color that differs by scheme goes in `schemeColors` in `src/theme/theme.ts`, read with `useSchemeColors` (`src/theme/shownTheme.ts`). Only `AppTheme` reads the device's scheme.
- Lay out with flexbox rather than `useWindowDimensions`. A component that can pre-render (the page frame) takes its narrow look from CSS; how narrow pages and the phone layouts are built is in `src/components/AGENTS.md`.
- `src/game/` chess rules and game state, built on `chessops`. `game.ts` (the reducer) and `replay.ts` (the rules) are pure functions with no React or React Native imports; `useGame.ts` connects them to React and to the opponent's engine. The game state (`GameState`) holds only what nothing else can derive; derive the rest.
- `src/analysis/quality.ts` labels each move by the expected score it gives away.
- `src/lesson/` lessons, pure functions like `src/game/`; the lesson screen's parts are in `src/components/lesson/`, and `guidance.ts` alone decides what a mode or switch hides. Free play against the engine is `src/app/play.tsx`.
- `src/review/` the post-game review at `/review?moves=…&side=…&lesson=…`.
- `/import` reads a pasted game, a game's link or a username (`src/import/`).
- `src/profile/` one player's games, as the opponent's and as the learner's own, which `/look-out` reads (`docs/plans/player-profiles.md`).
- `src/opportunity/` the opportunity finder (`docs/plans/opportunities.md`).
- `src/components/Page.tsx` every screen's background, header (`Header.tsx`, with a back button for a page on top of another) and scrolling; `src/components/Stage.tsx` the page every board screen shares: header, board column (`BoardColumn`: name bars, evaluation bar, framed board, move stepper and arrow keys for a `useGame` game) and the panel beside it. A screen in a stack stays mounted, hidden, under the next: a hook that reaches past its screen (a listener, an engine, a search) reads `useInFront()` itself, and the app's own reads of the store during render use `useHeldState()` (both `src/context/inFront.tsx`). Only `ScreenStack` reads `useIsFocused()`; a nested navigator needs its `screenLayout`.
- `scripts/import-study/` turns lichess studies and Wikibooks pages into a lesson file (`yarn import-study <name>`). Build time only: nothing in the app imports it.
- `src/components/Board.tsx` the board: `@lichess-org/chessground` in an Expo DOM component (`'use dom'`), so it runs in a web view on native. Its props must be JSON; function props become async messages.
- Motion: animate a list with Silk's `MotionList` and `MotionView`, keying the `MotionList` by what the list shows (the position, say) so a new position's rows fade in instead of gliding from the old one's. Other motion is a spring, not a timed duration: one of Silk's theme springs (`snappy`, `brisk`, `smooth`) where it fits, through `useMotion(name)` for a Reanimated CSS transition or `springTo` for a UI-thread animation; else a `Spring` of its own played with Silk's `springMotion` or `springTo`. On Android, never animate from JavaScript after a commit (the new layout shows for a frame first) or use `exiting` (it leaves ghost rows).
- `src/board/` what the board draws and reports. Callers pass `drawings`; the board knows nothing about lessons.
- A game's ending (`gameEnding`, `src/game/ending.ts`) is derived, and shown only while the board shows the game's final position (not during an idea's playback). The board acts it out in its web view (`Board.tsx`, `Board.css`); the banner, `EndingCard.tsx`, is React Native because Android's web view can't load the app's fonts. Both run on one timeline, `ACT_TIMES` (`src/board/endingAct.ts`): retime beats there, never in the CSS. Chessground owns a piece's transform, so animate a king in `::before`. Gate animations on `prefers-reduced-motion: no-preference`, with the static style as the end state. `/dev/endings` plays every ending.
- `src/maia/` the Maia engine, run on the device.
- `src/engine/` the UCI engine runtime Stockfish and Patricia share. Every search is limited by nodes, never time, so every device finds the same lines. Watch work no screen waits on (the finder's) with `{ behind: true }`: it waits behind every other position, so it never stops a search a screen shows.
- `src/stockfish/` Stockfish lite, which judges positions for the evaluation bar (unless the `evaluationEngine` setting picks Maia) and can play the opponent, and full Stockfish, an opponent only. `engine.ts` sets their budgets.
  - Both come from the `stockfish` npm package (`yarn stockfish`). It's GPL-3.0: ship it unmodified as separate files, talk to it only with UCI text, and never bundle it into the app's code.
- `src/patricia/` Patricia, an aggressive MIT-licensed opponent. Before setting its search limits anywhere, read `src/patricia/AGENTS.md`.
- `src/opponent/` who the learner plays against, as one ladder of difficulty (`Opponent`): a Maia rating from 1100 to 1900, which picks Maia's network, then Patricia's steps, then Stockfish (lite, then full), playing its best move. Screens read `useOpponent()` rather than the `opponent` setting or a named engine: with a network trained on the person chosen, it answers with the Maia that network started from.
- `src/settings/` the learner's settings: one `Settings` object with one reducer (`settings.ts`, pure), held by `SettingsProvider` at the app root and read with `useSettings()` / `useSettingsDispatch()`. A new setting is a new field there, not a new store.
- `src/progress/` the learner's progress in each lesson: the positions Explore showed (`seen`) and the line ends clean Practice runs reached (`passed`), as short position hashes.
- `src/context/storage.ts` is the only code that touches `localStorage`.
- `src/resources/` Reactive Data Client endpoints. Async data goes through Data Client, even with no server. Read the matching `data-client-*` skill before writing, changing or debugging code that loads or changes data. After adding, removing or upgrading `@data-client/*` packages, run `yarn data-client-skills` and commit the skill links in `.agents/skills`.
- UI is built from `@reactive/silk-native` (Silk's React Native renderer), themed in `src/theme/theme.ts`: a theater look, with velvet plum and spotlight gold in dark mode and ivory paper with curtain red in light mode, DM Serif Display for headlines, Instrument Sans for text and DM Mono for notation. Use Silk's components and recipe props first; custom pieces read colors from `useTheme()` rather than hard-coding them (the board's CSS in `Board.css` is the exception, since it runs in a web view). Check new theme colors with Silk's `checkThemeContrast`. Outside CSS, write every color with Silk's `oklch()` call (`@reactive/silk-core/color`), which returns sRGB, since React Native can't parse an `oklch()` string. In `Board.css`, write literal `oklch()` colors, not `oklch(var(...))` or `color-mix()`: Android web views before Chromium 111 support neither, and only literals get the build's hex fallback. Silk isn't on npm yet: it installs from `vendor/*.tgz`, rebuilt with `yarn vendor:silk` from a Silk checkout. Check a change to a tooltip, popover or dialog, or a Silk bump touching them, on Android: Silk's overlay host lays out unlike the web. Right `side`, `placement` and `anchor` props with a wrong place is a Silk fix (`PROJECTS.md`, "Upstream fixes").
- The logo and every icon in `assets/images/` are drawn by `scripts/make-brand.mjs` (`yarn brand`). Change the script and run it again rather than editing the images.
- Show a move's name (SAN) in text through `Notation` (`src/components/Notation.tsx`): it draws the piece letter as a piece when the `notation` setting asks for icons, while the text stays letters. That font, `assets/fonts/Figurines.ttf`, is drawn by `scripts/make-figurines.py` (usage in its docstring); change the script and run it again rather than editing the font.

## Expo has changed: check the docs, not your memory

Expo ships breaking changes every SDK release, so APIs you remember may be renamed, moved or removed. Before writing code that touches an Expo, EAS or React Native API, read the major version of `expo` in `package.json` and fetch the matching docs (`https://docs.expo.dev/versions/v<major>.0.0/`, or https://docs.expo.dev/llms.txt for an index of every page). If the docs can't be reached from your environment, read the installed package's types and README in `node_modules` instead.

## Commands

The package manager is Yarn 4, through Corepack. Yarn holds back package versions published less than a day ago (`npmMinimalAgeGate`), so a brand-new release may not install until the next day.

```bash
npx expo install <package>  # add packages with this, not yarn add: it picks versions that match the Expo SDK
npx expo start              # start the dev server
yarn format                 # format with Prettier
yarn lint                   # lint
yarn typecheck              # typecheck
yarn test                   # unit tests (Jest, jest-expo preset)
yarn check:layout           # phone layout of a web export, in a real browser (scripts/check-layout.mjs)
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

If `npx expo install` can't reach Expo's servers, run it with `EXPO_OFFLINE=1`, which takes versions from the list bundled with the installed `expo` package.

Run format, lint, typecheck and tests before declaring any task done. Tests sit next to the code they cover (`*.test.ts`); import `describe`, `it` and `expect` from `@jest/globals`, since TypeScript 6 doesn't load global test types.

## Native builds

- Platforms: see `GOALS.md`. No iOS-only code or config, and no library without Android support.
- `android/` (and `ios/`) are generated (Continuous Native Generation) and ignored by git. Configure native behavior in `app.json`, `app.config.ts` and config plugins rather than creating or editing those directories.
- Android needs a development build (`npx expo run:android` locally, or an EAS build): Expo Go lacks the app's own native code (see the patches below). A debug build loads its JavaScript from port 8081 whatever link opens it: see `.agents/projects/person-machine.md`.
- `.yarn/patches/` apply through `resolutions`; `src/components/expoPatch.test.ts` says what each is for and fails when an upgrade drops one. A Kotlin patch to an Expo module applies only if `expo.autolinking.android.buildFromSource` in `package.json` lists the module.
- Installed apps run each `main` build's JavaScript as an update inside their older APK, unless the hash from `fingerprint.config.js` changed. When native code comes from a new place that hash doesn't cover, add the place there, or phones run JavaScript whose native code they lack.
- Google Play releases build and upload with EAS (`eas.json`: `production` builds a signed app bundle, its version code counted by EAS; `submit` uploads a draft to the internal track). Run its CLI as `npx eas-cli@latest <command>` rather than a bare `eas`. What goes into Play Console is in `store/listing.md`; its icon and feature graphic come from `yarn brand`. Keep `/privacy` (`src/components/PrivacyPolicy.tsx`) and the listing's Data safety answers true when the app gains a network request or stored value.
- Prefer Expo's own modules over third-party libraries, and check your available skills before adding a dependency.

## Keeping this file useful

When a task turns up a non-obvious procedure or trap, write it down briefly in that task where its topic lives: a header comment, the skill that owns it, the folder's `AGENTS.md`, or this file if it spans folders.
