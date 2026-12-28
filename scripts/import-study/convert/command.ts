import { spawn } from 'node:child_process';

/** A model's answer, and what it cost at list price in dollars (0 on a plan that has no price per request). */
export interface ModelOutput {
  readonly output: unknown;
  readonly cost: number;
}

/** The command isn't on this machine. */
export class MissingCommand extends Error {}

/** Runs `command` with `input` on its stdin, and resolves to what it printed once it exits, whatever its code. */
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
    const timer = setTimeout(() => child.kill(), 20 * 60_000);
    let out = '';
    let err = '';
    child.stdout.on('data', (data: Buffer) => (out += data));
    child.stderr.on('data', (data: Buffer) => (err += data));
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new MissingCommand(`no ${command} here`) : error);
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
