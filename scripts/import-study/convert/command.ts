import { spawn } from 'node:child_process';

/** A model's answer, and what it cost at list price in dollars (0 on a plan that has no price per request). */
export interface ModelOutput {
  readonly output: unknown;
  readonly cost: number;
}

/** How long a command may take. */
const TIMEOUT_MINUTES = 20;

/** Runs `command` with `input` on its stdin, and resolves to what it printed once it exits, whatever its code; rejects when it can't start or takes over `TIMEOUT_MINUTES`. */
export function runCommand(
  command: string,
  args: readonly string[],
  input: string,
  env: Readonly<Record<string, string>> = {},
): Promise<{ readonly code: number | null; readonly out: string; readonly err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    });
    const timer = setTimeout(() => {
      child.kill();
      // A process it started can hold these open, so `close` may never come.
      child.stdout.destroy();
      child.stderr.destroy();
      reject(new Error(`${command} took over ${TIMEOUT_MINUTES} minutes`));
    }, TIMEOUT_MINUTES * 60_000);
    let out = '';
    let err = '';
    child.stdout.on('data', (data: Buffer) => (out += data));
    child.stderr.on('data', (data: Buffer) => (err += data));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
    // A command that exits before reading its input is reported by its code, not by this pipe.
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
