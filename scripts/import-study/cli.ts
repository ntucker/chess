/**
 * What the importer's scripts share at the command line: reading it
 * (`readCommand`), running on it (`runScript`), and the report scripts'
 * writing and move numbers.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import type { Chess } from 'chessops/chess';

import { lineSans, numberedLine, parseMoves } from '@/game/replay';
import type { Uci } from '@/lesson/lesson';

/** What a flag can take, and the value it then has. */
interface Values {
  readonly nothing: true;
  /** The file to write. */
  readonly path: string;
  /** Moves from the starting position, legal ones; none for empty text. */
  readonly moves: readonly Uci[];
  /** `countIn`. */
  readonly count: number;
  /** A whole number of 0 or more, or `Infinity` for no limit. */
  readonly limit: number;
  /** A part of 1, such as 0.02. */
  readonly share: number;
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
 * `command` doesn't know, since ignoring a mistyped `--no-model` would call
 * the model for an hour, and a flag given twice, since only one would count.
 */
export function readCommand<const Flags extends Record<string, Takes>>(
  { usage, names, known, flags }: Command<Flags>,
  args: readonly string[] = process.argv.slice(2),
) {
  try {
    const { values, positionals, tokens } = parseArgs({
      args: [...args],
      allowPositionals: true,
      tokens: true,
      options: Object.fromEntries(
        Object.entries<Takes>(flags).map(([name, takes]) => [
          name,
          { type: takesValue(name, takes, args) ? 'string' : 'boolean' } as const,
        ]),
      ),
    });
    const given = tokens.flatMap((token) => (token.kind === 'option' ? token.name : []));
    const twice = given.find((name, at) => given.indexOf(name) !== at);
    if (twice !== undefined) throw new Error(`--${twice} is given twice`);
    if (positionals.length > names) throw new Error(`Unexpected ${positionals[names]}`);
    const stranger = positionals.find((name) => known && !known.includes(name));
    if (stranger !== undefined) throw new Error(`Unknown name ${stranger}`);
    return {
      names: positionals,
      flags: Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
          name,
          typeof value === 'string' ? valueOf(`--${name}`, flags[name], value) : value,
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
function valueOf(flag: string, takes: Takes, text: string): string | number | readonly Uci[] {
  if (takes === 'moves') return parseMoves(text);
  if (takes === 'count') return countIn(flag, text);
  if (takes === 'limit') return text === 'Infinity' ? Infinity : wholeIn(flag, text, 0);
  if (takes === 'share') {
    const share = text.trim() ? Number(text) : NaN;
    if (!(share >= 0 && share <= 1)) throw new Error(`${flag} must be from 0 to 1, not "${text}"`);
    return share;
  }
  // Empty where the shell variable naming it isn't set.
  if (takes === 'path' && !text.trim()) throw new Error(`${flag} must name a file`);
  if (typeof takes === 'string') return text;
  const choice = takes.find((each) => String(each) === text);
  if (choice === undefined)
    throw new Error(`${flag} must be one of ${takes.join(', ')}, not "${text}"`);
  return choice;
}

/** The whole number of 1 or more `text` gives the setting `name`; throws when it is none. */
export const countIn = (name: string, text: string) => wholeIn(name, text, 1);

function wholeIn(name: string, text: string, least: number): number {
  const whole = text.trim() ? Number(text) : NaN;
  if (!Number.isSafeInteger(whole) || whole < least)
    throw new Error(`${name} must be a whole number of ${least} or more, not "${text}"`);
  return whole;
}

/** Writes `report` to `out`, or prints it without one. */
export const write = (report: string, out: string | undefined) => {
  if (out) writeFileSync(out, report);
  else console.log(report);
};

/** `moves`, played from `start` after `from`, numbered from where they start: "5...Bc5 6.Bg5". */
export const numberedAfter = (start: Chess, from: readonly Uci[], moves: readonly Uci[]) =>
  numberedLine(lineSans([...from, ...moves], start).slice(from.length), from.length + 1);
