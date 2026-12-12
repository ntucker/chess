// Copies the license file of every component the Licenses page lists
// (src/licenses/notices.ts) into assets/licenses/<id>.json, which git
// ignores, as a JSON string the app loads only when its notice is opened:
//
//   yarn licenses   (also run by every `yarn install`)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { NOTICE_GROUPS } from '../src/licenses/notices';

const root = new URL('../', import.meta.url);
const outDir = new URL('assets/licenses/', root);
const notices = NOTICE_GROUPS.flatMap(({ notices }) => notices);
// Afresh, so a notice that left the list takes its copy with it.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir);
for (const { id, file } of notices) {
  const text = readFileSync(new URL(file, root), 'utf8');
  writeFileSync(new URL(`${id}.json`, outDir), JSON.stringify(text));
}
console.log(`Copied ${notices.length} licenses to assets/licenses`);
