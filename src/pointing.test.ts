import { describe, expect, it } from '@jest/globals';

import { hovers, hoversControl } from './pointing';

describe('hovers', () => {
  it('is a mouse, not a finger or pen', () => {
    expect(hovers('mouse')).toBe(true);
    expect(hovers('touch')).toBe(false);
    expect(hovers('pen')).toBe(false);
  });
});

describe('hoversControl', () => {
  it('counts a mouse and a pen, not a finger', () => {
    expect(hoversControl('mouse')).toBe(true);
    expect(hoversControl('pen')).toBe(true);
    expect(hoversControl('touch')).toBe(false);
  });
});
