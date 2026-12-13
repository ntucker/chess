import { describe, expect, it } from '@jest/globals';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import icons from '@/assets/fonts/Icons.json';

const ROOT = join(__dirname, '../..');

describe('the icon font (scripts/make-icon-font.py)', () => {
  it("was made from Ionicons' font as it is now (else run the script again)", () => {
    const hash = createHash('sha256')
      .update(readFileSync(join(ROOT, icons.source.ttf)))
      .digest('hex');
    expect(hash).toBe(icons.source.sha256);
  });

  it("gives each icon Ionicons' code point", () => {
    const ionicons: Record<string, number> = JSON.parse(
      readFileSync(join(ROOT, icons.source.ttf, '../../glyphmaps/Ionicons.json'), 'utf8'),
    );
    for (const [name, code] of Object.entries(icons.glyphs))
      expect([name, code]).toEqual([name, ionicons[name]]);
  });
});
