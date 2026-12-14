import { describe, expect, it, jest } from '@jest/globals';

import { cpuGate } from './cpuGate';
import { closeWhileBusy, IDLE_SECONDS, isIdle, type MachineUse, OTHERS_BELOW } from './idleGate';

const machineUse = (idleSeconds: number, cpuPercent = 0): MachineUse => ({
  idleSeconds,
  cpuPercent,
  processors: 8,
});

describe('isIdle', () => {
  it('needs no input for a while and little CPU use beside this run', () => {
    expect(isIdle(machineUse(IDLE_SECONDS, 90), 80)).toBe(true);
    expect(isIdle(machineUse(IDLE_SECONDS - 1), 0)).toBe(false);
    expect(isIdle(machineUse(IDLE_SECONDS, OTHERS_BELOW + 10), 10)).toBe(false);
  });
});

describe('closeWhileBusy', () => {
  /** Windows's use as a test says it, one at a time. */
  function windows() {
    let said: (use: MachineUse) => void = () => {};
    const uses = async function* (): AsyncGenerator<MachineUse> {
      while (true) yield await new Promise<MachineUse>((resolve) => (said = resolve));
    };
    const say = async (machine: MachineUse) => {
      await new Promise((resolve) => setTimeout(resolve));
      said(machine);
      await new Promise((resolve) => setTimeout(resolve));
    };
    return { uses, say };
  }

  it('keeps the gate closed until Windows says it is idle, and closes it again when in use', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const gate = cpuGate(1);
    const { uses, say } = windows();
    const stop = closeWhileBusy(gate, uses);
    const started: string[] = [];
    try {
      gate.take(() => started.push('first'));
      await say(machineUse(5));
      expect(started).toEqual([]);
      await say(machineUse(IDLE_SECONDS));
      expect(started).toEqual(['first']);
      await say(machineUse(0));
      gate.give();
      gate.take(() => started.push('second'));
      expect(started).toEqual(['first']);
    } finally {
      stop();
      log.mockRestore();
    }
  });

  it('says why when Windows cannot be asked, and searches wait', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const gate = cpuGate(1);
    // eslint-disable-next-line require-yield
    const stop = closeWhileBusy(gate, async function* () {
      throw new Error('no PowerShell');
    });
    const started: string[] = [];
    try {
      gate.take(() => started.push('search'));
      await new Promise((resolve) => setTimeout(resolve));
      expect(started).toEqual([]);
      expect(log).toHaveBeenCalledWith(expect.stringContaining('no PowerShell'));
    } finally {
      stop();
      log.mockRestore();
    }
  });
});
