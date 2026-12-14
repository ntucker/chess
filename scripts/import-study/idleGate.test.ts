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
  it('closes the gate until Windows says it is idle, then follows what it says', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const gate = cpuGate(1);
    const started: string[] = [];
    let said: (use: MachineUse) => void = () => {};
    const uses = async function* (): AsyncGenerator<MachineUse> {
      while (true) yield await new Promise<MachineUse>((resolve) => (said = resolve));
    };
    const stop = closeWhileBusy(gate, uses);
    gate.take(() => started.push('search'));
    const say = async (use: MachineUse) => {
      await new Promise((resolve) => setTimeout(resolve));
      said(use);
      await new Promise((resolve) => setTimeout(resolve));
    };
    await say({ idleSeconds: 5, cpuPercent: 0 });
    expect(started).toEqual([]);
    await say({ idleSeconds: IDLE_SECONDS, cpuPercent: 0 });
    expect(started).toEqual(['search']);
    stop();
    jest.restoreAllMocks();
  });
});
