/**
 * Keeps CPU work off a Windows machine while someone uses it: run under WSL,
 * `closeWhileBusy` asks Windows every minute how long since the last key
 * press or mouse move and how busy its CPU is, and closes a `CpuGate`
 * (./cpuGate.ts) unless the machine has sat idle long enough with little CPU
 * use beside this run's. Searches already running finish; lichess asks go on.
 */
import { execFile } from 'node:child_process';
import { availableParallelism, release } from 'node:os';

import type { CpuGate } from './cpuGate';

/** How long without input, in seconds, before the machine counts as idle. */
export const IDLE_SECONDS = 600;
/** The CPU use, in percent of every core, that other programs may have on an idle machine. */
export const OTHERS_BELOW = 25;

/** What Windows says about its use: seconds since the last input, and CPU use in percent. */
export interface MachineUse {
  readonly idleSeconds: number;
  readonly cpuPercent: number;
}

/** Whether this process runs under WSL, where Windows can be asked (`windowsUse`). */
export const onWsl = () => /microsoft/i.test(release());

/**
 * Whether a machine with `use` is idle, where this run itself takes
 * `ownPercent` of its CPU: no input for `IDLE_SECONDS`, and other programs
 * under `OTHERS_BELOW`.
 */
export const isIdle = ({ idleSeconds, cpuPercent }: MachineUse, ownPercent: number) =>
  idleSeconds >= IDLE_SECONDS && cpuPercent - ownPercent < OTHERS_BELOW;

// GetLastInputInfo counts in the user's session, which WSL's interop runs Windows programs in.
const WINDOWS_USE = `
Add-Type 'using System; using System.Runtime.InteropServices;
public static class LastInput {
  [StructLayout(LayoutKind.Sequential)] struct Info { public uint size; public uint time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info info);
  public static uint Ms() { var info = new Info(); info.size = 8; GetLastInputInfo(ref info); return (uint)Environment.TickCount - info.time; }
}'
$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
"$([LastInput]::Ms()) $cpu"`;

/** Asks Windows, from WSL, for its use. */
export function windowsUse(): Promise<MachineUse> {
  return new Promise((resolve, reject) =>
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_USE],
      (error, stdout) => {
        if (error) return reject(error);
        const [ms, cpu] = stdout.trim().split(/\s+/).map(Number);
        if (!Number.isFinite(ms) || !Number.isFinite(cpu))
          return reject(new Error(`Windows answered ${JSON.stringify(stdout)}`));
        resolve({ idleSeconds: ms / 1000, cpuPercent: cpu });
      },
    ),
  );
}

/** This process's CPU time so far (its engine and Maia threads too) and the time, both in µs. */
const cpuTimes = () => {
  const { user, system } = process.cpuUsage();
  return { busy: user + system, total: performance.now() * 1000 * availableParallelism() };
};

/**
 * Closes `gate` while the machine is in use (`isIdle`), checking every
 * `every` ms, and opens it when idle again; returns what stops checking.
 * A check that fails leaves the gate as it is.
 */
export function closeWhileBusy(
  gate: CpuGate,
  { ask = windowsUse, every = 60_000 }: { ask?: () => Promise<MachineUse>; every?: number } = {},
): () => void {
  let last = cpuTimes();
  let idle: boolean | undefined;
  const check = async () => {
    const now = cpuTimes();
    const ownPercent = (100 * (now.busy - last.busy)) / Math.max(1, now.total - last.total);
    last = now;
    let machine: MachineUse;
    try {
      machine = await ask();
    } catch (error) {
      console.error('Could not ask Windows whether it is idle:', error);
      return;
    }
    const nowIdle = isIdle(machine, ownPercent);
    if (nowIdle === idle) return;
    idle = nowIdle;
    if (idle) gate.open();
    else gate.close();
    console.log(
      `${new Date().toISOString()} ${idle ? 'idle: searching' : 'in use: searches paused, lichess goes on'} (no input for ${Math.round(machine.idleSeconds)} s, CPU ${machine.cpuPercent}%, this run ${Math.round(ownPercent)}%)`,
    );
  };
  // Closed until the first check says idle, so a run started at the keyboard waits.
  gate.close();
  void check();
  const timer = setInterval(() => void check(), every);
  timer.unref();
  return () => clearInterval(timer);
}
