/**
 * The searches one run of the set-up finder makes, and their budget: the
 * positions it may sketch, where the run is cut, and the answers it asks for.
 */
import { type Analysis, sketchOnly } from '@/evaluation/evaluation';
import type { PositionKey } from '@/lesson/lesson';

import { type Context, type Node, type Request, requestLog } from './walk';

/** What every step of the set-up finder reads: the walk's `Context`, and the run's sketches. */
export interface SetupContext extends Context {
  /**
   * `node`'s analysis, once it is at least a sketch (`sketchOnly`, which
   * admits a final analysis too): the host's deepest (`Answers.analysis`).
   * Once a 'full' request is answered (a set-up, a mistake confirmed at any
   * depth), its search replaces the sketch, and the walk's moves and ends
   * read it. By default the punishing side's positions rank its candidates
   * (`ourMoves`), the erring side's as the host does; a sketch ranking more
   * than the host's search is a search of its own, which no full search
   * replaces. None for a position past the budget (`Limits.sketches`).
   */
  readonly sketch: (node: Node, ranks?: number) => Analysis | undefined;
}

/**
 * One run's searches. Its budget counts the positions sketched, in the order
 * the steps first read them. The run is cut at the first one past it: from
 * there it asks for nothing, so a cut run ends as soon as what it asked for
 * arrives. The positions past an added sacrifice (`Node.pastSacrifice`) have a
 * budget of their own, as large, so trying sacrifices takes more searches but
 * never costs the run a position it sketched without them; past that budget
 * they alone are left out, and the rest goes on.
 */
export class SetupSearches {
  readonly context: SetupContext;
  private readonly requests: readonly Request[];
  private readonly sketched = new Set<PositionKey>();
  private readonly sketchedPastSacrifices = new Set<PositionKey>();
  private budget: number;
  private stopped = false;
  private leftOut = false;

  constructor({ side, answers, limits }: Omit<Context, 'ask'>) {
    const { requests, ask } = requestLog();
    this.requests = requests;
    this.budget = limits.sketches;
    const context: Context = {
      side,
      answers,
      limits,
      ask: (...request) => {
        if (!this.stopped) ask(...request);
      },
    };
    this.context = {
      ...context,
      sketch: (node, ranks = node.pos.turn === side ? limits.ourMoves : undefined) => {
        if (!this.affords(node)) return undefined;
        const analysis = sketchOnly(answers.analysis(node, ranks));
        if (!analysis) context.ask('sketch', node, ranks);
        return analysis;
      },
    };
  }

  /**
   * What the run asked for, once its last step has read what it needs: every
   * answer it lacks, each once, in the order it asked, and whether a budget
   * held any position back.
   */
  asked(): { readonly requests: readonly Request[]; readonly cut: boolean } {
    return { requests: this.requests, cut: this.stopped || this.leftOut };
  }

  /** Whether the run has stopped at its budget, with positions left to search: any step can cut it. */
  get cut() {
    return this.stopped;
  }

  /**
   * Grows the budgets to the board's `candidates`, added sacrifices aside:
   * each first move past `ourMoves` adds a first move's share.
   */
  growFor(candidates: number) {
    const { sketches, ourMoves } = this.context.limits;
    this.budget = sketches * Math.max(1, candidates / Math.max(1, ourMoves));
  }

  /** Counts the position in its budget, unless it is counted already; the first the main one has no room for cuts the run. */
  private affords({ key, pastSacrifice }: Node) {
    if (this.sketched.has(key) || this.sketchedPastSacrifices.has(key)) return true;
    if (this.stopped) return false;
    const counted = pastSacrifice ? this.sketchedPastSacrifices : this.sketched;
    if (counted.size >= this.budget) {
      if (pastSacrifice) this.leftOut = true;
      else this.stopped = true;
      return false;
    }
    counted.add(key);
    return true;
  }
}
