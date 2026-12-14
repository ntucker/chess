/**
 * The CPU work of one process (Stockfish's searches and Maia's estimates)
 * under one limit: `cpuTurns` hands out an engine or a thread only with a
 * free slot of the process's `CpuGate`. A run with no gate (`limitCpu` never
 * called) is unlimited, so the import keeps every engine busy; the stats
 * step (`yarn stats`) shares a gate across the lessons it builds side by
 * side, and closes it while the machine is in use (./idleGate.ts).
 */
import { takeTurns } from './takeTurns';

/** Slots for CPU work: `take` starts `start` once one is free (and the gate open); `give` frees it. */
export interface CpuGate {
  take(start: () => void): () => void;
  give(): void;
  /** Gives out no slot until `open`; work already running goes on. */
  close(): void;
  open(): void;
}

/** `slots` slots, open. */
export function cpuGate(slots: number): CpuGate {
  if (!Number.isInteger(slots) || slots < 1) throw new Error(`Not a slot count: ${slots}`);
  let free = slots;
  let open = true;
  const waiting: (() => void)[] = [];
  const startWaiting = () => {
    while (open && free > 0 && waiting.length) {
      free--;
      waiting.shift()!();
    }
  };
  return {
    take(start) {
      waiting.push(start);
      startWaiting();
      return () => {
        const queued = waiting.indexOf(start);
        if (queued >= 0) waiting.splice(queued, 1);
      };
    },
    give() {
      free++;
      startWaiting();
    },
    close() {
      open = false;
    },
    open() {
      open = true;
      startWaiting();
    },
  };
}

let current: CpuGate | undefined;

/** Puts this process's CPU work under `gate` (none: no limit), from the next turn taken on. */
export function limitCpu(gate: CpuGate | undefined): void {
  current = gate;
}

/**
 * `items` (engines, threads) taken in turns as `takeTurns` hands them out,
 * each running only with a slot of the process's gate: an item is taken
 * first and the slot after, so work waiting on a busy engine holds no slot
 * another pool could use. `give` hands back the item and its slot.
 */
export function cpuTurns<T>(items: readonly T[]) {
  const turns = takeTurns(items);
  /** The gate each started item holds a slot of. */
  const slots = new Map<T, CpuGate>();
  return {
    take(start: (item: T) => void): () => void {
      const gate = current;
      if (!gate) return turns.take(start);
      let held: { item: T } | undefined;
      let leaveSlot: (() => void) | undefined;
      let started = false;
      const leaveItem = turns.take((item) => {
        held = { item };
        leaveSlot = gate.take(() => {
          started = true;
          slots.set(item, gate);
          start(item);
        });
      });
      return () => {
        if (started) return;
        leaveItem();
        leaveSlot?.();
        // Left while waiting for its slot: the item goes back.
        if (held) turns.give(held.item);
        held = undefined;
      };
    },
    give(item: T) {
      const gate = slots.get(item);
      slots.delete(item);
      turns.give(item);
      gate?.give();
    },
  };
}
