import { afterEach, describe, expect, it } from '@jest/globals';

import { cpuGate, cpuTurns, limitCpu } from './cpuGate';

afterEach(() => limitCpu(undefined));

describe('cpuGate', () => {
  it('starts as many as it has slots, the next when one is given back, none while closed', () => {
    const gate = cpuGate(2);
    const started: string[] = [];
    for (const name of ['a', 'b', 'c', 'd']) gate.take(() => started.push(name));
    expect(started).toEqual(['a', 'b']);
    gate.close();
    gate.give();
    expect(started).toEqual(['a', 'b']);
    gate.open();
    expect(started).toEqual(['a', 'b', 'c']);
  });

  it('starts nothing for work that left the line', () => {
    const gate = cpuGate(1);
    const started: string[] = [];
    gate.take(() => started.push('a'));
    const leave = gate.take(() => started.push('b'));
    gate.take(() => started.push('c'));
    leave();
    gate.give();
    expect(started).toEqual(['a', 'c']);
  });
});

describe('cpuTurns', () => {
  it('hands out items with no limit where the process has no gate', () => {
    const turns = cpuTurns(['x', 'y']);
    const started: string[] = [];
    turns.take((item) => started.push(item));
    turns.take((item) => started.push(item));
    expect(started).toEqual(['x', 'y']);
  });

  it('runs an item only with a slot, and frees both when it is given back', () => {
    limitCpu(cpuGate(1));
    const one = cpuTurns(['x']);
    const other = cpuTurns(['y']);
    const started: string[] = [];
    one.take((item) => started.push(item));
    other.take((item) => started.push(item));
    expect(started).toEqual(['x']);
    one.give('x');
    expect(started).toEqual(['x', 'y']);
  });

  it('holds no slot while waiting for a busy item, and gives its item back if it leaves waiting for a slot', () => {
    const gate = cpuGate(1);
    limitCpu(gate);
    const busy = cpuTurns(['x']);
    const free = cpuTurns(['y']);
    const started: string[] = [];
    busy.take((item) => started.push(`first ${item}`));
    busy.take((item) => started.push(`second ${item}`));
    // The second waits for x holding no slot, so y, which asked for the slot first, gets it.
    const leave = free.take((item) => started.push(item));
    leave();
    free.take((item) => started.push(`again ${item}`));
    busy.give('x');
    expect(started).toEqual(['first x', 'again y']);
    free.give('y');
    expect(started).toEqual(['first x', 'again y', 'second x']);
  });
});
