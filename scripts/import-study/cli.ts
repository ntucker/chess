/**
 * What the importer's scripts share at the command line: reading it
 * (`readCommand`), running on it (`runScript`), and the report scripts'
 * writing and move numbers.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import type { Chess } from 'chessops/chess';

import { lineSans, numberedLine } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/** What a flag can take, and the value it then has. */
interface Values {
  readonly nothing: true;
  readonly text: string;
  /** 0 or more; `Infinity` too, for no limit. */
  readonly number: number;
  /** `countIn`. */
  readonly count: number;
  /** Nothing, or text after an equals sign: `--refresh`, `--refresh=<time>`. */
  readonly 'maybe text': string | true;
}

/** One of `Values`, or a choice from a list. */
type Takes = keyof Values | readonly (string | number)[];

type Value<T extends Takes> = T extends keyof Values
  ? Values[T]
  : Extract<T, readonly unknown[]>[number];

interface Command<Flags extends Record<string, Takes>> {
  /** Shown when the command line is refused. */
  readonly usage: string;
  /** The most words it takes besides flags, such as a lesson's id. */
  readonly names: number;
  /** The names it knows, where that is a fixed list. */
  readonly known?: readonly string[];
  /** Every flag it knows, without the dashes. */
  readonly flags: Flags;
}

/**
 * The names and flags in `args` (default: the script's command line), a flag
 * that isn't there left undefined. It refuses (`UsageError`) anything
 * `command` doesn't know: ignored, a mistyped `--no-model` would call the
 * model for an hour.
 */
export function readCommand<const Flags extends Record<string, Takes>>(
  { usage, names, known, flags }: Command<Flags>,
  args: readonly string[] = process.argv.slice(2),
) {
  try {
    const { values, positionals } = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: Object.fromEntries(
        Object.entries<Takes>(flags).map(([name, takes]) => [
          name,
          { type: takesValue(name, takes, args) ? 'string' : 'boolean' } as const,
        ]),
      ),
    });
    if (positionals.length > names) throw new Error(`Unexpected ${positionals[names]}`);
    const stranger = positionals.find((name) => known && !known.includes(name));
    if (stranger !== undefined) throw new Error(`Unknown name ${stranger}`);
    return {
      names: positionals,
      flags: Object.fromEntries(
        Object.entries(values).map(([name, given]) => [
          name,
          typeof given === 'string' ? valueOf(`--${name}`, flags[name], given) : given,
        ]),
      ) as { readonly [Name in keyof Flags]?: Value<Flags[Name]> },
    };
  } catch (error) {
    throw new UsageError(`${(error as Error).message}\n${usage}`);
  }
}

/** A command line a script refuses; its message says how to call it. */
export class UsageError extends Error {}

/** Runs a script's `main`. A failure is printed, a refused command line without its stack, and exits with 1. */
export function runScript(main: () => Promise<void>) {
  main().catch((error: unknown) => {
    console.error(error instanceof UsageError ? error.message : error);
    process.exit(1);
  });
}

/** Whether flag `name` is given with a value in `args`: `parseArgs` has no flag that may go without one. */
const takesValue = (name: string, takes: Takes, args: readonly string[]) =>
  takes === 'maybe text' ? args.some((arg) => arg.startsWith(`--${name}=`)) : takes !== 'nothing';

/** What `text`, given to `flag`, says as the value it takes; throws when it is no such value. */
function valueOf(flag: string, takes: Takes, text: string): string | number {
  if (takes === 'count') return countIn(flag, text);
  if (takes === 'number') {
    const number = text.trim() ? Number(text) : NaN;
    if (!(number >= 0)) throw new Error(`${flag} must be a number of 0 or more, not "${text}"`);
    return number;
  }
  if (typeof takes === 'string') return text;
  const choice = takes.find((each) => String(each) === text);
  if (choice === undefined)
    throw new Error(`${flag} must be one of ${takes.join(', ')}, not "${text}"`);
  return choice;
}

/** The whole number of 1 or more `text` gives the setting `name`; throws when it is none. */
export function countIn(name: string, text: string): number {
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`${name} must be a whole number of 1 or more, not "${text}"`);
  return count;
}

/** Writes `report` to `out`, or prints it without one. */
export const write = (report: string, out: string | undefined) => {
  if (out) writeFileSync(out, report);
  else console.log(report);
};

/** `moves`, played from `start` after `from`, numbered from where they start: "5...Bc5 6.Bg5". */
export const numberedAfter = (start: Chess, from: readonly Uci[], moves: readonly Uci[]) =>
  numberedLine(lineSans([...from, ...moves], start).slice(from.length), from.length + 1);
