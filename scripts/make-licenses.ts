// Copies the license file of every component the Licenses page lists
// (src/licenses/notices.ts) into assets/licenses/<id>.json, as a JSON string
// the app loads only when the learner opens that notice:
//
//   yarn licenses
//
// Run it after adding a notice or updating a component whose license file
// changed; src/licenses/notices.test.ts fails until the copies match.
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import { NOTICE_GROUPS } from '../src/licenses/notices';

const root = new URL('../', import.meta.url);
const outDir = new URL('assets/licenses/', root);
const notices = NOTICE_GROUPS.flatMap(({ notices }) => notices);
const written = new Set(notices.map(({ id }) => `${id}.json`));
for (const { id, file } of notices) {
  const text = readFileSync(new URL(file, root), 'utf8');
  writeFileSync(new URL(`${id}.json`, outDir), `${JSON.stringify(text)}\n`);
}
// A notice that left the list takes its copy with it.
for (const name of readdirSync(outDir)) if (!written.has(name)) rmSync(new URL(name, outDir));
console.log(`Copied ${notices.length} licenses to assets/licenses`);
