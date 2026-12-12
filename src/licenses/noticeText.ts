import { readFileSync } from 'node:fs';

import type { Notice } from './notices';

/**
 * The text `yarn licenses` copies for `notice`: its license files, one after
 * another, read from the working directory, which `yarn` and Jest set to the
 * repository's root. Node only, for that script and
 * the test that holds the copies to it; the app loads the copies.
 */
export const noticeText = ({ files }: Notice) =>
  files.map((file) => readFileSync(file, 'utf8').trim()).join('\n\n');
