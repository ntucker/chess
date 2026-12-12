import { globSync, readFileSync } from 'node:fs';

import { describe, expect, it } from '@jest/globals';

import { noticeText } from './noticeText';
import { NOTICE_GROUPS } from './notices';

const notices = NOTICE_GROUPS.flatMap(({ notices }) => notices);

describe('NOTICE_GROUPS', () => {
  it('names each notice once', () => {
    const ids = notices.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(notices)(
    'ships $name’s license as its files have it (else run yarn licenses)',
    (notice) => {
      const copy: unknown = JSON.parse(readFileSync(`assets/licenses/${notice.id}.json`, 'utf8'));
      expect(copy).toBe(noticeText(notice));
    },
  );

  it('loads each notice’s own copy', () => {
    for (const { id, text } of notices) expect(String(text)).toContain(`/${id}.json`);
  });

  it('credits each license file the app ships beside its work', () => {
    const files = new Set(notices.flatMap((notice) => notice.files));
    for (const file of globSync('assets/*/{LICENSE,*.LICENSE}')) expect(files).toContain(file);
  });
});
