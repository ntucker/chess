import { join } from 'node:path';

/** The repository's root. */
export const ROOT = join(__dirname, '../..');

const LESSONS = join(ROOT, 'assets/lessons');

/** The lesson index the openings page reads. */
export const INDEX_FILE = join(LESSONS, 'index.json');

/** Where lesson `id`'s file lives. */
export const lessonFile = (id: string) => join(LESSONS, `${id}.lesson`);
