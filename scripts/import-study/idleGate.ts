/**
 * Keeps CPU work off a Windows machine while someone uses it: run under WSL,
 * `closeWhileBusy` hears from Windows every minute how long since the last key
 * press or mouse move and how busy its CPU is, and closes a `CpuGate`
 * (./cpuGate.ts) unless the machine has sat idle long enough with little CPU
 * use beside this run's. Searches already running finish; lichess asks go on.
 */
import { spawn } from 'node:child_process';
import { availableParallelism, release } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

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

/** How often Windows says how it is used, in seconds. */
const EVERY_SECONDS = 60;

// One PowerShell for the whole run, so its C# compiles once. GetLastInputInfo counts input in
// the user's session, which WSL's interop runs Windows programs in.
const WINDOWS_USES = `
Add-Type 'using System; using System.Runtime.InteropServices;
public static class LastInput {
  [StructLayout(LayoutKind.Sequential)] struct Info { public uint size; public uint time; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info info);
  public static uint Ms() { var info = new Info(); info.size = 8; GetLastInputInfo(ref info); return (uint)Environment.TickCount - info.time; }
}'
while ($true) {
  $cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
  [Console]::Out.WriteLine("$([LastInput]::Ms()) $cpu")
  [Console]::Out.Flush()
  Start-Sleep -Seconds ${EVERY_SECONDS}
}`;

/** Windows's use, from WSL, every `EVERY_SECONDS` until `signal` aborts. */
export async function* windowsUses(signal: AbortSignal): AsyncGenerator<MachineUse> {
  const powershell = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_USES],
    {
      signal,
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  powershell.on('error', () => {}); // An abort kills it; readline ends with its output.
  for await (const line of createInterface({ input: powershell.stdout })) {
    const [ms, cpu] = line.trim().split(/\s+/).map(Number);
    if (!Number.isFinite(ms) || !Number.isFinite(cpu))
      throw new Error(`Windows answered ${JSON.stringify(line)}`);
    yield { idleSeconds: ms / 1000, cpuPercent: cpu };
  }
}

/** This process's CPU time so far (its engine and Maia threads too) and the time, both in µs. */
const cpuTimes = () => {
  const { user, system } = process.cpuUsage();
  return { busy: user + system, total: performance.now() * 1000 * availableParallelism() };
};

/**
 * Closes `gate` while the machine is in use (`isIdle`) and opens it when
 * idle again, as each of `uses` says; returns what stops watching. The gate
 * starts closed, so a run started at the keyboard waits. Where `uses` fails
 * or ends, the gate stays as it is and the watch starts again a minute on.
 */
export function closeWhileBusy(
  gate: CpuGate,
  uses: (signal: AbortSignal) => AsyncIterable<MachineUse> = windowsUses,
): () => void {
  const stopped = new AbortController();
  let last = cpuTimes();
  let idle: boolean | undefined;
  const follow = (machine: MachineUse) => {
    const now = cpuTimes();
    const ownPercent = (100 * (now.busy - last.busy)) / Math.max(1, now.total - last.total);
    last = now;
    const nowIdle = isIdle(machine, ownPercent);
    if (nowIdle === idle) return;
    idle = nowIdle;
    if (idle) gate.open();
    else gate.close();
    console.log(
      `${new Date().toISOString()} ${idle ? 'idle: searching' : 'in use: searches paused, lichess goes on'} (no input for ${Math.round(machine.idleSeconds)} s, CPU ${machine.cpuPercent}%, this run ${Math.round(ownPercent)}%)`,
    );
  };
  gate.close();
  void (async () => {
    while (!stopped.signal.aborted) {
      try {
        for await (const machine of uses(stopped.signal)) follow(machine);
      } catch (error) {
        if (!stopped.signal.aborted)
          console.error('Could not ask Windows whether it is idle:', error);
      }
      await sleep(EVERY_SECONDS * 1000, undefined, { signal: stopped.signal, ref: false }).catch(
        () => {},
      );
    }
  })();
  return () => stopped.abort();
}
