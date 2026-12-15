/**
 * Keeps CPU work off a Windows machine while someone uses it: run under WSL,
 * `closeWhileBusy` hears from Windows every minute how long since the last key
 * press or mouse move and how busy its CPU is, and closes a `CpuGate`
 * (./cpuGate.ts) unless the machine has sat idle long enough with little CPU
 * use beside this run's. Searches already running finish; lichess asks go on.
 */
import { spawn } from 'node:child_process';
import { release } from 'node:os';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';

import type { CpuGate } from './cpuGate';

/** How long without input, in seconds, before the machine counts as idle. */
export const IDLE_SECONDS = 600;
/** The CPU use, in percent of every core, that other programs may have on an idle machine. */
export const OTHERS_BELOW = 25;

/** What Windows says about its use: seconds since the last input, CPU use in percent, and its logical processors. */
export interface MachineUse {
  readonly idleSeconds: number;
  readonly cpuPercent: number;
  readonly processors: number;
}

/** Whether this process runs under WSL, where Windows can be asked (`windowsUses`). */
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
  [Console]::Out.WriteLine("$([LastInput]::Ms()) $cpu $([Environment]::ProcessorCount)")
  [Console]::Out.Flush()
  Start-Sleep -Seconds ${EVERY_SECONDS}
}`;

/**
 * Windows's use, from WSL, every `EVERY_SECONDS` until `signal` aborts;
 * throws if PowerShell can't start or stops.
 */
export async function* windowsUses(signal: AbortSignal): AsyncGenerator<MachineUse> {
  const powershell = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_USES],
    { signal, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let failed: Error | undefined;
  powershell.on('error', (error) => (failed = error));
  try {
    for await (const line of createInterface({ input: powershell.stdout })) {
      const [ms, cpuPercent, processors] = line.trim().split(/\s+/).map(Number);
      if (![ms, cpuPercent, processors].every(Number.isFinite))
        throw new Error(`Windows answered ${JSON.stringify(line)}`);
      yield { idleSeconds: ms / 1000, cpuPercent, processors };
    }
    if (!signal.aborted) throw failed ?? new Error('PowerShell stopped');
  } finally {
    // However the reading ends, so a retry never leaves one running.
    powershell.kill();
  }
}

/** This process's CPU time so far (its engine and Maia threads too) and the time, both in µs. */
const cpuTimes = () => {
  const { user, system } = process.cpuUsage();
  return { busy: user + system, wall: performance.now() * 1000 };
};

/**
 * Closes `gate` while the machine is in use (`isIdle`) and opens it when
 * idle again, as each of `uses` says; returns what stops watching. The gate
 * starts closed, so a run started at the keyboard waits, and closes when
 * Windows has said nothing for three of its intervals. Where `uses` fails or
 * ends, it says so and starts again a minute on.
 */
export function closeWhileBusy(
  gate: CpuGate,
  uses: (signal: AbortSignal) => AsyncIterable<MachineUse> = windowsUses,
): () => void {
  const stopped = new AbortController();
  let last = cpuTimes();
  let idle = false;
  const report = (text: string) => console.log(`${new Date().toISOString()} ${text}`);
  const setIdle = (nowIdle: boolean, why: string) => {
    if (nowIdle === idle) return;
    idle = nowIdle;
    if (idle) gate.open();
    else gate.close();
    report(`${idle ? 'idle: searching' : 'searches paused, lichess goes on'}: ${why}`);
  };
  let silence: NodeJS.Timeout | undefined;
  const follow = (machine: MachineUse) => {
    const now = cpuTimes();
    // In percent of Windows's processors, as Windows counts its own use.
    const ownPercent =
      (100 * (now.busy - last.busy)) / Math.max(1, (now.wall - last.wall) * machine.processors);
    last = now;
    setIdle(
      isIdle(machine, ownPercent),
      `no input for ${Math.round(machine.idleSeconds)} s, CPU ${machine.cpuPercent}%, this run ${Math.round(ownPercent)}%`,
    );
    clearTimeout(silence);
    silence = setTimeout(
      () => setIdle(false, 'Windows has stopped saying'),
      3 * EVERY_SECONDS * 1000,
    );
    silence.unref();
  };
  gate.close();
  void (async () => {
    while (!stopped.signal.aborted) {
      try {
        for await (const machine of uses(stopped.signal)) follow(machine);
      } catch (error) {
        if (!stopped.signal.aborted)
          report(`could not ask Windows whether it is idle, so searches wait: ${String(error)}`);
      }
      // Held, so a run whose searches all wait on the gate keeps going.
      await sleep(EVERY_SECONDS * 1000, undefined, { signal: stopped.signal }).catch(() => {});
    }
  })();
  return () => {
    clearTimeout(silence);
    stopped.abort();
  };
}
