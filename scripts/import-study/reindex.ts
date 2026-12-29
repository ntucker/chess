// Rewrites what the app reads beside the lesson files, assets/lessons/index.json
// and each side's shared file, from those files, as the importer would; a
// lesson not yet in the index needs the importer. Run it after changing what
// they derive (lessonIndex, sharedGuides, or the clean-run rule in
// src/lesson/cleanRun.ts).
import { readCommand, runScript } from './cli';
import { INDEX_FILE } from './paths';
import { rederive } from './register';

runScript(async () => {
  readCommand({ usage: 'Usage: yarn index-lessons', names: 0, flags: {} });
  rederive(INDEX_FILE);
});
