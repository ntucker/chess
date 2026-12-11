Stockfish lite and full Stockfish.

- Full Stockfish is too big to commit or bundle. It's copied to git-ignored `public/stockfish/`, which app builds leave out, so put nothing the app needs there. Android downloads it from the live site (`LIVE_FOLDER`): to test before merging, point that at the PR's preview locally, never in a commit. A `stockfish` bump must update `fullFiles.ts`, and older Android builds then can't download it.
