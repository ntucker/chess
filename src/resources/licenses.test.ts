import { describe, expect, it } from '@jest/globals';

import { licenseParagraphs } from './licenses';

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

  it('sets a heading of up to four words in capitals apart', () => {
    expect(licenseParagraphs('GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007')).toEqual([
      'GNU GENERAL PUBLIC LICENSE',
      'Version 3, 29 June 2007',
    ]);
  });

  it('keeps a sentence in capitals in its paragraph', () => {
    const sentence = 'IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW\r\nWILL ANY COPYRIGHT HOLDER';
    expect(licenseParagraphs(sentence)).toEqual([
      'IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW WILL ANY COPYRIGHT HOLDER',
    ]);
  });
});
