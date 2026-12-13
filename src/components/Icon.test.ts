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
      readFileSync(join(ROOT, icons.source.glyphMap), 'utf8'),
    );
    for (const [name, code] of Object.entries(icons.glyphs))
      expect([name, code]).toEqual([name, ionicons[name]]);
  });

  it('holds a glyph for each icon, and no others', () => {
    const drawn = fontCodePoints(readFileSync(join(ROOT, 'assets/fonts/Icons.ttf')));
    for (const [name, code] of Object.entries(icons.glyphs))
      expect([name, drawn.has(code)]).toEqual([name, true]);
    expect(drawn.size).toBe(Object.keys(icons.glyphs).length);
  });
});

/**
 * The code points a TrueType font maps to a glyph other than the missing one,
 * from its format 4 `cmap` subtable (the one every font for the Basic
 * Multilingual Plane has), laid out as
 * https://learn.microsoft.com/typography/opentype/spec/cmap#format-4-segment-mapping-to-delta-values
 * says. fontTools reads it too, but the test runs without Python.
 */
function fontCodePoints(font: Buffer): Set<number> {
  const tables = font.readUInt16BE(4);
  const entry = Array.from({ length: tables }, (_, n) => 12 + 16 * n).find(
    (at) => font.toString('latin1', at, at + 4) === 'cmap',
  );
  if (entry === undefined) throw new Error('no cmap table');
  const cmap = font.readUInt32BE(entry + 8);
  const subtables = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, n) =>
    font.readUInt32BE(cmap + 4 + 8 * n + 4),
  ).map((offset) => cmap + offset);
  const format4 = subtables.find((at) => font.readUInt16BE(at) === 4);
  if (format4 === undefined) throw new Error('no format 4 cmap subtable');
  const segments = font.readUInt16BE(format4 + 6) / 2;
  const ends = format4 + 14;
  const starts = ends + 2 * segments + 2;
  const deltas = starts + 2 * segments;
  const ranges = deltas + 2 * segments;
  const codes = new Set<number>();
  for (let n = 0; n < segments; n++) {
    const start = font.readUInt16BE(starts + 2 * n);
    const end = font.readUInt16BE(ends + 2 * n);
    const delta = font.readUInt16BE(deltas + 2 * n);
    const range = ranges + 2 * n;
    const rangeOffset = font.readUInt16BE(range);
    for (let code = start; code <= end && code !== 0xffff; code++) {
      const listed = rangeOffset
        ? font.readUInt16BE(range + rangeOffset + 2 * (code - start))
        : code;
      if (listed !== 0 && ((listed + delta) & 0xffff) !== 0) codes.add(code);
    }
  }
  return codes;
}
