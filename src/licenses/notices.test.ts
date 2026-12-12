import { readFileSync } from 'node:fs';

import { describe, expect, it } from '@jest/globals';

import { licenseParagraphs, NOTICE_GROUPS } from './notices';

const notices = NOTICE_GROUPS.flatMap(({ notices }) => notices);

describe('NOTICE_GROUPS', () => {
  it('names each notice once', () => {
    const ids = notices.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(notices)(
    'ships $name’s license as its file has it (else run yarn licenses)',
    ({ id, file }) => {
      const copy: unknown = JSON.parse(readFileSync(`assets/licenses/${id}.json`, 'utf8'));
      expect(copy).toBe(readFileSync(file, 'utf8'));
    },
  );
});

describe('licenseParagraphs', () => {
  it('joins hard-wrapped lines and keeps blank lines as breaks', () => {
    expect(
      licenseParagraphs(
        'MIT License\n\nCopyright (c) A\n\nPermission is hereby granted,\nfree of charge',
      ),
    ).toEqual(['MIT License', 'Copyright (c) A', 'Permission is hereby granted, free of charge']);
  });

  it('drops rules and indents, and sets a heading in capitals apart', () => {
    expect(
      licenseParagraphs(
        '-----------------------------------\nSIL OPEN FONT LICENSE Version 1.1\n-----------------------------------\n\n   \n  PREAMBLE\nThe goals',
      ),
    ).toEqual(['SIL OPEN FONT LICENSE Version 1.1', 'PREAMBLE', 'The goals']);
  });
});
