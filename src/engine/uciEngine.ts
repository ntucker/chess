import {
  type Analysis,
  type AnalysisLine,
  finalAnalysis,
  type FinalAnalysis,
  type Watcher,
} from '@/evaluation/evaluation';
import { legalMoveCount } from '@/game/replay';

import {
  addLine,
  evaluationFromScore,
  goCommand,
  isDeeperWholeDepth,
  multiPvCommand,
  parseInfo,
  positionCommand,
  type SearchLine,
} from './uci';

/** How much each search does: how many moves it ranks (MultiPV), and how many positions it visits. */
export interface SearchBudget {
  readonly ranks: number;
  readonly nodes: number;
}

/**
 * How long the engine may go without printing a line it forwards before
 * it's asked whether it's alive (`isready`): its handshake (once its host
 * has handed it its files), or the next depth of a search (each takes about
 * 1.5 times the one before, so up to about 2 s on a recent phone near the
 * app's budget, and longer on a slow one).
 */
const ANSWER_MS = 10_000;

/**
 * How long it then has to answer `readyok`, which Stockfish does at once,
 * even mid-search. One that doesn't is stuck, as when Android drops the web
 * view, and is restarted. An engine that can't answer mid-search isn't asked
 * while searching (`EngineTraits`).
 */
const READY_MS = 3_000;

/**
 * How many times in a row it may answer `isready` with nothing else: a
 * minute of a depth that takes that long on a slow phone, after which it
 * most likely lost a command (`uci` or `go`) and is restarted.
 */
const QUIET_ANSWERS = 6;

/**
 * How long an engine that can't answer mid-search (`answersMidSearch`) may
 * search without printing a line it forwards before it's failed: the minute
 * a slow phone's depth may take, which `QUIET_ANSWERS` allows the others.
 */
const SILENT_SEARCH_MS = QUIET_ANSWERS * ANSWER_MS;

/** How many engines a search is tried on before it's given up on. */
const TRIES = 2;

/** Sends one UCI command to the engine. */
type Send = (command: string) => void;

/** What an engine tells the host that started it (`useRestarts`). */
export interface Supervisor {
  /** The engine has finished its handshake. */
  ready(): void;
  /** The engine crashed or stopped answering: the host starts another. */
  failed(): void;
}

/** An engine the app is connected to. */
export interface Connection {
  /** Hands the connection a line the engine printed. */
  receive(line: string): void;
  /**
   * Disconnects. What's waiting for an answer stays queued for the next
   * engine attached.
   */
  detach(): void;
  /**
   * Disconnects an engine that crashed, and tells the host to start another
   * (`Supervisor.failed`). The search it was running waits for the next
   * engine, unless it has now been tried on `TRIES` engines.
   */
  fail(message: string): void;
}

/** How a position is watched (`UciEngine.watch`). */
export interface WatchOptions {
  /** Waits behind every other position watched rather than going first. */
  readonly behind?: boolean;
  /**
   * How many positions its search visits, instead of the connected engine's
   * budget: a separate search of the same position, as with Patricia's
   * opponent steps, which each search a different number.
   */
  readonly nodes?: number;
  /**
   * The depth its search ends at, where that comes before its `nodes`: a
   * separate search of the same position too, for a look that needs no more.
   * The app's engines tell no depth before `FIRST_FORWARDED_DEPTH`
   * (`src/engine/uci.ts`), so one that ends sooner fails.
   */
  readonly depth?: number;
  /**
   * How many moves its search ranks, instead of the connected engine's
   * budget: a separate search of the same position too, as with the set-up
   * finder's, which ranks more of the side it plays for (`Limits.boardMoves`).
   */
  readonly ranks?: number;
  /**
   * The only moves its search looks at (UCI's `searchmoves`), ranking every
   * one of them unless `ranks` says how many: a separate search of the same
   * position too. Each must be legal there, since the engine skips one that
   * isn't and the search then never prints a whole depth. Where there are
   * none, the watcher is told so without a search, a final analysis with no
   * line: the engine would look at every move.
   */
  readonly only?: readonly string[];
}

/** A position someone is watching, at one search size. */
interface Wanted {
  /** Its place in `wanted`: its moves, and its `nodes`, `depth`, `ranks` and `only` if it has its own. */
  readonly key: string;
  readonly line: readonly string[];
  /** How many positions its search visits, if not the engine's budget (`WatchOptions.nodes`). */
  readonly nodes?: number;
  /** The depth its search ends at, if it has one (`WatchOptions.depth`). */
  readonly depth?: number;
  /** How many moves its search ranks, if not the engine's budget (`WatchOptions.ranks`). */
  readonly ranks?: number;
  /** The only moves its search looks at, if not all (`WatchOptions.only`). */
  readonly only?: readonly string[];
  readonly watchers: Set<Watcher>;
  /** Those of `watchers` that wait behind every other position (`WatchOptions.behind`). */
  readonly behind: Set<Watcher>;
  /** The deepest whole depth any search of it has finished. */
  deepest?: Analysis;
  /** How many engines failed while searching it. */
  failures: number;
}

/** The search the engine is running. */
interface Search {
  readonly wanted: Wanted;
  /** How many lines each of its depths prints: its own ranks or the budget's, or fewer when it has fewer moves to look at. */
  readonly ranks: number;
  /** How many positions it visits. */
  readonly nodes: number;
  /** The set of lines being printed (`addLine`). */
  printing: readonly SearchLine[];
  /**
   * It was told to stop, because a newer position is wanted or nobody wants
   * this one any more. What it prints until `bestmove` is ignored.
   */
  stopping: boolean;
}

/** An attached engine, and whether it has finished its handshake. */
interface Session {
  readonly send: Send;
  readonly supervisor: Supervisor;
  readonly budget: SearchBudget;
  ready: boolean;
  /** How many moves its searches rank now: the last MultiPV it was sent. */
  multiPv?: number;
  /** How many `readyok`s in a row it has printed while it owes an answer. */
  quietAnswers: number;
}

const analysisLine =
  (line: readonly string[]) =>
  ({ move, score }: SearchLine): AnalysisLine => ({
    ...(move && { uci: move }),
    evaluation: evaluationFromScore(score, line.length),
  });

/**
 * Tells `watcher` that a search of no moves found none, once the caller has
 * the function this returns, which stops it.
 */
function tellNone(watcher: Watcher): () => void {
  let watching = true;
  queueMicrotask(() => {
    if (watching) watcher.update({ lines: [], depth: 0, final: true });
  });
  return () => {
    watching = false;
  };
}

/**
 * One UCI engine as the app sees it: the host that runs it attaches it, and
 * screens watch positions on it. The app has three, each with its own host,
 * queue and search: `liteStockfish` and `fullStockfish` (src/stockfish) and
 * `patricia` (src/patricia).
 */
export interface UciEngine {
  /**
   * Connects the engine that `send` talks to. The host that runs the engine
   * (`HiddenHost`, `useWorkerHost`) calls this once the engine has started, hands every line
   * it prints to the returned connection, detaches it when the engine is
   * stopped, and fails it when the engine crashes. An engine that doesn't
   * answer in time fails too. Positions watched while no engine is connected
   * wait for one. Every search on it does `budget`: the one this engine was
   * made with (`createUciEngine`), unless a tool that searches many
   * positions, like the lesson importer's engine check, needs less, or a
   * watch sets its own (`WatchOptions`).
   */
  attach(send: Send, supervisor: Supervisor, budget?: SearchBudget): Connection;
  /**
   * Has the engine analyse the position after `line` (UCI moves from the
   * starting position) and tell `watcher` each deeper depth it finishes, then
   * the final one, once it has visited the connected engine's budget of
   * positions (`attach`). The engine works on one position at a time: the
   * newest one asked for. When a newer one is asked for, or nobody watches
   * the running one any more, the running search stops (or, on an engine
   * that can't answer mid-search, finishes first: `EngineTraits`); a position
   * still watched starts again later from the beginning. Each search starts fresh
   * (`ucinewgame`) and is limited only by nodes, so it finishes the same
   * depths with the same lines every time: one that started again repeats
   * what it found before, and `watcher` hears only about depths deeper than
   * any it was told. Returns a function that stops watching.
   *
   * `behind` asks without becoming the newest: the position waits behind
   * every other one watched, so a search the board waits on is never
   * stopped for it (the opportunity finder's searches). A position already
   * watched keeps its place until only such watchers are left.
   */
  watch(line: readonly string[], watcher: Watcher, options?: WatchOptions): () => void;
  /** The final analysis of the position after `line` (`watch`). */
  analysis(line: readonly string[], options?: WatchOptions): Promise<FinalAnalysis>;
  /**
   * The host can't start an engine, and trying again won't help, as when the
   * site serves another build's files: fails every position watched, and each
   * one watched from now until an engine attaches, with `error`.
   */
  unavailable(error: Error): void;
}

/** How an engine behaves beyond UCI's rules (`createUciEngine`). */
export interface EngineTraits {
  /**
   * False for one that reads no command until its search ends, such as a
   * single-threaded Patricia: a newer position waits for the running search
   * instead of stopping it (a stop would be read too late, and the work
   * thrown away), and a quiet search is given `SILENT_SEARCH_MS` instead of
   * an `isready` it can't answer.
   */
  readonly answersMidSearch: boolean;
}

/**
 * An engine whose searches each do `defaultBudget` unless `attach` says
 * otherwise. `name` is how its errors call it.
 */
export function createUciEngine(
  name: string,
  defaultBudget: SearchBudget,
  { answersMidSearch }: EngineTraits = { answersMidSearch: true },
): UciEngine {
  let connected: Session | undefined;
  let running: Search | undefined;
  /** Fails the connected engine if it goes quiet for too long. */
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  /** The positions being watched, by their moves, the one asked for last at the end: it runs first. */
  const wanted = new Map<string, Wanted>();
  /** A decision on what to search is queued (`decideSoon`). */
  let deciding = false;
  /** Why no engine can start (`unavailable`), until one attaches. */
  let unavailableError: Error | undefined;

  function attach(send: Send, supervisor: Supervisor, budget = defaultBudget): Connection {
    disconnect();
    unavailableError = undefined;
    const session: Session = { send, supervisor, budget, ready: false, quietAnswers: 0 };
    connected = session;
    send('uci');
    awaitAnswer(session);
    return {
      receive(line) {
        if (connected === session) handleLine(session, line);
      },
      detach() {
        if (connected === session) disconnect();
      },
      fail(message) {
        fail(session, message);
      },
    };
  }

  function watch(line: readonly string[], watcher: Watcher, options?: WatchOptions): () => void {
    const { nodes, depth, only } = options ?? {};
    if (only && !only.length) return tellNone(watcher);
    // Unless told how many, it ranks every one of the moves alone, so each has a line to be judged by.
    const ranks = options?.ranks ?? only?.length;
    const key = [
      line.join(' '),
      ...(nodes === undefined ? [] : [`@${nodes}`]),
      ...(depth === undefined ? [] : [`d${depth}`]),
      ...(ranks === undefined ? [] : [`x${ranks}`]),
      ...(only === undefined ? [] : ['only', ...only]),
    ].join(' ');
    const known = wanted.get(key);
    const position = known ?? {
      key,
      line,
      nodes,
      depth,
      ranks,
      only,
      watchers: new Set(),
      behind: new Set(),
      failures: 0,
    };
    if (!options?.behind) {
      // To the end, as the newest.
      wanted.delete(key);
      wanted.set(key, position);
    } else {
      position.behind.add(watcher);
      if (!known) putBehind(key, position);
    }
    position.watchers.add(watcher);
    decideSoon();
    return () => {
      // Dropped at the next decision unless watched again by then, as when a
      // screen's render swaps one request for another of the same position.
      if (!position.watchers.delete(watcher)) return;
      position.behind.delete(watcher);
      // Watched only from behind now: it gives up the place another watcher won it.
      const behindOnly =
        position.watchers.size > 0 && position.watchers.size === position.behind.size;
      if (behindOnly && wanted.get(key) === position) putBehind(key, position);
      decideSoon();
    };
  }

  /** Puts `position` first in `wanted`: the oldest, searched behind every other one. */
  function putBehind(key: string, position: Wanted) {
    const rest = [...wanted].filter(([other]) => other !== key);
    wanted.clear();
    wanted.set(key, position);
    for (const [other, waiting] of rest) wanted.set(other, waiting);
  }

  /**
   * Decides what to search once the current task is done, so that the
   * requests of one render (a new position, and the one before it for a move's
   * label) lead to one decision.
   */
  function decideSoon() {
    if (deciding) return;
    deciding = true;
    queueMicrotask(() => {
      deciding = false;
      decide();
    });
  }

  /**
   * Drops the positions nobody watches any more (or fails them all while no
   * engine can start), then starts the newest position's search, or stops the
   * running one if it isn't that and the engine answers mid-search (its
   * `bestmove` then starts the next).
   */
  function decide() {
    // `unavailable` disconnected the engine, so there's no search to stop or start.
    if (unavailableError) {
      for (const position of wanted.values()) giveUp(position, unavailableError);
      return;
    }
    for (const position of wanted.values()) if (!position.watchers.size) remove(position);
    const next = [...wanted.values()].at(-1);
    if (running) {
      if (answersMidSearch && !running.stopping && running.wanted !== next) {
        running.stopping = true;
        connected?.send('stop');
      }
      return;
    }
    if (!next || !connected?.ready) return;
    const ranks = next.ranks ?? connected.budget.ranks;
    running = {
      wanted: next,
      // A finished game still gets one line: its score, with no move.
      ranks: Math.max(1, Math.min(ranks, next.only?.length ?? legalMoveCount(next.line))),
      nodes: next.nodes ?? connected.budget.nodes,
      printing: [],
      stopping: false,
    };
    if (connected.multiPv !== ranks) {
      connected.send(multiPvCommand(ranks));
      connected.multiPv = ranks;
    }
    // A fresh start for every search, so a position always gets the same
    // lines whatever came before it.
    connected.send('ucinewgame');
    connected.send(positionCommand(next.line));
    connected.send(goCommand(running.nodes, next.only, next.depth));
    awaitAnswer(connected);
  }

  function handleLine(session: Session, line: string) {
    const owesAnswer = !session.ready || running;
    if (line === 'readyok') {
      // Alive, but not getting on with what it owes: keep the count going.
      if (!owesAnswer) return;
      if (++session.quietAnswers < QUIET_ANSWERS) armWatchdog(session);
      else fail(session, 'it answers isready but nothing else');
      return;
    }
    // Any other line shows the engine is getting on while it owes an answer.
    if (owesAnswer) awaitAnswer(session);
    if (line === 'uciok') {
      clearTimeout(watchdog);
      session.ready = true;
      session.supervisor.ready();
      // The budget's ranks; a watch with its own changes it for its search (`decide`).
      session.send(multiPvCommand(session.budget.ranks));
      session.multiPv = session.budget.ranks;
      decide();
      return;
    }
    if (!running) return;
    const info = parseInfo(line);
    if (info) {
      if (!running.stopping) finishDepth(running, info);
    } else if (line.startsWith('bestmove')) finishSearch();
  }

  /** Takes in a line `search` printed, and tells its watchers when it finishes a deeper depth. */
  function finishDepth(search: Search, info: SearchLine) {
    search.printing = addLine(search.printing, info, info.rank);
    const { printing, wanted: position } = search;
    if (!isDeeperWholeDepth(printing, search.ranks, search.nodes, position.deepest?.depth)) return;
    position.deepest = {
      lines: printing.map(analysisLine(position.line)),
      depth: printing[0].depth,
      final: false,
    };
    for (const watcher of position.watchers) watcher.update(position.deepest);
  }

  /**
   * The running search ended. One that wasn't stopped reached its budget: its
   * deepest whole depth is final.
   */
  function finishSearch() {
    const search = running!;
    running = undefined;
    clearTimeout(watchdog);
    const { wanted: position } = search;
    if (!search.stopping) {
      remove(position);
      if (position.deepest) {
        const final = { ...position.deepest, final: true };
        for (const watcher of position.watchers) watcher.update(final);
      } else giveUp(position, new Error(`${name} finished without a score`));
    }
    decide();
  }

  /** Stops watching `position`: it's final, or failed. */
  function remove(position: Wanted) {
    if (wanted.get(position.key) === position) wanted.delete(position.key);
  }

  /** Stops watching `position`, and tells its watchers it failed with `error`. */
  function giveUp(position: Wanted, error: Error) {
    remove(position);
    for (const watcher of position.watchers) watcher.fail(error);
  }

  /** Watches `session` afresh (`armWatchdog`), from a line that shows it's getting on. */
  function awaitAnswer(session: Session) {
    session.quietAnswers = 0;
    armWatchdog(session);
  }

  /**
   * Asks `session` whether it's alive unless it prints within `ANSWER_MS`, and
   * fails it unless it then answers within `READY_MS`; or fails a search of an
   * engine that can't answer after `SILENT_SEARCH_MS` of silence.
   */
  function armWatchdog(session: Session) {
    clearTimeout(watchdog);
    if (running && !answersMidSearch) {
      watchdog = setTimeout(() => fail(session, 'it stopped answering'), SILENT_SEARCH_MS);
      return;
    }
    watchdog = setTimeout(() => {
      session.send('isready');
      watchdog = setTimeout(() => fail(session, 'it stopped answering'), READY_MS);
    }, ANSWER_MS);
  }

  /**
   * Disconnects the connected engine, if any. The search it was running will
   * never finish there: the next engine starts it again, if it's still wanted.
   */
  function disconnect() {
    clearTimeout(watchdog);
    connected = undefined;
    running = undefined;
  }

  /**
   * `session`'s engine crashed or got stuck: if it's still connected,
   * disconnects it, counting it against its search, and has its host start
   * another.
   */
  function fail(session: Session, message: string) {
    if (connected !== session) return;
    console.error(`${name} stopped: ${message}`);
    const position = running && !running.stopping ? running.wanted : undefined;
    if (position && ++position.failures >= TRIES) {
      // Most likely this position crashes the engine: give up on it rather
      // than restart engines forever, and let the positions behind it run.
      giveUp(position, new Error(`${name} stopped ${TRIES} times on this position: ${message}`));
    }
    disconnect();
    session.supervisor.failed();
  }

  function unavailable(error: Error) {
    disconnect();
    unavailableError = error;
    decide();
  }

  return {
    attach,
    watch,
    analysis: (line, options) => finalAnalysis((watcher) => watch(line, watcher, options)),
    unavailable,
  };
}
