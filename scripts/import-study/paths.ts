import { join } from 'node:path';

/** The repository's root. */
export const ROOT = join(__dirname, '../..');

/** Where lesson `id`'s file lives. */
export const lessonFile = (id: string) => join(ROOT, `assets/lessons/${id}.json`);
