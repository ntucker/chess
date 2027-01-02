<p align="center"><img src="assets/brand/logo.svg" width="128" alt="Opening Night logo: a gold chess knight in a spotlight on a dark stage, framed by red curtains"></p>

# Opening Night

Learn your lines. An app for learning chess openings by playing them, on the web and on Android. [GOALS.md](GOALS.md) says what it aims to be.

It has interactive opening lessons (Explore and Practice modes), free play, a post-game review, and import of games from a pasted PGN, a lichess or chess.com link, or a username. In free play you play against [Maia](https://www.maiachess.com), an engine trained to play like people of a rating rather than to find the best move, or, one step harder than Maia's strongest rating, against Patricia, an aggressive engine, or Stockfish, which plays its best move. You can play either color, step back and forward through the moves, play a different move from any earlier position, and start over.

## Get started

You need Node.js 22 or later, with Corepack enabled for Yarn 4.

```bash
corepack enable
yarn install
yarn web        # or: yarn android
```

`yarn start` opens the Expo dev server, where you can pick a platform. Android needs a development build (`npx expo run:android`): [Expo Go](https://expo.dev/go) lacks the app's native code.

| Script | What it does |
| --- | --- |
| `yarn start` | Start the Expo dev server |
| `yarn web` / `yarn android` | Start it and open that platform |
| `yarn typecheck` | Type-check with TypeScript |
| `yarn lint` | Lint with ESLint |
| `yarn format` | Format with Prettier |
| `yarn test` | Run the unit tests (Jest) |
| `yarn vendor:silk [path]` | Rebuild the vendored Silk packages from a Silk checkout (default `../silk`) |
| `yarn brand` | Redraw the logo and every icon made from it (`scripts/make-brand.mjs`) |
| `yarn maia` | Download Maia's models and convert them for the app (see [Maia](#maia)) |
| `yarn pretrain [<player>...]` | Train the players the app offers to download on their public games, into `public/players/`; what it needs is in `scripts/players/AGENTS.md` |
| `yarn patricia` | Build Patricia for WebAssembly from a pinned commit and `scripts/patricia/browser.patch` into `assets/patricia/` (needs Emscripten; see `scripts/build-patricia.mjs`) |
| `yarn stockfish` | Copy Stockfish from the pinned `stockfish` package into `assets/stockfish/`, and full Stockfish into `public/stockfish/` (every `yarn install` runs it; see [Evaluation bar](#evaluation-bar)) |
| `yarn import-study <name>` | Turn the lichess studies and Wikibooks pages listed in `scripts/import-study/studies.ts` into a lesson file in `assets/lessons/`, with popularity from the lichess explorer's answers in the shared answer store (it never asks lichess itself), and what AI wrote for it. It asks no AI itself: `--comments <name>` before it has Claude rewrite new guides' comments, and `--ideas <lesson file>` after it has Codex (it needs `CODEX_CLOUD_ENV`), or Claude where Codex fails, explain the book moves no guide does and name the set-ups. Every answer (the AI's, Stockfish's and the explorer's) is committed in `scripts/import-study/answers/`, so a rerun rebuilds the same file; usage in `scripts/import-study/index.ts` |
| `yarn stats [<lesson>...]` | Ask the lichess explorer what the lessons' imports read and the answer store lacks, writing only the store; slow (about 24 questions a minute), so run it in the background, then import again. Needs a lichess token in `LICHESS_TOKEN` or a proxy that adds one. Under WSL its searches wait while Windows is in use (`STATS_IDLE_GATE=0` turns that off); usage in `scripts/import-study/index.ts` |
| `yarn cover-opponent <source>` | Check that a lesson answers every line a known opponent plays, from the opponent's lesson and then club players' common moves (club players throughout where the source names no lesson), and write a PGN source that fills the gaps with Stockfish's moves (Fable picking among near-equal ones); `--measure` only counts the gaps. Sources and settings are in `scripts/import-study/coverOpponent.ts` |

## How it fits together

| Part | Library | Where |
| --- | --- | --- |
| App shell and routing | [Expo](https://docs.expo.dev) SDK 58, Expo Router | `src/app/` |
| Network | [Reactive Data Client](https://dataclient.io) 0.19 | `src/resources/` |
| Design system | [Silk](https://github.com/reactive/silk) (`@reactive/silk-native`) | `src/components/` |
| Board | [chessground](https://github.com/lichess-org/chessground) in an [Expo DOM component](https://docs.expo.dev/guides/dom-components/) | `src/components/Board.tsx` |
| Chess rules | [chessops](https://github.com/niklasf/chessops) | `src/game/` |
| Opponent | [Maia](https://github.com/CSSLab/maia-chess) at a rating from 1100 to 1900 (1500 by default), then [Patricia](https://github.com/Adam-Kulju/Patricia) at four node limits (the last its full strength), then Stockfish: lite, then full Stockfish as the hardest step; the rating in the opponent's name bar ("plays like a 1500") opens a rating slider to pick it on (Patricia's and Stockfish's ratings are estimates), as does a footnote under the scoresheet | `src/opponent/` |
| Evaluation bar, and the opponent when chosen | [Stockfish](https://stockfishchess.org) 19 lite in WebAssembly, run on the device; full Stockfish 19, downloaded when first chosen as the opponent | `src/stockfish/` |

Silk isn't on npm yet, so the app installs it from the tarballs in `vendor/`.

## Maia

Maia is a set of neural networks, one for each rating from 1100 to 1900, trained on lichess games to predict the move a player of that rating would make. For example, the 1100 network opens 1. e4 and answers 1. e4 with 1... e5. The app plays the move its network rates most likely, as Maia does on lichess, without searching ahead.

The networks ship with the app (`assets/maia/`, 1.2 MB each) and run on the device, so the app needs no server. The Android app carries every network; the web app downloads one the first time it's used. The code that runs them is C compiled to WebAssembly (`scripts/maia/network.c`). It works out a position in about 4 ms on a laptop, off the main thread, so the app keeps responding meanwhile: in a Web Worker, which on Android is in a hidden web view. It uses WebAssembly's 128-bit instructions, as the app's Stockfish does, so Safari must be version 16.4 or newer. `yarn maia` downloads the original models from the [Maia repository](https://github.com/CSSLab/maia-chess) and rewrites them in the app's smaller format (`scripts/convert-maia.mjs` describes it).

Each network can also estimate how often each side wins, draws or loses from a position, learned from the results of games between players of its rating. Only the 1900 network keeps this part (its file is 1.7 MB); the evaluation bar can use it instead of Stockfish (see [Evaluation bar](#evaluation-bar)).

The players to download already trained (`public/players/`) are Maia's 1900 network, trained further on one player's games.

The models, those included, are licensed under the GPL-3.0, which is different from the app's own license; see `assets/maia/LICENSE`.

## Evaluation bar

The bar beside the board shows how the position stands: White's share of the bar is White's expected score, and the leading side's end shows its advantage in pawns, or `M3` when it mates in 3. A footnote under the scoresheet ("Evaluation by Stockfish · Maia") picks who judges:

- **Stockfish** (the default): Stockfish 19 lite, a 1.8 MB WebAssembly build with a small network. It searches each position once, ranking its three best moves, for 2,000,000 positions (about depth 19): about 3 s in Node and 5 to 6 s on a recent phone. The bar and the engine's lines update as each depth finishes, and for half the positions the score stops moving after about 0.5 s; move labels and the Stockfish opponent wait for the finished search. Pawns turn into an expected score with lichess's curve.
- **Maia**: the 1900 network's estimate of how players of that rating score from here, converted to pawns the way Leela Chess Zero does. It uses less memory, since Stockfish isn't started.

On 240 positions from club-level games, judged against full Stockfish 19 at depth 24, Stockfish lite at depth 12 was off by 3.4 percentage points of expected score on average, and Maia 1900 by 10.4. Maia also misses mates: after 1. e4 e5 2. Qh5 d6 3. Nf3 Be6 4. Nc3 Nf6 5. Qh4 Be7 6. Ng5 O-O 7. Bd3 Bd7 8. Nd5 Nxd5, White mates with Qxh7, and Maia gives White 59%.

The top opponent, **Full Stockfish**, is the package's full build: Stockfish 19 with its large network, a 99 MB WebAssembly file (79 MB compressed). Neither git nor the app holds it: the web export serves it from `public/stockfish/`, and the app downloads it the first time it's picked and keeps it (on Android, from the live site).

Stockfish runs in a Web Worker. On the web that's in the page; on Android, whose JavaScript engine (Hermes) has no WebAssembly, it's inside a hidden web view (`src/engine/EngineView.tsx`, an Expo DOM component). Either way it searches off every thread that draws the app. It is licensed under the GPL-3.0 and ships unmodified as separate files that the app only talks to with UCI text commands; see `assets/stockfish/LICENSE` and the source at https://github.com/nmrugg/stockfish.js and https://github.com/official-stockfish/Stockfish.

## Web deploys

Every push to `main` publishes the web app to GitHub Pages, at https://ntucker.github.io/chess/ (`.github/workflows/web.yml`). Every pull request from this repository also gets a preview at `https://ntucker.github.io/chess/pr-preview/pr-<number>/`, linked in a comment on the pull request. Previews skip minifying to build faster, keep their own settings and lesson progress, and are removed when the pull request closes. Each copy of full Stockfish's 99 MB counts toward Pages' 1 GB site limit, so a preview loads the live site's copy, unless its pull request changes the Stockfish build. Once `main` changes the build, an older preview can't load it until it's built again. Fork and Dependabot pull requests only build.

The workflow writes both into the `gh-pages` branch, which holds a single commit. A publish from `main` also keeps the hashed files of the site's last 10 builds (`scripts/replace-site.mjs`), so a page opened before a deploy still finds the files it loads late, such as Maia's worker or a lesson. A page older than that says a new version is out and offers a reload. The one-time setup is to set **Source** to **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`, in the repository's **Settings → Pages**. Do it after the workflow has published `main` once, or the site is empty until it does.

To try the Pages build locally, export it the way the workflow does and serve `dist/` at `/chess/`:

```bash
PAGES_BASE_PATH=/chess yarn expo export --platform web
```

Each build's phone layout is also checked in a real browser, at three phone sizes (the Layout job, `scripts/check-layout.mjs`); its screenshots are the run's `layout-check` artifact. To run it on that export:

```bash
yarn playwright install chromium   # once
PAGES_BASE_PATH=/chess yarn check:layout
```

## Android builds

Every push to `main` that changes more than Markdown also builds the Android app (`.github/workflows/android.yml`) and replaces the APK at https://github.com/ntucker/chess/releases/download/android/opening-night.apk. To install it, open that link on the phone and open the download. The first time, Android asks to allow installs from the browser: tap **Settings**, turn on **Allow from this source**, and go back. Then tap **Update** (or **Install**); if Play Protect warns about an unknown app, choose to install anyway.

After that, the app updates itself. When it opens or comes back to the front, it downloads the newest build's code and assets, only the files that changed, and runs them the next time it starts. When a build changes the app's native side (an Expo upgrade, a new native package, `app.config.ts`), the header shows an arrow button that downloads the APK to install.

Builds are signed with the key in Expo's template, like local release builds, so each one installs over the last and keeps the app's data. A Google Play build is signed with another key: switching to it takes one uninstall.

<!-- factory: Contributing with Claude (process updates merge here; keep both markers) -->
## Contributing with Claude

Agents in a Claude project on claude.ai can take a change to this repository from idea to merged pull request: you ask for it in the project chat, and a worker opens the pull request, reviews it, and merges it once the checks and reviews pass.

[Contributing with Claude](docs/contributing-with-claude.md) shows how to set up a project and work in it.
<!-- /factory: Contributing with Claude -->

## License

The source code is licensed under the Apache-2.0 license (`LICENSE`). The app as built includes GPL-3.0 code (Chessground and chessops in its JavaScript, beside Stockfish and the Maia models), so the built app, on the web and on Android, is distributed under the GPL-3.0. The engines, board libraries, piece set and fonts it bundles are listed with their licenses on the app's Licenses page (`/licenses`, `src/licenses/notices.ts`).
