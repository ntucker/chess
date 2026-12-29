# Building a lesson in Codex's cloud

A lesson's hours of Stockfish, the reading of its notes and the tests run in the person's Codex cloud environment. Once the person has approved the import, start and continue the work there yourself; never ask the person to paste a task. GLaDOS only sends the requests, since it has the only signed-in Codex CLI.

1. In your thread, on its branch: write the recipe in `studies.ts`, run `yarn import-study --comments <name>` (it needs the Claude CLI, which Codex's cloud lacks), commit and push.
2. In a Remote Control session on GLaDOS, in WSL with nvm's `codex` first on `PATH` and `CODEX_CLOUD_ENV` from `~/.config/chess-reimport/env`, start the task: `codex exec --cloud --skip-git-repo-check --env "$CODEX_CLOUD_ENV" --model gpt-6.3-astra --effort medium --json - < prompt.md`. It prints the thread id first, and returns when the turn ends, which takes hours: run it in the background. The turn goes on if the command is killed; its pushes show how far it is.
3. Continue on the same machine with `codex exec --cloud --skip-git-repo-check resume <thread id> - < next.md`. Its files stay between turns, but whatever still runs when a turn ends is stopped.
4. The build only reports the lichess counts it lacks. Where it names any, run `yarn stats <name>` on GLaDOS (it asks lichess, and pauses while the PC is in use), commit and push, then have the cloud build again.
5. When the branch has the lesson with its counts, run `yarn import-study --ideas <lesson file>` on GLaDOS (it asks Codex's cloud itself), commit and push.

The prompt has to say what the environment doesn't:

- It starts in `/workspace/chess` at `main`: fetch the branch and switch to it.
- `export NODE_USE_ENV_PROXY=1 COREPACK_NPM_REGISTRY=https://registry.npmjs.org` first, and call `corepack yarn`: Node reaches the network only through the proxy, and Yarn's own host is blocked.
- Run `IMPORT_ENGINES=4 corepack yarn import-study <name>` and wait for it in the same turn, however long it takes. Every search is stored at once, so the same command goes on where a stopped one was.
- Commit and push the branch once the first searches are stored, then about every hour and at the end: a turn's output has no diff, so only what is pushed comes back. If that first push fails, stop and report it.
- Open no pull request, change no other lesson, and don't run `yarn stats`.
