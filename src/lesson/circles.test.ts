import { describe, expect, it } from '@jest/globals';

import { circlesFrom } from './circles';

/** The circles of the graph whose moves are `edges` ("AB" leads from A to B), from S, each as its keys in order. */
const circlesOf = (...edges: string[]) => {
  const children = new Map<string, string[]>();
  for (const [from, to] of edges) children.set(from, [...(children.get(from) ?? []), to]);
  const circles = circlesFrom('S', (key) => children.get(key) ?? []);
  for (const [key, circle] of circles) expect(circle).toContain(key);
  return [...new Set(circles.values())].map((circle) => [...circle].sort().join('')).sort();
};

describe('circlesFrom', () => {
  it('finds none where move orders only meet', () => {
    expect(circlesOf()).toEqual([]);
    expect(circlesOf('SA', 'SB', 'AC', 'BC', 'CD')).toEqual([]);
  });

  it('finds each circle, without the keys that only lead to it or away', () => {
    expect(circlesOf('SA', 'AB', 'BC', 'CA', 'CD', 'DE', 'EF', 'FE', 'FG')).toEqual(['ABC', 'EF']);
    expect(circlesOf('SA', 'AS')).toEqual(['AS']);
  });

  it('joins circles that share a key, in whichever order the moves come', () => {
    const edges = ['SA', 'AB', 'BA', 'BC', 'CD', 'DB', 'DE'];
    expect(circlesOf(...edges)).toEqual(['ABCD']);
    expect(circlesOf(...edges.reverse())).toEqual(['ABCD']);
  });
});
