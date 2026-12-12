import { globSync } from 'node:fs';

import { describe, expect, it } from '@jest/globals';

import { NOTICE_GROUPS } from './notices';

const notices = NOTICE_GROUPS.flatMap(({ notices }) => notices);

describe('NOTICE_GROUPS', () => {
  it('names each notice once', () => {
    const ids = notices.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('loads each notice’s own copy', () => {
    for (const { id, text } of notices) expect(String(text)).toContain(`/${id}.json`);
  });

  it('credits each license file the app ships beside its work', () => {
    const files = new Set(notices.map(({ file }) => file));
    for (const file of globSync('assets/*/LICENSE')) expect(files).toContain(file);
  });
});
