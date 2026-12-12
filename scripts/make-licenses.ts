// Copies the license files of every component the Licenses page lists
// (src/licenses/notices.ts) into assets/licenses/<id>.json, committed, as one
// JSON string the app loads only when its notice is opened:
//
//   yarn licenses
//
// Run it after adding a notice or updating a component whose license changed;
// src/licenses/notices.test.ts fails until the copies match.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

import { noticeText } from '../src/licenses/noticeText';
import { NOTICE_GROUPS } from '../src/licenses/notices';

const outDir = new URL('../assets/licenses/', import.meta.url);
// Every file read before any is written, so a missing one leaves the copies as they were.
const copies = NOTICE_GROUPS.flatMap(({ notices }) => notices).map((notice) => ({
  id: notice.id,
  text: noticeText(notice),
}));
// Afresh, so a notice that left the list takes its copy with it.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir);
for (const { id, text } of copies)
  writeFileSync(new URL(`${id}.json`, outDir), JSON.stringify(text));
console.log(`Copied ${copies.length} licenses to assets/licenses`);
