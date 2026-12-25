/** Whether a lesson downloads, so loading one before it opens saves a wait. */
export const LESSONS_DOWNLOAD: boolean = true;

/** The data in a lesson file, from what its `import()` gave: on the web, the data itself. */
export const lessonData = async (file: unknown): Promise<unknown> => file;
