import { Endpoint } from '@data-client/rest';

import { explainLoadFailure } from '@/files/newVersion';
import { NOTICE_GROUPS } from '@/licenses/notices';

const NOTICES = new Map(NOTICE_GROUPS.flatMap(({ notices }) => notices).map((n) => [n.id, n]));

/**
 * A notice's license as paragraphs (src/licenses/notices.ts), by the
 * notice's id. It ships with the app and never changes, so it is kept for as
 * long as the app runs. On the web its file loads when asked for, and fails
 * with a NewVersionError once a newer deploy has removed it.
 *
 * ```ts
 * const paragraphs = useSuspense(getLicense, 'stockfish');
 * ```
 */
export const getLicense = new Endpoint(
  async (id: string) => {
    const notice = NOTICES.get(id);
    if (!notice) throw new Error(`No license notice "${id}"`);
    const file = await notice.text().catch(async (error: unknown) => {
      throw await explainLoadFailure(error);
    });
    return licenseParagraphs(file.default);
  },
  { name: 'getLicense', dataExpiryLength: Infinity },
);

/**
 * A license's text as paragraphs to show on any width: its hard line breaks
 * joined, its blank lines kept as paragraph breaks, a short heading in
 * capitals that starts a paragraph set apart, and its rules of dashes or
 * equals signs dropped.
 *
 * ```ts
 * licenseParagraphs('MIT License\n\nPermission is hereby granted,\nfree of charge')
 * // ['MIT License', 'Permission is hereby granted, free of charge']
 * ```
 */
export const licenseParagraphs = (text: string): string[] =>
  text
    .split(/\n\s*\n/)
    .flatMap((block) => {
      const lines = block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !/^[-=_*]{3,}$/.test(line));
      // Up to four words: "PREAMBLE" or "GNU GENERAL PUBLIC LICENSE", not a sentence
      // in capitals ("IN NO EVENT UNLESS REQUIRED BY …").
      const heading = lines.length > 1 && /^[A-Z]+(?: [A-Z&]+){0,3}$/.test(lines[0]);
      return heading ? [lines[0], lines.slice(1).join(' ')] : [lines.join(' ')];
    })
    .map((paragraph) => paragraph.replace(/\s+/g, ' '))
    .filter(Boolean);
