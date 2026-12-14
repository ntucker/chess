import { describe, expect, it, jest } from '@jest/globals';

import { cpuGate } from './cpuGate';
import { closeWhileBusy, IDLE_SECONDS, isIdle, type MachineUse, OTHERS_BELOW } from './idleGate';

describe('isIdle', () => {
  it('needs no input for a while and little CPU use beside this run', () => {
    expect(isIdle({ idleSeconds: IDLE_SECONDS, cpuPercent: 90 }, 80)).toBe(true);
    expect(isIdle({ idleSeconds: IDLE_SECONDS - 1, cpuPercent: 0 }, 0)).toBe(false);
    expect(isIdle({ idleSeconds: IDLE_SECONDS, cpuPercent: OTHERS_BELOW + 10 }, 10)).toBe(false);
  });
});

describe('closeWhileBusy', () => {
  it('closes the gate until a check finds the machine idle, then follows each check', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const gate = cpuGate(1);
    const uses: MachineUse[] = [
      { idleSeconds: 5, cpuPercent: 0 },
      { idleSeconds: IDLE_SECONDS, cpuPercent: 0 },
    ];
    let checked: () => void = () => {};
    const ask = async () => {
      const use = uses.shift()!;
      setTimeout(() => checked());
      return use;
    };
    const started: string[] = [];
    const next = () => new Promise<void>((resolve) => (checked = resolve));
    let waited = next();
    const stop = closeWhileBusy(gate, { ask, every: 10 });
    gate.take(() => started.push('search'));
    await waited;
    expect(started).toEqual([]);
    waited = next();
    await waited;
    expect(started).toEqual(['search']);
    stop();
    jest.restoreAllMocks();
  });
});
