// Rewrites each entry of assets/lessons/index.json from its lesson file, as
// the importer would; a lesson not yet in the index needs the importer. Run
// it after changing what an entry derives (lessonIndex, or the clean-run rule
// in src/lesson/cleanRun.ts).
import { lessonIndex } from '@/lesson/openings';

import { readCommand, runScript } from './cli';
import { INDEX_FILE } from './paths';
import { indexedLessons, writeIndex } from './register';

runScript(async () => {
  readCommand({ usage: 'Usage: yarn index-lessons', names: 0, flags: {} });
  writeIndex(INDEX_FILE, lessonIndex(indexedLessons(INDEX_FILE)));
});
